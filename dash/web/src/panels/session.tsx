// The Session panel (board 5, bottom; F3): what the picked task's dwarf or reviewer says and does, read
// from its agent's log, and under it the line that talks to the task. With no task picked it reads the task at
// work, else the last thing that was: a task's agent, or the final review. With several at work each is one press
// away. While the step runs and the panel can be seen, its log is read again a few seconds after each answer
// and the view follows its end until the user scrolls up. The line does what fits the task (lib/say.ts): tells its
// dwarf something while it works or for its next try, answers its question, or tries it again with a word to it.
// Each asks first, with the forge command.
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { LogRow } from '@/components/forge/log-row'
import { ModelPlate } from '@/components/forge/plate'
import { Clock } from '@/components/forge/readout'
import { MessageLine } from '@/components/message-line'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import { useFollowEnd } from '@/lib/follow-end'
import { cutOff, Transcript, type Execution, type RunDetail, type Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useFollow, useRun } from '@/lib/live'
import { messageBox } from '@/lib/message-boxes'
import { useOnScreen } from '@/lib/onscreen'
import { answerAsk, retryAsk, sayAsk, sayLine, STEER_MAX, STEER_QUEUE } from '@/lib/say'
import { isDone } from '@/lib/status'
import { storyOf } from '@/lib/task-story'
import { duration, useNow } from '@/lib/time'
import { atWork, currentStep, reviewsToRead, sessionSteps, stepEnd, stepOption, stepWords, taskToRead, transcriptLines } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { PickTask } from '@/workbench/PickInPlace'

const POLL = 2500 // ms from one answer to the next read of a log being written
const enc = encodeURIComponent

// What the panel says where no agent has said anything.
const QUIET = 'm-auto max-w-[56ch] text-center text-body text-balance text-muted-foreground'

function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={busy || undefined}>
      {children}
    </p>
  )
}

export default function SessionPanel() {
  const [picked, selection] = usePickToDraw()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Note busy={live.loading}>{live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}</Note>
  const reviews = picked.task ? [] : reviewsToRead(run)
  if (reviews.length) return <Session key={`${run.key}:review`} run={run} task={null} name="Final review" steps={reviews} />
  const task = picked.task ? run.tasks.find((t) => t.id === picked.task) : taskToRead(run)
  if (!task) {
    if (!picked.task) return <PickTask run={run} what="Session" />
    return <Note>{picked.task} is not a task of this run: a subtask's sessions are in its own plan.</Note>
  }
  const busy = run.tasks.filter(atWork)
  return (
    <TaskSession
      key={`${run.key}:${task.id}`}
      run={run}
      task={task}
      others={busy.some((t) => t.id !== task.id) && <AtWork tasks={busy} shown={task.id} onPick={(id) => selection.pickTask(id, run.key)} />}
    />
  )
}

const MOST_AT_WORK = 5

