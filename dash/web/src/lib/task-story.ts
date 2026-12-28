// What a task's page tells first: which task to show while none is picked, what happened to it in a sentence, each of
// its tries, and the ways on that forge takes for one that stopped.
import type { LampState } from '@/components/forge/states'
import { cutOff, type Execution, type Review, type RunDetail, type Task, type TaskDetail } from './forge'
import { whatBroke, whatHolds } from './next'
import { findTask, ownName, partsLeft, partsOf, triesOn, workedOn } from './parts'
import { splittingText } from './splits'
import { movedUnder } from './solo'
import { isBroken, isDone, judgedBy, taskThatStopped, verdictLook, verdictOn } from './status'
import { helpText, liftsAt, providerOf, stopText, toldBy } from './stops'
import { nowText, partsNow, taskTime } from './tasknow'
import { atWork, ofTheWhole, sessionSteps, startsAgain, stepEnd, stepVerdict, tryName } from './transcript'
import { counted, ended, joined, listed, quoted } from './words'

// taskToShow is the task, or the part of one, that a run's page is about while the user has picked none: one that asks
// something, one that broke, one that a planner splits, else the first at work or about to start again, or the one you had
// split, until its parts start. A run that simply waits or is done is about itself.
export function taskToShow(run: Pick<RunDetail, 'tasks' | 'split'>): Task | null {
  const all = workedOn(run.tasks)
  const found = taskThatStopped(all) ?? all.find((task) => task.splitting) ?? all.find(atWork) ?? all.find(startsAgain)
  if (found) return found
  const cut = findTask(run, run.split?.task ?? null)
  return cut && partsLeft(cut).length ? cut : null
}

export interface Story {
  text: string // whole sentences
  words?: string // the last words of what broke, as it said them
}

function howItWasDone(task: Task, solo: boolean): string {
  const tries = triesOn(task)
  const parts = partsOf(task).length
  if (task.unchanged) return 'It had nothing to change, and was taken as done.'
  if (task.accepted) return 'It is merged as it was, over what its review found.'
  if (task.status === 'NOCHANGES') return joined('It changed nothing.', toldBy('It', task.stopped ?? {}))!
  if (task.status === 'PASS') return solo ? 'It passed its review.' : 'It passed its review, and forge merges it next.'
  if (parts) return `It was split into ${parts} parts. ${parts === 2 ? 'Both' : 'All'} are in, and the whole passed its review${tries > 1 ? ` on try ${tries}` : ''}.`
  return tries > 1 ? `It passed its review on try ${tries}, and is merged.` : 'It passed its review and is merged.'
}

// neverRead is what a person kept for a next try that never came.
function neverRead({ steer_waiting: kept = [] }: Task): string {
  if (!kept.length) return ''
  if (kept.length > 1) return `It never read the ${kept.length} messages kept for its next try.`
  const text = kept[0].text?.trim().replace(/\s+/g, ' ')
  return `It never read what was kept for its next try${text ? `: ${quoted(ended(text))}` : '.'}`
}

// whatOff says of a task that was stopped by no fault of its own what stopped it, and when it goes on.
function whatOff({ status, infra }: Task, now: number, solo: boolean): string {
  if (status === 'INTERRUPTED') return solo ? 'It was cut off.' : 'It was cut off, and is taken up again when the run goes on.'
  if (!infra) return 'It was stopped by the provider.'
  const { cause, reset_at: lifts, needs_you, hint, harness } = infra
  const over = !!lifts && lifts <= now
  return ['It was stopped by the provider.', stopText(cause, providerOf(infra), over), needs_you ? helpText({ cause, hint, harness, lifts }, now) : !!lifts && !over && liftsAt(lifts, now)].filter(Boolean).join(' ')
}

