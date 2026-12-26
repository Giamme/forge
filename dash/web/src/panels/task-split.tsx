// Splitting a task into parts, where a task that stopped is dealt with (task-asks.tsx, task-ways.tsx). SplitKey opens
// SplitForm, which asks a planner for them: the plan's own unless another is picked, and why, which forge keeps with the
// task. SplitNote is what came of that when it gave no parts: the planner keeps the task in one piece, or why there are
// none.
import type { FormEvent } from 'react'
import { Clamp } from '@/components/clamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { splitAsk } from '@/lib/acts'
import { useAsk } from '@/lib/ask'
import type { RunDetail, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { atWorkOn, splitOf, splitSaid, whyNoParts } from '@/lib/splits'
import { useNow } from '@/lib/time'
import { SignInKey, WhyNot } from './failure'
import { OneModel } from './one-model'

const TOO_BIG = 'It is too big for one try'

export function SplitKey({ run, pressed, onClick }: { run: RunDetail; pressed: boolean; onClick: () => void }) {
  const other = atWorkOn(run)
  return (
    <Button variant="outline" size="sm" aria-pressed={pressed} disabled={!!other} title={other ? `The planner is at work on ${other}: it splits one task at a time.` : undefined} onClick={onClick}>
      Split it into parts
    </Button>
  )
}

export function SplitForm({ run, task, onSent }: { run: RunDetail; task: Task; onSent: () => void }) {
  const ask = useAsk()
  const key = `split:${run.key}:${task.id}`
  const [planner, setPlanner] = useKept(key, '')
  const [why, setWhy] = useKept(`${key}:why`, TOO_BIG)
  const own = run.settings.planner
  const ready = why.trim() !== '' && !!(planner || own)
  const send = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    ask({
      ...splitAsk(run, task, { reason: why.trim(), planner: planner || undefined }),
      onDone: () => {
        setPlanner('')
        setWhy(TOO_BIG)
        onSent()
      },
    })
  }
  const field = `split-why-${run.key}-${task.id}`
  return (
    <form className="flex max-w-[84ch] flex-wrap items-center gap-1.5" onSubmit={send}>
      <OneModel what={`the planner that splits ${task.id}`} value={planner} onChange={setPlanner}>
        {own ? (
          <>
            Planner <Spec spec={own} />
          </>
        ) : (
          'Pick a planner'
        )}
      </OneModel>
      <label htmlFor={field} className="sr-only">
        Why
      </label>
      <Input id={field} className="min-w-[180px] flex-1" placeholder="Why" value={why} onChange={(event) => setWhy(event.target.value)} />
      <Button type="submit" disabled={!ready}>
        Split it
      </Button>
    </form>
  )
}

export function SplitNote({ run, task }: { run: RunDetail; task: Task }) {
  const now = useNow(30_000) / 1000
  const split = splitOf(run, task)
  if (!split) return null
  if (split.state === 'whole') {
    const said = splitSaid(split)
    return (
      <div data-slot="split-note" className="mt-1 flex min-w-0 flex-col gap-0.5">
        <p className="m-0 text-body text-ink">{said?.title}.</p>
        {said?.why && (
          <Clamp lines={4} className="max-w-[84ch] text-body">
            <Markdown text={said.why} className="gap-1.5 text-body text-ink-2" />
          </Clamp>
        )}
      </div>
    )
  }
  const failure = whyNoParts(split, now)
  return (
    <div data-slot="split-note" className="mt-1">
      <WhyNot failure={failure} name={`split-log:${run.key}:${task.id}`} log="What it said">
        {failure.said && (
          <Clamp lines={5} className="mt-1 w-full max-w-[84ch]">
            <div className="rounded-small bg-groove px-2.5 py-2">
              <Markdown text={failure.said} className="text-body text-ink" />
            </div>
          </Clamp>
        )}
        <SignInKey failure={failure} />
      </WhyNot>
    </div>
  )
}
