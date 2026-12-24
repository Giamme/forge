// The table of All runs: one line a run (run-columns.tsx), under headings that fold.
import type { MouseEvent } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import type { GridTable } from '@/components/data-grid/grid'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import type { RunSummary } from '@/lib/forge'
import { usePref } from '@/lib/prefs'
import { dayWords, groupOf, groupOrder, type RunGroup } from '@/lib/rungroups'
import { RUN_STATES, runState, type RunState } from '@/lib/status'
import { useNow } from '@/lib/time'

export interface RunViewProps {
  runs: RunSummary[]
  picked: string | null
  onPick: (key: string) => void
  onOpen: (key: string) => void
  onContextMenu: (event: MouseEvent<HTMLElement>) => void
}

const FOLDED_KEY = 'runs.folded'
const isFolded = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')

export function RunTable({ table, runs, group, label = 'All runs', picked, onPick, onOpen, onContextMenu }: RunViewProps & { table: GridTable<RunSummary>; group: RunGroup; label?: string }) {
  const [folded, setFolded] = usePref<string[]>(FOLDED_KEY, [], isFolded)
  const now = useNow(60_000)
  // A folded heading is kept by what it groups, so a repository named as a state is not folded with it.
  const of = `${group}:`
  const groups =
    group === 'none'
      ? undefined
      : {
          of: (run: RunSummary) => groupOf(run, group),
          order: groupOrder(runs, group),
          head: (name: string) => <GroupHead group={group} name={name} now={now} />,
          note: group === 'state' ? undefined : (_: string, held: RunSummary[]) => <GroupNote runs={held} />,
          closed: folded.filter((f) => f.startsWith(of)).map((f) => f.slice(of.length)),
          onFold: (name: string, closed: boolean) => setFolded(closed ? [...folded, of + name] : folded.filter((f) => f !== of + name)),
        }
  return (
    <DataGrid
      table={table}
      label={label}
      selected={picked}
      onSelect={onPick}
      onActivate={(run) => onOpen(run.key)}
      onContextMenu={onContextMenu}
      groups={groups}
      rowHeight={34}
    />
  )
}

function GroupHead({ group, name, now }: { group: RunGroup; name: string; now: number }) {
  if (group === 'state') {
    const look = RUN_STATES[name as RunState]
    return (
      <>
        <Lamp state={look.lamp} decorative />
        {look.word}
      </>
    )
  }
  if (group === 'day') return dayWords(name, now)
  return (
    <>
      <Icon name="folder" size={14} className="flex-none text-muted-foreground" />
      <span className="truncate">{name}</span>
    </>
  )
}

// GroupNote says what of a group is at work, waits for you (a question, or a plan to approve) or failed.
const NOTED: RunState[] = ['running', 'needs-you', 'failed']

function GroupNote({ runs }: { runs: RunSummary[] }) {
  const states = runs.map((run) => runState(run)).map((state) => (state === 'planned' ? 'needs-you' : state))
  return NOTED.map((state) => {
    const n = states.filter((one) => one === state).length
    return n > 0 ? (
      <span key={state} className="inline-flex items-center gap-1.5">
        <Lamp state={RUN_STATES[state].lamp} decorative pulse={false} />
        {n} {state === 'running' ? 'at work' : state === 'failed' ? 'failed' : n === 1 ? 'needs you' : 'need you'}
      </span>
    ) : null
  })
}
