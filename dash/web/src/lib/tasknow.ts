// Where a task is, in words (the Tasks panel's State column): what a running agent does and for how long,
// flagged once its log has been quiet five minutes; why a task that does not run waits. The words are
// forge-ui's (checksview.js), so the two read the same.
import type { LampState } from '@/components/forge/states'
import type { Task } from './forge'
import { INFRA_CAUSES, taskLook } from './status'
import { duration, span } from './time'

const QUIET = 300 // seconds of silence before a log is flagged
const ROLE: Record<string, string> = { dwarf: 'Dwarf', qa: 'Reviewer', task: 'Task', solo: 'Run' }

export interface NowText {
  text: string // the first line: what it does, or why it waits
  detail?: string // the second line, in mono: the command and its time
  quiet?: string // "log quiet 6 min": the agent may be stuck
  tasks?: { id: string; stopped: boolean }[] // the tasks it waits on
  tone: 'live' | 'wait' | 'stop' | 'done'
}

const firstLine = (text: string | null | undefined) => (text ?? '').split('\n').find((line) => line.trim())?.trim() ?? ''
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function scopeText(scope: string | undefined, model: string | null | undefined, harness: string | null | undefined): string {
  if (!scope || scope === 'all') return scope === 'all' ? 'every model' : 'its model'
  if (scope.startsWith('model:')) return `model ${model || scope.slice(6)}${harness ? ` on ${harness}` : ''}`
  if (scope.startsWith('harness:')) return `harness ${harness || scope.slice(8)}`
  return scope
}

// nowText says where task is at now (epoch seconds).
export function nowText(task: Task, now: number): NowText {
  const n = task.now
  if (n) {
    const who = ROLE[n.role ?? ''] ?? (n.role || 'Task')
    const silent = n.last_output_at ? now - n.last_output_at : null
    const quiet = silent !== null && silent > QUIET ? `log quiet ${silent < 3600 ? `${Math.floor(silent / 60)} min` : span(silent)}` : undefined
    const call = n.call
    if (call) {
      const what = firstLine(call.command) || call.tool || call.kind
      const since = call.started ? ` · ${duration(now - call.started)}` : ''
      return {
        text: call.check ? `${who} is running a ${call.check}` : call.tool && !call.command ? `${who} is using ${call.tool}` : `${who} is running a command`,
        detail: `${what}${since}`,
        quiet,
        tone: 'live',
      }
    }
    // Between calls: the runner's phase (preparation, dispatch, verification...), as forge-ui words it.
    if (n.phase) return { text: `${who} · ${n.phase}`, detail: n.phase_started ? `for ${duration(now - n.phase_started)}` : undefined, quiet, tone: 'live' }
    return { text: `${who} is thinking or writing`, quiet, tone: 'live' }
  }
  const w = task.waiting
  if (w) {
    switch (w.kind) {
      case 'deps': {
        const stopped = new Set(w.stopped ?? [])
        return { text: 'Waits on', tasks: (w.on ?? []).map((id) => ({ id, stopped: stopped.has(id) })), tone: 'wait' }
      }
      case 'overlap':
        return { text: 'Shares files with', tasks: (w.on ?? []).map((id) => ({ id, stopped: false })), tone: 'wait' }
      case 'slot':
        return { text: `No free slot: ${String(w.running ?? '?')} of ${String(w.max_parallel ?? '?')} running`, tone: 'wait' }
      case 'drained':
        return { text: 'Drained: nothing new starts until the run resumes', tone: 'stop' }
      case 'stopping':
        return { text: w.mode === 'now' ? 'The run is stopping now' : 'The run stops once its running tasks end', tone: 'stop' }
      case 'brief': {
        const asked = w.questions ?? []
        return { text: asked.length ? `Waits for your answer to ${asked.join(', ')}` : 'Waits for its brief questions to be written', tone: 'wait' }
      }
      case 'next':
        return { text: "Starts at the scheduler's next turn", tone: 'wait' }
      case 'stale':
        return { text: 'Stopped: no live scheduler', detail: w.command, tone: 'stop' }
      case 'infra': {
        const cause = w.class ? (INFRA_CAUSES[w.class] ?? w.class) : null
        const until = w.exhausted ? null : w.until
        return {
          text: `Paused: ${scopeText(w.scope, w.model, w.harness)}${cause ? ` · ${cause}` : ''}`,
          detail: w.needs_you ? (w.hint ? `needs you: ${w.hint}` : 'needs you') : until ? (until > now ? `resumes in ${duration(until - now)}` : 'resuming') : undefined,
          tone: 'stop',
        }
      }
      case 'escalation': {
        const attempts = typeof w.attempts === 'number' ? ` after ${plural(w.attempts, 'attempt')}` : ''
        return { text: `Stopped by the retry policy${attempts}${w.model ? ` on ${w.model}` : ''}`, tone: 'stop' }
      }
    }
  }
  if (task.status === 'NEEDS_INPUT' && task.needs_input) return { text: 'Needs your answer', detail: firstLine(task.needs_input), tone: 'wait' }
  if (task.status === 'NEEDS_DECISION' && task.decision) {
    return { text: 'Needs your decision', detail: task.decision.reasons[0] ?? firstLine(task.decision.text), tone: 'wait' }
  }
  return { text: taskLook(task).word, tone: 'done' }
}

