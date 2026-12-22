// The Runs panel (board 1, and the Run layout's left dock): the runs at work first, then the others by
// when they last changed. Active keeps to the runs at work, waiting, planned or changed in the last day;
// All lists every run. Picking a run shows it in the panels that follow the selection; Enter or a
// double click opens it in the Run layout.
import { useCallback, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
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
  // A click shows the run: it picks it where a panel on screen follows the pick (Tasks on Run), and opens
  // it where none does (Home), so a click is never a pick that shows nothing.
  const click = useCallback((key: string) => (commands.showsRun() ? pick(key) : open(key)), [commands, pick, open])

  return (
    <div data-slot="runs-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-rule px-2.5 py-1.5">
        <Input
          size="sm"
          type="search"
          aria-label="Filter runs"
          placeholder="Filter"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="min-w-[60px] flex-1"
        />
        <ToggleGroup size="sm" aria-label="Which runs" value={[scope]} onValueChange={(v) => v[0] && setScope(v[0])}>
          <ToggleGroupItem value="active">Active</ToggleGroupItem>
          <ToggleGroupItem value="all">All</ToggleGroupItem>
        </ToggleGroup>
        <span className="-mx-1 flex items-center">
          <Tip label="Every run: all of forge's runs, by repository, with filters">
            <Button variant="ghost" size="icon-sm" aria-label="Every run" onClick={() => commands.openPanel('every-run')}>
              <Icon name="list" size={14} />
            </Button>
          </Tip>
          <Tip label="Cloud: every run as a block in 3D">
            <Button variant="ghost" size="icon-sm" aria-label="Cloud" onClick={() => commands.openPanel('run-cloud')}>
              <Icon name="blocks" size={14} />
            </Button>
          </Tip>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {runs.loading ? (
          <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy="true">
            Reading forge's runs.
          </p>
        ) : !all?.length ? (
          <Empty className="min-h-full">
            <EmptyIcon name="pulse" />
            <EmptyTitle>No runs yet</EmptyTitle>
            <EmptyDescription>Start one with New run, or from your agent with forge run.</EmptyDescription>
          </Empty>
        ) : !list.length ? (
          <Empty className="min-h-full">
            <EmptyIcon name="filter" />
            <EmptyTitle>No run here</EmptyTitle>
            <EmptyDescription>
              {text ? 'No run matches the filter.' : 'Nothing is at work, waiting or recent.'}
              {older > 0 && ` ${older} older ${older === 1 ? 'run is' : 'runs are'} under All.`}
            </EmptyDescription>
          </Empty>
        ) : (
          <RunListbox label="Runs" runs={list} picked={picked.run} now={now} onPick={pick} onOpen={open} onClick={click} />
        )}
      </div>
    </div>
  )
}
