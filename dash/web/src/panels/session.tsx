// The Session panel (board 5, bottom; F3): what the picked task's dwarf or reviewer says and does, read
// from its agent's log, and the steer line under it. With no task picked it reads the task at work (else
// the last one that was), and with several at work each is one press away. While the step runs and the
// panel can be seen, its log is read again a few seconds after each answer (as forge-ui's conversation
// view reads it) and the view follows its end until the user scrolls up. The steer line queues a message
// for the task's next attempt, or sends it now to a running claude or openclaude implementer; both go
// through the confirm dialog, which shows the forge command. Nothing is typed into the dwarf itself.
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { LogRow } from '@/components/forge/log-row'
import { ModelPlate } from '@/components/forge/plate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import { useFollowEnd } from '@/lib/follow-end'
import { Transcript, type Execution, type RunDetail, type Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useFollow, useRun } from '@/lib/live'
import { messageBox } from '@/lib/message-boxes'
import { useOnScreen } from '@/lib/onscreen'
import { look } from '@/lib/status'
import { duration, useNow } from '@/lib/time'
import {
  atWork,
  currentStep,
  sessionSteps,
  steerOf,
  stepName,
  stepOption,
  taskToRead,
  transcriptLines,
  STEER_MAX,
  STEER_QUEUE,
} from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { usePickToDraw } from '@/workbench/context'
import { PickTask } from '@/workbench/PickInPlace'