// AtWork is the tasks at work now, one press from one session to another.
function AtWork({ tasks, shown, onPick }: { tasks: Task[]; shown: string; onPick: (task: string) => void }) {
  const listed = tasks.slice(0, MOST_AT_WORK)
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <ToggleGroup size="sm" aria-label="Tasks at work" value={[shown]} onValueChange={(v) => v[0] && onPick(v[0])}>
        {listed.map((task) => (
          <ToggleGroupItem key={task.id} value={task.id} title={task.title} className="font-mono">
            <Lamp state="amber" decorative />
            {task.id}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {tasks.length > listed.length && <span className="mono-meta text-muted-foreground">and {tasks.length - listed.length} more</span>}
    </span>
  )
}

export function TaskSession({ run, task, others }: { run: RunDetail; task: Task; others?: ReactNode }) {
  const steps = useMemo(() => sessionSteps(task), [task])
  return <Session run={run} task={task} name={task.id} steps={steps} others={others} />
}

function Session({ run, task, name, steps, others }: { run: RunDetail; task: Task | null; name: string; steps: Execution[]; others?: ReactNode }) {
  // The step the user picked; until then the one at work now, which moves on with the task.
  const [chosen, setChosen] = useState<string | null>(null)
  const step = steps.find((s) => s.id === chosen) ?? currentStep(task, steps)
  return (
    <div data-slot="session" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1">
        {others}
        {step && <Lamp {...stepLamp(step)} />}
        {/* The key of a task at work says its name already. */}
        <h2 className={others && task && atWork(task) ? 'sr-only' : `m-0 text-row text-ink-strong ${task ? 'font-mono' : ''}`}>{name}</h2>
        {step && steps.length > 1 && (
          <NativeSelect aria-label="Step" size="sm" value={step.id} onChange={(event) => setChosen(event.target.value)}>
            {steps.map((s) => (
              <NativeSelectOption key={s.id} value={s.id}>
                {stepOption(s)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        {step && steps.length === 1 && task && <span className="mono-meta text-muted-foreground">{stepOption(step)}</span>}
        {step?.model?.alias && <ModelPlate model={step.model.alias} effort={step.model.effort ?? undefined} />}
        {step && <StepTime step={step} />}
      </div>
      {step ? (
        <SessionLog key={step.id} run={run} name={name} step={step} />
      ) : (
        <div className="flex min-h-0 flex-1 overflow-auto px-3.5 py-2.5">
          <p className={QUIET}>{task && <NoSession run={run} task={task} />}</p>
        </div>
      )}
      {task && <SayLine run={run} task={task} />}
    </div>
  )
}

function NoSession({ run, task }: { run: RunDetail; task: Task }) {
  if (isDone(task.status)) return `${task.id} kept no session of its dwarf.`
  const story = storyOf(task, Date.now() / 1000, run.tasks).text
  return `No dwarf has started on ${task.id} yet.${story.startsWith('It ') ? ` ${story}` : ''}`
}

function stepLamp(step: Execution): { state: LampState; label: string } {
  const label = stepEnd(step) || 'done'
  if (step.state === 'running') return { state: 'amber', label }
  if (cutOff(step)) return { state: 'hollow-amber', label }
  return { state: step.timed_out || step.exit_code || (step.verdict && step.verdict !== 'PASS') ? 'red' : 'green', label }
}

function StepTime({ step }: { step: Execution }) {
  const running = step.state === 'running'
  const now = useNow(running ? 1000 : 3_600_000) / 1000
  const time = step.duration_s ?? (running && step.started ? now - step.started : null)
  if (time === null) return null
  return running ? <Clock className="ml-auto">{duration(time)}</Clock> : <span className="ml-auto mono-meta text-muted-foreground">{duration(time)}</span>
}

// Sent is a message forge gave to a dwarf at work, until its log has it: the dwarf reads it at its next step, which can be
// minutes away.
interface Sent {
  step: string
  text: string
}
const NONE: Sent[] = []
const useSent = (run: string, name: string) => useKept(`sent:${run}:${name}`, NONE)

function SessionLog({ run, name, step }: { run: RunDetail; name: string; step: Execution }) {
  const box = useRef<HTMLDivElement>(null)
  const seen = useOnScreen(box)
  const running = step.state === 'running'
  const path = `/api/runs/${enc(run.key)}/executions/${enc(step.id)}/transcript`
  const live = useFollow(path, Transcript, running && seen ? POLL : null, step.state)
  const transcript = live.value
  const [sent] = useSent(run.key, name)
  const unread = running ? sent.filter((one) => one.step === step.id && !transcript?.events.some((event) => event.kind === 'steer' && event.text?.trim() === one.text)) : NONE
  const { lines, earlier } = useMemo(() => (transcript ? transcriptLines(transcript) : { lines: [], earlier: 0 }), [transcript])
  const { follow, setFollow, log } = useFollowEnd(box, `session:${run.key}:${step.id}`, unread.length ? `${lines.length} ${unread.length}` : lines)
  const empty = !transcript
    ? live.error
      ? `forge could not read this log: ${live.error}.`
      : 'Reading the log.'
    : transcript.events.length
      ? null
      : running
        ? 'Nothing logged yet: the agent has just started.'
        : transcript.source === 'none'
          ? 'No log was kept for this step.'
          : 'Its log holds no conversation.'
  const warning = transcript?.events.length ? transcript.warnings[0] : undefined
  // The glass is for what an agent says: a log that never came, or was not kept, leaves the panel as it is.
  const silent = !!empty && !running && (!!transcript || !!live.error)
  return (
    // In a tile too low for it the log ends where the field below it begins.
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {transcript && live.error && <p className="m-0 px-3 pb-1 mono-meta text-warn-ink">The last read failed ({live.error}): this is what forge read before.</p>}
      {warning && <p className="m-0 px-3 pb-1 mono-meta text-warn-ink">{warning}</p>}
      <div
        ref={box}
        role="log"
        aria-label={step.attempt === null && !step.purpose ? name : `${name}: ${stepWords(step)}`}
        aria-busy={!transcript || undefined}
        tabIndex={0}
        data-glass={silent ? undefined : ''}
        data-scroll-key={step.id}
        {...log}
        className={cn(
          'min-h-0 flex-1 overflow-auto px-3.5 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
          silent ? 'flex' : 'font-mono text-[12px] leading-[1.5]',
        )}
      >
        {earlier > 0 && <LogRow line={{ label: '…', labelTone: 'dim', text: `${earlier} earlier events are left out here`, tone: 'dim' }} />}
        {lines.map((line) => (
          <LogRow key={line.key} line={line} />
        ))}
        {empty && (
          <p className={silent ? QUIET : 'm-0 text-glass-dim'} aria-busy={(!transcript && !live.error) || undefined}>
            {empty}
          </p>
        )}
        {unread.map((one, i) => (
          <LogRow key={`sent:${i}`} line={{ label: 'you', labelTone: 'dim', text: `${one.text}\n(it reads this at its next step)`, tone: 'dim' }} />
        ))}
        {running && transcript && <span aria-hidden="true" className="mt-0.5 inline-block h-[14px] w-[7px] bg-glass-ink align-middle" />}
      </div>
      {running && !follow && (
        <Button variant="outline" size="sm" className="absolute right-4 bottom-2" onClick={() => setFollow(true)}>
          Follow
        </Button>
      )}
    </div>
  )
}

// SayLine is the line under a session.
function SayLine({ run, task }: { run: RunDetail; task: Task }) {
  const ask = useAsk()
  const commands = useCommands()
  const about = useId()
  const line = sayLine(run, task)
  // What is written here, and in the form that asks the same elsewhere (Needs you, the Task panel), is one text.
  const [text, setText] = useKept(`${line?.kind === 'answer' ? 'answer' : 'say'}:${run.key}:${task.id}`, '')
  const [, setSent] = useSent(run.key, task.id)
  if (!line) return null
  if (line.kind === 'see')
    return (
      <div className="flex items-center gap-2 px-3 py-2">
        <p className="m-0 min-w-0 flex-1 text-body text-ink-2">{line.hint}</p>
        <Button size="sm" onClick={() => commands.openPanel('task-controls')}>
          {line.action}
        </Button>
      </div>
    )
  const waiting = task.steer_waiting ?? []
  const sending = task.steer_sending ?? []
  const send = (words: string) => {
    const made = line.kind === 'answer' ? answerAsk(run, task, words) : line.kind === 'retry' ? retryAsk(run, task, { text: words }) : sayAsk(run, task, line, words)
    ask({
      ...made,
      onDone: (state) => {
        setText('')
        const step = task.executions.find((one) => one.state === 'running' && one.role === 'dwarf' && !one.shadow)
        // It may have been kept for the next try, in the dialog.
        if (line.kind === 'now' && step && / --now( |$)/.test(state.line)) setSent((all) => [...all, { step: step.id, text: words }])
      },
    })
  }
  const notes = [
    line.why && { key: 'why', text: line.why, always: false },
    sending.length > 0 && { key: 'sending', text: `On its way: ${saidIn(sending)}`, always: true },
    waiting.length > 0 && { key: 'waiting', text: `Waits for its ${line.kind === 'start' ? 'start' : 'next try'}: ${saidIn(waiting)}`, always: true },
  ].filter((note) => !!note)
  return (
    <div ref={messageBox} className="group/say flex flex-col gap-0.5 px-3 py-2">
      <MessageLine
        size="sm"
        label={line.kind === 'answer' ? `Your answer to ${task.id}` : `A word to ${task.id}`}
        hint={line.hint}
        action={line.action}
        value={text}
        onChange={setText}
        onSend={send}
        empty={line.kind === 'retry'}
        full={line.kind !== 'answer' && (line.kind === 'now' ? sending : waiting).length >= STEER_QUEUE ? `${STEER_QUEUE} messages wait already: forge keeps no more` : undefined}
        max={STEER_MAX}
        about={notes.length ? about : undefined}
      />
      {/* The log keeps the room of what only matters while one writes. */}
      {notes.length > 0 && (
        <div id={about} className={text || notes.some((note) => note.always) ? undefined : 'hidden group-focus-within/say:block'}>
          {notes.map((note) => (
            <p key={note.key} className="m-0 truncate mono-meta text-muted-foreground" title={note.text}>
              {note.text}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

type Message = NonNullable<Task['steer_waiting']>[number]

// saidIn is one message in its words, or how many there are.
const saidIn = (messages: Message[]) => (messages.length === 1 && messages[0].text ? messages[0].text.replace(/\s+/g, ' ') : `${messages.length} messages`)
