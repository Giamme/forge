// An AI's call of a live tool (handler page, Contract 9): the app's server sends it to the page that runs
// the background pages, which hands it to the extension's own background page and gives its answer back.
// What the page does to answer works in the project the AI works in, not the one the user has picked.
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { BridgeError } from '@/lib/bridge-host'
import { atWork } from '@/lib/extension-activity'
import { listedExtension } from '@/lib/extensions'
import { useSocket, useTopic } from '@/lib/live'
import { BACKGROUND, frameOf } from './extension-frames'

// The server's topics (internal/server/hub.go RunnerTopic, internal/server/tools.go ToolCallTopic).
const RUNNER_TOPIC = 'background-runner'
export const TOOL_CALL_TOPIC = 'extension-tool-call'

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

export function LiveTools() {
  const runner = useTopic<{ on?: boolean }>(RUNNER_TOPIC)?.on === true
  return runner ? <Listener /> : null
}

function Listener() {
  const socket = useSocket()
  useEffect(() => {
    // The socket says a topic's last message again to a new listener: a call is answered once.
    const seen = new Set<string>()
    return socket.subscribe(TOOL_CALL_TOPIC, (message) => {
      const call = toolCallOf(message)
      if (!call || seen.has(call.id)) return
      seen.add(call.id)
      void answerCall(call).then((answer) => api.post('/app/extensions/tool/result', { id: call.id, ...answer }).catch(() => {}))
    })
  }, [socket])
  return null
}

// answerCall is the background page's answer to a call, or why there is none.
export async function answerCall(call: ToolCallMessage): Promise<{ content?: unknown; error?: { kind: string; message: string } }> {
  const name = listedExtension(call.key)?.name ?? 'the extension'
  const done = atWork({ extension: call.key, by: call.by || 'An AI', title: call.title, changes: !!call.changes })
  const until = Date.now() + call.seconds * 1000
  try {
    const frame = await frameOf(call.key, BACKGROUND, Math.min(LOADING, call.seconds * 1000))
    if (!frame) throw new BridgeError('unavailable', `the page of ${name} that answers this did not open: its Problems in Extensions › Manage say why`)
    const answer = (await frame.host.ask(
      'tool.call',
      { tool: call.tool, input: call.input, by: call.by ?? '', changes: !!call.changes },
      { timeout: Math.max(1000, until - Date.now()), scope: { project: call.project } },
    )) as { content?: unknown } | null
    return { content: Array.isArray(answer?.content) ? answer.content : [] }
  } catch (error) {
    const kind = error instanceof BridgeError ? error.kind : 'unavailable'
    return { error: { kind, message: error instanceof Error ? error.message : String(error) } }
  } finally {
    done()
  }
}
