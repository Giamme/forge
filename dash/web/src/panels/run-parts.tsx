// What the run panels share: a run's title, lamp, strip and the words beside them, and the keyboard of
// a list of runs.
import { memo, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Clock } from '@/components/forge/readout'
import { Strip } from '@/components/forge/strip'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { runAge, runTag, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { runEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { useRunKeys } from './use-run-keys'

// WorkClock is how long a run has worked, second by second.
export function WorkClock({ run, className }: { run: RunSummary; className?: string }) {
  const now = useNow()
  return <Clock className={className}>{runAge(run, true, now)}</Clock>
}

export interface RunRowProps {
  run: RunSummary
  id: string
  selected: boolean
  now: number
  onPick: (key: string) => void
  onOpen: (key: string) => void
  onClick?: (key: string) => void // a click; onPick when left out
}

const STRIP_ROOM = 104 // px: eight tasks at their full width; more get narrower, so the row stays one line
const REST = 355 // px of the row for its strip, its repository, its tag and its age

// RunRow is one run in a list: its lamp and title, then its strip, repository, tag and age, with what the
// extensions say of it. Their keys stand beside the option, which holds no control, at the end of its first line: the
// title gives way to them.
export const RunRow = memo(function RunRow({ run, id, selected, now, onPick, onOpen, onClick }: RunRowProps) {
  const state = runState(run)
  const look = RUN_STATES[state]
  const tag = runTag(run, { counted: true })
  const row = useRef<HTMLLIElement>(null)
  const placed = useRowSlot('runs.row', aboutRun(run), row)
  const [keys, setKeys] = useState(0)
  return (
    <li ref={row} role="presentation" data-row={run.key} className="@container relative">
      <div
        id={id}
        role="option"
        aria-selected={selected}
        data-run={run.key}
        onClick={() => (onClick ?? onPick)(run.key)}
        onDoubleClick={() => onOpen(run.key)}
        className={cn(
          'flex cursor-default flex-col gap-1.5 border-b border-rule px-3 py-2.5',
          selected ? 'tile-on' : 'hover:bg-module-2/60',
        )}
      >
        <span className="flex min-w-0 items-center gap-2" style={{ paddingRight: keys && keys + 8 }}>
          <Lamp of={run.key} state={look.lamp} label={look.word} />
          <span className={cn('min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold', selected ? 'text-ink-strong' : 'text-ink')}>
            {runTitle(run)}
          </span>
          {state === 'running' && (
            <WorkClock run={run} />
          )}
        </span>
        <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
          <Strip tasks={stripOf(run)} room={STRIP_ROOM} />
          <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{repoName(repoOf(run))}</span>
          <PieceMarks placed={placed} plain beside={REST} />
          {tag && <span className={cn('mono-meta whitespace-nowrap', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
          {state !== 'running' && <span className="mono-meta whitespace-nowrap text-muted-foreground">{runAge(run, false, now)}</span>}
        </span>
      </div>
      <RowKeys placed={placed} onWide={setKeys} className="top-1 right-3" />
    </li>
  )
})

// RunListbox is a list of runs a person moves through with the arrow keys: the picked run is its
// selected option, Enter opens it, and a right click or the menu key opens its menu. A click picks a run, or
// does onClick when given.
export function RunListbox({
  label,
  runs,
  picked,
  now,
  onPick,
  onOpen,
  onClick,
}: {
  label: string
  runs: RunSummary[]
  picked: string | null
  now: number
  onPick: (key: string) => void
  onOpen: (key: string) => void
  onClick?: (key: string) => void
}) {
  const keys = useRunKeys(runs, picked, onPick, onOpen)
  const store = useCommands()
  const row = useRowMenu(
    'runs.row',
    (key) => {
      const run = runs.find((r) => r.key === key)
      return run ? { context: aboutRun(run), own: runEntries(store, run) } : null
    },
    picked,
  )
  return (
    <>
      <ul
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={keys.active}
        onKeyDown={keys.onKeyDown}
        onContextMenu={row.onContextMenu}
        className="m-0 list-none p-0 outline-offset-[-2px]"
      >
        {runs.map((run) => (
          <RunRow key={run.key} run={run} id={keys.optionId(run.key)} selected={run.key === picked} now={now} onPick={onPick} onOpen={onOpen} onClick={onClick} />
        ))}
      </ul>
      {row.menu}
    </>
  )
}