const POLL = 2500 // ms from one answer to the next read of a log being written
const enc = encodeURIComponent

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
  // The step the user picked; until then the one at work now, which moves on with the task.
  const [chosen, setChosen] = useState<string | null>(null)
  const step = steps.find((s) => s.id === chosen) ?? currentStep(task, steps)
  return (
    <div data-slot="session" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-rule px-3 py-1.5">
        {others}
        {step ? <StepHead task={task} step={step} /> : <h3 className="m-0 font-mono text-[13px] font-semibold text-ink-strong">{task.id}</h3>}
        <span className="flex-1" />
        {steps.length > 1 && step && (
          <NativeSelect aria-label="Step" size="sm" value={step.id} onChange={(event) => setChosen(event.target.value)}>
            {steps.map((s) => (
              <NativeSelectOption key={s.id} value={s.id}>
                {stepOption(s)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
      </div>
      {step ? (
        <SessionLog key={step.id} run={run} task={task} step={step} />
      ) : (
        <div data-glass="" className="min-h-0 flex-1 px-3.5 py-2.5 font-mono text-[12px] text-glass-dim">
          {task.status === 'MERGED' ? `${task.id} kept no session of its dwarf.` : `No dwarf has started on ${task.id} yet.`}
        </div>
      )}
      <SteerLine run={run} task={task} />
    </div>
  )
}

function stepLamp(step: Execution): { state: LampState; word: string } {
  if (step.state === 'running') return { state: 'amber', word: 'running' }
  if (step.state === 'orphaned') return { state: 'hollow-amber', word: 'stopped before it ended' }
  if (step.verdict) return step.verdict === 'PASS' ? { state: 'green', word: 'passed' } : { state: look(step.verdict).lamp, word: step.verdict }
  if (step.timed_out) return { state: 'red', word: 'timed out' }
  if (step.exit_code) return { state: 'red', word: `exit ${step.exit_code}` }
  return { state: 'green', word: 'done' }
}

function StepHead({ task, step }: { task: Task; step: Execution }) {
  const running = step.state === 'running'
  const now = useNow(running ? 1000 : 3_600_000) / 1000
  const time = step.duration_s ?? (running && step.started ? now - step.started : null)
  const lamp = stepLamp(step)
  const model = step.model
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <Lamp state={lamp.state} label={lamp.word} />
      <h3 className="m-0 font-mono text-[13px] font-semibold text-ink-strong">{stepName(task.id, step)}</h3>
      {step.attempt !== null && <span className="mono-meta text-muted-foreground">attempt {step.attempt}</span>}
      {model?.alias && <ModelPlate model={model.alias} effort={model.effort ?? undefined} />}
      {model?.harness && <span className="mono-meta text-muted-foreground">{model.harness}</span>}
      {time !== null && (
        <span data-glass="" className="rounded-small px-1.5 font-mono text-[12px]">
          {duration(time)}
        </span>
      )}
    </div>
  )
}

function SessionLog({ run, task, step }: { run: RunDetail; task: Task; step: Execution }) {
  const box = useRef<HTMLDivElement>(null)
  const seen = useOnScreen(box)
  const running = step.state === 'running'
  const path = `/api/runs/${enc(run.key)}/executions/${enc(step.id)}/transcript`
  const live = useFollow(path, Transcript, running && seen ? POLL : null, step.state)
  const transcript = live.value
  const { lines, earlier } = useMemo(() => (transcript ? transcriptLines(transcript) : { lines: [], earlier: 0 }), [transcript])
  const { follow, setFollow, log } = useFollowEnd(box, `session:${run.key}:${step.id}`, lines)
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
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {transcript && live.error && <p className="m-0 border-b border-rule px-3 py-1 text-[12px] text-warn-ink">The last read failed ({live.error}): this is what forge read before.</p>}
      {warning && <p className="m-0 border-b border-rule px-3 py-1 text-[12px] text-warn-ink">{warning}</p>}
      <div
        ref={box}
        role="log"
        aria-label={`${stepName(task.id, step)}${step.attempt !== null ? `, attempt ${step.attempt}` : ''}`}
        aria-busy={!transcript || undefined}
        tabIndex={0}
        data-glass=""
        data-scroll-key={step.id}
        {...log}
        className="min-h-0 flex-1 overflow-auto px-3.5 py-2.5 font-mono text-[12px] leading-[1.5] outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
      >
        {earlier > 0 && <LogRow line={{ label: '…', labelTone: 'dim', text: `${earlier} earlier events are left out here`, tone: 'dim' }} />}
        {lines.map((line) => (
          <LogRow key={line.key} line={line} />
        ))}
        {empty && (
          <p className="m-0 text-glass-dim" aria-busy={(!transcript && !live.error) || undefined}>
            {empty}
          </p>
        )}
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

function SteerFoot({ children }: { children: ReactNode }) {
  return <p className="m-0 border-t border-rule px-3 py-2 text-[12px] text-muted-foreground">{children}</p>
}

function SteerLine({ run, task }: { run: RunDetail; task: Task }) {
  const ask = useAsk()
  const field = useId()
  const about = useId()
  const [text, setText] = useKept(`steer:${run.key}:${task.id}`, '')
  if (run.kind !== 'plan') return <SteerFoot>A solo run takes no messages: forge steers the tasks of a plan.</SteerFoot>
  if (task.status === 'MERGED') return <SteerFoot>Merged: there is nothing left to steer.</SteerFoot>
  const steer = steerOf(task)
  const message = text.trim()
  const canNow = steer.live !== null && !steer.sendFull
  const send = (now: boolean) => {
    if (!message) return
    ask({
      title: now ? `Send this message to ${task.id}'s implementer now?` : `Queue this message for ${task.id}'s next attempt?`,
      text: now
        ? `It reaches attempt ${steer.live} at its next tool call. If the attempt ends first, it waits for the next one.`
        : 'forge gives it to the implementer when the task next starts: its next dispatch, a retry or a resume. It starts nothing.',
      action: now ? 'Send now' : 'Queue',
      request: { kind: 'control.steer', run: run.key, task: task.id, text: message, ...(now ? { now: true } : {}) },
      onDone: () => setText(''),
    })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (canNow) send(true)
    else if (!steer.queueFull) send(false)
  }
  const counts = [
    steer.waiting ? `${steer.waiting} ${steer.waiting === 1 ? 'message waits' : 'messages wait'} for the next attempt` : null,
    steer.sending ? `${steer.sending} on ${steer.sending === 1 ? 'its' : 'their'} way to attempt ${steer.live ?? 'the running one'}` : null,
  ].filter(Boolean)
  return (
    <form ref={messageBox} aria-label={`Steer ${task.id}`} className="group/steer flex flex-col gap-1 border-t border-rule px-3 py-2" onSubmit={submit} noValidate>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={field}>Steer</Label>
        <Input
          id={field}
          size="sm"
          className="flex-[1_1_300px] font-mono"
          placeholder={canNow ? 'Tell this dwarf something while it works' : 'Tell its next attempt something'}
          aria-describedby={about}
          value={text}
          maxLength={STEER_MAX}
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
        />
        <Button
          type={canNow ? 'button' : 'submit'}
          size="sm"
          variant={canNow ? 'outline' : 'default'}
          disabled={!message || steer.queueFull}
          onClick={canNow ? () => send(false) : undefined}
        >
          Queue
        </Button>
        <Button type={canNow ? 'submit' : 'button'} size="sm" variant={canNow ? 'default' : 'outline'} disabled={!message || !canNow}>
          Send now
        </Button>
      </div>
      {/* The log keeps this line's room until a message is written or waits. */}
      <p id={about} className={cn('m-0 text-[12px] text-muted-foreground', !message && !counts.length && 'hidden group-focus-within/steer:block')}>
        {steer.queueFull ? `${STEER_QUEUE} messages already wait for the next attempt: forge keeps no more. ` : ''}
        {steer.why}
        {counts.length ? ` ${counts.join(' · ')}.` : ''}
      </p>
    </form>
  )
}