// The State column's order, forge-ui's: running, then what starts soonest, then what waits on others,
// then what is held, then what stopped; a task that neither runs nor waits comes last.
const RANK: Record<string, number> = { next: 1, slot: 2, overlap: 2, brief: 2, deps: 3, infra: 4, drained: 5, stopping: 5, escalation: 6, stale: 6 }

export function nowRank(task: Pick<Task, 'now' | 'waiting'>): number {
  if (task.now) return 0
  return task.waiting ? (RANK[task.waiting.kind] ?? 7) : 8
}

// What a task is, for the Tasks panel's bank of states: at work, held up by a person, stopped by a failure
// or a provider, waiting for its turn, or done.
export type TaskGroup = 'work' | 'you' | 'stopped' | 'waiting' | 'done'

export const TASK_GROUPS: { id: TaskGroup; word: string; lamp: LampState }[] = [
  { id: 'work', word: 'At work', lamp: 'amber' },
  { id: 'you', word: 'Needs you', lamp: 'hollow-red' },
  { id: 'stopped', word: 'Stopped', lamp: 'red' },
  { id: 'waiting', word: 'Waiting', lamp: 'off' },
  { id: 'done', word: 'Done', lamp: 'green' },
]

// The waits that end only once somebody or something acts: a retry, a login, a scheduler.
const HELD = new Set(['infra', 'escalation', 'stale'])

export function taskGroup(task: Pick<Task, 'status' | 'accepted' | 'now' | 'waiting'>): TaskGroup {
  if (task.now || task.status === 'RUNNING') return 'work'
  const { lamp } = taskLook(task)
  if (lamp === 'green' || lamp === 'hollow-green') return 'done'
  if (lamp === 'hollow-red') return 'you'
  if (task.status === 'IMPLEMENTED') return 'waiting' // its own work is in: forge reviews the group next
  return lamp !== 'off' || (task.waiting && HELD.has(task.waiting.kind)) ? 'stopped' : 'waiting'
}

// taskTime is how long a task has taken: from its first step to its last, or to now while it runs.
export function taskTime(task: Task, now: number): number | null {
  const starts = task.executions.map((e) => e.started).filter((t): t is number => t !== null)
  if (!starts.length) return null
  const start = Math.min(...starts)
  if (task.status === 'RUNNING') return now - start
  const ends = task.executions.map((e) => e.ended).filter((t): t is number => t !== null)
  return ends.length ? Math.max(...ends) - start : null
}
