// Where a task is, in words (the Tasks panel's State column, the sidebar, Home): what its agent does now and for how
// long, flagged once its log has been quiet five minutes; what a task that does not run waits for; how one ended that
// stopped. forge-ui says the same in its own words (checksview.js), closer to the scheduler's.
import type { LampState } from '@/components/forge/states'
import { awaitedFiles, decisionOf, questionOf } from './asks'
import type { Task, TaskNow } from './forge'
import { whatBroke, whatHolds } from './next'
import { ownName, partsLeft, partsOf, triesOn, withParts } from './parts'
import { splittingNow } from './splits'
import { INFRA_CAUSES, inTheWay, isBroken, isDone, taskLook, taskThatStopped } from './status'
import { duration, span } from './time'
import { listed, lower } from './words'

const QUIET = 300 // seconds of silence before a log is flagged

export interface NowText {
  text: string // what it does, what it waits for, or how it ended
  code?: string // the command it runs
  detail?: string // what is behind that: for how long, the question, why it failed
  quiet?: string // "quiet for 6 min": the agent may be stuck
  tasks?: { id: string; stopped: boolean }[] // the tasks it waits for
  tone: 'live' | 'wait' | 'stop' | 'done'
}

const firstLine = (text: string | null | undefined) => (text ?? '').split('\n').find((line) => line.trim())?.trim() ?? ''

const CHECKS: Record<string, string> = { test: 'Runs the tests', typecheck: 'Checks the types', lint: 'Runs the linter', build: 'Builds it' }
const READS = /^(read|grep|glob|ls|search|list)/i
const EDITS = /^(edit|write|multiedit|apply_patch|notebookedit)/i
// The runner's own steps around the model's work (scripts/forge-dispatch.sh, forge-lib-task.sh).
const PHASES: Record<string, string> = {
  preparation: 'Gets ready',
  preflight: 'Gets ready',
  dispatch: 'Gets ready',
  model: 'Thinks',
  snapshot: 'Saves its work',
  verification: 'Runs the checks',
  complete: 'Finishes',
}

const phaseOf = (n: TaskNow) => PHASES[n.phase ?? ''] ?? PHASES.model

// doingSince is when what an agent does now began, in epoch seconds. Between two calls it thinks, or writes, since the last
// thing that came of it: since it began to work would be minutes of an agent that answered a second ago.
export function doingSince(n: TaskNow): number | null {
  if (n.call) return n.call.started ?? null
  return Math.max(n.phase_started ?? 0, phaseOf(n) === PHASES.model ? (n.last_output_at ?? 0) : 0) || null
}

// doing is what an agent does now, for how long, and the command behind it.
function doing(n: TaskNow, now: number): { text: string; code?: string; detail?: string } {
  const call = n.call
  const since = doingSince(n)
  const detail = since ? duration(now - since) : undefined
  if (call) {
    const what = firstLine(call.command)
    const text = call.check ? (CHECKS[call.check] ?? 'Runs a check') : what ? 'Runs a command' : READS.test(call.tool ?? '') ? 'Reads the code' : EDITS.test(call.tool ?? '') ? 'Edits a file' : call.tool ? `Uses ${call.tool}` : 'Works'
    return { text, code: what || undefined, detail }
  }
  return { text: phaseOf(n), detail }
}

function scopeText(scope: string | undefined, model: string | null | undefined, harness: string | null | undefined): string {
  if (!scope || scope === 'all') return scope === 'all' ? 'every model' : 'its model'
  if (scope.startsWith('model:')) return `${model || scope.slice(6)}${harness ? ` on ${harness}` : ''}`
  if (scope.startsWith('harness:')) return harness || scope.slice(8)
  return scope
}

// waitsOn are the tasks of its run that hold one which nothing says anything of: in a run that stopped, or that has
// not begun.
export function waitsOn(task: Pick<Task, 'deps'>, all: readonly Pick<Task, 'id' | 'status'>[]): { id: string; stopped: boolean }[] {
  return task.deps.flatMap((id) => {
    const other = all.find((t) => t.id === id)
    return other && !isDone(other.status) ? [{ id, stopped: isBroken(other.status) }] : []
  })
}

