// What a task's page tells first: which task to show while none is picked, what happened to it in a sentence, each of
// its tries, and the ways on that forge takes for one that stopped.
import type { LampState } from '@/components/forge/states'
import { cutOff, triesOn, type Execution, type Review, type RunDetail, type Task, type TaskDetail } from './forge'
import { whatBroke } from './next'
import { isBroken, isDone, taskThatStopped } from './status'
import { nowText, taskTime } from './tasknow'
import { atWork, sessionSteps, startsAgain } from './transcript'
import { listed, quoted } from './words'

// taskToShow is the task a run's page is about while the user has picked none: one that asks something, one that broke,
// else the first at work or about to start again. A run that simply waits or is done is about itself.
export function taskToShow(run: Pick<RunDetail, 'tasks'>): Task | null {
  return taskThatStopped(run.tasks) ?? run.tasks.find(atWork) ?? run.tasks.find(startsAgain) ?? null
}

export interface Story {
  text: string // whole sentences
  words?: string // the last words of what broke, as it said them
}

function howItWasDone(task: Task): string {
  const tries = triesOn(task)
  if (task.unchanged) return 'It had nothing to change, and was taken as done.'
  if (task.accepted) return 'It is merged as it was, over what its review found.'
  if (task.status === 'NOCHANGES') return 'It found nothing to change.'
  if (task.status === 'PASS') return 'It passed its review, and forge merges it next.'
  return tries > 1 ? `It passed its review on try ${tries}, and is merged.` : 'It passed its review and is merged.'
}

// neverRead is what a person kept for a next try that never came.
function neverRead({ steer_waiting: kept = [] }: Task): string {
  if (!kept.length) return ''
  if (kept.length > 1) return `It never read the ${kept.length} messages kept for its next try.`
  return `It never read what was kept for its next try${kept[0].text ? `: ${quoted(kept[0].text.trim().replace(/\s+/g, ' '))}` : ''}.`
}

// storyOf says where a task is, in sentences: what it does, what it waits for, or how it ended.
export function storyOf(task: Task, now: number, all: readonly Task[] = []): Story {
  if (isBroken(task.status) || task.status === 'UNKNOWN' || task.status === 'INVALIDATED') {
    const { what, why, words } = whatBroke(task)
    return { text: [`It ${what}.`, why].filter(Boolean).join(' '), words }
  }
  if (isDone(task.status)) return { text: [howItWasDone(task), neverRead(task)].filter(Boolean).join(' ') }
  const { text, code, detail, quiet, tasks, tone } = nowText(task, now, all)
  if (tasks?.length) {
    const broken = tasks.filter((t) => t.stopped).map((t) => t.id)
    const names = listed(tasks.map((t) => t.id))
    return { text: `It waits for ${names}${detail ? ', for they change the same files' : ''}.${broken.length ? ` ${listed(broken)} stopped.` : ''}` }
  }
  const line = tone === 'live' ? `${text}${detail ? ` (${detail})` : ''}` : [text, detail].filter(Boolean).join(': ')
  return { text: `${line}.${quiet ? ` Its log is ${quiet}.` : ''}`, words: code }
}

export interface Try {
  key: string
  n: number | null // null: no try of the task, but its merge
  spec: string | null
  lamp: LampState
  words: string
  findings: number
  time: number | null
  dwarf: string | null // the sessions to read
  qa: string | null
}

// ENDED is what a try came to that no review judged, as forge wrote it down when the try ended.
const ENDED: Record<string, { lamp: LampState; words: string }> = {
  NEEDS_INPUT: { lamp: 'off', words: 'asked a question' },
  INFRA: { lamp: 'hollow-amber', words: 'was stopped by the provider' },
  INTERRUPTED: { lamp: 'hollow-amber', words: 'was cut off' },
  TIMEOUT: { lamp: 'red', words: 'ran out of time' },
  ERROR: { lamp: 'red', words: 'stopped with an error' },
  BOUNCED: { lamp: 'red', words: 'was sent back before a review' },
  INCOMPLETE: { lamp: 'red', words: 'left it unfinished' },
  CUTOFF: { lamp: 'red', words: 'ran out of room to finish' },
  NOCHANGES: { lamp: 'green', words: 'found nothing to change' },
}

// howItEnded is what a try came to that has no verdict: what forge wrote down, else the step of it that broke, else
// nothing it left to review.
function howItEnded(task: Task, n: number, last: boolean, steps: Execution[]): { lamp: LampState; words: string } {
  if (last && task.status === 'NEEDS_INPUT') return { ...ENDED.NEEDS_INPUT, lamp: 'hollow-red' }
  const status = task.attempts?.findLast((one) => one.attempt === n)?.status ?? ''
  // It failed and no reviewer read it: there was nothing new to read.
  const empty = task.stopped?.why === 'empty' || task.unchanged
  if (last && task.stopped?.why === 'same') return { lamp: 'red', words: 'changed nothing new' }
  if (status === 'FAIL' || (last && empty)) return { lamp: last && !task.unchanged ? 'red' : 'off', words: 'changed nothing' }
  const ended = ENDED[status]
  if (ended) return ended
  if (steps.some(cutOff)) return ENDED.INTERRUPTED
  const broke = steps.find((step) => step.timed_out || step.infra_class || (step.exit_code !== null && step.exit_code !== 0 && step.role !== 'task'))
  if (broke?.timed_out) return ENDED.TIMEOUT
  if (broke?.infra_class) return ENDED.INFRA
  if (broke) return ENDED.ERROR
  return { lamp: 'off', words: last ? 'has no review yet' : 'changed nothing' }
}

