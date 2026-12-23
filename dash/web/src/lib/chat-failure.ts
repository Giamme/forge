// Why an answer did not come, as the chat says it (panels/chat-ended.tsx).
import type { ChatMessage } from './chats'
import { explain, type Failure } from './failure'

const ANOTHER = 'Another model can answer meanwhile: pick it below.'

// failureOf puts it in words; now is in seconds.
export function failureOf(message: Pick<ChatMessage, 'text' | 'failure'>, now: number): Failure {
  if (message.failure) return explain(message.text, message.failure, now, ANOTHER)
  // An older forge wrote its log below the sentence.
  const [text, log] = message.text.split('\n\n```\n')
  return { text: text.replace(/ \(forge-dispatch exit \d+\)/, ''), passes: false, log: log?.replace(/\n```\s*$/, '') }
}
