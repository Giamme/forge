// The blocks of All runs (board 13): one block a run, one district a repository, as forge-ui's map lays
// them out but flat and readable. A district is a heading over its blocks and has no box of its own: a block
// is the only thing with an edge. A filter fades the runs it leaves out and keeps them where they are; each
// district says how many of its runs match.
import { memo, useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { stripLabel } from '@/components/forge/states'
import { Strip } from '@/components/forge/strip'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { runAge, runTag, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { useRowSlot } from '@/workbench/use-pieces'
import { WorkClock } from './run-parts'
import type { RunViewProps } from './run-table'
import { useRunKeys } from './use-run-keys'

const ROOM = 66 // px for a block's strip: its count and its age stand beside it, in the narrowest block too

interface District {
  name: string
  runs: RunSummary[]
  matching: number
}

function districtsOf(runs: RunSummary[], faded: ReadonlySet<string>): District[] {
  const groups = new Map<string, RunSummary[]>()
  for (const run of runs) {
    const name = repoName(repoOf(run))
    groups.set(name, [...(groups.get(name) ?? []), run])
  }
  return [...groups]
    .map(([name, list]) => ({ name, runs: list, matching: list.filter((run) => !faded.has(run.key)).length }))
    .sort((a, b) => b.runs.length - a.runs.length || a.name.localeCompare(b.name))
}

// runs is every run, in order; faded the ones a filter leaves out.
export function RunBlocks({ runs, faded, picked, onPick, onOpen, onContextMenu }: RunViewProps & { faded: ReadonlySet<string> }) {
  const districts = districtsOf(runs, faded)
  // The keyboard goes through the blocks in the order they are drawn.
  const keys = useRunKeys(
    districts.flatMap((d) => d.runs),
    picked,
    onPick,
    onOpen,
  )
  const now = useNow(60_000)
  return (
    <div className="h-full min-h-0 overflow-auto px-3 pt-3.5 pb-4">
      <div
        role="listbox"
        aria-label="Every run, by repository"
        tabIndex={0}
        aria-activedescendant={keys.active}
        onKeyDown={keys.onKeyDown}
        onContextMenu={onContextMenu}
        className="flex flex-col gap-5 outline-offset-4"
      >
        {districts.map((district) => (
          <section key={district.name} role="group" aria-label={district.name} className="flex min-w-0 flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <span className="text-body font-semibold text-ink-strong">{district.name}</span>
              <span className="mono-meta text-muted-foreground">
                {district.runs.length} {district.runs.length === 1 ? 'run' : 'runs'}
              </span>
              <span className="flex-1" />
              {faded.size > 0 && (
                <span className="mono-meta text-muted-foreground">{district.matching === 0 ? 'none match' : `${district.matching} match`}</span>
              )}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
              {district.runs.map((run) => (
                <RunBlock key={run.key} run={run} id={keys.optionId(run.key)} selected={run.key === picked} faded={faded.has(run.key)} now={now} onPick={onPick} onOpen={onOpen} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

interface RunBlockProps {
  run: RunSummary
  id: string
  selected: boolean
  faded: boolean
  now: number
  onPick: (key: string) => void
  onOpen: (key: string) => void
}

const RunBlock = memo(function RunBlock({ run, id, selected, faded, now, onPick, onOpen }: RunBlockProps) {
  const state = runState(run)
  const look = RUN_STATES[state]
  const tag = runTag(run, { counted: true })
  const tasks = stripOf(run)
  const block = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('runs.row', aboutRun(run), block)
  return (
    <div ref={block} role="presentation" data-row={run.key} className="relative flex min-w-0">
      <div
        id={id}
        role="option"
        aria-selected={selected}
        data-run={run.key}
        data-faded={faded || undefined}
        onClick={() => onPick(run.key)}
        onDoubleClick={() => onOpen(run.key)}
        className={cn('card-key flex w-full min-w-0 cursor-default gap-1.5 px-2.5 py-2', faded && 'opacity-45')}
      >
        <Lamp state={look.lamp} label={look.word} className="mt-[3px]" />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="line-clamp-2 text-[13px] leading-[1.3] font-semibold text-ink-strong" title={runTitle(run)}>
              {runTitle(run)}
            </span>
            {tag && <span className={cn('truncate mono-meta', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
          </span>
          <PieceMarks placed={placed} plain className="flex-wrap" />
          <span className="mt-auto flex min-w-0 items-center justify-between gap-2">
            <Strip tasks={tasks} label={stripLabel(tasks)} room={ROOM} />
            {state === 'running' ? <WorkClock run={run} /> : <span className="mono-meta whitespace-nowrap text-muted-foreground">{runAge(run, false, now)}</span>}
          </span>
        </span>
      </div>
      <RowKeys placed={placed} className="-top-5 right-1" />
    </div>
  )
})
