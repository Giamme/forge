// All runs: every run forge knows, as a table under headings (run-table.tsx) or as one block a run
// (run-blocks.tsx, board 13). The toolbar finds runs by words and keeps one state; the Filters panel has
// the rest, and what it filters by shows as chips here. The table leaves out what does not match; the
// blocks fade it and leave it where it is.
import { useCallback, useMemo } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { aboutRun } from '@/lib/extension-pieces'
import { useKept } from '@/lib/kept'
import { useRuns } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { filtering, matches, NO_FILTER } from '@/lib/runfilter'
import { isRunGroup, type RunGroup } from '@/lib/rungroups'
import { hasWords, orderRuns } from '@/lib/runview'
import { useNow } from '@/lib/time'
import { AreaEmpty } from '@/workbench/AreaEmpty'
import { useCommands, useSelection } from '@/workbench/context'
import { runEntries } from '@/workbench/row-entries'
import { useRowMenu } from '@/workbench/use-row-menu'
import { RunBlocks } from './run-blocks'
import { RUN_GRID, useRunTable } from './run-columns'
import { FilterChips, StateBank } from './run-filter-bar'
import { RunTable } from './run-table'
import { useRunFilter } from './use-run-filter'

type View = 'table' | 'blocks'
const isView = (value: unknown): value is View => value === 'table' || value === 'blocks'

const GROUPS: Record<RunGroup, string> = { repo: 'Repository', state: 'State', day: 'Day', none: 'Nothing' }

export default function EveryRunPanel() {
  const runs = useRuns()
  const [picked, selection] = useSelection()
  const commands = useCommands()
  const [filter, setFilter] = useRunFilter()
  const [text, setText] = useKept('runs.words', '')
  const [view, setView] = usePref<View>('runs.view', 'table', isView)
  const [group, setGroup] = usePref<RunGroup>('runs.group', 'repo', isRunGroup)
  const now = useNow(60_000)
  const all = runs.value?.runs

  const { ordered, shown, faded } = useMemo(() => {
    const ordered = orderRuns(all ?? [], 'all', '', now)
    const shown = ordered.filter((run) => matches(run, filter, now) && hasWords(run, text))
    const kept = new Set(shown.map((run) => run.key))
    return { ordered, shown, faded: new Set(ordered.filter((run) => !kept.has(run.key)).map((run) => run.key)) }
  }, [all, filter, text, now])
  const table = useRunTable(shown, group)

  const pick = useCallback((key: string) => selection.pickRun(key), [selection])
  const open = useCallback((key: string) => commands.openRun(key), [commands])
  const row = useRowMenu(
    'runs.row',
    (key) => {
      const run = all?.find((r) => r.key === key)
      return run ? { context: aboutRun(run), own: runEntries(commands, run) } : null
    },
    picked.run,
  )
  const active = filtering(filter) || text.trim() !== ''
  const clear = () => {
    setFilter(NO_FILTER)
    setText('')
  }
  const views = { picked: picked.run, onPick: pick, onOpen: open, onContextMenu: row.onContextMenu }

  return (
    <div data-slot="every-run" className="flex h-full min-h-0 flex-col">
      {!!all?.length && (
        <div className="flex flex-none flex-col gap-1.5 border-b border-rule px-2.5 py-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Input
              size="sm"
              type="search"
              aria-label="Find runs"
              placeholder="Find by goal, repository or branch"
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="min-w-[120px] flex-[1_1_180px]"
            />
            <span className="flex flex-none items-center gap-2">
              {view === 'table' && (
                <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                  Group by
                  <NativeSelect size="sm" value={group} onChange={(event) => isRunGroup(event.target.value) && setGroup(event.target.value)}>
                    {(Object.keys(GROUPS) as RunGroup[]).map((id) => (
                      <NativeSelectOption key={id} value={id}>
                        {GROUPS[id]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
              )}
              <ToggleGroup size="sm" aria-label="Show the runs as" value={[view]} onValueChange={(v) => isView(v[0]) && setView(v[0])}>
                <ToggleGroupItem value="table" aria-label="Table" title="A table" size="icon" className="size-[22px]">
                  <Icon name="list" size={13} />
                </ToggleGroupItem>
                <ToggleGroupItem value="blocks" aria-label="Blocks" title="A block a run, by repository" size="icon" className="size-[22px]">
                  <Icon name="kit:layout-grid" size={13} />
                </ToggleGroupItem>
              </ToggleGroup>
              {view === 'table' && <GridColumnsMenu table={table} id={RUN_GRID} />}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StateBank runs={all} now={now} filter={filter} onChange={setFilter} />
            <FilterChips filter={filter} onChange={setFilter} />
            <Button variant="ghost" size="sm" className="ml-auto" title="By repository, model, day and more" onClick={() => commands.openPanel('run-filters')}>
              Filters
            </Button>
          </div>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        {runs.loading ? (
          <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy="true">
            Reading forge's runs.
          </p>
        ) : runs.error && !all ? (
          <Problem text={`forge could not list the runs: ${runs.error}`} className="px-3 py-3" />
        ) : !all?.length ? (
          <AreaEmpty area="runs" />
        ) : view === 'blocks' ? (
          <RunBlocks runs={ordered} faded={faded} {...views} />
        ) : shown.length === 0 ? (
          <Empty>
            <EmptyIcon name="filter" />
            <EmptyTitle>No run matches</EmptyTitle>
            <EmptyDescription>
              {all.length === 1 ? 'The one run here does not have these words and filters.' : `None of the ${all.length} runs has these words and filters.`}
            </EmptyDescription>
            <Button variant="outline" size="sm" onClick={clear}>
              Clear them
            </Button>
          </Empty>
        ) : (
          <RunTable table={table} runs={shown} group={group} {...views} />
        )}
      </div>
      {row.menu}
      {active && !!all?.length && (
        <div className="flex flex-none items-center gap-2 border-t border-rule px-3 py-1.5 mono-meta text-muted-foreground">
          <span aria-live="polite">
            {shown.length} of {all.length} match
          </span>
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear
          </Button>
        </div>
      )}
    </div>
  )
}
