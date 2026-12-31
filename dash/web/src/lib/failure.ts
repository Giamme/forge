// Why a model's call gave nothing, in words a person reads: an answer in a chat (panels/chat-ended.tsx) and a planning
// that ended with no plan (panels/no-plan.tsx). forge says it in a sentence, with what it knows of it
// (scripts/forge_failure.py); what helps is said here, for the place where one can do it.
import { int, nullable, num, obj, optional, str, type Infer } from './shape'
import { helpText, signInTo } from './stops'

export const CallFailure = obj('why a call gave nothing', {
  text: optional(str),
  code: optional(nullable(int)), // forge's exit code; null: its process is gone
  cause: optional(str),
  harness: optional(str),
  model: optional(str),
  repo: optional(str), // the folder that no run can start in
  reset_at: optional(num), // when its limit lifts
  hint: optional(str),
  words: optional(str), // the line of the log that says why
  said: optional(str), // what a planner answered instead of a plan, or what forge still misses in it
  log: optional(str),
})
export type CallFailure = Infer<typeof CallFailure>

export interface Failure {
  text: string
  passes: boolean // it is over by itself, or with another model: nothing is broken
  why?: string // what helps
  words?: string
  said?: string
  log?: string
  account?: string // the harness to sign in to
}

const PASSES = new Set(['usage_limit', 'rate_limit', 'capacity', 'provider_down', 'network'])

// Of these another model does better; the rest passes, or is not about the model.
const ANOTHER = new Set(['usage_limit', 'rate_limit', 'capacity', 'provider_down', 'budget', 'auth', 'not_installed', 'unknown_model'])

// explain puts it in words; now is in seconds, another says how to take another model there, helps what helps against a
// cause.
export function explain(text: string, known: CallFailure, now: number, another: string, helps: Record<string, string> = {}): Failure {
  const cause = known.cause ?? ''
  const lifted = !!known.reset_at && known.reset_at <= now
  const why = [
    lifted && 'It has lifted since.',
    helpText({ cause, hint: known.hint ?? null, harness: known.harness ?? null, lifts: known.reset_at }, now),
    helps[cause],
    !lifted && ANOTHER.has(cause) && another,
  ]
  // One line of log is the reason itself, said already.
  const log = known.log?.includes('\n') ? known.log : undefined
  const account = signInTo(cause, known.harness)
  return { text, passes: PASSES.has(cause), why: why.filter(Boolean).join(' ') || undefined, words: known.words, said: known.said, log, ...(account ? { account } : {}) }
}
