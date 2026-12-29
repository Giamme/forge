// An AI's call of an extension's tool that changes something (X26) waits for the user here: every window of the app
// opens the confirm dialog with the exact line, so the question is where the user looks, and it goes from the others
// once it is answered in one. While no window is in front, the system says that an AI waits, if the user chose that.
import { useEffect, useRef } from 'react'
import { api } from '@/lib/api'
import { useAsk } from '@/lib/ask'
import { askTool, toolAskOf, type ToolAskMessage } from '@/lib/extension-act'
import { useTopic } from '@/lib/live'
import { usePrefsStore } from '@/lib/prefs'
import { inFront, tellSystem } from '@/lib/system-notes'

// The server's topic (internal/server/tools.go ToolAskTopic).
export const TOOL_ASKS_TOPIC = 'extension-tool-asks'

export function ToolAsks() {
  const open = useTopic<{ asks?: unknown[] }>(TOOL_ASKS_TOPIC)
  const ask = useAsk()
  const prefs = usePrefsStore()
  const asked = useRef(new Map<string, () => void>()) // by id, what to do once it is answered
  useEffect(() => {
    const asks = (Array.isArray(open?.asks) ? open.asks : []).map(toolAskOf).filter((m): m is ToolAskMessage => !!m)
    for (const [id, over] of asked.current) {
      if (asks.some((m) => m.id === id)) continue
      asked.current.delete(id)
      over()
    }
    for (const m of asks) {
      if (asked.current.has(m.id)) continue
      const until = new AbortController()
      askTool(ask, m, until.signal, (command) => api.post('/app/extensions/tool/answer', { id: m.id, command }))
      const back = inFront() ? null : tellSystem(prefs, { id: m.id, title: `${m.action_title}?`, body: `Your AI waits for your answer. ${m.extension}` })
      asked.current.set(m.id, () => {
        until.abort()
        back?.()
      })
    }
  }, [open, ask, prefs])
  return null
}
