// Every run (board 13): every run forge knows, one block per run, in one district per repository, as
// forge-ui's map lays them out but flat and readable. The filters of the layout (the Filters panel)
// fade what does not match and leave it where it is; each district says how many of its runs match.
import { memo, useCallback, useMemo, useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Readout, ReadoutValue } from '@/components/forge/readout'
import { Strip } from '@/components/forge/strip'
import { Button } from '@/components/ui/button'
import { AreaEmpty } from '@/workbench/AreaEmpty'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, working, type RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { filtering, matches } from '@/lib/runfilter'
import { orderRuns, runTag, runTitle } from '@/lib/runview'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { stripLabel } from '@/components/forge/states'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands, useSelection } from '@/workbench/context'
import { PieceMarks, RowKeys } from '@/workbench/Pieces'
import { runEntries } from '@/workbench/row-entries'
import { useRowSlot } from '@/workbench/use-pieces'
import { useRowMenu } from '@/workbench/use-row-menu'
import { useRunKeys } from './use-run-keys'
import { useRunFilter } from './use-run-filter'

interface District {
  name: string
  runs: RunSummary[]
  matching: number
}

export default function EveryRunPanel() {
  const runs = useRuns()
  const [picked, selection] = useSelection()
  const commands = useCommands()
  const [filter] = useRunFilter()
  const now = useNow(60_000)
  const all = runs.value?.runs
  const active = filtering(filter)

  const { districts, order, faded, live } = useMemo(() => {
    const ordered = orderRuns(all ?? [], 'all', '', now)
    const groups = new Map<string, RunSummary[]>()
    for (const run of ordered) {
      const name = repoName(repoOf(run))
      groups.set(name, [...(groups.get(name) ?? []), run])
    }
    const faded = new Set<string>()
    if (active) for (const run of ordered) if (!matches(run, filter, now)) faded.add(run.key)
    const districts: District[] = [...groups]
      .map(([name, list]) => ({ name, runs: list, matching: list.filter((run) => !faded.has(run.key)).length }))
      .sort((a, b) => b.runs.length - a.runs.length || a.name.localeCompare(b.name))
    // The keyboard goes through the blocks in the order they are drawn.
    const order = districts.flatMap((d) => d.runs)
    return { districts, order, faded, live: ordered.filter(working).length }
  }, [all, filter, active, now])

  const pick = useCallback((key: string) => selection.pickRun(key), [selection])
  const open = useCallback((key: string) => commands.openRun(key), [commands])
  const keys = useRunKeys(order, picked.run, pick, open)
  const row = useRowMenu(
    'runs.row',
    (key) => {
      const run = all?.find((r) => r.key === key)
      return run ? { context: aboutRun(run), own: runEntries(commands, run) } : null
    },
    picked.run,
  )
  const matching = all ? all.length - faded.size : 0

  return (
    <div data-slot="every-run" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3.5 pt-3 pb-2.5">
        <h1 className="m-0 min-w-[160px] flex-1 text-[18px] leading-6 font-semibold text-ink-strong">Every run</h1>
        <Readout aria-label="Runs, repositories and live runs">
          <ReadoutValue value={all?.length ?? '—'} unit={all?.length === 1 ? 'run' : 'runs'} />
          <ReadoutValue value={districts.length} unit={districts.length === 1 ? 'repository' : 'repositories'} />
          <ReadoutValue value={live} unit="live" />
        </Readout>
        <Button variant="ghost" size="sm" onClick={() => commands.openPanel('run-filters')}>
          Filters
        </Button>
        <Button variant="ghost" size="sm" onClick={() => commands.openPanel('run-cloud')}>
          Cloud
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto border-t border-rule bg-desk p-3">
        {runs.loading ? (
          <p className="m-0 mono-meta text-muted-foreground" aria-busy="true">
            Reading forge's runs.
          </p>
        ) : !all?.length ? (
          <AreaEmpty area="runs" />
        ) : (
          <div
            role="listbox"
            aria-label="Every run, by repository"
            tabIndex={0}
            aria-activedescendant={keys.active}
            onKeyDown={keys.onKeyDown}
            onContextMenu={row.onContextMenu}
            className="flex flex-wrap content-start gap-2 outline-offset-[-2px]"
          >
            {districts.map((district) => (
              <section
                key={district.name}
                role="group"
                aria-label={district.name}
                className="flex min-w-0 flex-[1_1_360px] flex-col gap-2 rounded-panel border border-rule bg-module px-3 pt-2.5 pb-3"
              >
                <div className="flex items-baseline gap-2">
                  <span className="label-small text-ink-strong">{district.name}</span>
                  <span className="mono-meta text-muted-foreground">
                    {district.runs.length} {district.runs.length === 1 ? 'run' : 'runs'}
                  </span>
                  <span className="flex-1" />
                  {active && (
                    <span className="mono-meta text-muted-foreground">
                      {district.matching === 0 ? 'none match' : `${district.matching} match`}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {district.runs.map((run) => (
                    <RunBlock
                      key={run.key}
                      run={run}
                      id={keys.optionId(run.key)}
                      selected={run.key === picked.run}
                      faded={faded.has(run.key)}
                      onPick={pick}
                      onOpen={open}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
      {row.menu}
      {active && all && (
        <div className="flex items-center gap-2 border-t border-rule px-3 py-2 mono-meta text-muted-foreground">
          {matching} of {all.length} match
        </div>
      )}
    </div>
  )
}

const RunBlock = memo(function RunBlock({
  run,
  id,
  selected,
  faded,
  onPick,
  onOpen,
}: {
  run: RunSummary
  id: string
  selected: boolean
  faded: boolean
  onPick: (key: string) => void
  onOpen: (key: string) => void
}) {
  const look = RUN_STATES[runState(run)]
  const tag = runTag(run)
  const tasks = stripOf(run)
  const block = useRef<HTMLDivElement>(null)
  const placed = useRowSlot('runs.row', aboutRun(run), block)
  return (
    <div ref={block} role="presentation" data-row={run.key} className="relative flex w-[168px]">
      <div
        id={id}
        role="option"
        aria-selected={selected}
        data-run={run.key}
        data-faded={faded || undefined}
        onClick={() => onPick(run.key)}
        onDoubleClick={() => onOpen(run.key)}
        className={cn(
          'box-border flex w-full cursor-default flex-col gap-1.5 rounded-key border bg-module-2 px-2.5 py-2 transition-opacity',
          selected ? 'border-route' : 'border-rule-2 hover:border-ink-2',
          faded && 'opacity-45',
        )}
      >
        <span className="flex gap-1.5">
          <Lamp state={look.lamp} label={look.word} className="mt-[3px]" />
          <span className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-[1.3] font-semibold text-ink-strong">{runTitle(run)}</span>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-4">
          <Strip tasks={tasks} label={stripLabel(tasks)} wrap />
          {tag && <span className={cn('label-small', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
        </span>
        <PieceMarks placed={placed} plain className="flex-wrap pl-4" />
      </div>
      <RowKeys placed={placed} className="-top-3.5 right-1" />
    </div>
  )
})
