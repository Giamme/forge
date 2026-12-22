// A dwarf's or a reviewer's transcript as the Session panel prints it: one line per thing it said or
// did, a label in the left column (as a terminal session would read) and the text beside it. Also which
// of a task's steps the panel shows, and what its steer line can do.
import { relPath } from './conversation'
import type { Execution, RunDetail, Task, Transcript, TranscriptEvent } from './forge'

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
  const role = transcript.role === 'qa' ? 'qa' : transcript.role
  const lines = events.slice(from).flatMap((event, i) => eventLines(event, from + i, role, [transcript.repo]))
  return { lines, earlier: from }
}

// ---- the steps of a task

const ROLE_WORD: Record<string, string> = { dwarf: 'dwarf', qa: 'QA' }

function roleWord(step: Execution): string {
  return `${step.shadow ? 'shadow ' : ''}${ROLE_WORD[step.role] ?? step.role}`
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

// taskToRead is the task whose agent a panel reads while the user has picked none: the first at work, in the
// plan's order so that it does not jump about, else the one whose agent ended last.
export function taskToRead(run: Pick<RunDetail, 'tasks'>): Task | null {
  const busy = run.tasks.find(atWork)
  if (busy) return busy
  let last: Task | null = null
  let latest = 0
  for (const task of run.tasks) {
    for (const step of sessionSteps(task)) {
      const at = step.ended ?? step.started ?? 0
      if (at > latest) {
        latest = at
        last = task
      }
    }
  }
  return last
}

// currentStep is the step shown until the user picks another: the one at work now, else the newest.
export function currentStep(task: Task, steps: Execution[]): Execution | undefined {
  return steps.find((step) => step.id === task.now?.execution) ?? steps.find((step) => step.state === 'running') ?? steps[0]
}

// stepName is a step as the panel names it: "tests · dwarf".
export function stepName(task: string, step: Execution): string {
  return `${task} · ${roleWord(step)}`
}

// stepOption is a step in the picker: "attempt 2 · dwarf · running".
export function stepOption(step: Execution): string {
  const end =
    step.state === 'running'
      ? 'running'
      : step.state === 'orphaned'
        ? 'stopped'
        : (step.verdict ?? (step.timed_out ? 'timed out' : step.exit_code ? `exit ${step.exit_code}` : 'done'))
  return [step.attempt ? `attempt ${step.attempt}` : null, roleWord(step), end].filter(Boolean).join(' · ')
}

// ---- the steer line (forge control steer, #134 and #252)

export const STEER_MAX = 8000 // characters in one message (forge-control STEER_MAX)
export const STEER_QUEUE = 20 // messages forge keeps waiting at once for one task (STEER_QUEUE)
const LIVE_HARNESSES = ['claude', 'openclaude'] // the implementers that take a message while they run

export interface Steer {
  waiting: number // messages waiting for the next attempt
  sending: number // messages on their way to the running attempt
  live: number | null // the attempt whose implementer takes messages now
  queueFull: boolean
  sendFull: boolean
  why: string // where Send now goes, or why it cannot
}

export function steerOf(task: Task): Steer {
  const waiting = task.steer_waiting?.length ?? 0
  const sending = task.steer_sending?.length ?? 0
  const live = task.steer_live ?? null
  const dwarf = task.executions.find((step) => step.role === 'dwarf' && !step.shadow && step.state === 'running')
  const harness = dwarf?.model?.harness ?? null
  const why =
    live !== null
      ? `Send now reaches attempt ${live}'s implementer at its next tool call.`
      : !dwarf
        ? 'No implementer runs now: Queue gives the message to the next attempt.'
        : harness && !LIVE_HARNESSES.includes(harness)
          ? `Send now reaches a running claude or openclaude implementer; this one runs on ${harness}. Queue gives the message to its next attempt.`
          : 'This implementer takes no messages now. Queue gives the message to its next attempt.'
  return { waiting, sending, live, queueFull: waiting >= STEER_QUEUE, sendFull: sending >= STEER_QUEUE, why }
}
