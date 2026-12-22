// Activity, a tab of an extension's page: what it did, newest first, whoever asked for it: the commands it
// ran, the live tools your AI called, and what its triggers did on run events.
import { useCallback, useEffect, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ScrollBox } from '@/components/scroll-pre'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { api } from '@/lib/api'
import type { CommandEntry } from '@/lib/commands'
import { useActivity } from '@/lib/extension-activity'
import { afterWords } from '@/lib/extension-events'
import { historyOf, type Did, type DidKind, type ToolCall } from '@/lib/extension-history'
import type { Extension } from '@/lib/extensions'
import { useKept } from '@/lib/kept'
import { useTopic } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { NoExtension } from './extension-parts'
import { Bar, Choices, Foot } from './library-parts'
import { useExtensionHere } from './use-extension'

type Filter = 'all' | DidKind

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'command', label: 'You asked' },
  { value: 'tool', label: 'Your AI asked' },
  { value: 'trigger', label: 'On its own' },
]

// useCalls are the live tools of an extension an AI called since the app started, read again each time a call
// begins or ends. The calls run no command, so the command log has none of them.
function useCalls(e: Extension | undefined): ToolCall[] {
  const [calls, setCalls] = useState<ToolCall[]>([])
  const key = e && Object.values(e.manifest?.tools ?? {}).some((tool) => tool.handler === 'page') ? e.key : undefined
  const work = useActivity(key)
  const read = useCallback(
    (of: string) =>
      api.get<{ calls: ToolCall[] | null }>(`/app/extensions/activity?key=${encodeURIComponent(of)}`).then(
        (answer) => answer.calls ?? [],
        () => null,
      ),
    [],
  )
  const beat = work ? `${work.at} ${work.running}` : ''
  useEffect(() => {
    if (!key) return
    let on = true
    void read(key).then((list) => on && list && setCalls(list))
    return () => {
      on = false
    }
  }, [key, read, beat])
  return key ? calls : []
}

const NO_COMMANDS: CommandEntry[] = []

export default function ExtensionActivityPanel() {
  const here = useExtensionHere()
  const e = here.extension
  const commands = useTopic<CommandEntry[]>('commands') ?? NO_COMMANDS
  const calls = useCalls(e)
  const [filter, setFilter] = useKept<Filter>('extension-activity:filter', 'all')
  if (!e) return <NoExtension here={here} what="activity" />
  const all = historyOf(e, commands, calls)
  const count = (of: Filter) => (of === 'all' ? all.length : all.filter((did) => did.kind === of).length)
  const shown = filter === 'all' || !count(filter) ? all : all.filter((did) => did.kind === filter)
  if (!all.length)
    return (
      <Empty className="h-full">
        <EmptyIcon name="pulse" />
        <EmptyTitle>Nothing yet</EmptyTitle>
        <EmptyDescription>
          {e.state === 'on'
            ? `What ${e.name} runs, what your AI calls in it and what its triggers do shows here.`
            : `${e.name} is not on, so nothing of it runs. What it does once it is on shows here.`}
        </EmptyDescription>
      </Empty>
    )
  return (
    <div data-slot="extension-activity" className="flex h-full min-h-0 flex-col">
      <Bar>
        <Choices label="Who asked" value={count(filter) ? filter : 'all'} options={FILTERS.filter((f) => f.value === 'all' || count(f.value)).map((f) => ({ ...f, count: count(f.value) }))} onChange={setFilter} />
      </Bar>
      <ScrollBox label={`What ${e.name} did`} data-scroll-key="extension-activity" className="min-h-0 flex-1 overflow-auto">
        <ol aria-label={`What ${e.name} did, newest first`} className="m-0 list-none p-0">
          {shown.map((did) => (
            <Entry key={did.key} did={did} />
          ))}
        </ol>
      </ScrollBox>
      <Foot>
        <span className="text-pretty">Commands from the app’s log, tool calls since the app started. What its own pages only read is not listed.</span>
      </Foot>
    </div>
  )
}

const took = (millis: number) => (millis >= 1000 ? `${(millis / 1000).toFixed(1)} s` : `${millis} ms`)

function Entry({ did }: { did: Did }) {
  const now = useNow(30_000)
  return (
    <li className="grid grid-cols-[8px_minmax(0,1fr)_auto] items-start gap-x-2.5 border-b border-rule px-4 py-2 last:border-b-0">
      <Lamp state={did.lamp} decorative className="mt-1.5" />
      <span className="flex min-w-0 flex-col gap-0.5">
        {did.title && <span className="text-body text-ink-strong">{did.title}</span>}
        {did.line && <code className="mono-meta wrap-anywhere text-ink-2">{did.line}</code>}
        {did.detail && <span className={did.lamp === 'red' ? 'text-body text-alert-ink' : 'text-body text-muted-foreground'}>{did.detail}</span>}
        <span className="text-[12px] text-muted-foreground">
          {did.word}
          {did.millis !== undefined && ` in ${took(did.millis)}`} · {did.kind === 'trigger' ? <span title={did.by}>{afterWords(did.by)}</span> : `asked by ${did.by}`}
        </span>
      </span>
      <time dateTime={new Date(did.at).toISOString()} title={new Date(did.at).toLocaleString()} className="mono-meta whitespace-nowrap text-muted-foreground">
        {ago(now - did.at)}
      </time>
    </li>
  )
}
