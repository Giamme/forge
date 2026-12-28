// What comes next on a run, under its stages (lib/next.ts): what happened in one sentence, why, and the key that goes on
// from there. A task that asks something is answered right here. While the run simply works there is nothing to say.
import { useMemo, useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { lands, useLanding } from '@/lib/acts'
import { askKey, askOf } from '@/lib/asks'
import { useChain } from '@/lib/chain'
import { useRun } from '@/lib/live'
import { notesOf, pictured } from '@/lib/looks'
import { nextOf, type Next } from '@/lib/next'
import { findTask } from '@/lib/parts'
import { useRunLooks } from '@/lib/run-looks'
import { useSettled } from '@/lib/settled'
import { agoSaid, duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { ActKeys } from './run-acts'
import { TaskAsk } from './task-asks'

// expected: the run list says that there is something to say, so it has its place while the run is read.
export function RunNext({ runKey, expected = false }: { runKey: string; expected?: boolean }) {
  const run = useRun(runKey).value
  const landing = useLanding(run)
  const chain = useChain(run)
  // What stands out on its pages is said before its work goes into the user's branch. Which of it still does, only the
  // pictures of all its tasks tell together.
  const noted = !!run && lands(run) && !!landing && !landing.has && pictured(run).some(({ screens }) => screens.notes?.length)
  const looks = useRunLooks(noted ? run : undefined)
  const notes = useMemo(() => notesOf(looks.screens), [looks.screens])
  // Where the work of a run that is done goes, git says: the sentence waits for it.
  const settled = useSettled(run ? !lands(run) || (landing !== undefined && !looks.reading) : !expected)
  // What just started is there a moment later, and a command at work has its time.
  const coming = run?.launch && run.launch.ended === null && !run.at_work
  const now = useNow(run?.at_work || coming ? 1000 : 30_000) / 1000
  // The task answered here, until the run's data says that forge has the answer.
  const [sent, setSent] = useState<string | null>(null)
  if (!settled) return <NextToCome />
  if (!run) return null
  const next = nextOf(run, now, landing, chain, notes)
  if (!next) return null
  const asking = findTask(run, next.ask ?? null)
  if (asking) {
    const asked = `${run.key}:${askKey(run, asking)}`
    // What asks for a decision has the task's name in its title, and says there that it waits; so has a question that is
    // too long for one, or one of several.
    const named = asking.status === 'NEEDS_DECISION' || askOf(asking).title.startsWith(`${asking.id} `)
    const about = [!named && next.text, next.why].filter(Boolean).join(' ')
    if (sent === asked) return <Place><NextWords next={{ lamp: 'amber', text: `${asking.id} has your answer.`, also: [] }} now={now} /></Place>
    return (
      <Place>
        <TaskAsk
          key={asked}
          run={run}
          task={asking}
          onSent={() => setSent(asked)}
          small={about && <p className="m-0 mono-meta text-muted-foreground">{about}</p>}
        />
      </Place>
    )
  }
  // Until git says where the work goes, the key that takes it there waits, for it names the branch; and what git says goes
  // under the sentence, so that line has its place already.
  const known = lands(run) && landing === undefined ? { ...next, why: next.why ?? '\u00a0', ...(next.act?.do === 'take-in' && { act: undefined, also: [] }) } : next
  return (
    <Place needs={run.key}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <NextWords next={known} now={now} className="flex-[1_1_360px]" />
        <ActKeys run={run} next={known} landing={landing} chain={chain} />
      </div>
    </Place>
  )
}

// Place is where it stands. needs is the run that may have stopped: by it the key that goes to what waits finds what goes on
// with it (workbench/go-to-need.ts).
function Place({ needs, children }: { needs?: string; children: ReactNode }) {
  return (
    <section data-slot="run-next" data-needs={needs} aria-label="What comes next" className="pt-1">
      {children}
    </section>
  )
}

// NextToCome is the room of a sentence and the line under it, while they are on their way.
export function NextToCome() {
  return (
    <div data-slot="next-to-come" aria-hidden="true" className="invisible pt-1">
      <NextWords next={{ lamp: 'off', text: '\u00a0', why: '\u00a0', also: [] }} now={0} />
    </div>
  )
}

// Since is a time beside the sentence. A screen reader that says the sentence does not say each second of it.
function Since({ children }: { children: ReactNode }) {
  return (
    <span aria-live="off" className="ml-2 mono-meta text-muted-foreground">
      {children}
    </span>
  )
}

// NextWords is what comes next in words: the sentence, small under it where it comes from, why, and the last words of
// what broke.
export function NextWords({ next, now, small, className }: { next: Next; now: number; small?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 items-start gap-2.5', className)}>
      <Lamp state={next.lamp} decorative className="mt-[6px]" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="m-0 text-panel text-ink-strong">
          {next.text}
          {next.since ? <Since>{duration(now - next.since)}</Since> : null}
          {next.tried ? <Since>tried {agoSaid((now - next.tried) * 1000)}</Since> : null}
        </p>
        {small}
        {next.why && <p className="m-0 max-w-[84ch] text-body text-ink-2">{next.why}</p>}
        {next.words && <p className="m-0 max-w-[84ch] mono-code break-words whitespace-pre-wrap text-ink-2">{next.words}</p>}
      </div>
    </div>
  )
}
