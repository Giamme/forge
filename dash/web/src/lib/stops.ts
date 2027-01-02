// What stopped a model's call, in words a person reads: a run's tasks (lib/next.ts) and an answer in a chat
// (lib/chat-failure.ts).
import { clock, span } from './time'
import { ended, joined, quoted, upper } from './words'

// ---- the provider

export const HARNESSES: Record<string, string> = { claude: 'Claude', codex: 'Codex', openclaude: 'OpenClaude', opencode: 'OpenCode', antigravity: 'Antigravity', grok: 'Grok', pi: 'Pi', kimi: 'Kimi Code', copilot: 'Copilot CLI', qwen: 'Qwen Code', vibe: 'Mistral Vibe' }
const PROVIDER = 'The provider'

export function providerOf(stop: { harness: string | null; model: string | null }): string {
  return (stop.harness && (HARNESSES[stop.harness] ?? stop.harness)) || stop.model || PROVIDER
}

// stopText says what stopped tasks at a provider, in a sentence; over: its limit has lifted since, so what names the work
// that it stopped. forge says the same of an answer in a chat (scripts/forge_infra.py).
export function stopText(cause: string | null, who: string, over = false, what = 'the run'): string {
  const whose = who === PROVIDER ? "The provider's" : `${who}'s`
  const to = who === PROVIDER ? 'the provider' : who
  switch (cause) {
    case 'usage_limit':
      return over ? `${whose} usage limit stopped ${what}. It has lifted since.` : `${whose} usage limit is reached.`
    case 'rate_limit':
      return over ? `${who} took too many requests for a while. It takes them again.` : `${who} takes no more requests for a while.`
    case 'capacity':
      return `${who} is at capacity.`
    case 'budget':
      return `The budget for ${to} is used up.`
    case 'auth':
      return `${who} is not signed in.`
    case 'network':
      return `The network failed on the way to ${to}.`
    case 'provider_down':
      return `${who} is down.`
    case 'empty':
      return `${who} gave an empty answer.`
    case 'cancelled':
      return `A call to ${to} was cancelled.`
  }
  return `${who} stopped the work.`
}

export const liftsAt = (at: number, now: number): string => `It lifts at ${clock(at, now * 1000)}, in ${span(at - now)}.`

// hintText is forge's advice as a sentence: "log in to claude again" is "Log in to Claude again."
export function hintText(hint: string | null, harness: string | null): string | null {
  if (!hint?.trim()) return null
  const named = harness && HARNESSES[harness] ? hint.replaceAll(harness, HARNESSES[harness]) : hint
  return `${upper(named.trim().replace(/\.$/, ''))}.`
}

// helpText is what helps against a stop that needs a person: when its limit lifts, and forge's advice. That for a usage
// limit is about forge's own pools of models, so the keys beside it say it here; and where a key signs one in, it says so.
export function helpText({ cause, hint, harness, lifts }: { cause: string | null; hint: string | null; harness: string | null; lifts: number | null | undefined }, now: number): string | undefined {
  return joined(!!lifts && lifts > now && liftsAt(lifts, now), cause !== 'usage_limit' && !signInTo(cause, harness) && hintText(hint, harness))
}

// The commands that sign a person in, of the harnesses that have one.
const SIGN_IN: Record<string, string> = { claude: 'claude auth login', codex: 'codex login', opencode: 'opencode auth login', kimi: 'kimi login', copilot: 'copilot login', vibe: 'vibe --setup' }

// signInTo is the harness to sign in to after such a stop, where there is a command for it.
export const signInTo = (cause: string | null | undefined, harness: string | null | undefined): string | undefined => (cause === 'auth' && harness && SIGN_IN[harness] ? harness : undefined)
export const signInLine = (harness: string): string => SIGN_IN[harness]
export const signInLabel = (harness: string): string => `Sign in to ${HARNESSES[harness] ?? harness}`

// toldBy is what a model said when it changed nothing, and what it asked: nobody could answer it while it worked. Its
// session has all of it.
export function toldBy(who: string, { said, asks }: { said?: string | null; asks?: string }): string | undefined {
  if (asks && (!said || said.includes(asks))) return `${who} asked: ${quoted(asks, 240)}`
  if (!said) return undefined
  return `${who} said: ${quoted(ended(said), asks ? 160 : 240)}${asks ? ` It asked: ${quoted(asks, 240)}` : ''}`
}

// ---- the words of a log

// lastWord is the line of a log that says why a command ended: the last one that forge, git or the shell calls an
// error, else its last. The app's notices say it too (internal/notify/words.go).
export function lastWord(said: string | null | undefined): string | null {
  const lines = (said ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const told = lines.filter((line) => /^(forge[a-z-]*(\.sh|\.py)?|fatal|error|bash|git):/i.test(line))
  const line = told[told.length - 1] ?? lines[lines.length - 1]
  const text = line
    ?.replace(/^(forge[a-z-]*(\.sh|\.py)?|fatal|error):\s*/i, '')
    .replace(/(\s*\([^()]*\))?:$/, '') // it only announced the lines after it
    .trim()
  return text ? upper(text) : null
}
