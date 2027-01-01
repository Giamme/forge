// The Conversation panel (board 10, bottom; E9): what the picked task's dwarf or reviewer said and did,
// one row per event of its agent's log, as forge-ui's conversation view shows it: its messages, its
// thinking folded, each command with its exit and output, each edit with its files (each opens the diff
// its review read there), other tool calls, the final answer and the tokens. What the agent wrote is
// Markdown, and is set as such. "Keep only" keeps one kind of event, / searches, E goes to the next error,
// and a long command or output folds and opens on click. While the
// step runs and the panel can be seen, its log is read again a few seconds after each answer and the
// view follows its end, until the user scrolls up; Follow takes it back to the end. Another panel can
// open it at one event (a check, an environment problem): that event is brought into view, its folds
// open. With no task picked it reads the one at work, else the last one that was; the Task field goes to
// another, or to a final review. Nothing is typed into the agent here: the Session panel's steer line does
// that.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { PathWords } from '@/components/forge/path-words'
import { Clock } from '@/components/forge/readout'
import { Reading, Say } from '@/components/say'
import { ScrollPre } from '@/components/scroll-pre'
import { SearchField } from '@/components/search-field'
import { WordKey } from '@/components/word-key'
import { Kbd } from '@/components/ui/kbd'
import { Button } from '@/components/ui/button'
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
  unmarked,
  type Show,
} from '@/lib/conversation'
import { diffURL, reviewLabel } from '@/lib/diff'
import { useFollowEnd } from '@/lib/follow-end'
import { Transcript, type Execution, type FinalReviewSummary, type RunDetail, type Task, type TranscriptEvent } from '@/lib/forge'
import { useFollow, useRun } from '@/lib/live'
import { useOnScreen } from '@/lib/onscreen'
import { everyTask, findTask, homeOf } from '@/lib/parts'
import { folderOf, repoOfTask } from '@/lib/run-repos'
import { reviewLook, taskLook } from '@/lib/status'
import { stepLook } from '@/lib/task-story'
import { duration, useNow } from '@/lib/time'
import { currentStep, readFor, sessionSteps, stepOption, stepWords, taskToRead } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { begun } from '@/lib/words'
import { useCommands, useConvoPick, usePickToDraw, useSelection } from '@/workbench/context'
import type { ConvoPick, Picked } from '@/workbench/selection'
import { Bar, Choices, Model } from './library-parts'
import { PickTask } from '@/workbench/PickInPlace'

const POLL = 2500 // ms from one answer to the next read of a log being written
const enc = encodeURIComponent

// ---- which step

interface Target {
  home: string // the key of the plan whose execution it is: the run's own, or that of a task that was split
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
    const task = findTask(run, pick.task) ?? null
    return {
      home: task ? homeOf(run, task).run : run.key,
      execution: pick.execution,
      task,
      step: task?.executions.find((e) => e.id === pick.execution) ?? null,
      review: run.final_reviews.find((r) => r.execution === pick.execution) ?? null,
      steps: task ? sessionSteps(task) : [],
    }
  }
  const task = picked.task ? readFor(run, picked.task) : taskToRead(run)
  if (!task) return picked.task ? `${picked.task} is not a task of this run.` : 'No agent has worked on this run yet.'
  const steps = sessionSteps(task)
  const step = currentStep(task, steps) ?? null
  return { home: homeOf(run, task).run, execution: step?.id ?? null, task, step, review: null, steps }
}

