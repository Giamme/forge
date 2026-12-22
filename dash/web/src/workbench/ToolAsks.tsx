// An AI's call of an extension's tool that changes something (X26) waits for the user here: the page
// that runs the background pages (one of the app's open pages) opens the confirm dialog with the exact
// line, and tells the server which command the user confirmed, or that they did not.
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { useAsk } from '@/lib/ask'
import { askTool, toolAskOf } from '@/lib/extension-act'
import { useSocket, useTopic } from '@/lib/live'

// The server's topics (internal/server/hub.go RunnerTopic, internal/server/tools.go ToolAskTopic).
const RUNNER_TOPIC = 'background-runner'
export const TOOL_ASK_TOPIC = 'extension-tool-ask'

export function ToolAsks() {
  const runner = useTopic<{ on?: boolean }>(RUNNER_TOPIC)?.on === true
  return runner ? <ToolAskListener /> : null
}

function ToolAskListener() {
  const socket = useSocket()
  const ask = useAsk()
  useEffect(
    () =>
      socket.subscribe(TOOL_ASK_TOPIC, (message) => {
        const m = toolAskOf(message)
        if (!m) return
        askTool(ask, m, (command) => {
          void api.post('/app/extensions/tool/answer', { id: m.id, command }).catch(() => {})
        })
      }),
    [socket, ask],
  )
  return null
}
