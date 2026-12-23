// What comes next on a run, under its stages (lib/next.ts): what happened in one sentence, why, and the key that goes on
// from there. A task that asks something is answered right here. While the run simply works there is nothing to say.
import { useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { useLanding } from '@/lib/acts'
import type { Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { nextOf, type Next } from '@/lib/next'
import { ago, duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { ActKeys } from './run-acts'
import { TaskAsk } from './task-asks'

const askKey = (task: Task) => `${task.id}:${task.status}:${task.attempts_total}`

export function RunNext({ runKey }: { runKey: string }) {
  const run = useRun(runKey).value
  const landing = useLanding(run)
  // What just started is there a moment later, and a command at work has its time.
  const coming = run?.launch && run.launch.ended === null && !run.at_work
  const now = useNow(run?.at_work || coming ? 1000 : 30_000) / 1000
  // The task answered here, until the run's data says that forge has the answer.
  const [sent, setSent] = useState<string | null>(null)
  if (!run) return null
  const next = nextOf(run, now, landing)
  if (!next) return null
  const asking = next.ask ? run.tasks.find((task) => task.id === next.ask) : undefined
  if (asking) {
    if (sent === `${run.key}:${askKey(asking)}`) return <Place><NextWords next={{ lamp: 'amber', text: `${asking.id} has your answer.`, also: [] }} now={now} /></Place>
    return (
      <Place>
        <TaskAsk
          key={askKey(asking)}
          run={run}
          task={asking}
          onSent={() => setSent(`${run.key}:${askKey(asking)}`)}
          small={<p className="m-0 text-[12px] text-muted-foreground">{[next.text, next.why].filter(Boolean).join(' ')}</p>}
        />
      </Place>
    )
  }
  // Which branch it goes into is on the key: it waits for git's answer.
  const known = next.act?.do === 'take-in' && landing === undefined ? { ...next, act: undefined, also: [] } : next
  return (
    <Place>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <NextWords next={next} now={now} className="flex-[1_1_360px]" />
        <ActKeys run={run} next={known} landing={landing} />
      </div>
    </Place>
  )
}

function Place({ children }: { children: ReactNode }) {
  return (
    <section data-slot="run-next" aria-label="What comes next" className="pt-1">
      {children}
    </section>
  )
}

// NextWords is what comes next in words: the sentence, small under it where it comes from, why, and the last words of
// what broke.
export function NextWords({ next, now, small, className }: { next: Next; now: number; small?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 items-start gap-2.5', className)}>
      <Lamp state={next.lamp} decorative className="mt-[6px]" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="m-0 text-[15px] leading-5 font-semibold text-pretty text-ink-strong">
          {next.text}
          {next.since ? <span className="ml-2 font-mono text-[12px] font-normal text-muted-foreground">{duration(now - next.since)}</span> : null}
          {next.tried ? <span className="ml-2 text-[12px] font-normal text-muted-foreground">tried {now - next.tried < 5 ? 'just now' : ago((now - next.tried) * 1000)}</span> : null}
        </p>
        {small}
        {next.why && <p className="m-0 max-w-[84ch] text-[13px] leading-[18px] text-pretty text-ink-2">{next.why}</p>}
        {next.words && <p className="m-0 max-w-[84ch] font-mono text-[12px] leading-[17px] break-words whitespace-pre-wrap text-ink-2">{next.words}</p>}
      </div>
    </div>
  )
}
