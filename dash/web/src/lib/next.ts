// What comes next on a run: what happened, in one sentence, why, and the key that goes on from there. The run page
// says it under the run's stages (panels/run-next.tsx), Needs you for a run that stopped (panels/needs-you.tsx). It
// is a pure function of the run's details and, for one that is done, of where its work would go and of the runs that go
// on from it.
//
// Only the first thing that holds the run back is said: a task that asks, then what broke, then what is left to do,
// then the checks, the final review and the way into the user's branch.
import type { LampState } from '@/components/forge/states'
import { NO_CHAIN, type Chain, type Link } from './chain'
import { finalVerdict, working, type RunDetail, type RunLanding, type TakeIn, type Task, type Verification } from './forge'
import { findTask, partsLeft, triesOn, withParts } from './parts'
import { notesInWords, pictured, unseenInWords, type Note } from './looks'
import { letThrough } from './reach'
import { foundIn, foundWords, leftToYou, said, sizeOf } from './results'
import { bareOf, branchesIn, failText, inText, triedText, waitingOf } from './run-repos'
import { nextOfSolo } from './solo'
import { splitSaid } from './splits'
import { allDone, countTasks, isDone, judged, taskLook, verdictOn } from './status'
import { HARNESSES, helpText, lastWord, liftsAt, providerOf, signInTo, stopText, toldBy } from './stops'
import { counted, joined, listed, quoted } from './words'

// What a key does. go-on starts the run again (forge handoff resume), after each task of retry was made ready for
// another try; see shows one of the run page's tabs, task one of its tasks, plan the plan in New run (of another run
// when it names one). fix and follow-up open New run on a goal that goes on from the run: written for what failed, or
// yours to write. A fix is of the run's checks, of those of the user's branch and the run together, or of its final review.
export type Act =
  | { do: 'plan'; label: string; run?: string }
  | { do: 'fix'; of: Fix }
  | { do: 'follow-up' }
  | { do: 'next-stage' }
  | { do: 'run'; run: string; label: string }
  | { do: 'go-on'; retry: string[] }
  | { do: 'as-done'; tasks: string[] } // tasks with nothing to change: done without one
  | { do: 'settle'; group: string } // a review of several tasks at once: who has to change, or the review once more
  | { do: 'alone'; group: string } // a review for each of them instead
  | { do: 'carry-on' } // a live run that starts nothing new (forge control resume)
  | { do: 'stop-work' } // the checks, a review or a way into your branch, while no task is at work
  | { do: 'stop-split' } // the planner that splits a task, and nothing else of the run
  | { do: 'checks' }
  | { do: 'review' }
  | { do: 'take-in' }
  | { do: 'by-hand' } // a terminal with the merge typed
  | { do: 'catch-up' } // a terminal with the line that brings the user's branch up to date with the server's, which has the work
  | { do: 'commit' } // a terminal with the line that commits what a run of one task left in your files
  | { do: 'sign-in'; harness: string } // a terminal with the harness's own command for it
  | { do: 'see'; tab: 'verification' | 'changes'; label: string; findings?: boolean }
  | { do: 'look' } // the pictures that forge took of its pages
  | { do: 'read'; task: string; step: string; label: string } // what its dwarf or its reviewer said and did
  | { do: 'task'; task: string }

export type Fix = 'checks' | 'together' | 'review'

export interface Next {
  lamp: LampState
  text: string // what happened: a whole sentence
  why?: string // the reason, or what it depends on
  words?: string // the last words of what broke, as it said them
  ask?: string // the task whose question, decision or step is answered right here
  since?: number | null // work in progress: when it began
  tried?: number // a try that came to this: when it was, for another one may come to the same
  act?: Act
  held?: boolean // the key waits: why says what to do first
  also: Act[]
}

// some names a few things, and how many more there are.
const some = (names: readonly string[], total = names.length) => (total <= 3 ? listed(names) : `${names.slice(0, 2).join(', ')} and ${total - 2} more`)

// ---- the tasks

