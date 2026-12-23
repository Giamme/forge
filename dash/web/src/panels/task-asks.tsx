// What a task asks of you, and the form that answers it (lib/asks.ts): its question, the decision it stopped for, or
// the step outside forge that it is. Needs you lists them for every run, the run page has the first under its stages.
// Each answer asks first, with the exact forge command. While nothing works on the run, it also starts the run again.
import { type FormEvent, type ReactNode } from 'react'
import { Clamp } from '@/components/clamp'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk, type Ask } from '@/lib/ask'
import { askOf, decisionOf, type Way } from '@/lib/asks'
import type { CommandRequest, GoOn } from '@/lib/commands'
import type { RunDetail, Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { driverOf } from '@/lib/next'
import { ago } from '@/lib/time'
import { listed } from '@/lib/words'

interface AskProps {
  run: RunDetail
  task: Task
  onSent: () => void // forge took the answer
}

// TaskAsk is the whole of it: what is asked, small under it where it comes from, what was said around it, and the form.
export function TaskAsk({ small, ...props }: AskProps & { small: ReactNode }) {
  const { title, body } = askOf(props.task)
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <Lamp state="hollow-red" decorative className="mt-[6px]" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="m-0 text-[15px] leading-5 font-semibold text-pretty text-ink-strong">{title}</p>
          {small}
        </div>
        {body && (
          <Clamp className="max-w-[84ch] text-[13px]">
            <Markdown text={body} className="gap-1.5 leading-[1.55] text-ink-2" />
          </Clamp>
        )}
        {props.task.status === 'NEEDS_INPUT' && <AnswerForm {...props} />}
        {props.task.status === 'NEEDS_DECISION' && <DecisionForm {...props} />}
        {props.task.status === 'EXTERNAL' && <StepForm {...props} />}
      </div>
    </div>
  )
}

// goingOn is what an answer says of the run, and adds to the request, by who works on it: a run at work takes the answer
// itself; one that stopped is started again; one that another session drives goes on there, unless you say otherwise.
function goingOn(run: RunDetail, then: string): { text: string; go: GoOn; choice?: Ask['choice'] } {
  if (run.at_work) return { text: `${then} as soon as the run has room for it.`, go: {} }
  const driver = driverOf(run)
  if (!driver) return { text: `${then}, and the run goes on.`, go: { go_on: true } }
  return {
    text: `${then}.`,
    go: {},
    choice: {
      label: 'Go on with the run from here',
      hint: `${driver.harness} drives this run and was last seen ${ago(Date.now() - driver.last_seen * 1000)}. Without this, it is the one to go on.`,
      apply: (request, on) => (on ? ({ ...request, go_on: true, take_over: true } as CommandRequest) : request),
    },
  }
}

function AnswerForm({ run, task, onSent }: AskProps) {
  const ask = useAsk()
  const [answer, setAnswer] = useKept(`answer:${run.key}:${task.id}`, '')
  const send = (event: FormEvent) => {
    event.preventDefault()
    const text = answer.trim()
    if (!text) return
    const { go, ...words } = goingOn(run, `${task.id} starts again with your answer`)
    ask({
      title: `Send this answer to ${task.id}?`,
      ...words,
      action: 'Send',
      closeOnDone: true,
      request: { kind: 'control.answer', run: run.key, task: task.id, text, ...go },
      onDone: () => {
        setAnswer('')
        onSent()
      },
    })
  }
  const field = `answer-${run.key}-${task.id}`
  return (
    <form className="flex max-w-[84ch] gap-1.5" onSubmit={send}>
      <label htmlFor={field} className="sr-only">
        Your answer to {task.id}
      </label>
      <Input id={field} className="flex-1" placeholder="Your answer" value={answer} onChange={(event) => setAnswer(event.target.value)} />
      <Button type="submit" disabled={!answer.trim()}>
        Send
      </Button>
    </form>
  )
}

const WAYS: Record<Way, string> = { files: 'Give it the files', retry: 'More tries', threshold: 'Lower the bar', dwarf: 'Another model', accept: 'Take it as it is' }
// forge records why with the task. For a way on that says it by itself the words are there already, to be changed.
const WHY: Partial<Record<Way, string>> = { files: 'Its review needs them', retry: 'Worth more tries', threshold: 'Smaller findings may stay', dwarf: 'Another model may get it' }

