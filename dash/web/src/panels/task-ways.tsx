// The ways on for one task that stopped (lib/task-story.ts): another try, another model, or its work as it stands. Each
// asks first, with the exact forge command; while nothing works on the run, it also starts the run again.
import { useId, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { goingOn, tryText } from '@/lib/acts'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import { specOf } from '@/lib/controls'
import type { RunDetail, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { waysOn } from '@/lib/task-story'

type Form = 'dwarf' | 'accept'

// TaskWays: models are the ones to offer while another one is typed.
export function TaskWays({ run, task, models, onDone }: { run: RunDetail; task: Task; models: readonly string[]; onDone?: () => void }) {
  const ask = useAsk()
  const key = `way:${run.key}:${task.id}`
  const [form, setForm] = useKept<Form | null>(key, null)
  const [spec, setSpec] = useKept(`${key}:dwarf`, '')
  const [reason, setReason] = useKept(`${key}:why`, '')
  const known = useId()
  const ways = waysOn(task)
  if (!ways.length || run.kind !== 'plan') return null
  const send = (request: CommandRequest, title: string, words: string, action: string) => {
    const { go, text, choice } = goingOn(run, words)
    ask({
      title,
      text,
      choice,
      action,
      closeOnDone: true,
      request: { ...request, ...go } as CommandRequest,
      onDone: () => {
        setForm(null)
        setSpec('')
        setReason('')
        onDone?.()
      },
    })
  }
  const base = { run: run.key, task: task.id }
  // Its last sentence is the run's: goingOn ends it.
  const again = tryText([task.id], run).replace(/\.$/, '')
  const model = specOf(spec)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (form === 'dwarf' && model.ok) send({ kind: 'control.retry', ...base, dwarf: model.value }, `Try ${task.id} again with ${model.value}?`, again, 'Try again')
    if (form === 'accept' && reason.trim())
      send({ kind: 'control.accept', ...base, reason: reason.trim() }, `Take ${task.id} as it is?`, 'forge merges it with the findings its review has, and keeps your reason with it', 'Take it')
  }
  const toggle = (next: Form) => setForm(form === next ? null : next)
  return (
    <div data-slot="task-ways" className="flex flex-col gap-1.5">
      <div role="group" aria-label={`What to do with ${task.id}`} className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={() => send({ kind: 'control.retry', ...base }, `Try ${task.id} again?`, again, 'Try again')}>
          Try again
        </Button>
        {ways.includes('dwarf') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'dwarf'} onClick={() => toggle('dwarf')}>
            Another model
          </Button>
        )}
        {ways.includes('accept') && (
          <Button size="sm" variant="outline" aria-pressed={form === 'accept'} onClick={() => toggle('accept')}>
            Take it as it is
          </Button>
        )}
      </div>
      {form && (
        <form className="flex gap-1.5" onSubmit={submit} noValidate>
          {form === 'dwarf' ? (
            <>
              <Input
                size="sm"
                aria-label={`The model for ${task.id}`}
                className="min-w-0 flex-1 font-mono"
                placeholder="e.g. opus:high"
                list={known}
                value={spec}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setSpec(event.target.value)}
              />
              <datalist id={known}>
                {models.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <Button type="submit" size="sm" disabled={!model.ok}>
                Try it
              </Button>
            </>
          ) : (
            <>
              <Input
                size="sm"
                aria-label="Why its findings may stay"
                className="min-w-0 flex-1"
                placeholder="Why its findings may stay"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <Button type="submit" size="sm" disabled={!reason.trim()}>
                Take it
              </Button>
            </>
          )}
        </form>
      )}
    </div>
  )
}