// storyOf says where a task is, in sentences: what it does, what it waits for, or how it ended. solo: it is the one of a run
// of one task, which forge neither merges nor takes up again.
export function storyOf(task: Task, now: number, all: readonly Task[] = [], solo = false): Story {
  if (solo && task.status === 'INVALIDATED') return { text: movedUnder(task) }
  if (isBroken(task.status) || task.status === 'UNKNOWN' || task.status === 'INVALIDATED') {
    const { what, why, words } = whatBroke(task)
    return { text: [`It ${what}.`, why].filter(Boolean).join(' '), words }
  }
  if (isDone(task.status)) return { text: [howItWasDone(task, solo), neverRead(task)].filter(Boolean).join(' ') }
  if (task.splitting) return { text: splittingText(task.splitting, now) }
  const parts = partsNow(task)
  if (parts) {
    const { many, done, stuck, busy, cut } = parts
    const split = `It was split into ${many} parts${done ? `, and ${done === 1 ? 'one' : done} of them ${done === 1 ? 'is' : 'are'} done` : ''}.`
    if (stuck.length) return { text: [split, ...stuck.slice(0, 3).map((part) => `${ownName(part.id)} ${whatHolds(part)}.`)].join(' ') }
    const are = (some: readonly Task[], what: string) => some.length > 0 && `${listed(some.map((part) => ownName(part.id)))} ${some.length === 1 ? 'is' : 'are'} ${what}.`
    return { text: [split, are(busy, 'at work'), are(cut, 'being split in turn')].filter(Boolean).join(' ') }
  }
  if (task.status === 'INTERRUPTED' || (task.status === 'INFRA' && !task.waiting)) return { text: whatOff(task, now, solo) }
  const { text, code, detail, quiet, tasks, tone } = nowText(task, now, all)
  if (tasks?.length) {
    const broken = tasks.filter((t) => t.stopped).map((t) => ownName(t.id))
    const names = listed(tasks.map((t) => ownName(t.id)))
    const why = task.waiting?.kind === 'overlap' ? ', for they change the same files' : detail ? ` ${detail}` : ''
    return { text: `It waits for ${names}${why}.${broken.length ? ` ${listed(broken)} stopped.` : ''}` }
  }
  const line = tone === 'live' ? `${text}${detail ? ` (${detail})` : ''}` : [text, detail].filter(Boolean).join(': ')
  return { text: `${line}.${quiet ? ` Its log is ${quiet}.` : ''}`, words: code }
}

export interface Try {
  key: string
  n: number | null // null: no try of the task, but its merge
  name: string // inside a sentence: "try 2", "the merge", "the whole" for the parts of a task together
  spec: string | null
  lamp: LampState
  words: string
  findings: number
  repair?: string // what its reviewer repaired itself, and what became of that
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
  NOCHANGES: { lamp: 'hollow-green', words: 'changed nothing' },
  INVALIDATED: { lamp: 'hollow-amber', words: 'has no review that counts' },
  UNKNOWN: { lamp: 'hollow-amber', words: 'got no clear verdict' },
}

const WENT_IN = ['PASS', 'ACCEPTED', 'MERGED']

// howItEnded is what a try came to that has no verdict: what forge wrote down, else the step of it that broke, else
// nothing it left to review.
function howItEnded(task: Task, n: number, last: boolean, steps: Execution[]): { lamp: LampState; words: string } {
  if (last && task.status === 'NEEDS_INPUT') return { ...ENDED.NEEDS_INPUT, lamp: 'hollow-red' }
  // Its last word can be that a person took the work as it was: that does not say how the try ended.
  const status = task.attempts?.findLast((one) => one.attempt === n && !WENT_IN.includes(one.status))?.status ?? ''
  // It failed and no reviewer read it: there was nothing new to read.
  const empty = task.stopped?.why === 'empty' || task.unchanged
  if (last && task.stopped?.why === 'same') return { lamp: 'red', words: 'changed nothing new' }
  if (status === 'FAIL' || (last && empty && status !== 'NOCHANGES')) {
    const more = task.trail.some((one) => one.attempt < n && one.verdict)
    return { lamp: last && !task.unchanged ? 'red' : 'off', words: more ? 'changed nothing new' : 'changed nothing' }
  }
  const ended = ENDED[status]
  if (ended) return ended
  if (steps.some(cutOff)) return ENDED.INTERRUPTED
  const broke = steps.find((step) => step.timed_out || step.infra_class || (step.exit_code !== null && step.exit_code !== 0 && step.role !== 'task'))
  if (broke?.timed_out) return ENDED.TIMEOUT
  if (broke?.infra_class) return ENDED.INFRA
  if (broke) return ENDED.ERROR
  // forge writes down how a try ended, and has no word of one that a stop cut off between its steps.
  if (!last && task.attempts?.length) return ENDED.INTERRUPTED
  return { lamp: 'off', words: !last ? 'changed nothing' : isDone(task.status) ? 'had no review' : 'has no review yet' }
}

