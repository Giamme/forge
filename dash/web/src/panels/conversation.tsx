// The Conversation panel (board 10, bottom; E9): what the picked task's dwarf or reviewer said and did,
// one row per event of its agent's log, as forge-ui's conversation view shows it: its messages, its
// thinking folded, each command with its exit and output, each edit with its files (each opens the diff
// its review read there), other tool calls, the final answer and the tokens. "Keep only" keeps one kind
// of event, / searches, E goes to the next error, and a long output folds and opens on click. While the
// step runs and the panel can be seen, its log is read again a few seconds after each answer and the
// view follows its end, until the user scrolls up; Follow takes it back to the end. Another panel can
// open it at one event (a check, an environment problem): that event is brought into view, its folds
// open. With no task picked it reads the one at work, else the last one that was; the Task field goes to
// another, or to a final review. Nothing is typed into the agent here: the Session panel's steer line does
// that.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { ScrollPre } from '@/components/scroll-pre'
import { Kbd } from '@/components/ui/kbd'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Toggle } from '@/components/ui/toggle'
import {
  clock,
  convoModel,
  costWords,
  firstLine,
  folds,
  isError,
  kindOf,
  lineCount,
  patchCounts,
  relPath,
  sameEvent,
  shownOf,
  SHOW,
  SOURCE,
  tokenWords,
  type Show,
} from '@/lib/conversation'
import { diffURL } from '@/lib/diff'
import { useFollowEnd } from '@/lib/follow-end'
import { Transcript, type Execution, type FinalReviewSummary, type RunDetail, type Task, type TranscriptEvent } from '@/lib/forge'
import { useFollow, useRun } from '@/lib/live'
import { useOnScreen } from '@/lib/onscreen'
import { look, taskLook } from '@/lib/status'
import { duration, useNow } from '@/lib/time'
import { currentStep, sessionSteps, stepOption, taskToRead } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { useCommands, useConvoPick, useSelection } from '@/workbench/context'
import type { ConvoPick, Picked } from '@/workbench/selection'
import { Bar, Choices, Model, Say } from './library-parts'
import { PickTask } from '@/workbench/PickInPlace'

const POLL = 2500 // ms from one answer to the next read of a log being written
const enc = encodeURIComponent

// ---- which step

interface Target {
  execution: string | null // null: the task has no dwarf or reviewer yet
  task: Task | null // null: a final review's reviewer
  step: Execution | null // its execution as the run lists it
  review: FinalReviewSummary | null // the final review it is the reviewer of
  steps: Execution[] // the task's steps, to pick another
}

// targetOf is the step the panel shows: the one picked while its task stays picked, else the picked
// task's step at work now (else its newest); with no task picked, that of the task at work. A string says
// why there is none.
function targetOf(run: RunDetail, picked: Picked, pick: ConvoPick | null): Target | string {
  if (pick && pick.run === run.key && pick.task === picked.task) {
    const task = pick.task ? (run.tasks.find((t) => t.id === pick.task) ?? null) : null
    return {
      execution: pick.execution,
      task,
      step: task?.executions.find((e) => e.id === pick.execution) ?? null,
      review: run.final_reviews.find((r) => r.execution === pick.execution) ?? null,
      steps: task ? sessionSteps(task) : [],
    }
  }
  const task = picked.task ? run.tasks.find((t) => t.id === picked.task) : taskToRead(run)
  if (!task) return picked.task ? `${picked.task} is not a task of this run: a subtask's conversations are in its own plan.` : 'No agent has worked on this run yet.'
  const steps = sessionSteps(task)
  const step = currentStep(task, steps) ?? null
  return { execution: step?.id ?? null, task, step, review: null, steps }
}

const ROLE_WORD: Record<string, string> = { dwarf: 'dwarf', qa: 'reviewer', script: 'script' }