function DecisionForm({ run, task, onSent }: AskProps) {
  const ask = useAsk()
  const key = `decide:${run.key}:${task.id}`
  const [way, setWay] = useKept<Way | null>(key, null)
  const [more, setMore] = useKept(`${key}:more`, '2')
  const [level, setLevel] = useKept(`${key}:level`, 'P1')
  const [spec, setSpec] = useKept(`${key}:dwarf`, '')
  const [reason, setReason] = useKept<string | null>(`${key}:why`, null)
  const { ways, files } = decisionOf(task)
  const why = reason ?? (way && WHY[way]) ?? ''
  const ready = !!way && why.trim() !== '' && (way !== 'dwarf' || spec.trim() !== '')

  const decide = (event: FormEvent) => {
    event.preventDefault()
    if (!way || !ready) return
    const base = { run: run.key, task: task.id, reason: why.trim() }
    const again = `${task.id} gets another try`
    const [request, title, then]: [CommandRequest, string, string] = {
      files: (): [CommandRequest, string, string] => [
        { kind: 'control.decide', ...base, files },
        `Let ${task.id} change ${files.length > 3 ? `these ${files.length} files` : listed(files)}?`,
        `The plan gives it ${files.length === 1 ? 'the file' : 'the files'}. ${again}`,
      ],
      retry: (): [CommandRequest, string, string] => [
        { kind: 'control.decide', ...base, choice: `retry=${more}` },
        `Give ${task.id} ${more} more ${more === '1' ? 'try' : 'tries'}?`,
        again,
      ],
      threshold: (): [CommandRequest, string, string] => [
        { kind: 'control.decide', ...base, choice: `threshold=${level}` },
        `Let only ${level === 'P0' ? 'P0' : `${level} and worse`} findings stop ${task.id}?`,
        `Smaller findings stay as notes. ${again}`,
      ],
      dwarf: (): [CommandRequest, string, string] => [{ kind: 'control.decide', ...base, dwarf: spec.trim() }, `Try ${task.id} again with ${spec.trim()}?`, again],
      accept: (): [CommandRequest, string, string] => [
        { kind: 'control.accept', ...base },
        `Take ${task.id} as it is?`,
        'forge merges it with the findings its review has, and keeps your reason with it',
      ],
    }[way]()
    const { go, ...words } = goingOn(run, then)
    ask({
      title,
      ...words,
      action: 'Decide',
      closeOnDone: true,
      request: { ...request, ...go } as CommandRequest,
      onDone: () => {
        setWay(null)
        setMore('2')
        setLevel('P1')
        setSpec('')
        setReason(null)
        onSent()
      },
    })
  }

  const id = `${run.key}-${task.id}`
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Decide ${task.id}`}>
        {ways.map((one) => (
          <Button key={one} variant="outline" size="sm" aria-pressed={way === one} onClick={() => setWay(way === one ? null : one)}>
            {WAYS[one]}
          </Button>
        ))}
      </div>
      {way && (
        <form className="flex max-w-[84ch] flex-wrap items-center gap-1.5" onSubmit={decide}>
          {way === 'retry' && (
            <NativeSelect aria-label="How many more tries" value={more} onChange={(event) => setMore(event.target.value)}>
              {['1', '2', '3', '5'].map((n) => (
                <NativeSelectOption key={n} value={n}>
                  {n} more
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
          {way === 'threshold' && (
            <NativeSelect aria-label="What still stops it" value={level} onChange={(event) => setLevel(event.target.value)}>
              {['P0', 'P1', 'P2', 'P3'].map((p) => (
                <NativeSelectOption key={p} value={p}>
                  {p === 'P0' ? 'Only P0' : `${p} and worse`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
          {way === 'dwarf' && (
            <Input
              aria-label={`The model for ${task.id}`}
              className="w-44 font-mono"
              placeholder="e.g. opus:high"
              value={spec}
              onChange={(event) => setSpec(event.target.value)}
            />
          )}
          <label htmlFor={`reason-${id}`} className="sr-only">
            Why
          </label>
          <Input
            id={`reason-${id}`}
            className="min-w-[180px] flex-1"
            placeholder={way === 'accept' ? 'Why its findings may stay' : 'Why'}
            value={why}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button type="submit" disabled={!ready}>
            Decide
          </Button>
        </form>
      )}
    </>
  )
}

function StepForm({ run, task, onSent }: AskProps) {
  const ask = useAsk()
  const [evidence, setEvidence] = useKept(`evidence:${run.key}:${task.id}`, '')
  const done = (event: FormEvent) => {
    event.preventDefault()
    const text = evidence.trim()
    if (!text) return
    const { go, ...words } = goingOn(run, 'forge keeps what you wrote with the run. What waits for this step starts')
    ask({
      title: `Mark ${task.id} done?`,
      ...words,
      action: 'Mark done',
      closeOnDone: true,
      request: { kind: 'control.done', run: run.key, task: task.id, evidence: text, ...go },
      onDone: () => {
        setEvidence('')
        onSent()
      },
    })
  }
  const field = `evidence-${run.key}-${task.id}`
  return (
    <form className="flex max-w-[84ch] gap-1.5" onSubmit={done}>
      <label htmlFor={field} className="sr-only">
        Evidence that {task.id} is done
      </label>
      <Input id={field} className="flex-1" placeholder="A link, a path or what was decided" value={evidence} onChange={(event) => setEvidence(event.target.value)} />
      <Button type="submit" disabled={!evidence.trim()}>
        Mark done
      </Button>
    </form>
  )
}
