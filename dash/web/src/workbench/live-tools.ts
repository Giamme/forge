// An AI's call of a live tool (handler page, Contract 9), as the page that runs the background pages reads it
// and has it answered: by the extension's own background page, in the project the AI works in, not the one
// the user has picked. LiveTools.tsx listens for them.
import { BridgeError } from '@/lib/bridge-host'
import { atWork } from '@/lib/extension-activity'
import { listedExtension } from '@/lib/extensions'
import { BACKGROUND, backgroundError, frameOf } from './extension-frames'

// How long a call waits for a background page that is still loading: the app has just opened, or the
// extension was turned on a moment ago.
const LOADING = 10_000

export interface ToolCallMessage {
  id: string
  key: string // the extension's key
  tool: string // the tool's name in the manifest
  title: string
  project: string
  input: Record<string, unknown>
  seconds: number
  by?: string
  talk?: string // the key of the chat that it is in, for the agent of one
  changes?: boolean
}

// toolCallOf reads a message of the topic; null when it is not a call.
export function toolCallOf(message: unknown): ToolCallMessage | null {
  const m = message as Partial<ToolCallMessage> | null
  if (!m || typeof m !== 'object') return null
  if ((['id', 'key', 'tool', 'title'] as const).some((k) => typeof m[k] !== 'string' || !m[k])) return null
  if (typeof m.project !== 'string' || typeof m.seconds !== 'number' || !m.input || typeof m.input !== 'object' || Array.isArray(m.input)) return null
  return m as ToolCallMessage
}

export interface ToolReply {
  content?: unknown
  error?: { kind: string; message: string }
}

// answerCall is the background page's answer to a call, or why there is none.
export async function answerCall(call: ToolCallMessage): Promise<ToolReply> {
  const name = listedExtension(call.key)?.name ?? 'the extension'
  const done = atWork({ extension: call.key, by: call.by || 'An AI', title: call.title, changes: !!call.changes })
  const until = Date.now() + call.seconds * 1000
  try {
    const frame = await frameOf(call.key, BACKGROUND, Math.min(LOADING, call.seconds * 1000))
    if (!frame) throw new BridgeError('unavailable', `${name} cannot answer: ${backgroundError(call.key).message}`)
    const answer = (await frame.host.ask(
      'tool.call',
      { tool: call.tool, input: call.input, by: call.by ?? '', talk: call.talk ?? '', changes: !!call.changes },
      { timeout: Math.max(1000, until - Date.now()), scope: { project: call.project, reads: !call.changes } },
    )) as { content?: unknown } | null
    return { content: Array.isArray(answer?.content) ? answer.content : [] }
  } catch (error) {
    const kind = error instanceof BridgeError ? error.kind : 'unavailable'
    return { error: { kind, message: error instanceof Error ? error.message : String(error) } }
  } finally {
    done()
  }
}