// triesOf are the tries of a task, the newest first, and among them what put its work together with the rest.
export function triesOf(task: Task, now: number): Try[] {
  const steps = sessionSteps(task).filter((step) => !step.shadow)
  const merges = steps.filter((step) => step.purpose === 'merge')
  const numbers = [...new Set([...task.trail.map((t) => t.attempt), ...task.executions.flatMap((e) => (e.attempt && !e.purpose ? [e.attempt] : []))])].sort((a, b) => b - a)
  const tries = numbers.map((n): Try => {
    const trail = task.trail.find((t) => t.attempt === n)
    const mine = task.executions.filter((step) => step.attempt === n && !step.purpose && !step.shadow)
    const latest = (role: string) => mine.filter((step) => step.role === role).sort((a, b) => (b.started ?? 0) - (a.started ?? 0))[0]
    const running = mine.some((step) => step.state === 'running')
    const end: { lamp: LampState; words: string } = running
      ? { lamp: 'amber', words: latest('qa')?.state === 'running' ? 'is in review' : 'is at work' }
      : trail?.verdict === 'PASS'
        ? { lamp: 'green', words: 'passed its review' }
        : trail?.verdict === 'FAIL'
          ? { lamp: 'red', words: 'failed its review' }
          : howItEnded(task, n, n === numbers[0], mine)
    return {
      key: String(n),
      n,
      spec: trail?.dwarf ?? latest('dwarf')?.model?.spec ?? null,
      ...end,
      findings: trail?.findings?.confirmed ?? 0,
      time: taskTime({ executions: mine, status: task.status }, now),
      dwarf: latest('dwarf')?.id ?? null,
      qa: latest('qa')?.id ?? null,
    }
  })
  if (!merges.length) return tries
  const [fix, read] = [merges.find((step) => step.role === 'dwarf'), merges.find((step) => step.role === 'qa')]
  const running = merges.some((step) => step.state === 'running')
  return [
    {
      key: 'merge',
      n: null,
      spec: fix?.model?.spec ?? null,
      ...(running
        ? { lamp: 'amber' as const, words: 'settles a conflict' }
        : task.status === 'CONFLICT'
          ? { lamp: 'red' as const, words: 'could not settle the conflict' }
          : { lamp: 'green' as const, words: 'settled a conflict' }),
      findings: 0,
      time: taskTime({ executions: merges, status: task.status }, now),
      dwarf: fix?.id ?? null,
      qa: read?.id ?? null,
    },
    ...tries,
  ]
}

// The ways on for one task that stopped: another try, with its model or with another, or its work as it stands, which is
// none for one that had nothing to change. What a person has to answer has a form of its own (lib/asks.ts), and what
// forge starts by itself needs none.
export type TaskWay = 'retry' | 'dwarf' | 'accept' | 'as-done'

const AGAIN = ['FAIL', 'UNKNOWN', 'TIMEOUT', 'ERROR', 'CONFLICT', 'INVALIDATED']

export function waysOn(task: Pick<Task, 'status' | 'waiting' | 'stopped'>): TaskWay[] {
  if (task.status === 'NEEDS_DECISION') return []
  if (task.waiting?.kind === 'escalation') return ['retry', 'dwarf']
  if (!AGAIN.includes(task.status)) return []
  if (task.status === 'CONFLICT') return ['retry']
  if (task.stopped?.why === 'empty') return ['retry', 'dwarf', 'as-done']
  // forge takes the work over a reviewer's verdict.
  return task.status === 'FAIL' || task.status === 'UNKNOWN' ? ['retry', 'dwarf', 'accept'] : ['retry', 'dwarf']
}

export interface LastReview {
  title: string
  review: Review
}

// lastReview is the newest review of a task that found something, and what that means: what it asks for, or what it only
// noted on the way in.
export function lastReview(detail: TaskDetail | undefined): LastReview | null {
  const reviews = (detail?.reviews ?? []).filter((review) => review.kind !== 'shadow' && review.verdict)
  const review = reviews.reduce<Review | null>((last, one) => (!last || (one.attempt ?? 0) >= (last.attempt ?? 0) ? one : last), null)
  if (!review?.findings?.length) return null
  return { review, title: review.verdict === 'PASS' ? 'What its review noted' : 'What its last review found' }
}