// triesOf are the tries of a task, the newest first, and among them what put its work together with the rest. While the
// parts of one that was split are worked on it has no try of its own: that comes with the review of them all together.
export function triesOf(task: Task, now: number): Try[] {
  const steps = sessionSteps(task).filter((step) => !step.shadow)
  const merges = steps.filter((step) => step.purpose === 'merge')
  const split = partsOf(task).length > 0
  const ran = split ? steps : task.executions
  const trails = split ? task.trail.filter((t) => t.verdict || ran.some((step) => step.attempt === t.attempt)) : task.trail
  const numbers = [...new Set([...trails.map((t) => t.attempt), ...ran.flatMap((e) => (e.attempt && !e.purpose ? [e.attempt] : []))])].sort((a, b) => b - a)
  const tries = numbers.map((n): Try => {
    const trail = trails.find((t) => t.attempt === n)
    const mine = ran.filter((step) => step.attempt === n && !step.purpose && !step.shadow)
    const whole = ofTheWhole({ attempt: n }, task)
    const newest = (role: string) => mine.filter((step) => step.role === role).sort((a, b) => (b.started ?? 0) - (a.started ?? 0))
    const latest = (role: string) => newest(role)[0]
    const running = mine.some((step) => step.state === 'running')
    const verdict = verdictOn(task, n)
    const end: { lamp: LampState; words: string } = running
      ? { lamp: 'amber', words: latest('qa')?.state === 'running' ? 'is in review' : 'is at work' }
      : task.status === 'INVALIDATED' && n === numbers[0]
        ? ENDED.INVALIDATED
        : verdict === 'PASS' || verdict === 'ACCEPTED'
          ? { lamp: verdictLook(verdict).lamp, words: 'passed its review' }
          : verdict === 'FAIL'
            ? { lamp: 'red', words: 'failed its review' }
            : howItEnded(task, n, n === numbers[0], mine)
    return {
      key: String(n),
      n,
      name: whole ? 'the whole' : tryName(n),
      spec: whole ? null : (trail?.dwarf ?? latest('dwarf')?.model?.spec ?? null),
      ...end,
      findings: trail?.findings?.confirmed ?? 0,
      // A second review of the same try may only have read what the first one repaired.
      repair: repairWords(newest('qa').find((step) => step.repair) ?? {}, 'Its reviewer'),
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
      name: tryName(null),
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

// stepLook is how a step of a task went. A dwarf that ended well is no success where its try failed.
export function stepLook(step: Execution, task: Task | null): { state: LampState; label: string } {
  const its = task && step.role === 'dwarf' && step.state !== 'running' ? triesOf(task, 0).find((one) => one.dwarf === step.id) : undefined
  if (its) return { state: its.lamp, label: its.words }
  const label = stepEnd(step, task) || 'done'
  if (step.state === 'running') return { state: 'amber', label }
  if (cutOff(step)) return { state: 'hollow-amber', label }
  if (step.timed_out) return { state: 'red', label }
  if (step.infra_class) return { state: 'hollow-amber', label }
  const verdict = stepVerdict(step, task)
  return { state: verdict ? verdictLook(verdict).lamp : step.exit_code ? 'red' : 'green', label }
}

// The ways on for one task that stopped: another try, with its model or with another, or its work as it stands, which is
// none for one that had nothing to change. What a person has to answer has a form of its own (lib/asks.ts), and what
// forge starts by itself needs none. One that asked instead of working may have nothing left to do: then it needs no
// answer either.
export type TaskWay = 'retry' | 'dwarf' | 'accept' | 'as-done'

const AGAIN = ['FAIL', 'UNKNOWN', 'TIMEOUT', 'ERROR', 'CONFLICT', 'INVALIDATED']

export function waysOn(task: Pick<Task, 'status' | 'waiting' | 'stopped'>): TaskWay[] {
  if (task.status === 'NEEDS_DECISION') return []
  if (task.status === 'NEEDS_INPUT') return task.stopped?.why === 'empty' ? ['as-done'] : task.stopped?.why === 'same' ? ['accept'] : []
  if (task.waiting?.kind === 'escalation') return ['retry', 'dwarf']
  if (!AGAIN.includes(task.status)) return []
  if (task.status === 'CONFLICT') return ['retry']
  if (task.stopped?.why === 'empty') return ['retry', 'dwarf', 'as-done']
  // forge takes the work over a reviewer's verdict.
  return task.status === 'FAIL' || task.status === 'UNKNOWN' ? ['retry', 'dwarf', 'accept'] : ['retry', 'dwarf']
}

// reviewVerdict is what one of a task's reviews came to, as forge took it.
export function reviewVerdict(review: Pick<Review, 'kind' | 'execution' | 'attempt' | 'verdict'>, task: Task): string | null {
  if (review.kind === 'shadow') return review.verdict
  const step = task.executions.find((one) => one.id === review.execution)
  return step ? stepVerdict(step, task) : (verdictOn(task, review.attempt) ?? review.verdict)
}

// repairWords is what a reviewer repaired by itself, and what became of that, in a sentence.
export function repairWords({ repair }: Pick<Execution, 'repair'>, who = 'It'): string | undefined {
  if (!repair) return undefined
  const what = `${who} repaired ${repair.findings > 1 ? `${repair.findings} findings` : repair.findings ? 'a finding' : 'what it found'} itself`
  if (!repair.taken) return ended(`${what}, but forge did not take that: ${repair.why}`)
  return `${what}${repair.lines ? `, in ${counted(repair.lines, 'line')}` : ''}.${repair.unread ? ' No other reviewer has read that yet.' : ''}`
}

// ownWord is a reviewer's own word in a sentence, where forge took its review for something else. Where forge did not take
// what it had repaired, that says why.
export function ownWord(step: Execution, judged: string | null): string | undefined {
  if (step.repair && !step.repair.taken) return undefined
  const own = stepVerdict(step)
  if (!own || own === judged) return undefined
  if (own === 'FAIL') return judged === 'ACCEPTED' ? 'It asked for changes, but for nothing that holds the work back.' : 'It asked for changes.'
  if (own === 'PASS') return judged === 'FAIL' ? 'It passed the work, but lists something that holds it back.' : 'It passed the work.'
  return 'It came to no clear verdict.'
}

export interface LastReview {
  title: string
  review: Review
}

// lastReview is the newest review of a task that found something, and what that means: what it asks for, or what it only
// noted on the way in. forge writes a review down a moment before the run says how its try went: until then the try is in
// review, and the one before it is the last.
export function lastReview(detail: TaskDetail | undefined, task: Task): LastReview | null {
  const isTold = (attempt: number | null) => !atWork(task) || attempt !== task.attempt || task.trail.some((entry) => entry.attempt === attempt && entry.verdict)
  const reviews = (detail?.reviews ?? []).filter((review) => review.kind !== 'shadow' && review.verdict && isTold(review.attempt))
  const review = reviews.reduce<Review | null>((last, one) => (!last || (one.attempt ?? 0) >= (last.attempt ?? 0) ? one : last), null)
  if (!review?.findings?.length) return null
  return { review, title: judgedBy(reviewVerdict(review, task) ?? '') === 'passed' ? 'What its review noted' : 'What its last review found' }
}
