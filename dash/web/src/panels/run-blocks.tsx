// The blocks of All runs (board 13): one block a run, one district a repository, as forge-ui's map lays
// them out but flat and readable. A filter fades the runs it leaves out and keeps them where they are;
// each district says how many of its runs match.
import { memo, useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { stripLabel } from '@/components/forge/states'
import { Strip } from '@/components/forge/strip'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { runTag, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { cn } from '@/lib/utils'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { useRowSlot } from '@/workbench/use-pieces'
import type { RunViewProps } from './run-table'
import { useRunKeys } from './use-run-keys'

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
  return (
    <div className="h-full min-h-0 overflow-auto bg-desk p-2">
      <div
        role="listbox"
        aria-label="Every run, by repository"
        tabIndex={0}
        aria-activedescendant={keys.active}
        onKeyDown={keys.onKeyDown}
        onContextMenu={onContextMenu}
        className="flex flex-col gap-1.5 outline-offset-[-2px]"
      >
        {districts.map((district) => (
          <section key={district.name} role="group" aria-label={district.name} className="flex min-w-0 flex-col gap-2 rounded-panel border border-rule bg-module px-3 pt-2.5 pb-3">
            <div className="flex items-baseline gap-2">
              <span className="text-[13px] font-semibold text-ink-strong">{district.name}</span>
              <span className="mono-meta text-muted-foreground">
                {district.runs.length} {district.runs.length === 1 ? 'run' : 'runs'}
              </span>
              <span className="flex-1" />
              {faded.size > 0 && (
                <span className="mono-meta text-muted-foreground">{district.matching === 0 ? 'none match' : `${district.matching} match`}</span>
              )}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1.5">
              {district.runs.map((run) => (
                <RunBlock key={run.key} run={run} id={keys.optionId(run.key)} selected={run.key === picked} faded={faded.has(run.key)} onPick={onPick} onOpen={onOpen} />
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
  onPick: (key: string) => void
  onOpen: (key: string) => void
}

const RunBlock = memo(function RunBlock({ run, id, selected, faded, onPick, onOpen }: RunBlockProps) {
  const look = RUN_STATES[runState(run)]
  const tag = runTag(run)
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
        className={cn(
          'box-border flex w-full min-w-0 cursor-default flex-col gap-1.5 rounded-key border bg-module-2 px-2.5 py-2 transition-opacity',
          selected ? 'border-route' : 'border-rule-2 hover:border-ink-2',
          faded && 'opacity-45',
        )}
      >
        <span className="flex gap-1.5">
          <Lamp state={look.lamp} label={look.word} className="mt-[3px]" />
          <span className="line-clamp-2 min-h-[2.6em] min-w-0 flex-1 text-[13px] leading-[1.3] font-semibold text-ink-strong">{runTitle(run)}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-4">
          <Strip tasks={tasks} label={stripLabel(tasks)} room={92} />
          {tag && <span className={cn('label-small', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
        </span>
        <PieceMarks placed={placed} plain className="flex-wrap pl-4" />
      </div>
      <RowKeys placed={placed} className="-top-3.5 right-1" />
    </div>
  )
})