const BROKEN = new Set(['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'UNKNOWN', 'INVALIDATED', 'STALE'])
const ASKS: Record<string, string> = { NEEDS_INPUT: 'has a question', NEEDS_DECISION: 'waits for your decision', EXTERNAL: 'is a step outside forge' }

// heldUp are these tasks and the ones that wait, one after the other, on any of them. One that was split waits for its
// parts, and one whose review wants a file of another task changed waits for that one.
function heldUp(all: readonly Task[], ids: readonly string[]): ReadonlySet<string> {
  const held = new Set(ids)
  for (let grown = true; grown; ) {
    grown = false
    for (const task of all) {
      const on = [...task.deps, ...partsLeft(task).map((part) => part.id), ...(task.status === 'AWAITING' ? (task.waiting?.on ?? []) : [])]
      if (held.has(task.id) || !on.some((id) => held.has(id))) continue
      held.add(task.id)
      grown = true
    }
  }
  return held
}

// waitLine names the tasks that wait on any of these. That the task they are a part of does goes without saying.
function waitLine(all: readonly Task[], ids: readonly string[]): string | null {
  const held = heldUp(all, ids)
  const waits = all.map((task) => task.id).filter((id) => held.has(id) && !ids.some((one) => one === id || one.startsWith(`${id}/`)))
  if (!waits.length) return null
  return `${waits.length > 3 ? `${waits.length} tasks` : listed(waits)} ${waits.length === 1 ? 'waits' : 'wait'} for ${ids.length === 1 ? 'it' : 'them'}.`
}

const OFF: Record<string, string> = { INTERRUPTED: 'was cut off', INFRA: 'was stopped by the provider' }

// whatHolds says why a task stopped, or that it asks something, in words that go on after its name.
export const whatHolds = (task: Task): string => ASKS[task.status] ?? OFF[task.status] ?? whatBroke(task).what

// whatBroke is what stopped a task by itself: words that go on after its name, or after the names of the many that it
// stopped, the reason, and its last words.
export function whatBroke(task: Task, many = false): { what: string; why?: string; words?: string } {
  const its = many ? 'their' : 'its'
  const model = task.stopped && toldBy('Its model', task.stopped)
  switch (task.status) {
    case 'CONFLICT': {
      const { files = [], said } = task.stopped ?? {}
      // git said no, and no file conflicts: the disk is full, say.
      if (!files.length && said) return { what: `${many ? 'are' : 'is'} ready, but git could not merge ${many ? 'them' : 'it'}`, words: said }
      const [is, it, apart] = many ? ['are', 'them', ', and their models could not bring them together'] : ['is', 'it', ', and its model could not bring the two together']
      return {
        what: `${is} ready, but work merged before ${it} changed the same lines${task.stopped?.tried ? apart : ''}`,
        why: files.length ? `In ${some(files)}.` : undefined,
      }
    }
    case 'ERROR':
      return { what: 'stopped with an error', words: task.stopped?.said ?? undefined }
    case 'TIMEOUT':
      return { what: 'ran out of time' }
    case 'UNKNOWN':
      return { what: 'got a review with no clear verdict' }
    case 'INVALIDATED':
      return { what: `changed after ${its} review and ${many ? 'need' : 'needs'} a new one` }
    case 'STALE':
      return { what: many ? 'were changed while they were at work, and start over' : 'was changed while it was at work, and starts over' }
  }
  const tries = triesOn(task)
  if (task.stopped?.why === 'empty') return { what: `ended without changing anything${tries > 1 && !many ? `, after ${tries} tries` : ''}`, why: model ?? 'Its work may be in the code already.' }
  if (task.stopped?.why === 'same') return { what: `changed nothing new on ${many ? 'their last try' : `the last of its ${tries} tries`}`, why: model }
  const found = foundWords(foundIn(task))
  const failed = new Set(task.trail.map((entry) => entry.attempt).filter((n) => verdictOn(task, n) === 'FAIL')).size
  return {
    what: `failed ${its} review${failed > 1 ? ` ${failed === 2 ? 'twice' : `${failed} times`}` : ''}`,
    why: found && `The reviewer ${found}.`,
  }
}

// ---- what comes next

// driverOf is the agent session that drives the run (forge handoff), when it is not this app: going on takes the run
// from it.
export function driverOf(run: Pick<RunDetail, 'handoff'>): { harness: string; last_seen: number } | null {
  const driver = run.handoff?.driver
  return driver && !driver.stale && driver.harness !== 'forge-dash' ? { harness: HARNESSES[driver.harness] ?? driver.harness, last_seen: driver.last_seen } : null
}

// atChecks: the tasks of the run are over and its checks run. It takes no request then: they have to stop for one.
export const atChecks = (run: Pick<RunDetail, 'at_work' | 'scheduler' | 'verification'>) =>
  run.at_work?.command === 'run' && !run.scheduler?.live && run.verification?.state === 'running'

// getsReady: forge makes the run's own copy of the repository and sets it up, as .forge/setup says: npm ci, say. No task
// began since the run was started.
const getsReady = (run: RunDetail) =>
  run.at_work?.command === 'run' && !run.scheduler?.live && !atChecks(run) && !withParts(run.tasks).some((task) => task.executions.some((step) => (step.started ?? 0) >= (run.at_work?.at ?? 0)))
const MOMENT = 4 // seconds that takes for most, so that nothing need be said of it

// What a command of forge's own does to the whole run, in progress.
const DOING: Record<string, { text: string; why?: string }> = {
  review: { text: 'The final review reads the whole run.' },
  verify: { text: 'The checks run on the whole run.' },
  integrate: { text: 'The run is being taken into your branch.', why: 'The checks run on both together first.' },
  retry: { text: 'A task is being made ready for another try.' },
  accept: { text: 'A task is being merged as it is.' },
}

const STOPPABLE = new Set(['review', 'verify', 'integrate']) // the others are done in a moment

function asks(all: readonly Task[], asking: Task[]): Next {
  const [first] = asking
  const more = asking.length - 1
  return {
    lamp: 'hollow-red',
    text: `${first.id} ${ASKS[first.status]}.`,
    why: joined(waitLine(all, [first.id]), more > 0 && `${counted(more, 'more task')} ${more === 1 ? 'waits' : 'wait'} for you after it.`),
    ask: first.id,
    also: [],
  }
}

function broke(run: RunDetail, all: readonly Task[], broken: Task[]): Next {
  const ids = broken.map((task) => task.id)
  // Without a verdict, or with one that does not count, nobody said that anything is wrong with the work.
  const lamp: LampState = broken.some((task) => taskLook(task).lamp === 'red') ? 'red' : 'hollow-amber'
  const next = { lamp, act: { do: 'go-on', retry: ids } as Act }
  // To take them as done is to say more than forge knows, so it stands beside another try.
  const nothing = broken.every((task) => task.stopped?.why === 'empty')
  const asDone: Act[] = nothing ? [{ do: 'as-done', tasks: ids }] : []
  const waits = waitLine(all, ids)
  const held = heldUp(all, ids)
  const rest = working(run) && all.some((task) => !held.has(task.id) && !isDone(task.status)) && 'The rest of the run goes on.'
  if (broken.length === 1) {
    const { what, why, words } = whatBroke(broken[0])
    return { ...next, text: `${ids[0]} ${what}.`, why: joined(why, waits, rest), words, also: [...asDone, { do: 'task', task: ids[0] }] }
  }
  const each = broken.map((task) => whatBroke(task))
  // What is the same for all of them is said once.
  const [together, ...others] = broken.map((task) => whatBroke(task, true).what)
  const same = others.every((what) => what === together)
  // Where they collide, too; what a review counted is each one's own.
  const where = new Set(each.map(({ why }, i) => (broken[i].status === 'CONFLICT' ? why : undefined)))
  const text = same ? `${some(ids)} ${together}.` : ids.length === 2 ? `${ids[0]} ${each[0].what}, and ${ids[1]} ${each[1].what}.` : `${some(ids)} did not get through.`
  const why = nothing ? 'Their work may be in the code already.' : where.size === 1 && [...where][0]
  return { ...next, text, why: joined(why, waits, rest), words: each.find(({ words }) => words)?.words, also: asDone }
}

// groupStuck is a review of several tasks at once that forge cannot end by itself: its tasks stay as they are until
// somebody acts. forge gives each a review of its own instead once nothing works on the run.
function groupStuck(run: RunDetail): Next | null {
  for (const group of run.groups ?? []) {
    if (group.review !== 'group' || group.merged) continue
    const name = quoted(group.title ?? group.id)
    const busy = working(run)
    const alone: Act | undefined = busy ? undefined : { do: 'alone', group: group.id }
    switch (group.status) {
      case 'NEEDS_DECISION': {
        const [first] = group.asks ?? []
        if (!group.decision?.includes('ambiguous'))
          return { lamp: 'hollow-red', text: `${name} is too much for one review.`, why: busy ? 'The rest of the run goes on first.' : 'Each of its tasks can have a review of its own.', act: alone, also: [] }
        return {
          lamp: 'hollow-red',
          text: `The review of ${name} waits for your decision.`,
          why: 'What it found lies outside the files of these tasks, so forge cannot tell which of them has to change.',
          words: first && joined(first.location && `${first.location}:`, said(first)),
          act: { do: 'settle', group: group.id },
          also: alone ? [alone] : [],
        }
      }
      case 'CONFLICT':
        return {
          lamp: 'red',
          text: `The tasks of ${name} changed the same lines, so one review cannot read them together.`,
          why: busy ? 'The rest of the run goes on first.' : 'Each can have a review of its own.',
          act: alone,
          also: [],
        }
      case 'UNKNOWN':
      case 'ERROR':
        // A run at work leaves it as it is: the next start reviews it again.
        return {
          lamp: group.status === 'ERROR' ? 'red' : 'hollow-amber',
          text: `The review of ${name} ${group.status === 'ERROR' ? 'stopped with an error' : 'has no clear verdict'}.`,
          why: busy ? 'The rest of the run goes on first.' : 'Its tasks stay as they are.',
          words: group.said ?? undefined,
          act: busy ? undefined : { do: 'settle', group: group.id },
          also: [],
        }
    }
  }
  return null
}

// splits is a task that you had split, until its parts are at work: the planner reads it, beside the rest of the run or
// alone, then the run takes what it wrote.
function splits(run: RunDetail): Next | null {
  const { split } = run
  if (split?.state !== 'working') return null
  if (!findTask(run, split.task)?.splitting) return { lamp: 'amber', text: `The run goes on with the parts of ${split.task}.`, why: 'Each gets a model and a review of its own.', also: [] }
  return {
    lamp: 'amber',
    text: `The planner splits ${split.task} into parts.`,
    why: run.scheduler?.live ? 'The rest of the run goes on beside it.' : 'It reads the code first. The run goes on by itself then.',
    since: split.at,
    also: [{ do: 'stop-split' }],
  }
}

const SPLITS = new Set(['split', 'retry']) // the commands that work on the plan for one: the planner's, and the one that hands the parts over

// atWork is what holds up a live run, or null while it simply goes on.
function atWork(run: RunDetail, now: number): Next | null {
  const checks = atChecks(run)
  if (checks || allDone(run)) {
    // With its reason below it takes the room of what follows, so that the page does not move again at the run's end.
    const said = allDone(run) ? { text: 'The checks run on the whole run.', why: 'Every task is in.' } : { text: 'The checks run on what is in.' }
    return { lamp: 'amber', ...said, since: run.verification?.live?.started, also: checks ? [{ do: 'stop-work' }] : [] }
  }
  if (getsReady(run) && now - (run.at_work?.at ?? now) > MOMENT) {
    return { lamp: 'amber', text: 'The run is getting ready.', why: 'forge makes its copy of the repository and sets it up. The tasks start after that.', since: run.at_work?.at, also: [{ do: 'stop-work' }] }
  }
  const scheduler = run.scheduler
  if (scheduler?.stopping) return { lamp: 'hollow-amber', text: scheduler.stopping === 'now' ? 'The run is stopping.' : 'The run stops once its running tasks end.', also: [] }
  if (scheduler?.drained) return { lamp: 'hollow-amber', text: 'Nothing new starts until you let the run go on.', act: { do: 'carry-on' }, also: [] }
  // With a task at work the run is on its way, and its table says which tasks wait for a provider. One that was split is at
  // work once its parts are.
  const all = withParts(run.tasks)
  const pauses = all.some((task) => task.status === 'RUNNING' && !partsLeft(task).length) ? [] : [scheduler, ...all.map((task) => task.decomposition?.scheduler)].flatMap((one) => one?.pauses ?? [])
  const pause = pauses.find((p) => p.needs_you) ?? pauses[0]
  if (!pause) return splits(run)
  const text = stopText(pause.class, providerOf(pause))
  if (pause.needs_you) return { lamp: 'hollow-red', text, ...help(pause.class, pause.reset_at, pause, now), also: [] }
  const until = pause.reset_at ?? pause.until
  return { lamp: 'hollow-amber', text, why: until && until > now ? `${liftsAt(until, now)} The run goes on by itself then.` : 'The run tries again by itself.', also: [] }
}

// help is what gets a run past a stop that needs you. A task whose review was stopped keeps its reviewer (reviews: no task
// was stopped at anything else).
function help(cause: string | null, lifts: number | null | undefined, { hint, harness }: { hint: string | null; harness: string | null }, now: number, reviews = false): Pick<Next, 'why' | 'act'> {
  const account = signInTo(cause, harness)
  const over = !!lifts && lifts <= now
  const then = `Go on ${lifts ? 'then' : 'once it has lifted'}`
  const limit = cause === 'usage_limit' && !over && (reviews ? `${then}: the work is done, and waits for its review.` : `${then}, or give its tasks another model.`)
  return { why: joined(helpText({ cause, hint, harness, lifts }, now), limit), ...(account ? { act: { do: 'sign-in', harness: account } } : {}) }
}

const SIGNALS = [130, 137, 143] // exit codes of one that was told to end: forge control stop --now, Ctrl C

function stopped(run: RunDetail, now: number): Next {
  const { total, done, pending } = countTasks(run)
  const next = { act: { do: 'go-on', retry: [] as string[] }, also: [] as Act[] } as const
  const left = total > 1 && `${counted(total - done, 'task')} of ${total} ${total - done === 1 ? 'is' : 'are'} left.`
  const stops = withParts(run.tasks).flatMap((task) => task.infra ?? [])
  const stop = stops.find((infra) => infra.needs_you) ?? stops[0]
  if (stop) {
    const lifts = stop.reset_at
    const text = stopText(stop.cause, providerOf(stop), !!lifts && lifts <= now)
    if (stop.needs_you) {
      const { why, act } = help(stop.cause, lifts, stop, now, stops.every((infra) => infra.stage === 'qa'))
      return { ...next, lamp: 'hollow-red', text, why: joined(why, left), ...(act ? { act, also: [next.act] } : {}) }
    }
    return { ...next, lamp: 'hollow-amber', text, why: joined(left, lifts && lifts > now && `${liftsAt(lifts, now)} A run that goes on waits for it.`) }
  }
  const { launch, split } = run
  // A planner gave a task its parts, and forge could not start the run for them.
  const parts = split && (split.ended ?? 0) > (launch?.at ?? 0) && split.state === 'split' && splitSaid(split)
  if (parts) return { ...next, lamp: 'hollow-amber', text: `${parts.title}.`, why: joined(left), words: parts.why || undefined }
  // forge refused to run it (exit 2 or 3), before or after some of its tasks: its repository was moved, say.
  const refused = !!launch && /^(run|resume)$/.test(launch.command) && (launch.exit === 2 || launch.exit === 3)
  const told = !!launch && launch.exit !== null && SIGNALS.includes(launch.exit)
  // Tasks that were answered, or are to be tried again, since the run ended, in a terminal, say: what it wrote last is over.
  const ready = withParts(run.tasks).filter((task) => task.status === 'PENDING' && triesOn(task) > 0)
  const first = pending === total && !ready.length
  if (launch && !told && (refused || (first && launch.exit !== 0))) {
    return { ...next, lamp: 'red', text: first ? 'The run ended before its first task.' : 'The run could not go on.', words: lastWord(launch.said) ?? undefined }
  }
  if (ready.length && !told && launch?.exit !== null) {
    return { ...next, lamp: 'hollow-amber', text: `${some(ready.map((task) => task.id))} ${ready.length === 1 ? 'is' : 'are'} ready for another try.`, why: joined('Nothing works on the run.', left) }
  }
  const gone = launch && launch.ended === null && 'Its process is gone: the computer went to sleep or restarted, or something ended it.'
  return { ...next, lamp: 'hollow-amber', text: total === 1 ? 'The run stopped before its task was done.' : `The run stopped with ${total - done} of ${counted(total, 'task')} to go.`, why: joined(gone) }
}

// What of them was ended while it was at it: by the user, for the most part.
const CUT_OFF: Record<string, { text: string; act: Act }> = {
  review: { text: 'The final review was stopped before it was done.', act: { do: 'review' } },
  verify: { text: 'The checks were stopped before they were done.', act: { do: 'checks' } },
  integrate: { text: 'Taking the run in was stopped, and your branch is as it was.', act: { do: 'take-in' } },
}

function cutOff(run: RunDetail): Next | null {
  const { launch } = run
  const own = launch && CUT_OFF[launch.command]
  // Not one of them: the run was stopped at its checks.
  if (!own) return run.verification_status === 'INTERRUPTED' ? { lamp: 'hollow-amber', ...CUT_OFF.verify, also: [] } : null
  if (launch.exit === null || !SIGNALS.includes(launch.exit) || toldLater(run)) return null
  const text = launch.command === 'integrate' && run.repos ? 'Taking the run in was stopped before all of its repositories had it.' : own.text
  return { lamp: 'hollow-amber', ...own, text, tried: launch.at, also: [] }
}

// toldLater: a later try says how things stand, and so does the last command itself where it wrote down how it went.
function toldLater(run: RunDetail): boolean {
  const { launch } = run
  const last = run.integration?.integrations[0]
  if (!launch) return false
  if (Math.max(run.final_review?.at ?? 0, last?.at ?? 0) > launch.at + 1) return true
  if (launch.command === 'review' && run.final_review?.infra) return run.final_review.at >= launch.at - 1
  return launch.command === 'integrate' && !!last?.state && last.state !== 'trying' && last.at >= launch.at - 1
}

// What could not even begin, of the commands that end a run: forge refused it, or it broke before its own work.
const REFUSED: Record<string, { text: string; act: Act }> = {
  review: { text: 'The final review could not start.', act: { do: 'review' } },
  verify: { text: 'The checks could not start.', act: { do: 'checks' } },
  integrate: { text: 'forge could not take the run in.', act: { do: 'take-in' } },
}
const ANSWERS = [0, 5, 6] // exit codes of one that did its work, whatever it came to

function notStarted(run: RunDetail): Next | null {
  const launch = run.launch
  const refused = launch && REFUSED[launch.command]
  if (!refused || (launch.exit !== null && ANSWERS.includes(launch.exit)) || toldLater(run)) return null
  const words = lastWord(launch.said)
  // One that ended without a word was ended from outside.
  return { lamp: 'red', text: refused.text, tried: launch.at, words: words ?? undefined, why: words ? undefined : 'Its process is gone: the computer went to sleep or restarted, or something ended it.', act: refused.act, also: [] }
}

const FINDINGS: Act = { do: 'see', tab: 'changes', label: 'See its findings', findings: true }
const FAILED: Act = { do: 'see', tab: 'verification', label: 'See what failed' }
const SEE: Act = { do: 'see', tab: 'changes', label: 'See the changes' }

// mergedLast is when the last of its tasks was merged. What tried the run as a whole before that is over.
const mergedLast = (run: Pick<RunDetail, 'tasks'>) => Math.max(0, ...run.tasks.map((task) => task.merged_at ?? 0))

// lastTry is the newest try to take the run in, while its work is still what that one took. Work that merged since is
// another try's.
export function lastTry(run: Pick<RunDetail, 'integration' | 'tasks'>): TakeIn | null {
  const last = run.integration?.integrations[0]
  return last && last.at >= mergedLast(run) ? last : null
}

// triedWith is the branch that a run that did not get in was put together with.
export function triedWith(run: Pick<RunDetail, 'repos' | 'integration' | 'tasks'>, landing: RunLanding | null | undefined): string {
  const last = run.repos && lastTry(run)
  return (last ? triedText(last) : landing?.branch) ?? 'your branch'
}

// failing counts the tests that fail, other than those that did before the run.
function failing(checks: Verification | null | undefined): string | false {
  const n = (checks?.failing ?? []).filter((test) => !test.known).length
  return n > 0 && `${counted(n, 'test')} ${n === 1 ? 'fails' : 'fail'}.`
}

// unreviewed is what stopped the model that was to review the whole run, while no review came after it: it judged nothing.
// One that a try to take the run in had first kept the run out.
function unreviewed(run: RunDetail, now: number): Next | null {
  const { infra, at } = run.final_review ?? { at: 0 }
  if (!infra || at < mergedLast(run)) return null
  const last = lastTry(run)
  if (last && last.at > at) return null
  const kept = last?.at === at
  const again: Act = { do: kept ? 'take-in' : 'review' }
  const account = signInTo(infra.cause, infra.harness)
  const lifts = infra.reset_at
  const over = !!lifts && lifts <= now
  return {
    lamp: infra.needs_you ? 'hollow-red' : 'hollow-amber',
    text: stopText(infra.cause, providerOf(infra), over, 'the final review'),
    why: joined(
      infra.needs_you ? helpText({ ...infra, lifts }, now) : !!lifts && !over && liftsAt(lifts, now),
      `The final review did not take place${kept ? `, and nothing changed in ${last.repos ? 'your branches' : (last.branch ?? 'your branch')}` : ''}.`,
    ),
    tried: at,
    act: account ? { do: 'sign-in', harness: account } : again,
    also: [...(account ? [again] : []), ...(kept ? [] : [{ do: 'take-in' } as const]), SEE],
  }
}

// The ways a try to take the run in ended, other than merged.
function notTaken(run: RunDetail): Next | null {
  const last = lastTry(run)
  if (!last) return null
  const tried = triedText(last)
  const [branch, Branch] = tried ? [tried, tried] : ['your branch', 'Your branch']
  const all = last.repos && 'your branches' // none of them has any of it
  const kept = `Nothing changed in ${all ?? branch}.`
  const next: Omit<Next, 'text'> = { lamp: 'red', tried: last.at, act: { do: 'take-in' }, also: [SEE] }
  switch (last.state) {
    case 'conflict':
      return {
        ...next,
        text: `${Branch} and this run changed the same lines.`,
        why: joined(last.conflicts.length > 0 && `In ${some(last.conflicts)}.`, all && kept, 'Bring the two together by hand: a terminal opens with the line typed for you.'),
        act: { do: 'by-hand' },
        also: [{ do: 'take-in' }, SEE],
      }
    case 'refused':
      return {
        ...next,
        text: `git could not merge this run into ${branch}.`,
        words: last.said ?? undefined,
        why: `${kept} You can merge it by hand: a terminal opens with the line typed for you.`,
        act: { do: 'by-hand' },
        also: [{ do: 'take-in' }, SEE],
      }
    case 'checks':
      return { ...next, text: `The checks fail on ${branch} and this run together.`, why: joined(failing(last.checks), kept), act: { do: 'fix', of: 'together' }, also: [FAILED, { do: 'take-in' }] }
    case 'review':
      // What an earlier review said is not about this try.
      switch ((run.final_review?.at ?? 0) < last.at ? null : judged(run)) {
        case 'changes':
          return { ...next, text: 'The final review asks for changes.', why: kept, act: { do: 'fix', of: 'review' }, also: [FINDINGS, { do: 'take-in' }] }
        case 'unclear':
          return { ...next, lamp: 'hollow-amber', text: unclear(run), why: kept }
        case 'passed': // it was reviewed again since
          return null
      }
      return { ...next, lamp: 'hollow-amber', text: 'The final review did not take place.', why: kept, words: (run.launch?.command === 'integrate' && lastWord(run.launch.said)) || undefined }
    case 'moved':
      return { ...next, lamp: 'hollow-amber', text: `${Branch} moved on while the checks ran, so the run is not in ${all ?? 'it'} yet.` }
  }
  return null
}

// Where the run or the plan that goes on from this one stands: after its title, and the key that goes there.
const GOES_ON: Record<Link['state'], { lamp: LampState; text: string }> = {
  planning: { lamp: 'amber', text: 'goes on from here: it is being planned.' },
  planned: { lamp: 'hollow-red', text: 'goes on from here: its plan waits for your approval.' },
  running: { lamp: 'amber', text: 'goes on from here: it is at work.' },
  'needs-you': { lamp: 'hollow-red', text: 'goes on from here, and needs you.' },
  failed: { lamp: 'red', text: 'goes on from here, and failed.' },
  stopped: { lamp: 'hollow-amber', text: 'goes on from here, and stopped.' },
  finished: { lamp: 'green', text: 'went on from here and is done. Taking it in brings this run too.' },
}

// What is wrong with a run whose tasks are in, after they are said to be.
const WRONG: Record<Fix, (run: RunDetail, branch: string) => string> = {
  checks: (run) => `, but ${failText(run)}`,
  together: (_, branch) => `, but the checks fail on ${branch} and this run together`,
  review: () => ', and the final review asks for changes',
}

const goTo = ({ key, state }: Link): Act =>
  state === 'planned' || state === 'planning' ? { do: 'plan', run: key, label: state === 'planned' ? 'Review its plan' : 'See its planning' } : { do: 'run', run: key, label: 'Open that run' }

// stagesLeft says where the run stands in a goal of several plans, or null when no part of it is left.
function stagesLeft(run: Pick<RunDetail, 'later'>): string | null {
  const { stages = [], stage } = run.later ?? {}
  if (!stages.length) return null
  const at = stage ?? 1
  return `This is stage ${at} of ${at + stages.length} of its goal. Next: ${stages[0].title.replace(/[.\s]+$/, '')}.`
}

const AGAIN = 10 // seconds, within which git is asked anew where a run's work is

// unclear is what a final review leaves one with that settles nothing.
const unclear = (run: RunDetail) =>
  finalVerdict(run) === 'INVALIDATED' ? 'The final review does not count: files changed while it read them.' : 'The final review has no clear verdict.'

function finished(run: RunDetail, now: number, landing: RunLanding | null | undefined, { before, then }: Chain, notes: readonly Note[]): Next {
  const total = countTasks(run).total
  const all = total === 1 ? 'The task is in' : `${total === 2 ? 'Both' : `All ${total}`} tasks are in`
  const looks: Act[] = pictured(run).length ? [{ do: 'look' }] : []
  const stands = joined(notesInWords(notes), unseenInWords(run))
  const see: Act[] = [{ do: 'see', tab: 'changes', label: 'See the changes' }, ...looks]
  const change = landing?.change
  const size = change && sizeOf(change)
  const left = stagesLeft(run)
  const fails = run.verification_status === 'FAIL'
  const review = judged(run)
  const changes = !fails && review === 'changes'
  const tryFailed = !fails && lastTry(run)?.state === 'checks'
  // What git said before forge took the run in is over the moment that is done.
  const justIn = !!run.landed?.at && now - run.landed.at < AGAIN
  if (justIn || (landing ? landing.has : run.landed && !run.landed.remote)) {
    const branch = inText(run, justIn ? null : landing)
    const next = { lamp: 'green', text: total === 1 ? `The run's work is in ${branch}.` : `${all} ${branch}.` } as const
    if (then && !then.landed) return { ...next, lamp: GOES_ON[then.state].lamp, why: `${quoted(then.title)} ${GOES_ON[then.state].text}`, act: goTo(then), also: see }
    return { ...next, why: joined(size, !then && left), ...(left && !then ? { act: { do: 'next-stage' } as const } : {}), also: see }
  }
  // It was merged on the server, as a pull request: the user's own branch gets it from there. A merge of its own would part
  // the two.
  const remote = landing ? onServer(landing) : run.landed && inText(run, null)
  if (remote) {
    const lacks = waitingOf(landing)
    const on: Act[] = then ? (then.landed ? [] : [goTo(then)]) : left ? [{ do: 'next-stage' }] : []
    return {
      lamp: 'green',
      text: total === 1 ? `The run's work is in ${remote}.` : `${all} ${remote}.`,
      why: joined(`Your own ${lacks.length > 1 ? 'branches do' : `${branchesIn(lacks) ?? landing?.branch ?? 'branch'} does`} not have ${total === 1 ? 'it' : 'them'} yet.`, !then && left),
      act: landing ? { do: 'catch-up' } : undefined,
      also: [...on, ...see],
    }
  }
  const held = heldBy(landing)
  if (then) {
    const wrong: Fix | null = fails ? 'checks' : tryFailed ? 'together' : changes ? 'review' : null
    const well = !wrong && !held && !landing?.gone && then.state !== 'finished'
    const broke = then.state === 'failed' || then.state === 'stopped'
    return {
      lamp: GOES_ON[then.state].lamp,
      text: `${all}${wrong ? WRONG[wrong](run, triedWith(run, landing)) : ''}.`,
      why: `${quoted(then.title)} ${GOES_ON[then.state].text}`,
      act: goTo(then),
      also: [...(broke && wrong ? [{ do: 'fix', of: wrong } as const] : []), ...(well ? [{ do: 'take-in' } as const] : []), ...see],
    }
  }
  if (fails) {
    return {
      lamp: 'red',
      text: `${all}${WRONG.checks(run, '')}.`,
      why: joined(failing(run.verification)),
      act: { do: 'fix', of: 'checks' },
      also: [FAILED, { do: 'checks' }],
    }
  }
  const cut = cutOff(run)
  if (cut) {
    const takes = cut.act?.do === 'take-in'
    return { ...cut, why: held ?? undefined, held: takes && !!held, also: [...(takes || held ? [] : [{ do: 'take-in' } as const]), ...see] }
  }
  const refused = notStarted(run)
  // What holds it now says more than why forge refused it then.
  if (refused && !held) return { ...refused, also: refused.act?.do === 'take-in' ? see : [{ do: 'take-in' }, ...see] }
  const tried = unreviewed(run, now) ?? notTaken(run)
  if (tried) return held ? { ...tried, why: joined(tried.why, held), held: tried.act?.do === 'take-in' } : tried
  if (changes) {
    const found = foundWords(run.final_review?.findings)
    return {
      lamp: 'red',
      text: 'The final review asks for changes.',
      why: joined(found && `It ${found}.`),
      act: { do: 'fix', of: 'review' },
      also: [FINDINGS, { do: 'take-in' }],
    }
  }
  // Of several repositories one may have checks and another none: the run says that it was not verified as a whole.
  const bare = bareOf(run)
  const checked = run.verification_status === 'PASS' || (run.verification_status === 'UNVERIFIED' && !!run.repos?.some((repo) => repo.verification?.status === 'PASS'))
  const without = bare.length && checked ? `${listed(bare)} ${bare.length === 1 ? 'has no checks of its' : 'have no checks of their'} own.` : !checked && !run.verification?.command && 'The run has no checks of its own.'
  if (review === 'unclear') {
    return { lamp: 'hollow-amber', text: unclear(run), why: joined(`${all}${checked ? ' and the checks pass' : ''}.`, stands, held), act: { do: 'review' }, also: [...(held ? [] : [{ do: 'take-in' } as const]), ...see] }
  }
  if (change?.files === 0) {
    const next: Act[] = left ? [{ do: 'next-stage' }] : []
    return { lamp: 'green', text: `${all}.`, why: joined('The run changed nothing, so there is nothing to take in.', left), act: next[0], also: left ? [] : [{ do: 'follow-up' }] }
  }
  const reviewed = review === 'passed'
  const found = reviewed && foundWords(run.final_review?.findings)
  const yours = !reviewed && leftToYou(withParts(run.tasks)) // a final review says itself what it leaves
  const well = checked && reviewed ? '. The checks and the final review pass' : checked ? ' and the checks pass' : reviewed ? ' and the final review passes' : ''
  // One key is the way on: the next stage while its goal has one, else its way into the user's branch.
  const way: Act[] = [...(left ? [{ do: 'next-stage' } as const] : []), ...(landing?.gone ? [] : [{ do: 'take-in' } as const])]
  return {
    lamp: 'green',
    text: `${all}${well}.`,
    why: joined(left, found && `Its reviewer ${found}.`, reviewed && letThrough(run.final_review), yours, stands, size, before && !before.landed && `Taking it in brings ${quoted(before.title)} too.`, partly(landing), without, held),
    act: way[0],
    held: !!held && way[0]?.do === 'take-in',
    also: [...(held ? [] : way.slice(1)), ...(reviewed || landing?.gone ? [] : [{ do: 'review' } as const]), ...(found ? [FINDINGS, ...looks] : see), ...(left ? [] : [{ do: 'follow-up' } as const])],
  }
}

// onServer names the branch of a server that has a run's work while the user's own does not; of several repositories where
// the work of each is.
function onServer({ remote, repos }: RunLanding): string | null | undefined {
  return remote && repos ? branchesIn(repos.map(({ name, has, branch, remote }) => ({ name, branch: has ? branch : remote?.branch }))) : remote?.branch
}

// partly says which of a run's repositories has its work already: one where the user merged it by hand, say.
function partly(landing: RunLanding | null | undefined): string | null {
  const has = landing?.repos?.filter((part) => part.has).map((part) => part.name) ?? []
  return has.length ? `${listed(has)} ${has.length === 1 ? 'has its part' : 'have their parts'} already.` : null
}

// heldBy says what keeps forge from taking a run in: no repository, no branch, changes that are not committed.
export function heldBy(landing: RunLanding | null | undefined): string | null {
  if (!landing) return null
  const lost = landing.repos?.filter((part) => part.gone).map((part) => part.name)
  if (landing.gone) return lost?.length ? `${listed(lost)} ${lost.length === 1 ? 'is not where it was' : 'are not where they were'}.` : 'Its repository is not where it was.'
  const off = landing.repos?.filter((part) => !part.branch).map((part) => part.name)
  if (off?.length) return `${listed(off)} ${off.length === 1 ? 'is on no branch. Switch it to the one' : 'are on no branch. Switch each to the one'} the work should go into.`
  if (!landing.branch) return 'Your repository is on no branch. Switch to the one the work should go into.'
  const { total = 0, paths = [], new: news } = landing.dirty ?? {}
  if (news) return `${total === 1 ? 'A new file of yours is in the way, for the run brings one of that name' : 'New files of yours are in the way, for the run brings some of the same names'}: ${some(paths, total)}. Commit, move or remove yours first.`
  if (total) return `Commit or stash your own changes first: ${some(paths, total)}.`
  return null
}

// stuck is what holds its tasks, or their parts, back: a question, one that broke, a review of several that came to nothing.
function stuck(run: RunDetail): Next | null {
  const all = withParts(run.tasks)
  const asking = all.filter((task) => ASKS[task.status])
  if (asking.length) return asks(all, asking)
  const broken = all.filter((task) => BROKEN.has(task.status))
  return broken.length ? broke(run, all, broken) : groupStuck(run)
}

// nextOf is what comes next on a run, or null when there is nothing to say: its work goes on, or it is the subtasks of a
// task, which their owner looks after. now is in epoch seconds; landing is where its work would go, once it is done, chain
// the runs around it, and notes what stands out on its pages.
export function nextOf(run: RunDetail, now: number, landing?: RunLanding | null, chain: Chain = NO_CHAIN, notes: readonly Note[] = []): Next | null {
  if (run.removed || run.parent || !countTasks(run).total) return null
  if (run.kind === 'solo') return nextOfSolo(run, now, landing, notes)
  if (run.approval === 'waiting') return { lamp: 'hollow-red', text: 'The plan waits for your approval.', why: 'Nothing runs before that.', act: { do: 'plan', label: 'Review plan' }, also: [] }
  if (run.approval === 'failed') return { lamp: 'red', text: 'The planning failed.', why: 'New run has what the planner said.', act: { do: 'plan', label: 'See the plan' }, also: [] }
  const cut = run.at_work && SPLITS.has(run.at_work.command) ? splits(run) : null
  const doing = run.at_work && !cut && DOING[run.at_work.command]
  if (doing) return { lamp: 'amber', ...doing, since: run.at_work?.at, also: STOPPABLE.has(run.at_work!.command) ? [{ do: 'stop-work' }] : [] }
  const held = stuck(run)
  if (held && atChecks(run)) return { ...held, why: joined(held.why, 'The checks run on the rest now.'), also: [...held.also, { do: 'stop-work' }] }
  if (held) return cut ? { ...held, why: joined(held.why, cut.text) } : held
  if (cut) return cut
  if (working(run)) return atWork(run, now)
  return allDone(run) ? finished(run, now, landing, chain, notes) : stopped(run, now)
}
