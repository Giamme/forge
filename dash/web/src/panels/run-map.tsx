// The Run map (board 5, centre): the selected run's plan, wave by wave, each task a block with its lamp.
// A block picks its task, as a row of Tasks does. This is the flat view; forge-ui's 3D stage is to come
// into this panel (#319), and this view stays as its 2D fallback.
import { useMemo } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Readout, ReadoutValue } from '@/components/forge/readout'
import { repoName, repoOf, type RunDetail, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { runTitle } from '@/lib/runview'
import { taskLook } from '@/lib/status'
import { cn } from '@/lib/utils'
import { useSelection } from '@/workbench/context'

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

export default function RunMapPanel() {
  const [picked, selection] = useSelection()
  const live = useRun(picked.run)
  const run = live.value
  const columns = useMemo(() => (run ? waves(run) : []), [run])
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
      </div>
      <div className="min-h-0 flex-1 overflow-auto border-t border-rule bg-desk p-3">
        <div role="list" aria-label="The plan, wave by wave" className="flex min-w-fit items-start gap-3">
          {columns.map((column) => (
            <div key={column.wave} role="listitem" className="flex w-[180px] flex-none flex-col gap-1.5">
              <span className="label-small text-muted-foreground">{column.wave}</span>
              {column.tasks.map((task) => {
                const state = taskLook(task)
                const selected = task.id === picked.task
                return (
                  <button
                    key={task.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => selection.pickTask(task.id)}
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
    </div>
  )
}
