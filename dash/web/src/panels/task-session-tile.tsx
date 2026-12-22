// A task's session as a tile (Z22): in a Terminals view that follows a run, each task at work joins as
// a tile that shows what the Session panel shows for it, with its steer line. A task no longer at work
// dims; the view's switch hides it.
import { useRun } from '@/lib/live'
import { atWork } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import type { PanelProps } from '@/workbench/panels'
import { taskOf } from '@/workbench/tiles'
import { TaskSession } from './session'

function Note({ children, busy }: { children: string; busy?: boolean }) {
  return (
    <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={busy || undefined}>
      {children}
    </p>
  )
}

export default function TaskSessionTile({ api }: PanelProps) {
  const shown = api ? taskOf(api.id) : null
  const live = useRun(shown?.run)
  const run = live.value
  if (!shown) return <Note>This tile names no task.</Note>
  if (!run) return <Note busy={live.loading}>{live.error ? `forge could not read the run ${shown.run}: ${live.error}.` : 'Reading the run.'}</Note>
  const task = run.tasks.find((t) => t.id === shown.task)
  if (!task) return <Note>{`${shown.task} is not a task of this run any more.`}</Note>
  const ended = !atWork(task)
  return (
    <div
      data-slot="task-tile"
      data-ended={ended || undefined}
      className={cn('h-full min-h-0 transition-opacity', ended && 'opacity-60 focus-within:opacity-100 hover:opacity-100')}
    >
      <TaskSession key={`${run.key}:${task.id}`} run={run} task={task} />
    </div>
  )
}
