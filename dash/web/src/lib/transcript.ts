// A dwarf's or a reviewer's transcript as the Session panel prints it: one line per thing it said or
// did, a label in the left column (as a terminal session would read) and the text beside it. Also which
// step the panel shows (lib/say.ts: what one can say to its task).
import { relPath } from './conversation'
import { cutOff, type Execution, type RunDetail, type Task, type Transcript, type TranscriptEvent } from './forge'
import { findTask, partsOf, triesOn, workedOn } from './parts'
import { taskThatStopped, verdictLook, verdictOn } from './status'

export type Tone = 'dim' | 'ink' | 'strong' | 'amber' | 'red'

export interface Line {
  key: string
  label: string
  labelTone: Tone
  text: string
  tone: Tone
}

const OUTPUT_LINES = 12 // the last lines of a command's output; the rest is in the inspector

function firstLine(text: string | undefined): string {
  const line = (text ?? '').split('\n').find((l) => l.trim() !== '') ?? ''
  return line.length > 200 ? `${line.slice(0, 200)}…` : line
}

function tail(text: string): { lines: string; hidden: number } {
  const all = text.replace(/\s+$/, '').split('\n')
  return { lines: all.slice(-OUTPUT_LINES).join('\n'), hidden: Math.max(0, all.length - OUTPUT_LINES) }
}

// inputWords are a tool's arguments in a line. A search's words stand alone, any other argument has its
// name, and what is no word or number (a list, an object) is left to the Conversation panel.
function inputWords(input: string | undefined): string {
  let args: unknown
  try {
    args = JSON.parse(input ?? '')
  } catch {
    return firstLine(input)
  }
  if (typeof args !== 'object' || args === null) return firstLine(input)
  const words = Object.entries(args).flatMap(([name, value]) => {
    if (typeof value !== 'string' && typeof value !== 'number') return []
    return name === 'pattern' || name === 'query' ? String(value) : `${name} ${value}`
  })
  return firstLine(words.join(', ').replaceAll('\n', ' '))
}

// toolWords is a tool call in a line: "Read src/a.py offset 40", "Grep TODO in src". roots are the folders its
// paths are named from.
function toolWords(event: TranscriptEvent, roots: readonly (string | null | undefined)[]): string {
  const about = event.target ? relPath(event.target, ...roots) : ''
  const input = inputWords(event.input)
  const search = /grep|search/i.test(event.tool ?? '') && input !== '' && about !== ''
  return [event.tool, ...(search ? [input, 'in', about] : [about, input])].filter(Boolean).join(' ')
}

// eventLines are the lines one event prints. role is the agent's label: dwarf or qa. roots are the folders
// it worked in, which its paths are named from.
export function eventLines(event: TranscriptEvent, index: number, role: string, roots: readonly (string | null | undefined)[] = []): Line[] {
  const key = String(index)
  const line = (label: string, text: string, tone: Tone, labelTone: Tone = 'dim', part = ''): Line => ({ key: key + part, label, labelTone, text, tone })
  switch (event.kind) {
    case 'prompt':
      return [line('prompt', firstLine(event.text), 'dim')]
    case 'message':
      return event.text ? [line(role, event.text, 'ink', 'amber')] : []
    case 'steer': // a message the user sent while it ran
      return event.text ? [line('you', event.text, 'strong', 'strong')] : []
    case 'reasoning':
      return event.text ? [line('thinks', event.text, 'dim')] : []
    case 'command': {
      const out: Line[] = [line('run', event.command ?? '', event.error ? 'red' : 'strong', 'dim')]
      if (event.output) {
        const { lines, hidden } = tail(event.output)
        out.push(line('', hidden ? `… ${hidden} lines above\n${lines}` : lines, 'dim', 'dim', ':out'))
      }
      if (event.running) out.push(line('', 'running…', 'dim', 'dim', ':run'))
      else if (event.exit !== undefined && event.exit !== null && event.exit !== 0) out.push(line('', `exit ${event.exit}`, 'red', 'dim', ':exit'))
      return out
    }
    case 'edit':
      return [line('edit', (event.files ?? []).map((file) => relPath(file, ...roots)).join(', ') || firstLine(event.input), event.error ? 'red' : 'ink')]
    case 'tool':
      return [line('tool', toolWords(event, roots), event.error ? 'red' : 'ink')]
    case 'result':
      return event.same || !event.text ? [] : [line('result', event.text, 'ink', 'amber')]
    case 'error':
      return [line('error', event.text ?? '', 'red', 'red')]
    case 'gap':
      return [line('…', `${event.count ?? 'some'} events left out`, 'dim')]
    default:
      return event.text ? [line('', event.text, event.stream === 'stderr' ? 'red' : 'ink')] : []
  }
}