// Parts is how far the parts of a task are that was split, until its own work begins: that on all of them together.
export interface Parts {
  many: number
  done: number
  stuck: Task[] // those that do not go on by themselves, the one to look at first
  busy: Task[] // those at work
  cut: Task[] // those that a planner reads, to split them again
}

export function partsNow(task: Task): Parts | null {
  if (!['RUNNING', 'PENDING', 'BLOCKED', 'INTERRUPTED'].includes(task.status)) return null
  const left = partsLeft(task)
  const many = partsOf(task).length
  // One that was split again was only cut off with its own parts.
  const stuck = inTheWay(withParts(left).filter((part) => !partsLeft(part).length))
  const busy = left.filter((part) => part.status === 'RUNNING')
  const cut = left.filter((part) => part.splitting)
  // Before the first of them begins, it waits as any task does, unless it was tried as one before, and once all are in, it
  // is worked on as any is.
  const on = left.length ? stuck.length || busy.length || cut.length || left.length < many || task.status === 'RUNNING' || triesOn(task) : many && task.status !== 'RUNNING'
  return on ? { many, done: many - left.length, stuck, busy, cut } : null
}

// ofParts says where such a task is: at work with its parts, or held up by one of them.
function ofParts(task: Task, { many, done, stuck, busy, cut }: Parts, now: number): NowText {
  const held = taskThatStopped(stuck)
  if (held && task.status !== 'RUNNING') {
    const name = ownName(held.id)
    if (isBroken(held.status)) return { text: 'Stopped', detail: `${name} ${whatHolds(held)}`, tone: 'done' }
    const { text, detail, tone } = nowText(held, now)
    return { text, detail: detail ? `${name}${/^\p{Ll}/u.test(detail) ? '' : ':'} ${detail}` : name, tone }
  }
  const [first] = held ? [held] : busy.length || cut.length ? [] : stuck
  const paused = first?.waiting?.kind === 'infra' ? nowText(first, now).detail : undefined
  const named = (parts: readonly Task[], what: string) => parts.length > 0 && `${listed(parts.map((part) => ownName(part.id)))} ${what}`
  const at = first ? `${ownName(first.id)} ${paused ? `is paused: ${paused}` : whatHolds(first)}` : [named(busy, 'at work'), named(cut, 'being split')].filter(Boolean).join(', ')
  return { text: `${done} of ${many} parts done`, detail: at || undefined, tone: task.status === 'RUNNING' || cut.length ? 'live' : 'wait' }
}

