// Why an answer did not come, as the chat says it (panels/chat-ended.tsx): a sentence, what helps, and the words of the
// log.
import type { ChatMessage } from './chats'
import { hintText, liftsAt } from './stops'

export interface Failure {
  text: string
  passes: boolean // it is over by itself, or with another model: nothing is broken
  why?: string
  words?: string
  log?: string
}

const PASSES = new Set(['usage_limit', 'rate_limit', 'capacity', 'provider_down', 'network'])
const ANOTHER = new Set(['usage_limit', 'rate_limit', 'capacity', 'provider_down', 'budget', 'auth'])

// failureOf puts it in words; now is in seconds.
export function failureOf(message: Pick<ChatMessage, 'text' | 'failure'>, now: number): Failure {
  const known = message.failure
  // An older forge wrote its log below the sentence.
  const [text, log] = message.text.split('\n\n```\n')
  if (!known) return { text: text.replace(/ \(forge-dispatch exit \d+\)/, ''), passes: false, log: log?.replace(/\n```\s*$/, '') }
  const cause = known.cause ?? ''
  const lifted = !!known.reset_at && known.reset_at <= now
  const why = [
    known.reset_at && (lifted ? 'It has lifted since.' : liftsAt(known.reset_at, now)),
    hintText(known.hint ?? null, known.harness ?? null),
    !lifted && ANOTHER.has(cause) && 'Another model can answer meanwhile: pick it below.',
  ]
  return { text, passes: PASSES.has(cause), why: why.filter(Boolean).join(' ') || undefined, words: known.words, log: known.log }
}
