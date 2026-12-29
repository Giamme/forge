// The ways on for one task that stopped (lib/task-story.ts): another try, one with another model or a word to it, parts
// that a planner makes of it (task-split.tsx), or its work as it stands. Each asks first, with the exact forge command;
// while nothing works on the run, it also starts the run again. While a planner reads the task for you, the one way is to
// stop it.
import type { FormEvent } from 'react'
import { MessageLine } from '@/components/message-line'
import { Button } from '@/components/ui/button'
import { GrowingTextarea } from '@/components/ui/textarea'
import { actLabel, askOfAct, goingOn } from '@/lib/acts'
import { useAsk, type Ask } from '@/lib/ask'
import type { RunDetail, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import type { Act } from '@/lib/next'
import { retryAsk, STEER_MAX } from '@/lib/say'
import { atWorkOn, maySplit } from '@/lib/splits'
import { waysOn } from '@/lib/task-story'
import { OneModel } from './one-model'
import { SplitForm, SplitKey, SplitNote } from './task-split'

type Form = 'another' | 'split' | 'accept'

const STOP: Act = { do: 'stop-split' }

export function TaskWays({ run, task, onDone }: { run: RunDetail; task: Task; onDone?: () => void }) {
  const ask = useAsk()
  const key = `way:${run.key}:${task.id}`
  const [form, setForm] = useKept<Form | null>(key, null)
  const [spec, setSpec] = useKept(`${key}:dwarf`, '')
  const [words, setWords] = useKept(`say:${run.key}:${task.id}`, '') // the line under its session has the same
  const [reason, setReason] = useKept(`${key}:why`, '')
  const ways = waysOn(task)
  if (task.splitting) {
    const stop = atWorkOn(run) === task.id && askOfAct(STOP, run)
    if (!stop) return null // the run asked by itself, and ends with its planner
    return (
      <Button size="sm" variant="outline" className="self-start" onClick={() => ask(stop)}>
        {actLabel(STOP, run)}
      </Button>
    )
  }
  if (!ways.length || run.kind !== 'plan') return null
  const sent = () => {
    setForm(null)
    setSpec('')
    setWords('')
    setReason('')
    onDone?.()
  }
  const send = (made: Ask) => ask({ ...made, onDone: sent })
  const accept = (why: string) => {
    const { go, ...text } = goingOn(run, 'forge merges it with the findings its review has, and keeps your reason with it')
    send({ title: `Take ${task.id} as it is?`, ...text, action: 'Take it', closeOnDone: true, request: { kind: 'control.accept', run: run.key, task: task.id, reason: why, ...go } })
  }
  const asDone: Act = { do: 'as-done', tasks: [task.id] }
  const takeAsDone = askOfAct(asDone, run)
  const said = words.trim()
  const ready = spec !== '' || said !== ''
  const another = (event: FormEvent) => {
    event.preventDefault()
    if (ready) send(retryAsk(run, task, { dwarf: spec || undefined, text: said || undefined }))
  }
  const parts = maySplit(run, task)
  const toggle = (next: Form) => setForm(form === next ? null : next)
  return (
    <div data-slot="task-ways" className="flex flex-col gap-1.5">
      <div role="group" aria-label={`What to do with ${task.id}`} className="flex flex-wrap gap-1.5">
        {ways.includes('retry') && (
          <Button size="sm" variant="outline" onClick={() => send(retryAsk(run, task))}>
            Try again
          </Button>
        )}
        {ways.includes('dwarf') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'another'} onClick={() => toggle('another')}>
            Another way
          </Button>
        )}
        {parts && <SplitKey run={run} pressed={form === 'split'} onClick={() => toggle('split')} />}
        {ways.includes('accept') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'accept'} onClick={() => toggle('accept')}>
            Take it as it is
          </Button>
        )}
        {ways.includes('as-done') && takeAsDone && (
          <Button size="sm" variant="outline" onClick={() => send(takeAsDone)}>
            {actLabel(asDone, run)}
          </Button>
        )}
      </div>
      {form === 'another' && (
        <form className="flex flex-col gap-1.5" onSubmit={another} noValidate>
          <GrowingTextarea
            aria-label={`What ${task.id} should do differently`}
            placeholder="What to do differently"
            rows={2}
            maxLength={STEER_MAX}
            className="max-h-40 px-2 py-1"
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <OneModel what={task.id} value={spec} onChange={setSpec}>
              forge chooses the model
            </OneModel>
            <Button type="submit" size="sm" disabled={!ready}>
              Try it
            </Button>
          </div>
        </form>
      )}
      {form === 'split' && parts && <SplitForm run={run} task={task} onSent={sent} />}
      {form === 'accept' && <MessageLine size="sm" label="Why its findings may stay" hint="Why its findings may stay" action="Take it" value={reason} onChange={setReason} onSend={accept} max={2000} />}
      <SplitNote run={run} task={task} />
    </div>
  )
}