// nowText says where task is at now (epoch seconds); all are the tasks of its run, when they are at hand.
export function nowText(task: Task, now: number, all: readonly Task[] = []): NowText {
  const parts = partsNow(task)
  if (parts) return ofParts(task, parts, now)
  if (task.splitting) return { text: 'Being split', detail: splittingNow(task.splitting, now), tone: 'live' }
  const n = task.now
  if (n) {
    const silent = n.last_output_at ? now - n.last_output_at : null
    const quiet = silent !== null && silent > QUIET ? `quiet for ${silent < 3600 ? `${Math.floor(silent / 60)} min` : span(silent)}` : undefined
    const does = doing(n, now)
    // An agent that thinks is as long at it as its log is quiet, and so is a command that has said nothing since it began: once is enough.
    const wordless = Math.abs((n.last_output_at ?? 0) - (doingSince(n) ?? 0)) < 60
    const what = quiet && (!n.call || wordless) ? { ...does, detail: undefined } : does
    // What a reviewer runs is behind the word that matters: the work is done, and somebody reads it.
    if (n.role === 'qa') return { text: 'In review', code: what.code, detail: [lower(what.text), what.detail].filter(Boolean).join(' · '), quiet, tone: 'live' }
    if (n.role === 'task' && partsOf(task).length && n.phase === 'dispatch') return { text: 'Puts its parts together', tone: 'live' }
    if (n.purpose === 'merge') return { text: 'Settles a conflict', code: what.code, detail: what.detail, quiet, tone: 'live' }
    return { ...what, quiet, tone: 'live' }
  }
  // The retry policy may have stopped it too: what waits then is the person's decision.
  const w = task.status === 'NEEDS_DECISION' ? null : task.waiting
  if (w) {
    switch (w.kind) {
      case 'deps': {
        const stopped = new Set(w.stopped ?? [])
        return { text: 'Waits for', tasks: (w.on ?? []).map((id) => ({ id, stopped: stopped.has(id) })), tone: 'wait' }
      }
      case 'overlap':
        return { text: 'Waits for', tasks: (w.on ?? []).map((id) => ({ id, stopped: false })), detail: 'they change the same files', tone: 'wait' }
      case 'owner': {
        const stopped = new Set(w.stopped ?? [])
        return { text: 'Waits for', tasks: (w.on ?? []).map((id) => ({ id, stopped: stopped.has(id) })), detail: `to change ${listed(awaitedFiles(task))}`, tone: 'wait' }
      }
      case 'slot':
        return { text: 'Waits for room', detail: `${String(w.running ?? '?')} of ${String(w.max_parallel ?? '?')} at work`, tone: 'wait' }
      case 'drained':
        return { text: 'Held', detail: 'nothing new starts until the run goes on', tone: 'stop' }
      case 'stopping':
        return { text: 'Held', detail: 'the run is stopping', tone: 'stop' }
      case 'brief': {
        const asked = w.questions ?? []
        return { text: asked.length ? `Waits for your answer to ${asked.join(', ')}` : 'Waits for its questions', tone: 'wait' }
      }
      case 'next':
        return { text: 'Starts next', tone: 'wait' }
      case 'stale':
        return { text: 'Waits for the run to go on', tone: 'stop' }
      case 'infra': {
        const cause = w.class ? (INFRA_CAUSES[w.class] ?? w.class) : null
        const until = w.exhausted ? null : w.until
        const limit = w.class === 'usage_limit' // forge's advice on one is about its own pools of models
        const needs = limit && w.reset_at && w.reset_at > now ? `lifts in ${duration(w.reset_at - now)}` : !limit && w.hint ? `needs you: ${w.hint}` : 'needs you'
        const when = w.needs_you ? needs : until ? (until > now ? `goes on in ${duration(until - now)}` : 'goes on now') : null
        return { text: 'Paused', detail: [`${scopeText(w.scope, w.model, w.harness)}${cause ? ` ${cause}` : ''}`, when].filter(Boolean).join(' · '), tone: 'stop' }
      }
      case 'escalation':
        return { text: typeof w.attempts === 'number' ? `Stopped after ${w.attempts === 1 ? '1 try' : `${w.attempts} tries`}` : 'Stopped', detail: w.model ?? undefined, tone: 'stop' }
    }
  }
  if (task.status === 'NEEDS_INPUT') return { text: 'Needs your answer', detail: task.needs_input ? questionOf(task).title : undefined, tone: 'wait' }
  if (task.status === 'NEEDS_DECISION') return { text: 'Needs your decision', detail: decisionOf(task).title.replace(`${task.id} `, ''), tone: 'wait' }
  if (task.status === 'EXTERNAL') return { text: 'Waits for you', detail: 'a step outside forge', tone: 'wait' }
  switch (task.status) {
    case 'FAIL':
      if (task.stopped?.why === 'empty') return { text: 'Changed nothing', detail: triesOn(task) > 1 ? `after ${triesOn(task)} tries` : undefined, tone: 'done' }
      return { text: 'Failed', detail: whatBroke(task).what.replace(/^failed /, ''), tone: 'done' }
    case 'ERROR':
      return { text: 'Stopped', detail: 'with an error', tone: 'done' }
    case 'TIMEOUT':
      return { text: 'Ran out of time', tone: 'done' }
    case 'CONFLICT': {
      const files = task.stopped?.files ?? []
      return { text: 'Merge conflict', detail: files.length ? `in ${files.length > 1 ? `${files[0]} and ${files.length - 1} more` : files[0]}` : undefined, tone: 'done' }
    }
    case 'UNKNOWN':
      return { text: 'No clear verdict', tone: 'done' }
    case 'INVALIDATED':
      return { text: 'Needs a new review', tone: 'done' }
    case 'BLOCKED':
    case 'PENDING': {
      const on = waitsOn(task, all)
      if (on.length) return { text: 'Waits for', tasks: on, tone: 'wait' }
      return { text: triesOn(task) ? 'Waits for its next try' : 'Not started', tone: 'wait' }
    }
  }
  const { word } = taskLook(task)
  return { text: word.charAt(0).toUpperCase() + word.slice(1), tone: 'done' }
}