export default function ConversationPanel() {
  const [picked] = usePickToDraw()
  const [pick, selection] = useConvoPick()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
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
          key={`${target.home}:${target.execution}`}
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

// targetLook is how what is read went: a step of a task, or a final review.
function targetLook({ step, task, review }: Target): { state: LampState; label: string } {
  if (step) return stepLook(step, task)
  if (!review) return { state: 'off', label: 'not started' }
  const { lamp, word } = reviewLook(review)
  return { state: lamp, label: word }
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
  const now = useNow(running ? 1000 : 3_600_000)
  const started = step?.started ?? review?.started ?? null
  const time = step?.duration_s ?? review?.duration_s ?? (running && started ? now / 1000 - started : null)
  const what = step ? stepOption(step, task) : review ? reviewLabel(review, now) : 'no step yet'
  const model = step?.model?.spec ?? review?.spec ?? null
  const several = tasksToRead(run) > 1
  return (
    <Bar className="gap-x-2.5">
      <Lamp {...targetLook(target)} />
      <h2 className="sr-only">
        {task ? `${task.id}: ` : ''}
        {what}
      </h2>
      {several ? (
        <TaskField run={run} target={target} now={now} onTask={onTask} onReview={(execution) => onChoose(execution, null)} />
      ) : (
        task && <span aria-hidden="true" className="font-mono text-row text-ink-strong">{task.id}</span>
      )}
      {target.steps.length > 1 && target.execution ? (
        <NativeSelect aria-label="Step" size="sm" value={target.execution} onChange={(event) => onChoose(event.target.value)}>
          {!target.steps.some((s) => s.id === target.execution) && <NativeSelectOption value={target.execution}>{target.execution}</NativeSelectOption>}
          {target.steps.map((s) => (
            <NativeSelectOption key={s.id} value={s.id}>
              {stepOption(s, task)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : (
        step && <span aria-hidden="true" className="mono-meta text-muted-foreground">{what}</span>
      )}
      <Model spec={model} />
      {time !== null && (running ? <Clock className="ml-auto">{duration(time)}</Clock> : <span className="ml-auto mono-meta text-muted-foreground">{duration(time)}</span>)}
    </Bar>
  )
}

const readable = (run: RunDetail) => run.final_reviews.filter((review) => review.execution)
const tasksToRead = (run: RunDetail) => everyTask(run.tasks).length + readable(run).length

// TaskField goes to another task's conversation, or to a final reviewer's.
function TaskField({ run, target, now, onTask, onReview }: { run: RunDetail; target: Target; now: number; onTask: (task: string) => void; onReview: (execution: string) => void }) {
  const reviews = readable(run)
  const pick = (value: string) => {
    if (!value.startsWith(REVIEW)) return onTask(value)
    const execution = reviews.find((review) => REVIEW + review.name === value)?.execution
    if (execution) onReview(execution)
  }
  return (
    <NativeSelect
      aria-label="Task"
      size="sm"
      className="max-w-[240px]"
      value={target.task?.id ?? (target.review ? REVIEW + target.review.name : '')}
      onChange={(event) => pick(event.target.value)}
    >
      {everyTask(run.tasks).map((task) => (
        <NativeSelectOption key={task.id} value={task.id}>
          {task.id} · {taskLook(task).word}
        </NativeSelectOption>
      ))}
      {reviews.map((review) => (
        <NativeSelectOption key={review.name} value={REVIEW + review.name}>
          {reviewLabel(review, now)}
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
  const { home } = target
  const path = `/api/runs/${enc(home)}/executions/${enc(execution)}/transcript`
  const live = useFollow(path, Transcript, running && seen ? POLL : null, known)
  const transcript = live.value
  const model = useMemo(() => (transcript ? convoModel(transcript) : null), [transcript])

  const [show, setShow] = useState<Show>('all')
  const [query, setQuery] = useState('')
  const { shown, count } = useMemo(() => (model ? shownOf(model, show, query) : { shown: [], count: 0 }), [model, show, query])
  const filtered = show !== 'all' || query.trim() !== ''

  // It follows its end only while the step runs.
  const { follow, setFollow, log } = useFollowEnd(box, `conversation:${home}:${execution}`, shown, running)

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
    (file?: string) => {
      selection.pickDiff({ run: run.key, url: diffURL.execution(home, execution), file })
      commands.openPanel('diff')
    },
    [selection, commands, run.key, home, execution],
  )

  const empty = !transcript || transcript.events.length
    ? null
    : running
      ? 'Nothing logged yet: the agent has just started.'
      : transcript.source === 'none'
        ? 'No log was kept for this step.'
        : 'Its log holds no conversation.'
  const errors = model?.errors.length ?? 0
  const roots = [transcript?.repo, folderOf(run, taskID && repoOfTask(run, taskID)?.name)]
  // Nothing was said, or it was not kept: one sentence says so, and there is nothing to search.
  if (empty && !running) return <Say className="m-auto max-w-[56ch] px-4 text-center text-balance">{empty}</Say>
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={keys}>
      <Bar className="gap-x-2">
        <SearchField ref={search} label="Search the conversation" placeholder="Search what it said and ran" shortcut="/" value={query} onValue={setQuery} />
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {model && filtered ? `${count} of ${model.total}` : ''}
        </span>
        <span className="label-small text-muted-foreground">Keep only</span>
        <Choices label="Keep only" value={show} options={SHOW.map(({ value, label }) => ({ value, label }))} onChange={setShow} />
        {errors > 0 && <span className="mono-meta text-alert-ink">{errors === 1 ? '1 error' : `${errors} errors`}</span>}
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
            Follow
          </Toggle>
        )}
      </Bar>
      {transcript && !empty && <Meta transcript={transcript} events={model?.total ?? 0} />}
      {transcript && live.error && <p className="m-0 border-b border-rule px-3 py-1 text-[12px] text-warn-ink">The last read failed ({live.error}): this is what forge read before.</p>}
      {transcript && !empty && <Warnings warnings={transcript.warnings} />}
      {transcript?.format === 'text' && transcript.events.length > 0 && (
        <p className="m-0 border-b border-rule px-3 py-1 mono-meta text-muted-foreground">
          {transcript.harness ?? 'This harness'} left plain text, not a stream of events: its log is shown as it is.
        </p>
      )}
      <div
        ref={box}
        role="log"
        aria-label={`Conversation of ${[taskID ?? 'the final review', target.step && stepWords(target.step, target.task).toLowerCase()].filter(Boolean).join(', ')}: / searches, E goes to the next error`}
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
        {model && filtered && count === 0 && show === 'changed' && !query.trim() ? (
          <NoEdits onDiff={taskID && transcript?.role === 'dwarf' ? () => openDiff() : null} />
        ) : (
          model && filtered && count === 0 && <Say>No event matches{query.trim() ? ` "${query.trim()}"` : ''}.</Say>
        )}
        {!transcript && <Reading what="the log" error={live.error} />}
        {empty && <Say>{empty}</Say>}
      </div>
    </div>
  )
}

// NoEdits stands in "Changed" for a step with no edit in it. Models often change files with a command of the shell, which
// says nothing of the files: what came of it is in the diff.
function NoEdits({ onDiff }: { onDiff: (() => void) | null }) {
  return (
    <Say>
      It made no edit with a tool for edits{onDiff ? ', but a command may have changed files. ' : '.'}
      {onDiff && <WordKey onClick={onDiff}>See what changed</WordKey>}
    </Say>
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
      {transcript.session && (
        <span>
          session <span className="mono-code">{transcript.session}</span>
        </span>
      )}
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
        'inline-flex h-[18px] items-center rounded-small border px-1.5 text-[11px]',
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
    <Fold summary={`${title} · ${lineCount(text).toLocaleString('en-US')} ${lineCount(text) === 1 ? 'line' : 'lines'}`} open={open}>
      {pre}
    </Fold>
  )
}

function Fold({ summary, peek, open, children }: { summary: ReactNode; peek?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="mt-0.5">
      <summary className="flex items-center text-[12px] text-muted-foreground select-none hover:text-ink-strong focus-visible:text-ink-strong">
        <span className="mr-1.5 flex-none">{summary}</span>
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
            <div className="mt-1 text-[13px] as-written text-ink">{text}</div>
          </Fold>
        ),
      }
    case 'reasoning': {
      const thought = text.trim()
      const look = 'text-[13px] text-ink-2 italic'
      return {
        label: 'Thinking',
        tone: 'muted',
        // A thought of one line stands there: folded, it would be its count and its own first words.
        body:
          lineCount(thought) === 1 ? (
            <Markdown text={thought} className={look} />
          ) : (
            <Fold summary={`${lineCount(thought)} lines`} peek={unmarked(firstLine(thought))}>
              <Markdown text={thought} className={cn('mt-1', look)} />
            </Fold>
          ),
      }
    }
    case 'message':
      return {
        label: 'Said',
        tone: 'ink',
        body: (
          <>
            <Markdown text={text} className="text-ink-strong" />
            {final && (
              <div className="mt-1.5 flex">
                <Tag>Final answer</Tag>
              </div>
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
            <span className="as-written text-ink-strong">{text}</span>
            <span className="ml-2">
              <Tag>Sent live</Tag>
            </span>
          </>
        ),
      }
    case 'command': {
      const lamp = commandLamp(event)
      const command = (event.command ?? '').trim()
      const long = folds(command) // a script typed into the shell: its first line, and all of it folded
      const took = typeof event.t === 'number' && typeof event.ended === 'number' ? event.ended - event.t : null
      return {
        label: event.running ? 'Runs' : 'Ran',
        tone: lamp.state === 'red' ? 'red' : event.running ? 'amber' : 'muted',
        body: (
          <>
            <div className="flex items-start gap-2">
              <span className="flex h-[19px] flex-none items-center">
                <Lamp state={lamp.state} label={lamp.word} />
              </span>
              <div className="min-w-0 flex-1">
                <code className="mr-2 font-mono text-[12px] wrap-anywhere whitespace-pre-wrap text-ink">{(long ? firstLine(command) : command) || '(no command)'}</code>{' '}
                {/* The lamp says that it passed, and the word before it that it still runs. */}
                {event.exit ? (
                  <span className="mr-2">
                    <Tag bad>Exit {event.exit}</Tag>
                  </span>
                ) : null}
                {took !== null && took >= 0 && <span className="mono-meta text-muted-foreground">{duration(took)}</span>}
              </div>
            </div>
            {long && <Output text={command} title="Command" />}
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
                  <span className="font-mono text-[12px] wrap-anywhere text-ink"><PathWords text={file} /></span>
                  {onDiff && (
                    <WordKey onClick={() => onDiff(file)} aria-label={`Open in diff: ${file}`} className="mono-meta">
                      Open in diff
                    </WordKey>
                  )}
                </span>
              ))}
              {counts && (
                <>
                  <span className="mono-meta text-add-ink">+{counts.add}</span>
                  <span className="mono-meta text-del-ink">−{counts.del}</span>
                </>
              )}
              {changes.length > 0 && <Tag>{begun(changes.join(', '))}</Tag>}
              {event.error && <Tag bad>Failed</Tag>}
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
              {event.target && <span className="font-mono text-[12px] wrap-anywhere text-ink-2"><PathWords text={relPath(event.target, repo, base)} /></span>}
              {event.error && <Tag bad>Failed</Tag>}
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
            {!event.same && text && <Markdown text={text} className="mt-0.5 text-ink-strong" />}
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
