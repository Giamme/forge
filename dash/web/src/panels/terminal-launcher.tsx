// The Terminals panel's launcher and session list (F4, board 6). The launcher opens a harness, or a
// plain shell, in a repository forge has run in, with a model from forge's registry: the harness's own
// CLI in a terminal of the app, as it would run in any terminal. The session list groups what runs:
// forge's agents at work (they open in Session), the terminals opened here (harness sessions and
// shells), and those that ended. A click shows a terminal in the panel.
import { useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useHarnesses, useHarnessUsage, type Use } from '@/lib/harnesses'
import { SHELL, useLaunchHarness, useLaunchModels, type Launch } from '@/lib/launch'
import { useScrollFocus } from '@/lib/scroll-focus'
import { namesOf } from '@/lib/terminal-names'
import { terminalLamp, turnSeconds, type TerminalInfo } from '@/lib/terminals'
import { span, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { LaunchFolder } from './launch-folder'
import { useLaunchFolder } from './terminal-parts'

// Launcher is the form behind the chevron beside "+": what to open (a harness or a plain shell), in
// which folder, with which model. "+" itself opens a plain shell at once. For one harness (only) it asks
// the folder and the model. The harness and the folder are the ones picked last, the model the one Settings
// has for the harness.
export function Launcher({ disabled, only, onOpen }: { disabled: boolean; only?: string; onOpen: (launch: Launch) => void }) {
  const report = useHarnesses()
  const installed = useMemo(() => (report?.harnesses ?? []).filter((f) => f.state !== 'missing'), [report])
  const { dir } = useLaunchFolder()
  const folder = useId()
  const [chosen, setChosen] = useLaunchHarness()
  const [usual] = useLaunchModels()
  const [models, setModels] = useState<Record<string, string>>({}) // as picked here, for this session
  const harness = only ?? (chosen === SHELL || installed.some((f) => f.id === chosen) ? chosen : SHELL)
  const rows = installed.find((f) => f.id === harness)?.models ?? []
  const wanted = models[harness] ?? usual[harness]
  const model = rows.some((row) => row.alias === wanted) ? wanted : ''

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!disabled) onOpen({ harness, dir, model })
  }
  return (
    <form aria-label={only ? `Open ${only}` : 'Open a terminal'} onSubmit={submit} className="flex flex-col gap-2.5 p-3">
      {!only && (
        <label className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">Open</span>
          <NativeSelect wide size="sm" value={harness} onChange={(event) => setChosen(event.target.value)} className="font-mono">
            {installed.map((f) => (
              <NativeSelectOption key={f.id} value={f.id}>
                {f.id}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value={SHELL}>plain shell</NativeSelectOption>
          </NativeSelect>
        </label>
      )}
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={folder} className="label-small text-muted-foreground">
          In
        </label>
        <LaunchFolder id={folder} />
      </div>
      {harness !== SHELL && (
        <label className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">Model</span>
          <NativeSelect wide size="sm" value={model} onChange={(event) => setModels({ ...models, [harness]: event.target.value })} className="font-mono">
            <NativeSelectOption value="">its default</NativeSelectOption>
            {rows.map((row) => (
              <NativeSelectOption key={row.alias} value={row.alias} title={row.model}>
                {row.alias}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      <Button type="submit" size="sm" disabled={disabled} className="self-end">
        Open
      </Button>
    </form>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <li className="border-b border-rule pb-1.5 last:border-b-0">
      <div className="px-3 pt-2.5 pb-1 label-small text-muted-foreground">{title}</div>
      <ul className="m-0 list-none p-0">{children}</ul>
    </li>
  )
}

function Item({
  lamp,
  title,
  meta,
  model,
  current = false,
  onClick,
  hint,
}: {
  lamp: React.ReactNode
  title: string
  meta: string
  model?: string
  current?: boolean
  onClick: () => void
  hint: string
}) {
  return (
    <li>
      <button
        type="button"
        title={hint}
        aria-current={current || undefined}
        onClick={onClick}
        className={cn(
          'flex w-full cursor-pointer flex-col gap-px px-3 py-1.5 text-left outline-none hover:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
          current && 'bg-module-2 shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
        )}
      >
        <span className="flex items-center gap-2">
          {lamp}
          <span className={cn('min-w-0 flex-1 truncate text-row', current ? 'text-ink-strong' : 'text-ink')}>{title}</span>
          {model && <span className="mono-meta text-ink-2">{model}</span>}
        </span>
        <span className="truncate pl-[17px] mono-meta text-muted-foreground">{meta}</span>
      </button>
    </li>
  )
}

// SessionList is board 6's left column: forge's agents at work, the terminals opened here, those ended.
export function SessionList({ sessions, current, onShow }: { sessions: TerminalInfo[]; current?: string; onShow: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const scroller = useScrollFocus(box)
  const usage = useHarnessUsage(box)
  const commands = useCommands()
  const now = useNow(30_000)
  const agents = (usage.uses ?? []).filter((use) => use.kind === 'agent')
  const open = sessions.filter((session) => session.running)
  const ended = sessions.filter((session) => !session.running)
  const follow = (use: Use) => {
    if (use.run) commands.openSession(use.run, use.task ?? null)
  }
  // row is a terminal: how long it has been at work or waiting, else what it ended with.
  const row = (session: TerminalInfo) => {
    const lamp = terminalLamp(session)
    const { name, about } = namesOf(session)
    const turn = turnSeconds(session, now)
    const end = session.running ? (turn === null ? null : span(turn)) : `exit ${session.exit_code ?? '?'}`
    return (
      <Item
        key={session.id}
        lamp={<Lamp state={lamp.state} label={lamp.word} />}
        title={name}
        meta={[about, end].filter(Boolean).join(' · ')}
        current={session.id === current}
        hint={`${name}\n${about}\n${session.folder ?? session.dir}`}
        onClick={() => onShow(session.id)}
      />
    )
  }
  return (
    <div ref={scroller} data-slot="session-list" role="region" aria-label="Sessions" className="h-full min-h-0 overflow-auto outline-offset-[-2px]">
      <ul className="m-0 list-none p-0">
        {agents.length > 0 && (
          <Group title="At work">
            {agents.map((use, index) => (
              <Item
                key={`${use.run}-${use.title}-${index}`}
                lamp={<Lamp state="amber" label="running" />}
                title={use.title}
                meta={`${use.harness}${use.detail ? ` · ${use.detail}` : ''}`}
                model={use.model}
                hint="Follow it in Session"
                onClick={() => follow(use)}
              />
            ))}
          </Group>
        )}
        <Group title="Opened by you">
          {open.length === 0 ? (
            <li className="px-3 py-1.5 text-body text-muted-foreground">Nothing open.</li>
          ) : (
            open.map(row)
          )}
        </Group>
        {ended.length > 0 && (
          <Group title="Ended">
            {ended.map(row)}
          </Group>
        )}
      </ul>
      {usage.detail && <p className="m-0 px-3 py-2 mono-meta text-warn-ink">{usage.detail}</p>}
    </div>
  )
}