export const SHOWN_EVENTS = 400 // the newest events the view prints; the inspector has them all

// transcriptLines are the lines of a transcript's newest events, and how many earlier ones are not
// printed.
export function transcriptLines(transcript: Transcript): { lines: Line[]; earlier: number } {
  const events = transcript.events
  const from = Math.max(0, events.length - SHOWN_EVENTS)
  const role = transcript.role === 'qa' ? 'reviewer' : transcript.role
  const lines = events.slice(from).flatMap((event, i) => eventLines(event, from + i, role, [transcript.repo]))
  return { lines, earlier: from }
}

// ---- the steps of a task

// tryName is a try by its number, inside a sentence: null is the merge. What a provider stopped before it got anywhere
// has the number 0, for forge does not count it.
export const tryName = (n: number | null) => (n === null ? 'the merge' : n ? `try ${n}` : 'its first start')

export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

// ofTheWhole: a step of a task that was split is about its parts together, for no dwarf had this try.
export const ofTheWhole = (step: Pick<Execution, 'attempt' | 'purpose'>, task: Task | null | undefined): boolean =>
  !!task && !step.purpose && partsOf(task).length > 0 && !task.executions.some((one) => one.role === 'dwarf' && !one.purpose && one.attempt === step.attempt)

// stepWords says which step of its task one is: "Try 2", "Review of try 2", "The merge", "Review of the whole".
export function stepWords(step: Pick<Execution, 'role' | 'attempt' | 'shadow' | 'purpose'>, task?: Task | null): string {
  const what = step.purpose === 'merge' ? tryName(null) : ofTheWhole(step, task) ? 'the whole' : step.attempt !== null ? tryName(step.attempt) : ''
  const review = step.shadow ? 'second review' : 'review'
  return capital(step.role !== 'qa' ? what || 'its work' : what ? `${review} of ${what}` : review)
}

// sessionSteps are the steps of a task the panel can show, newest first: its dwarfs and its reviewers.
export function sessionSteps(task: Task): Execution[] {
  return task.executions
    .filter((step) => step.role === 'dwarf' || step.role === 'qa')
    .sort((a, b) => (b.attempt ?? 0) - (a.attempt ?? 0) || (b.started ?? 0) - (a.started ?? 0))
}

// atWork says whether a task is at work now: running, or a step of it running.
export function atWork(task: Pick<Task, 'status' | 'executions'>): boolean {
  return task.status === 'RUNNING' || task.executions.some((step) => step.state === 'running')
}

// atWorkIn are those that agents work on now: of a task that was split, its parts.
export const atWorkIn = (tasks: readonly Task[]): Task[] => workedOn(tasks).filter(atWork)

// startsAgain is a task that was tried and waits for its next try, as in the seconds after Try again.
export const startsAgain = (task: Task) => task.status === 'PENDING' && triesOn(task) > 0

const endOf = (step: Pick<Execution, 'ended' | 'started'>) => step.ended ?? step.started ?? 0

// taskToRead is the task, or the part of one, whose agent a panel reads while the user has picked none: the first at work,
// in the plan's order so that it does not jump about, else the one the run stopped on or starts again, else the one whose
// agent ended last.
export function taskToRead(run: Pick<RunDetail, 'tasks'>): Task | null {
  const all = workedOn(run.tasks)
  const first = all.find(atWork) ?? taskThatStopped(all) ?? all.find(startsAgain)
  return first && sessionSteps(first).length ? first : lastToEnd(all)
}

