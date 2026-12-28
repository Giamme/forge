// A run of one task (`forge solo`: what /forge "goal" makes in an agent's session). Its dwarf works in the user's own files,
// one review reads what it changed, and forge commits nothing: the change lies there, theirs to look at and to commit.
// Here is what comes next on such a run (lib/next.ts asks) and where it is on its way (for the run page's stages).
import { working, type Execution, type RunDetail, type RunLanding, type RunSummary, type Task } from './forge'
import { notesInWords, pictured, unseenInWords, type Note } from './looks'
import type { Act, Next } from './next'
import { foundIn, foundWords, sizeOf } from './results'
import type { Stage, StageOf } from './stage'
import { helpText, liftsAt, providerOf, signInTo, stopText, toldBy } from './stops'
import { joined, upper } from './words'

// No planner made a plan of it, and nobody had to approve one.
export const SOLO_STAGES: readonly Stage[] = ['goal', 'work', 'review', 'shipped']

type Landing = RunLanding | null | undefined

// lastStep is what worked on it last, its dwarf or its reviewer; null while neither has begun.
const lastStep = (task: Pick<Task, 'executions'>): Execution | null => task.executions.findLast((step) => !step.shadow && (step.role === 'dwarf' || step.role === 'qa')) ?? null

// movedUnder says of a task whose files changed when they should not have what that means for its review.
export const movedUnder = (task: Pick<Task, 'executions'>): string =>
  lastStep(task)?.role === 'qa' ? 'Files changed while the review read them, so it does not count.' : 'Files changed before the review began, so there was none.'

const well = (step: Execution) => step.state === 'done' && step.exit_code === 0

const CHANGES: Act = { do: 'see', tab: 'changes', label: 'See the changes' }
const FINDINGS: Act = { do: 'see', tab: 'changes', label: 'See its findings', findings: true }
const COMMIT: Act = { do: 'commit' }
const TYPED = 'A terminal opens with the line typed for you.'
const AGAIN = 'To go on, start it again where you started it.'

// whereItIs says what became of a change that is whole: it is in your files, or committed, or in neither any more. It says
// "the change" after a sentence about somebody else.
function whereItIs(landing: Landing, it = 'it'): string {
  if (landing?.gone) return 'Its repository is not where it was.'
  const { has, dirty, change, branch } = landing ?? {}
  if (has) return branch ? `${upper(it)} is in ${branch}.` : `${upper(it)} is committed.`
  if (has === false && dirty) {
    if (!dirty.total) return `${upper(it)} is not in your files any more.`
    if (change && dirty.total < change.files) return `${dirty.total} of its ${change.files} files ${dirty.total === 1 ? 'is' : 'are'} not committed yet.`
    return `${upper(it)} is in your files, not committed yet.`
  }
  return `forge left ${it} in your files, and committed nothing.` // git did not say, or an older forge does not ask it
}

// whatThereIs says the same of what a dwarf changed that was cut short.
function whatThereIs(landing: Landing): string {
  if (landing?.gone) return 'Its repository is not where it was.'
  const { has, dirty, change, branch } = landing ?? {}
  if (!change) return 'What it may have changed is in your files, and nobody has reviewed it.'
  if (!change.files) return 'It had changed nothing yet.'
  if (dirty && !dirty.total && !has) return 'What it had changed is not in your files any more.'
  return `What it changed so far is ${has && branch ? `in ${branch}` : 'in your files'}, and nobody has reviewed it: ${sizeOf(change)}`
}

