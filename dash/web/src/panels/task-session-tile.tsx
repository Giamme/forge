// A task's session as a tile (Z22): in a Terminals view that follows a run, each task at work joins as
// a tile that shows what the Session panel shows for it, with its steer line. A task no longer at work
// dims; the view's switch hides it.
import { Reading, Say } from '@/components/say'
import { useRun } from '@/lib/live'
import { findTask } from '@/lib/parts'
import { atWork } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import type { PanelProps } from '@/workbench/panels'
import { taskOf } from '@/workbench/tiles'
import { TaskSession } from './session'

export default function TaskSessionTile({ api }: PanelProps) {
  const shown = api ? taskOf(api.id) : null
  const live = useRun(shown?.run)
  const run = live.value
  if (!shown) return <Say>This tile names no task.</Say>
  if (!run) return <Reading what="the run" error={live.error} />
  const task = findTask(run, shown.task)
  if (!task) return <Say>{`${shown.task} is not a task of this run any more.`}</Say>
  const ended = !atWork(task)
  return (
    <div
      data-slot="task-tile"
      data-ended={ended || undefined}
      className={cn('h-full min-h-0 transition-opacity', ended && 'opacity-60 focus-within:opacity-100 hover:opacity-100')}
    >
      <TaskSession key={`${run.key}:${task.id}`} run={run} task={task} named />
    </div>
  )
}