// readFor is the task whose agent a panel reads for the one that is picked: itself, but for one that was split, while its
// parts are worked on, the part.
export function readFor(run: Pick<RunDetail, 'tasks'>, picked: string): Task | undefined {
  const task = findTask(run, picked)
  return task && (taskToRead({ tasks: [task] }) ?? task)
}

function lastToEnd(tasks: readonly Task[]): Task | null {
  let last: Task | null = null
  let latest = 0
  for (const task of tasks) {
    for (const step of sessionSteps(task)) {
      if (endOf(step) > latest) {
        latest = endOf(step)
        last = task
      }
    }
  }
  return last
}

// reviewsToRead are the final reviews whose session forge kept, newest first, as steps: a panel reads the first of them
// when it runs, or came after everything the tasks did.
export function reviewsToRead(run: Pick<RunDetail, 'tasks' | 'final_reviews'>): Execution[] {
  const steps = run.final_reviews.flatMap((review): Execution[] => {
    if (!review.execution) return []
    const [alias, effort] = (review.spec ?? '').split(':')
    return [
      {
        id: review.execution,
        role: 'qa',
        parent: null,
        attempt: null,
        shadow: false,
        state: review.state === 'running' || review.state === 'orphaned' ? review.state : 'done',
        started: review.started,
        ended: review.ended,
        duration_s: review.duration_s,
        phase: null,
        phase_started: null,
        phases: null,
        exit_code: null,
        infra_class: review.state === 'infra' ? 'infra' : null,
        timed_out: false,
        model: alias ? { spec: review.spec, alias, harness: null, model: null, effort: effort ?? null, clamped: null } : null,
        tokens: null,
        verdict: review.verdict,
        findings: review.findings,
      },
    ]
  })
  steps.sort((a, b) => (b.started ?? 0) - (a.started ?? 0))
  const [last] = steps
  if (!last || run.tasks.some(atWork)) return []
  const task = lastToEnd(workedOn(run.tasks))
  const before = task ? Math.max(0, ...sessionSteps(task).map(endOf)) : 0
  return last.state === 'running' || endOf(last) > before ? steps : []
}

// currentStep is the step shown until the user picks another: the one at work now, else the newest.
export function currentStep(task: Task | null, steps: Execution[]): Execution | undefined {
  return steps.find((step) => step.id === task?.now?.execution) ?? steps.find((step) => step.state === 'running') ?? steps[0]
}

// stepVerdict is what the review of a step came to, null of a step that is none. The last review of a try is what forge
// took it for. One that came to its end and says nothing that forge can read has no clear verdict.
export function stepVerdict(step: Execution, task?: Task | null): string | null {
  if (step.role !== 'qa') return step.verdict
  const own = step.verdict ?? (step.state === 'done' && !step.exit_code && !step.infra_class ? 'UNKNOWN' : null)
  const last = task?.executions.findLast((one) => one.role === 'qa' && !one.shadow && !one.purpose && one.state === 'done' && one.attempt === step.attempt)
  return task && last?.id === step.id ? (verdictOn(task, step.attempt) ?? own) : own
}

// stepEnd is how a step ended, in a word; '' for one that simply did.
export function stepEnd(step: Execution, task?: Task | null): string {
  if (step.state === 'running') return 'at work'
  if (cutOff(step)) return 'cut off'
  if (step.timed_out) return 'out of time'
  if (step.infra_class) return 'stopped by the provider'
  const verdict = stepVerdict(step, task)
  if (verdict) return verdictLook(verdict).word
  return step.exit_code ? 'stopped with an error' : ''
}

// stepOption is a step in the picker: "Review of try 1, asks for changes".
export function stepOption(step: Execution, task?: Task | null): string {
  return [stepWords(step, task), stepEnd(step, task)].filter(Boolean).join(', ')
}