// The State column's order: running, then what starts soonest, then what waits for others, then what is held, then what
// stopped; a task that neither runs nor waits comes last.
const RANK: Record<string, number> = { next: 1, slot: 2, overlap: 2, brief: 2, deps: 3, owner: 3, infra: 4, drained: 5, stopping: 5, escalation: 6, stale: 6 }

export function nowRank(task: Pick<Task, 'now' | 'waiting' | 'splitting'>): number {
  if (task.now || task.splitting) return 0
  return task.waiting ? (RANK[task.waiting.kind] ?? 7) : 8
}

// What a task is, for the Tasks panel's bank of states: at work, held up by a person, stopped by a failure
// or a provider, waiting for its turn, or done.
export type TaskGroup = 'work' | 'you' | 'stopped' | 'waiting' | 'done'

const TASK_GROUPS: { id: TaskGroup; word: string; lamp: LampState }[] = [
  { id: 'work', word: 'At work', lamp: 'amber' },
  { id: 'you', word: 'Needs you', lamp: 'hollow-red' },
  { id: 'stopped', word: 'Stopped', lamp: 'red' },
  { id: 'waiting', word: 'Waiting', lamp: 'off' },
  { id: 'done', word: 'Done', lamp: 'green' },
]

export type Grouped = Pick<Task, 'status' | 'accepted' | 'now' | 'waiting' | 'decomposition'>

// countGroups is how many of these tasks are in each state: those with any, and those to keep. What a person or a provider
// stopped is not red: nothing of it broke.
export function countGroups(tasks: readonly Grouped[], keep: readonly string[] = []): { id: TaskGroup; word: string; lamp: LampState; n: number }[] {
  const counts = new Map<TaskGroup, number>()
  for (const task of tasks) counts.set(taskGroup(task), (counts.get(taskGroup(task)) ?? 0) + 1)
  const broke = tasks.some((task) => taskGroup(task) === 'stopped' && taskLook(task).lamp === 'red')
  return TASK_GROUPS.filter(({ id }) => counts.has(id) || keep.includes(id)).map((group) => ({ ...group, lamp: group.id === 'stopped' && !broke ? 'hollow-amber' : group.lamp, n: counts.get(group.id) ?? 0 }))
}

// The waits that end only once somebody or something acts: a retry, a login, a scheduler.
const HELD = new Set(['infra', 'escalation', 'stale'])

export function taskGroup(task: Grouped): TaskGroup {
  if (task.now || taskLook(task).lamp === 'amber') return 'work'
  const { lamp } = taskLook(task)
  if (lamp === 'green' || lamp === 'hollow-green') return 'done'
  if (lamp === 'hollow-red') return 'you'
  if (task.status === 'IMPLEMENTED') return 'waiting' // its own work is in: forge reviews the group next
  return lamp !== 'off' || (task.waiting && HELD.has(task.waiting.kind)) ? 'stopped' : 'waiting'
}

// taskTime is how long agents worked on a task: the time of its steps, each second once, up to now while one runs. The
// hours between two tries are nobody's work.
export function taskTime(task: Pick<Task, 'executions' | 'status'>, now: number): number | null {
  const spans = task.executions
    .flatMap((step) => (step.started === null ? [] : [{ from: step.started, to: step.ended ?? (step.state === 'running' ? now : step.started) }]))
    .sort((a, b) => a.from - b.from)
  if (!spans.length) return null
  let total = 0
  let end = -Infinity
  for (const { from, to } of spans) {
    if (to <= end) continue
    total += to - Math.max(from, end)
    end = to
  }
  return Math.max(0, total)
}
