// What AIs did with an extension's live tools since the app started (GET /app/extensions/activity): who
// called, which tool, when, and what came of it. The calls run no command, so the command log has none.
import { useCallback, useEffect, useId, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useActivity } from '@/lib/extension-activity'
import type { Extension } from '@/lib/extensions'
import { ago, useNow } from '@/lib/time'

interface ToolCall {
  at: number // epoch ms
  tool: string
  title: string
  by?: string
  changes?: boolean
  millis: number
  problem?: string
}

const SHOWN = 8

export function ExtensionCalls({ extension: e }: { extension: Extension }) {
  const id = useId()
  const now = useNow(30_000)
  const [calls, setCalls] = useState<ToolCall[]>([])
  const [all, setAll] = useState(false)
  const live = Object.values(e.manifest?.tools ?? {}).some((tool) => tool.handler === 'page')
  const work = useActivity(live ? e.key : undefined)
  const read = useCallback(
    () =>
      api.get<{ calls: ToolCall[] | null }>(`/app/extensions/activity?key=${encodeURIComponent(e.key)}`).then(
        (answer) => answer.calls ?? [],
        () => null,
      ),
    [e.key],
  )
  // Read again each time a call begins or ends.
  const beat = work ? `${work.at} ${work.running}` : ''
  useEffect(() => {
    if (!live) return
    let on = true
    void read().then((list) => on && list && setCalls(list))
    return () => {
      on = false
    }
  }, [live, read, beat])
  if (!live) return null
  return (
    <section aria-labelledby={id} data-slot="extension-calls" className="flex flex-col gap-2">
      <h3 id={id} className="m-0 flex items-baseline gap-2 text-body font-semibold text-ink-strong">
        What AIs did here
        {calls.length > 0 && <span className="mono-meta font-normal text-muted-foreground">{calls.length} since the app started</span>}
      </h3>
      {calls.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground">
          Nothing yet. An AI in a harness session gets its tools with <code className="mono-meta">forge dash mcp</code>.
        </p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {calls.slice(0, all ? undefined : SHOWN).map((call, index) => (
            <li key={`${call.at}:${index}`} className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-body text-ink-2">
              <Lamp state={call.problem ? 'red' : 'green'} label={call.problem ? 'failed' : 'answered'} className="self-center" />
              <span className="text-ink">{call.title}</span>
              <span className="text-muted-foreground">{call.by || 'an AI'}</span>
              <span className="ml-auto mono-meta text-muted-foreground">
                {call.millis >= 1000 ? `${(call.millis / 1000).toFixed(1)} s` : `${call.millis} ms`} · {ago(now - call.at)}
              </span>
              {call.problem && <span className="w-full pl-[17px] text-alert-ink">{call.problem}</span>}
            </li>
          ))}
        </ol>
      )}
      {calls.length > SHOWN && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `All ${calls.length}`}
          </Button>
        </div>
      )}
    </section>
  )
}
