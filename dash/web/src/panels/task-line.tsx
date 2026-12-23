// TaskLine is a task in a list beside its run or the task it is a part of: its lamp, its name, and what it does now or
// how it stands. A press shows it.
import { Lamp } from '@/components/forge/lamp'
import type { Task } from '@/lib/forge'
import { ownName } from '@/lib/parts'
import { taskLook } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { duration } from '@/lib/time'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'

export function TaskLine({ task, all, now, onOpen }: { task: Task; all: readonly Task[]; now: number; onOpen: () => void }) {
  const look = taskLook(task)
  const words = nowText(task, now, all)
  const since = task.now?.call?.started ?? task.now?.phase_started ?? task.splitting?.at
  return (
    <button
      type="button"
      onClick={onOpen}
      title={task.title}
      className="flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left hover:bg-key-hover"
    >
      <Lamp state={look.lamp} label={look.word} />
      <span className="min-w-0 truncate mono-code text-ink-strong">{ownName(task.id)}</span>
      <span className={cn('min-w-0 flex-1 truncate text-right mono-meta', words.tone === 'stop' || words.quiet ? 'text-warn-ink' : 'text-muted-foreground')}>
        {(words.quiet && upper(words.quiet)) ?? ([words.text, words.tasks?.map((t) => ownName(t.id)).join(', ')].filter(Boolean).join(' '))}
      </span>
      {words.tone === 'live' && since && !words.quiet ? <span className="flex-none mono-meta text-muted-foreground">{duration(now - since)}</span> : null}
    </button>
  )
}