export default function ConversationPanel() {
  const [picked] = useSelection()
  const [pick, selection] = useConvoPick()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Say busy={live.loading}>{live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}</Say>
  const target = targetOf(run, picked, pick)
  if (!picked.task && typeof target === 'string') return <PickTask run={run} what="Conversation" />
  if (typeof target === 'string') return <Say>{target}</Say>
  // A step belongs to its task: picking one picks the task too.
  const choose = (execution: string, task = target.task?.id ?? null) => {
    if (picked.task !== task) selection.pickTask(task, run.key)
    selection.pickConvo({ run: run.key, task, execution })
  }
  return (
    <div data-slot="conversation" className="flex h-full min-h-0 flex-col @container">
      <Head run={run} target={target} onChoose={choose} onTask={(task) => selection.pickTask(task, run.key)} />
      {target.execution ? (
        <Conversation
          key={target.execution}
          run={run}
          target={target}
          execution={target.execution}
          pick={pick && pick.run === run.key && pick.execution === target.execution ? pick : null}
          onReached={(seq) => selection.reachedConvo(seq)}
        />
      ) : (
        <Say>{target.task?.status === 'MERGED' ? `${target.task.id} kept no conversation of its dwarf.` : `No dwarf has started on ${target.task?.id ?? 'this task'} yet.`}</Say>
      )}
    </div>
  )
}

function stepLamp(state: string | null | undefined, step: Execution | null, verdict: string | null | undefined): { state: LampState; word: string } {
  if (state === 'running') return { state: 'amber', word: 'running' }
  if (state === 'orphaned') return { state: 'hollow-amber', word: 'stopped before it ended' }
  if (verdict) return verdict === 'PASS' ? { state: 'green', word: 'passed' } : { state: look(verdict).lamp, word: verdict }
  if (step?.timed_out) return { state: 'red', word: 'timed out' }
  if (step?.exit_code) return { state: 'red', word: `exit ${step.exit_code}` }
  return { state: state ? 'green' : 'off', word: state ? 'done' : 'not started' }
}

const REVIEW = 'review ' // before a final review's name in the Task field: no task id holds a space

