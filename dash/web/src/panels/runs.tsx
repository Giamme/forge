// The Runs panel (board 1, and the Run layout's left dock): the runs at work first, then the others by
// when they last changed. Active keeps to the runs at work, waiting, planned or changed in the last day;
// All lists every run. Picking a run shows it in the panels that follow the selection; Enter or a
// double click opens it in the Run layout.
import { useCallback, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useRuns } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { orderRuns, type Scope } from '@/lib/runview'
import { useNow } from '@/lib/time'
import { useCommands, useSelection } from '@/workbench/context'
import { RunListbox } from './run-parts'

function isScope(value: unknown): value is Scope {
  return value === 'active' || value === 'all'
}

export default function RunsPanel() {
  const runs = useRuns()
  const [picked, selection] = useSelection()
  const commands = useCommands()
  const [scope, setScope] = usePref<Scope>('runs.scope', 'active', isScope)
  const [text, setText] = useState('')
  const now = useNow(10_000)
  const all = runs.value?.runs
  const list = useMemo(() => orderRuns(all ?? [], scope, text, now), [all, scope, text, now])
  // The runs All would add: older ones, matching the words.
  const older = useMemo(() => (scope === 'active' ? orderRuns(all ?? [], 'all', text, now).length - list.length : 0), [all, scope, text, now, list])
  const pick = useCallback((key: string) => selection.pickRun(key), [selection])
  const open = useCallback((key: string) => commands.openRun(key), [commands])

  return (
    <div data-slot="runs-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-rule px-2.5 py-2">
        <Input
          size="sm"
          type="search"
          aria-label="Filter runs"
          placeholder="Filter"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="min-w-[120px] flex-1"
        />
        <ToggleGroup size="sm" aria-label="Which runs" value={[scope]} onValueChange={(v) => v[0] && setScope(v[0])}>
          <ToggleGroupItem value="active">Active</ToggleGroupItem>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
        </ToggleGroup>
        <Button variant="ghost" size="sm" onClick={() => commands.openPanel('every-run')}>
          Every run
        </Button>
        <Button variant="ghost" size="sm" onClick={() => commands.openPanel('run-cloud')}>
          Cloud
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {runs.loading ? (
          <p className="m-0 px-3 py-3 mono-meta text-muted-foreground" aria-busy="true">
            Reading forge's runs.
          </p>
        ) : !all?.length ? (
          <Empty>
            <EmptyTitle>No runs yet</EmptyTitle>
            <EmptyDescription>Start one with New run, or from your agent with forge run.</EmptyDescription>
          </Empty>
        ) : !list.length ? (
          <Empty>
            <EmptyTitle>No run here</EmptyTitle>
            <EmptyDescription>
              {text ? 'No run matches the filter.' : 'Nothing is at work, waiting or recent.'}
              {older > 0 && ` ${older} older ${older === 1 ? 'run is' : 'runs are'} under All.`}
            </EmptyDescription>
          </Empty>
        ) : (
          <RunListbox label="Runs" runs={list} picked={picked.run} now={now} onPick={pick} onOpen={open} />
        )}
      </div>
    </div>
  )
}
