// The ways on for one task that stopped (lib/task-story.ts): another try, one with another model or a word to it, or its
// work as it stands. Each asks first, with the exact forge command; while nothing works on the run, it also starts the
// run again.
import { useId, type FormEvent } from 'react'
import { MessageLine } from '@/components/message-line'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { goingOn } from '@/lib/acts'
import { useAsk, type Ask } from '@/lib/ask'
import { specOf } from '@/lib/controls'
import type { RunDetail, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { retryAsk, STEER_MAX } from '@/lib/say'
import { waysOn } from '@/lib/task-story'

type Form = 'another' | 'accept'

// TaskWays: models are the ones to offer while another one is typed.
export function TaskWays({ run, task, models, onDone }: { run: RunDetail; task: Task; models: readonly string[]; onDone?: () => void }) {
  const ask = useAsk()
  const key = `way:${run.key}:${task.id}`
  const [form, setForm] = useKept<Form | null>(key, null)
  const [spec, setSpec] = useKept(`${key}:dwarf`, '')
  const [words, setWords] = useKept(`say:${run.key}:${task.id}`, '') // the line under its session has the same
  const [reason, setReason] = useKept(`${key}:why`, '')
  const known = useId()
  const ways = waysOn(task)
  if (!ways.length || run.kind !== 'plan') return null
  const send = (made: Ask) =>
    ask({
      ...made,
      onDone: () => {
        setForm(null)
        setSpec('')
        setWords('')
        setReason('')
        onDone?.()
      },
    })
  const accept = (why: string) => {
    const { go, ...text } = goingOn(run, 'forge merges it with the findings its review has, and keeps your reason with it')
    send({ title: `Take ${task.id} as it is?`, ...text, action: 'Take it', closeOnDone: true, request: { kind: 'control.accept', run: run.key, task: task.id, reason: why, ...go } })
  }
  const model = specOf(spec)
  const named = spec.trim() !== ''
  const said = words.trim()
  const ready = named ? model.ok : said !== ''
  const another = (event: FormEvent) => {
    event.preventDefault()
    if (ready) send(retryAsk(run, task, { dwarf: named && model.ok ? model.value : undefined, text: said || undefined }))
  }
  const toggle = (next: Form) => setForm(form === next ? null : next)
  return (
    <div data-slot="task-ways" className="flex flex-col gap-1.5">
      <div role="group" aria-label={`What to do with ${task.id}`} className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={() => send(retryAsk(run, task))}>
          Try again
        </Button>
        {ways.includes('dwarf') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'another'} onClick={() => toggle('another')}>
            Another way
          </Button>
        )}
        {ways.includes('accept') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'accept'} onClick={() => toggle('accept')}>
            Take it as it is
          </Button>
        )}
      </div>
      {form === 'another' && (
        <form className="flex flex-col gap-1.5" onSubmit={another} noValidate>
          <Textarea
            aria-label={`What ${task.id} should do differently`}
            placeholder="What to do differently"
            rows={2}
            maxLength={STEER_MAX}
            className="field-sizing-content max-h-40 min-h-12 resize-none px-2 py-1"
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <div className="flex gap-1.5">
            <Input
              size="sm"
              aria-label={`The model for ${task.id}`}
              className="min-w-0 flex-1 font-mono placeholder:font-sans"
              placeholder="Model, else forge chooses"
              list={known}
              value={spec}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={(named && !model.ok) || undefined}
              title={named && !model.ok ? model.error : undefined}
              onChange={(event) => setSpec(event.target.value)}
            />
            <datalist id={known}>
              {models.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <Button type="submit" size="sm" disabled={!ready}>
              Try it
            </Button>
          </div>
        </form>
      )}
      {form === 'accept' && <MessageLine size="sm" label="Why its findings may stay" hint="Why its findings may stay" action="Take it" value={reason} onChange={setReason} onSend={accept} max={2000} />}
    </div>
  )
}