function Head({
  run,
  target,
  onChoose,
  onTask,
}: {
  run: RunDetail
  target: Target
  onChoose: (execution: string, task?: string | null) => void
  onTask: (task: string) => void
}) {
  const { step, review, task } = target
  const state = step?.state ?? review?.state ?? null
  const running = state === 'running'
  const now = useNow(running ? 1000 : 3_600_000) / 1000
  const started = step?.started ?? review?.started ?? null
  const time = step?.duration_s ?? review?.duration_s ?? (running && started ? now - started : null)
  const lamp = stepLamp(state, step, step?.verdict ?? review?.verdict)
  const role = step ? `${step.shadow ? 'shadow ' : ''}${ROLE_WORD[step.role] ?? step.role}` : review ? 'final reviewer' : 'step'
  const name = task ? `${task.id} · ${role}` : review ? `${review.name} · reviewer` : role
  const spec = step?.model?.spec ?? review?.spec ?? null
  return (
    <Bar>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Lamp state={lamp.state} label={lamp.word} />
        <h3 className="m-0 font-mono text-[13px] font-semibold text-ink-strong">{name}</h3>
        {step?.attempt !== null && step?.attempt !== undefined && <span className="mono-meta text-muted-foreground">attempt {step.attempt}</span>}
        <Model spec={spec} />
        {step?.model?.harness && <span className="mono-meta text-muted-foreground">{step.model.harness}</span>}
        {time !== null && (
          <span data-glass="" className="rounded-small px-1.5 font-mono text-[12px]">
            {duration(time)}
          </span>
        )}
      </span>
      <span className="flex-1" />
      <TaskField run={run} target={target} onTask={onTask} onReview={(execution) => onChoose(execution, null)} />
      {target.steps.length > 1 && target.execution && (
        <NativeSelect aria-label="Step" size="sm" value={target.execution} onChange={(event) => onChoose(event.target.value)}>
          {!target.steps.some((s) => s.id === target.execution) && <NativeSelectOption value={target.execution}>{target.execution}</NativeSelectOption>}
          {target.steps.map((s) => (
            <NativeSelectOption key={s.id} value={s.id}>
              {stepOption(s)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <span className="sr-only">{run.key}</span>
    </Bar>
  )
}

// TaskField goes to another task's conversation, or to a final reviewer's.
function TaskField({ run, target, onTask, onReview }: { run: RunDetail; target: Target; onTask: (task: string) => void; onReview: (execution: string) => void }) {
  const reviews = run.final_reviews.filter((review) => review.execution)
  if (run.tasks.length + reviews.length < 2) return null
  const pick = (value: string) => {
    if (!value.startsWith(REVIEW)) return onTask(value)
    const execution = reviews.find((review) => REVIEW + review.name === value)?.execution
    if (execution) onReview(execution)
  }
  return (
    <NativeSelect
      aria-label="Task"
      size="sm"
      className="max-w-[220px]"
      value={target.task?.id ?? (target.review ? REVIEW + target.review.name : '')}
      onChange={(event) => pick(event.target.value)}
    >
      {run.tasks.map((task) => (
        <NativeSelectOption key={task.id} value={task.id}>
          {task.id} · {taskLook(task).word}
        </NativeSelectOption>
      ))}
      {reviews.map((review) => (
        <NativeSelectOption key={review.name} value={REVIEW + review.name}>
          {review.name} · final review
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
}

// ---- the conversation

interface Spot {
  index: number
  jump: number // grows each time the view should go to the event
}

function Conversation({
  run,
  target,
  execution,
  pick,
  onReached,
}: {
  run: RunDetail
  target: Target
  execution: string
  pick: ConvoPick | null
  onReached: (seq: number) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const seen = useOnScreen(box)
  const known = target.step?.state ?? target.review?.state ?? null
  const running = known === 'running'
  const path = `/api/runs/${enc(run.key)}/executions/${enc(execution)}/transcript`
  const live = useFollow(path, Transcript, running && seen ? POLL : null, known)
  const transcript = live.value
  const model = useMemo(() => (transcript ? convoModel(transcript) : null), [transcript])

  const [show, setShow] = useState<Show>('all')
  const [query, setQuery] = useState('')
  const { shown, count } = useMemo(() => (model ? shownOf(model, show, query) : { shown: [], count: 0 }), [model, show, query])
  const filtered = show !== 'all' || query.trim() !== ''

  // It follows its end only while the step runs.
  const { follow, setFollow, log } = useFollowEnd(box, `conversation:${run.key}:${execution}`, shown, running)

  // Going to one event: the next error, or the one another panel opened the conversation at.
  const [spot, setSpot] = useState<Spot>({ index: -1, jump: 0 })
  const [erred, setErred] = useState(-1) // the error gone to last, in model.errors
  const goTo = (index: number) => {
    if (model && !shown[index]) {
      setShow('all')
      setQuery('')
    }
    setSpot((s) => ({ index, jump: s.jump + 1 }))
  }
  const nextError = () => {
    if (!model?.errors.length) return
    const next = erred + 1 >= model.errors.length ? 0 : erred + 1
    setErred(next)
    goTo(model.errors[next])
  }
  const [taken, setTaken] = useState(0)
  if (pick && pick.event !== null && pick.seq !== taken && model) {
    setTaken(pick.seq)
    if (pick.event >= 0 && pick.event < model.events.length) {
      if (!shown[pick.event]) {
        setShow('all')
        setQuery('')
      }
      setSpot({ index: pick.event, jump: spot.jump + 1 })
    }
  }
  useEffect(() => {
    if (pick && pick.seq === taken) onReached(pick.seq)
  }, [pick, taken, onReached])
  useEffect(() => {
    if (spot.jump === 0) return
    setFollow(false)
    const row = box.current?.querySelector<HTMLElement>(`[data-index="${spot.index}"]`)
    if (!row) return
    for (const fold of row.querySelectorAll('details')) fold.open = true
    row.scrollIntoView?.({ block: 'center' })
    row.focus({ preventScroll: true })
    row.dataset.flash = ''
    const timer = window.setTimeout(() => delete row.dataset.flash, 1200)
    return () => window.clearTimeout(timer)
  }, [spot, setFollow])

  const keys = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const element = event.target as HTMLElement
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable) return
    if (event.key === '/') {
      event.preventDefault()
      search.current?.focus()
      search.current?.select()
    } else if (event.key === 'e' || event.key === 'E') {
      event.preventDefault()
      nextError()
    }
  }

  const commands = useCommands()
  const [, selection] = useSelection()
  const taskID = target.task?.id ?? null
  const openDiff = useCallback(
    (file: string) => {
      selection.pickDiff({ run: run.key, url: diffURL.execution(run.key, execution), file })
      commands.openPanel('diff')
    },
    [selection, commands, run.key, execution],
  )

  const empty = !transcript
    ? live.error
      ? `forge could not read this conversation: ${live.error}.`
      : 'Reading the log.'
    : transcript.events.length
      ? null
      : running
        ? 'Nothing logged yet: the agent has just started.'
        : transcript.source === 'none'
          ? 'No log was kept for this step.'
          : 'Its log holds no conversation.'
  const errors = model?.errors.length ?? 0
  const roots = [transcript?.repo, run.repo]
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={keys}>
      <Bar className="gap-x-2">
        <Input
          ref={search}
          type="search"
          size="sm"
          className="w-[min(240px,100%)]"
          placeholder="Search what it said and ran"
          aria-label="Search the conversation"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.stopPropagation()
              setQuery('')
            }
          }}
        />
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {model && filtered ? `${count} of ${model.total}` : ''}
        </span>
        <span className="label-small text-muted-foreground">Keep only</span>
        <Choices label="Keep only" value={show} options={SHOW.map(({ value, label }) => ({ value, label }))} onChange={setShow} />
        {model && (
          <span className={cn('mono-meta', errors ? 'text-alert-ink' : 'text-muted-foreground')}>
            {errors ? `${errors} ${errors === 1 ? 'error' : 'errors'}` : 'no errors'}
          </span>
        )}
        {errors > 0 && (
          <Button variant="outline" size="sm" aria-keyshortcuts="E" onClick={nextError}>
            Next error <Kbd>E</Kbd>
          </Button>
        )}
        <span className="flex-1" />
        {running && (
          <Toggle
            variant="outline"
            size="sm"
            pressed={follow}
            onPressedChange={(on) => setFollow(on)}
            title="Keep the newest event in view while it runs"
          >
            <Lamp state={follow ? 'amber' : 'off'} decorative />
            Follow
          </Toggle>
        )}
        <span className="hidden items-center gap-1 mono-meta text-muted-foreground @[560px]:inline-flex">
          <Kbd>/</Kbd>
          <span className="mr-1.5">search</span>
          <Kbd>E</Kbd>
          <span>next error</span>
        </span>
      </Bar>
      {transcript && <Meta transcript={transcript} events={model?.total ?? 0} />}
      {transcript && live.error && <p className="m-0 border-b border-rule px-3 py-1 text-[12px] text-warn-ink">The last read failed ({live.error}): this is what forge read before.</p>}
      {transcript && <Warnings warnings={transcript.warnings} />}
      {transcript?.format === 'text' && transcript.events.length > 0 && (
        <p className="m-0 border-b border-rule px-3 py-1 mono-meta text-muted-foreground">
          {transcript.harness ?? 'This harness'} left plain text, not a stream of events: its log is shown as it is.
        </p>
      )}
      <div
        ref={box}
        role="log"
        aria-label={`Conversation of ${taskID ?? 'the final review'}'s ${ROLE_WORD[transcript?.role ?? target.step?.role ?? ''] ?? 'step'}${transcript?.attempt ? `, attempt ${transcript.attempt}` : ''}: / searches, E goes to the next error`}
        aria-busy={!transcript || undefined}
        tabIndex={0}
        data-scroll-key={execution}
        {...log}
        className="min-h-0 flex-1 overflow-auto outline-offset-[-2px]"
      >
        {model && (
          <ol aria-label="Events" className="m-0 list-none p-0">
            {model.events.map((event, i) => (
              <EventRow
                key={i}
                event={event}
                index={i}
                shown={shown[i] ?? true}
                final={model.final === i}
                t0={model.t0}
                role={transcript?.role ?? ''}
                repo={roots[0] ?? null}
                base={roots[1] ?? null}
                onDiff={taskID ? openDiff : null}
              />
            ))}
          </ol>
        )}
        {model && filtered && count === 0 && <Say>No event matches{query.trim() ? ` "${query.trim()}"` : ''}.</Say>}
        {empty && <Say busy={!transcript}>{empty}</Say>}
      </div>
    </div>
  )
}

function Meta({ transcript, events }: { transcript: Transcript; events: number }) {
  const words = [
    [transcript.harness, SOURCE[transcript.source] ?? null].filter(Boolean).join(' · '),
    tokenWords(transcript.tokens),
    costWords(transcript.cost),
    `${events} ${events === 1 ? 'event' : 'events'}`,
  ].filter(Boolean)
  return (
    <p className="m-0 flex flex-wrap gap-x-3 border-b border-rule px-3 py-1 mono-meta text-muted-foreground">
      {words.map((word) => (
        <span key={word}>{word}</span>
      ))}
      {transcript.session && <span className="text-muted-foreground">session {transcript.session}</span>}
    </p>
  )
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (!warnings.length) return null
  return (
    <div className="border-b border-rule px-3 py-1 text-[12px] text-warn-ink">
      <p className="m-0">{warnings[0]}</p>
      {warnings.length > 1 && (
        <details>
          <summary className="cursor-pointer">
            {warnings.length - 1} more {warnings.length === 2 ? 'warning' : 'warnings'}
          </summary>
          <pre className="m-0 font-mono text-[12px] whitespace-pre-wrap">{warnings.slice(1).join('\n')}</pre>
        </details>
      )}
    </div>
  )
}

// ---- one event

type Tone = 'muted' | 'ink' | 'strong' | 'amber' | 'red'

const LABEL_TONE: Record<Tone, string> = {
  muted: 'text-muted-foreground',
  ink: 'text-ink',
  strong: 'text-ink-strong',
  amber: 'text-warn-ink',
  red: 'text-alert-ink',
}

interface RowProps {
  event: TranscriptEvent
  index: number
  shown: boolean
  final: boolean
  t0: number | null
  role: string
  repo: string | null
  base: string | null
  onDiff: ((file: string) => void) | null
}

// A row is drawn again only when its event changed: a live conversation only grows at its end.
const EventRow = memo(
  function EventRow(props: RowProps) {
    const { event, index, shown, t0 } = props
    const kind = kindOf(event)
    const { label, tone, body } = draw(kind, props)
    const when = typeof event.t === 'number' && t0 !== null ? clock(event.t - t0) : null
    return (
      <li
        data-index={index}
        data-kind={kind}
        data-error={isError(event) || undefined}
        hidden={!shown}
        tabIndex={-1}
        className="flex gap-2.5 border-b border-rule px-3 py-1.5 outline-none [contain-intrinsic-size:auto_40px] [content-visibility:auto] last:border-b-0 focus-visible:shadow-[inset_0_0_0_1px_var(--color-route)] data-[flash]:bg-module-2"
      >
        <span className={cn('w-14 flex-none label-small leading-[19px]', LABEL_TONE[tone])}>{label}</span>
        <div className="min-w-0 flex-1 text-[13px] leading-[19px]">{body}</div>
        {when && <span className="flex-none mono-meta leading-[19px] text-muted-foreground">{when}</span>}
      </li>
    )
  },
  (a, b) =>
    a.index === b.index &&
    a.shown === b.shown &&
    a.final === b.final &&
    a.t0 === b.t0 &&
    a.role === b.role &&
    a.repo === b.repo &&
    a.base === b.base &&
    a.onDiff === b.onDiff &&
    sameEvent(a.event, b.event),
)

function Tag({ children, bad }: { children: ReactNode; bad?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] items-center rounded-small border px-1.5 font-mono text-[11px]',
        bad ? 'border-lamp-red/60 text-alert-ink' : 'border-rule-2 text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

// Output is a command's or a tool's output (or input) on glass, folded when long; open says it starts
// open (a failed call's output).
function Output({ text, title = 'Output', open }: { text: string | undefined; title?: string; open?: boolean }) {
  if (!text) return null
  const pre = (
    <ScrollPre label={title} data-glass="" className="m-0 mt-1 max-h-[420px] overflow-auto rounded-small px-2.5 py-1.5 font-mono text-[12px] leading-[1.45] break-words whitespace-pre-wrap">
      {text}
    </ScrollPre>
  )
  if (!folds(text)) return pre
  return (
    <Fold summary={`${title} · ${lineCount(text).toLocaleString('en-US')} lines`} open={open}>
      {pre}
    </Fold>
  )
}

function Fold({ summary, peek, open, children }: { summary: ReactNode; peek?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="group mt-0.5">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12px] text-muted-foreground select-none hover:text-ink-strong focus-visible:text-ink-strong [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">
          ›
        </span>
        <span className="flex-none">{summary}</span>
        {peek && <span className="min-w-0 truncate text-muted-foreground">{peek}</span>}
      </summary>
      {children}
    </details>
  )
}

function Patch({ patch }: { patch: string }) {
  const pre = (
    <ScrollPre label="The change" className="m-0 mt-1 max-h-[420px] overflow-auto rounded-small bg-field py-1 font-mono text-[12px] leading-[1.45]">
      {patch.split('\n').map((line, i) => (
        <span key={i} className={cn('block px-2.5 whitespace-pre-wrap', line.startsWith('+') ? 'bg-add text-add-ink' : line.startsWith('-') ? 'bg-del text-del-ink' : 'text-ink-2')}>
          {line || ' '}
        </span>
      ))}
    </ScrollPre>
  )
  if (lineCount(patch) <= 14) return pre
  return <Fold summary={`Patch · ${lineCount(patch).toLocaleString('en-US')} lines`}>{pre}</Fold>
}

function commandLamp(event: TranscriptEvent): { state: LampState; word: string } {
  if (event.running) return { state: 'amber', word: 'running' }
  if (event.error || (event.exit !== undefined && event.exit !== null && event.exit !== 0)) return { state: 'red', word: 'failed' }
  if (event.exit === 0 || event.error === false) return { state: 'green', word: 'passed' }
  return { state: 'off', word: 'no exit code' }
}

function draw(kind: string, { event, final, role, repo, base, onDiff }: RowProps): { label: string; tone: Tone; body: ReactNode } {
  const text = event.text ?? ''
  switch (kind) {
    case 'gap':
      return { label: '…', tone: 'muted', body: <span className="text-body text-muted-foreground">{(event.count ?? 0).toLocaleString('en-US')} events left out: the log is too long to show whole.</span> }
    case 'prompt':
      return {
        label: 'Task',
        tone: 'muted',
        body: (
          <Fold summary="The task as it got it" peek={firstLine(text)}>
            <div className="mt-1 text-[13px] break-words whitespace-pre-wrap text-ink">{text}</div>
          </Fold>
        ),
      }
    case 'reasoning':
      return {
        label: 'Thinking',
        tone: 'muted',
        body: (
          <Fold summary={`${lineCount(text)} ${lineCount(text) === 1 ? 'line' : 'lines'}`} peek={firstLine(text)}>
            <div className="mt-1 text-[13px] break-words whitespace-pre-wrap text-ink-2 italic">{text}</div>
          </Fold>
        ),
      }
    case 'message':
      return {
        label: 'Said',
        tone: 'ink',
        body: (
          <>
            <span className="break-words whitespace-pre-wrap text-ink-strong">{text}</span>
            {final && (
              <span className="ml-2">
                <Tag>final answer</Tag>
              </span>
            )}
            <span className="sr-only">{role === 'qa' ? ' (the reviewer)' : ''}</span>
          </>
        ),
      }
    case 'steer':
      return {
        label: 'You',
        tone: 'strong',
        body: (
          <>
            <span className="break-words whitespace-pre-wrap text-ink-strong">{text}</span>
            <span className="ml-2">
              <Tag>sent live</Tag>
            </span>
          </>
        ),
      }
    case 'command': {
      const lamp = commandLamp(event)
      const took = typeof event.t === 'number' && typeof event.ended === 'number' ? event.ended - event.t : null
      return {
        label: 'Ran',
        tone: lamp.state === 'red' ? 'red' : event.running ? 'amber' : 'muted',
        body: (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Lamp state={lamp.state} label={lamp.word} />
              <code className="font-mono text-[12px] break-all text-ink">{event.command || '(no command)'}</code>
              {event.exit !== undefined && event.exit !== null ? <Tag bad={event.exit !== 0}>exit {event.exit}</Tag> : event.running ? <Tag>running</Tag> : null}
              {took !== null && took >= 0 && <span className="mono-meta text-muted-foreground">{duration(took)}</span>}
            </div>
            <Output text={event.output} open={isError(event)} />
          </>
        ),
      }
    }
    case 'edit': {
      const files = (event.files ?? []).map((file) => relPath(file, repo, base))
      const counts = event.patch ? patchCounts(event.patch) : null
      const changes = [...new Set((event.change ?? []).filter((c): c is string => !!c))]
      return {
        label: 'Edit',
        tone: event.error ? 'red' : 'muted',
        body: (
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {event.tool && event.tool.toLowerCase() !== 'edit' && <span className="mono-meta text-muted-foreground">{event.tool}</span>}
              {files.map((file) => (
                <span key={file} className="inline-flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] break-all text-ink">{file}</span>
                  {onDiff && (
                    <button
                      type="button"
                      onClick={() => onDiff(file)}
                      aria-label={`Open ${file} in the diff`}
                      className="cursor-pointer border-0 bg-transparent p-0 label-small text-ink-2 underline underline-offset-2 hover:text-ink-strong"
                    >
                      Open in diff
                    </button>
                  )}
                </span>
              ))}
              {counts && (
                <>
                  <span className="font-mono text-[12px] text-add-ink">+{counts.add}</span>
                  <span className="font-mono text-[12px] text-del-ink">−{counts.del}</span>
                </>
              )}
              {changes.length > 0 && <Tag>{changes.join(', ')}</Tag>}
              {event.error && <Tag bad>failed</Tag>}
            </div>
            {event.patch ? <Patch patch={event.patch} /> : <Output text={event.input} title="Input" />}
            <Output text={event.output} open={isError(event)} />
          </>
        ),
      }
    }
    case 'tool':
      return {
        label: 'Tool',
        tone: event.error ? 'red' : 'muted',
        body: (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12px] text-ink">{event.tool || '?'}</span>
              {event.target && <span className="font-mono text-[12px] break-all text-ink-2">{relPath(event.target, repo, base)}</span>}
              {event.error && <Tag bad>failed</Tag>}
            </div>
            <Output text={event.input} title="Input" />
            <Output text={event.output} open={isError(event)} />
          </>
        ),
      }
    case 'result': {
      const tokens = tokenWords(event.tokens)
      return {
        label: event.error ? 'Ended' : 'Answer',
        tone: event.error ? 'red' : 'ink',
        body: (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('text-[12px]', event.error ? 'text-alert-ink' : 'text-ink-2')}>{event.error ? 'Ended with an error' : 'Final answer'}</span>
              {tokens && <span className="mono-meta text-muted-foreground">{tokens}</span>}
            </div>
            {!event.same && text && <div className="mt-0.5 break-words whitespace-pre-wrap text-ink-strong">{text}</div>}
          </>
        ),
      }
    }
    case 'error':
      return { label: 'Error', tone: 'red', body: <span className="break-words whitespace-pre-wrap text-alert-ink">{text}</span> }
    default:
      return { label: event.stream === 'stderr' ? 'stderr' : 'Log', tone: event.stream === 'stderr' ? 'red' : 'muted', body: <Output text={text} title="Lines" /> }
  }
}
