// The Run map (board 5, centre): the selected run's plan. In 3D it is forge-ui's own stage (#319), its
// files unchanged, with the plan and the execution on wall-clock time; in 2D it is the plan wave by wave,
// each task a block with its lamp. A block picks its task, as a row of Tasks does, and a task picked
// anywhere shows on the map; Session opens what its dwarf says. Without WebGL, or when the stage cannot
// start, the panel draws the plan flat and says why.
import { useMemo, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Readout, ReadoutValue } from '@/components/forge/readout'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { repoName, repoOf, type RunDetail, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { runTitle } from '@/lib/runview'
import { taskLook } from '@/lib/status'
import { cn } from '@/lib/utils'
import { webglMissing, type StageMode } from '@/stage/load'
import { StageView } from '@/stage/StageView'
import { useSelection } from '@/workbench/context'
import { SessionKey } from './session-key'

type Drawing = '3d' | '2d'

function isDrawing(value: unknown): value is Drawing {
  return value === '3d' || value === '2d'
}

function isMode(value: unknown): value is StageMode {
  return value === 'plan' || value === 'exec'
}

function waves(run: RunDetail): { wave: string; tasks: Task[] }[] {
  const byId = new Map(run.tasks.map((task) => [task.id, task]))
  const placed = new Set<string>()
  const out = run.waves.map((ids, i) => {
    const tasks = ids.map((id) => byId.get(id)).filter((task): task is Task => !!task)
    for (const task of tasks) placed.add(task.id)
    return { wave: `Wave ${i + 1}`, tasks }
  })
  const rest = run.tasks.filter((task) => !placed.has(task.id))
  if (rest.length) out.push({ wave: out.length ? 'Not in a wave' : 'Tasks', tasks: rest })
  return out.filter((w) => w.tasks.length)
}

// sentence ends a reason with one full stop.
function sentence(reason: string) {
  const text = reason.trim().replace(/\.+$/, '')
  return text ? `${text}.` : 'The 3D map could not start.'
}

export default function RunMapPanel() {
  const [picked, selection] = useSelection()
  const live = useRun(picked.run)
  const run = live.value
  const [drawing, setDrawing] = usePref<Drawing>('runmap.drawing', '3d', isDrawing)
  const [mode, setMode] = usePref<StageMode>('runmap.mode', 'plan', isMode)
  // why the stage cannot draw here: no WebGL, or it failed to start
  const [broken, setBroken] = useState<string | null>(webglMissing)
  if (!run) {
    return (
      <p className="m-0 px-3 py-3 mono-meta text-muted-foreground" aria-busy={live.loading}>
        {live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}
      </p>
    )
  }
  const counts = { green: 0, amber: 0, other: 0 }
  for (const task of run.tasks) {
    const lamp = taskLook(task).lamp
    if (lamp === 'green' || lamp === 'hollow-green') counts.green++
    else if (lamp === 'amber') counts.amber++
    else counts.other++
  }
  const stage = drawing === '3d' && !broken
  return (
    <div data-slot="run-map" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3.5 pt-3 pb-2.5">
        <div className="min-w-[200px] flex-1">
          <h1 className="m-0 text-[18px] leading-6 font-semibold text-ink-strong">{runTitle(run)}</h1>
          <div className="mono-meta text-muted-foreground">
            {repoName(repoOf(run))} · {run.run_id ?? run.key}
          </div>
        </div>
        <Readout aria-label="Tasks by state">
          <ReadoutValue value={counts.green}>
            <Lamp state="green" label="done" />
          </ReadoutValue>
          <ReadoutValue value={counts.amber}>
            <Lamp state="amber" label="running" />
          </ReadoutValue>
          <ReadoutValue value={counts.other}>
            <Lamp state="off" label="other" />
          </ReadoutValue>
        </Readout>
        <div className="flex items-center gap-2">
          {stage && (
            <ToggleGroup size="sm" aria-label="View" value={[mode]} onValueChange={(v) => isMode(v[0]) && setMode(v[0])}>
              <ToggleGroupItem value="plan">Plan</ToggleGroupItem>
              <ToggleGroupItem value="exec">Execution</ToggleGroupItem>
            </ToggleGroup>
          )}
          <ToggleGroup
            size="sm"
            aria-label="Drawing"
            value={[stage ? '3d' : '2d']}
            onValueChange={(v) => isDrawing(v[0]) && setDrawing(v[0])}
          >
            <ToggleGroupItem value="3d" disabled={!!broken}>
              3D
            </ToggleGroupItem>
            <ToggleGroupItem value="2d">2D</ToggleGroupItem>
          </ToggleGroup>
          <SessionKey task={run.tasks.some((t) => t.id === picked.task) ? picked.task : null} />
        </div>
      </div>
      {broken && drawing === '3d' && (
        <p role="status" className="m-0 border-t border-rule px-3.5 py-2 text-[13px] text-muted-foreground">
          No 3D map here: {sentence(broken)} The plan is drawn flat.
        </p>
      )}
      <div className="relative min-h-0 flex-1 border-t border-rule bg-desk">
        {stage ? (
          <StageView
            run={run}
            mode={mode}
            task={picked.task}
            onPickTask={(task) => selection.pickTask(task)}
            onMode={setMode}
            onFail={setBroken}
          />
        ) : (
          <FlatPlan run={run} task={picked.task} onPickTask={(task) => selection.pickTask(task)} />
        )}
      </div>
    </div>
  )
}

// FlatPlan is the plan wave by wave, a column per wave and a block per task.
function FlatPlan({ run, task: pickedTask, onPickTask }: { run: RunDetail; task: string | null; onPickTask: (task: string) => void }) {
  const columns = useMemo(() => waves(run), [run])
  return (
    <div className="absolute inset-0 overflow-auto p-3">
      <div role="list" aria-label="The plan, wave by wave" className="flex min-w-fit items-start gap-3">
        {columns.map((column) => (
          <div key={column.wave} role="listitem" className="flex w-[180px] flex-none flex-col gap-1.5">
            <span className="label-small text-muted-foreground">{column.wave}</span>
            {column.tasks.map((task) => {
              const state = taskLook(task)
              const selected = task.id === pickedTask
              return (
                <button
                  key={task.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onPickTask(task.id)}
                  className={cn(
                    'flex flex-col gap-1 rounded-key border bg-module px-2.5 py-2 text-left',
                    selected ? 'border-route' : 'border-rule-2 hover:border-ink-2',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Lamp state={state.lamp} label={state.word} />
                    <span className="truncate font-mono text-[13px] text-ink-strong">{task.id}</span>
                  </span>
                  <span className="line-clamp-2 pl-[17px] text-[12px] leading-[1.35] text-muted-foreground">{task.title}</span>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