// nextOfSolo is what comes next on a run of one task; null when there is nothing to say. landing is what became of its
// change, once it has ended: null when git or forge cannot say. notes is what stands out on its pages.
export function nextOfSolo(run: RunDetail, now: number, landing: Landing, notes: readonly Note[] = []): Next | null {
  const [task] = run.tasks
  if (!task) return null
  const step = lastStep(task)
  const review = step?.role === 'qa' // what the dwarf wrote is whole then
  if (working(run)) {
    // A run of an older forge names no process that could be told to end.
    const also: Act[] = run.at_work ? [{ do: 'stop-work' }] : []
    return review
      ? { lamp: 'amber', text: 'Its reviewer reads the change.', why: 'Leave your files as they are until the review is done. It does not count when they change meanwhile.', also }
      : { lamp: 'amber', text: 'Its dwarf works in your own files.', why: 'Leave them as they are until its review is done. What you change meanwhile counts as its work.', also }
  }

  const change = landing?.change
  const size = change?.files ? sizeOf(change) : undefined
  const lies = !!landing?.dirty?.total && !landing.has
  const commit = lies ? [COMMIT] : []
  const changes = change?.files === 0 ? [] : [CHANGES]
  const read = (label: string): Act[] => (step ? [{ do: 'read', task: task.id, step: step.id, label }] : [])
  // The first key is the way on, the others stand beside it.
  const keys = (...acts: Act[]) => ({ act: acts[0], also: acts.slice(1) })
  const found = foundWords(foundIn(task))
  const whole = joined(whereItIs(landing, 'the change'), size)
  // What stopped a dwarf leaves a part of its work, what stopped a reviewer the whole of it.
  const stopped = (why?: string | false | null, ...first: Act[]): Pick<Next, 'why' | 'act' | 'also'> =>
    review
      ? { why: joined(why, 'Nobody has reviewed the change.', whereItIs(landing), size), ...keys(...first, ...changes, ...commit) }
      : { why: joined(why, step && whatThereIs(landing), AGAIN), ...keys(...first, ...(step ? changes : []), ...(step && !well(step) && task.status === 'ERROR' ? read('See its session') : [])) }

  switch (task.status) {
    case 'PASS':
      return {
        lamp: 'green',
        text: `The change passed its review. ${whereItIs(landing)}`,
        why: joined(found && `Its reviewer ${found}.`, notesInWords(notes), unseenInWords(run), size, lies && TYPED),
        ...keys(...commit, found ? FINDINGS : CHANGES, ...(pictured(run).length ? [{ do: 'look' } as const] : [])),
      }
    case 'FAIL':
      return { lamp: 'red', text: 'The change failed its review.', why: joined(found && `The reviewer ${found}.`, whole), ...keys(FINDINGS, ...commit) }
    case 'NOCHANGES':
      return {
        lamp: 'hollow-green',
        text: 'Its dwarf ended without changing anything.',
        why: toldBy('It', task.stopped ?? {}) ?? 'Its work may be in the code already.',
        ...keys(...read('Read all it said')),
      }
    case 'UNKNOWN':
      if (!review) return { lamp: 'hollow-amber', text: 'forge did not write down how the run ended.', why: whatThereIs(landing), ...keys(...changes) }
      return { lamp: 'hollow-amber', text: 'The review has no clear verdict.', why: whole, ...keys(...read('Read the review'), ...changes, ...commit) }
    case 'INVALIDATED':
      return {
        lamp: 'hollow-amber',
        text: movedUnder(task),
        why: whole,
        ...keys(...changes, ...commit),
      }
    case 'INFRA': {
      const { infra } = task
      if (!infra) return { lamp: 'hollow-amber', text: 'The provider stopped the run.', ...stopped() }
      const lifts = infra.reset_at
      const account = signInTo(infra.cause, infra.harness)
      return {
        lamp: infra.needs_you ? 'hollow-red' : 'hollow-amber',
        text: stopText(infra.cause, providerOf(infra), !!lifts && lifts <= now),
        ...stopped(infra.needs_you ? helpText({ ...infra, lifts }, now) : !!lifts && lifts > now && liftsAt(lifts, now), ...(account ? [{ do: 'sign-in' as const, harness: account }] : [])),
      }
    }
    case 'TIMEOUT':
      return { lamp: 'red', text: `Its ${review ? 'reviewer' : 'dwarf'} ran out of time.`, ...stopped() }
    case 'ERROR':
      return {
        lamp: 'red',
        text: !step ? 'The run could not start.' : well(step) ? 'The run stopped with an error.' : `Its ${review ? 'reviewer' : 'dwarf'} stopped with an error.`,
        words: task.stopped?.said ?? undefined,
        ...stopped(),
      }
    case 'INTERRUPTED':
      return {
        lamp: 'hollow-amber',
        text: !step ? 'The run was cut off before its work began.' : well(step) ? 'The run was cut off.' : `Its ${review ? 'reviewer' : 'dwarf'} was cut off.`,
        ...stopped(),
      }
  }
  return null
}

const AT: Record<string, Pick<StageOf, 'alert'> & { note: string }> = {
  INFRA: { note: 'stopped', alert: false },
  TIMEOUT: { note: 'out of time', alert: true },
  ERROR: { note: 'stopped', alert: true },
  INTERRUPTED: { note: 'cut off', alert: false },
}

// soloStage is where it is: at its work, at its review, or on its way into a commit. The run list has only its status.
export function soloStage(run: Pick<RunSummary, 'counts'>, task: Task | undefined, landing: Landing): StageOf {
  const status = task?.status ?? Object.keys(run.counts).find((word) => run.counts[word] > 0) ?? ''
  const review = !!task && lastStep(task)?.role === 'qa'
  switch (status) {
    case 'RUNNING':
      return review ? { stage: 'review', note: 'under review', alert: false } : { stage: 'work', alert: false }
    case 'PASS':
      if (landing?.has) return { stage: 'shipped', alert: false }
      return { stage: 'shipped', note: landing?.dirty?.total === 0 ? 'not in your files' : 'to commit', alert: false }
    case 'FAIL':
      return { stage: 'review', note: 'failed', alert: true }
    case 'NOCHANGES':
      return { stage: 'work', note: 'changed nothing', alert: false }
    case 'UNKNOWN':
      return review ? { stage: 'review', note: 'no clear verdict', alert: false } : { stage: 'work', alert: false }
    case 'INVALIDATED':
      return { stage: 'review', note: review ? 'does not count' : 'did not begin', alert: false }
  }
  return { stage: review ? 'review' : 'work', ...(AT[status] ?? { alert: false }) }
}
