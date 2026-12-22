// The live tools' calls (handler page, Contract 9): the app's server sends an AI's call to the page that runs
// the background pages, which has it answered (live-tools.ts) and gives the answer back.
import { useEffect } from 'react'
import { api } from '@/lib/api'
import { useSocket, useTopic } from '@/lib/live'
import { answerCall, toolCallOf } from './live-tools'

// The server's topics (internal/server/hub.go RunnerTopic, internal/server/tools.go ToolCallTopic).
const RUNNER_TOPIC = 'background-runner'
const TOOL_CALL_TOPIC = 'extension-tool-call'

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
