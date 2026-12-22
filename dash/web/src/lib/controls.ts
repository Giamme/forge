// A plan's controls (E11, board 12): what forge's controls answer (GET /api/runs/<key>/controls, that
// is `forge control show --json`) means for the panels, and the checks a value passes before the app
// asks forge to change it. forge checks every value again: these only keep a request it would refuse
// out of the confirm dialog. forge-ui's controls.js holds the same rules.
import { AgentList, Controls, type ControlChange, type RunDetail } from './forge'
import { NOTHING, type Live } from './forgedata'
import { useRead, useRun } from './live'

export const LEVELS = ['P0', 'P1', 'P2', 'P3'] as const
export type Level = (typeof LEVELS)[number]
export const DEFAULT_LEVEL: Level = 'P2' // scripts/forge-contract.py DEFAULT_THRESHOLD
export const TIERS = ['low', 'medium', 'high'] as const
export const TIER_NAME: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' }
export const ROLES = ['dwarf', 'qa'] as const
export type Role = (typeof ROLES)[number]
export const ROLE_LABEL: Record<Role, string> = { dwarf: 'implementer', qa: 'reviewer' }

// The statuses a task is retried from once it ended without passing (forge-schedule.py RETRYABLE); a
// task the escalation policy stopped is retried too.
const RETRYABLE = new Set(['FAIL', 'UNKNOWN', 'TIMEOUT', 'ERROR', 'INTERRUPTED', 'BLOCKED', 'INVALIDATED'])
// A task that waits for a person is answered or decided in Needs you, never retried from here.
const WAITING = new Set(['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL'])

const MAX_FIELD = 256 // an argument the app sends forge (internal/command maxField)
const AGENT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/ // scripts/forge-control.py AGENT_NAME
const SKILL_REF = /^[A-Za-z0-9_.][A-Za-z0-9_.:@-]{0,127}(#[0-9a-f]{8})?$/ // internal/command skillRef

export type Checked = { ok: true; value: string } | { ok: false; error: string }

// hasControl: a text holds a control character (C0 or DEL), which forge refuses in an argument.
function hasControl(text: string): boolean {
  for (const c of text) {
    const n = c.charCodeAt(0)
    if (n < 32 || n === 127) return true
  }
  return false
}
const bad = (error: string) => ({ ok: false, error }) as const

// countOf: a whole number, as `forge control set` takes one (up to 9 digits).
export function countOf(text: string): Checked {
  const t = text.trim()
  return /^[0-9]{1,9}$/.test(t) ? { ok: true, value: String(Number(t)) } : bad('a whole number, 0 or more')
}

// secondsOf: minutes in the panel, whole seconds to forge. 0 turns the limit off.
export function secondsOf(text: string): Checked {
  const t = text.trim()
  if (!/^[0-9]{1,7}(\.[0-9]+)?$/.test(t)) return bad('minutes, such as 45 or 7.5')
  return { ok: true, value: String(Math.round(Number(t) * 60)) }
}

// minutesOf is the seconds forge keeps, as the panel shows them.
export function minutesOf(seconds: number | null): string {
  return seconds === null ? '' : String(Math.round((seconds / 60) * 100) / 100)
}

// parallelOf: how many tasks run at once, 1 to 64.
export function parallelOf(text: string): Checked {
  const t = text.trim()
  return /^[0-9]{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 64 ? { ok: true, value: String(Number(t)) } : bad('a whole number from 1 to 64')
}

// specOf: one model spec, alias[:effort[:harness]].
export function specOf(text: string): Checked {
  const t = text.trim()
  if (!t) return bad('a model spec, such as sonnet:high')
  if (/[\s,]/.test(t) || hasControl(t)) return bad('one spec, with no spaces or commas')
  if (t.startsWith('-')) return bad('a spec cannot start with "-"')
  return t.length > MAX_FIELD ? bad(`at most ${MAX_FIELD} characters`) : { ok: true, value: t }
}

export type Pool = { ok: true; value: string; specs: string[] } | { ok: false; error: string }

// poolOf: one spec or a pool of specs separated by commas, as `forge control models` takes them. An
// empty text is no change.
export function poolOf(text: string): Pool {
  const t = text.trim()
  if (!t) return { ok: true, value: '', specs: [] }
  const specs = t.split(',').map((s) => s.trim())
  if (specs.some((s) => !s)) return bad('specs separated by commas, such as haiku:xhigh,sonnet')
  for (const spec of specs) {
    const checked = specOf(spec)
    if (!checked.ok) return checked
  }
  const value = specs.join(',')
  return value.length > MAX_FIELD ? bad(`at most ${MAX_FIELD} characters`) : { ok: true, value, specs }
}

// agentNameOf: an agent's name, or inherit (the plan's) or none.
export function agentNameOf(text: string): Checked {
  const t = text.trim()
  return t === 'inherit' || t === 'none' || AGENT_NAME.test(t) ? { ok: true, value: t } : bad('lowercase letters, digits, - and _')
}

// skillOf: a skill's name, plugin:name or name#id.
export function skillOf(text: string): Checked {
  const t = text.trim()
  return SKILL_REF.test(t) ? { ok: true, value: t } : bad('a skill name, plugin:name or name#id')
}

// modelLabel is what a spec runs, "claude-opus-5-5 on claude": as the answer names it, else resolved
// from the registry as forge-dispatch.sh resolves it. null when forge does not know the alias.
export function modelLabel(controls: Controls, spec: string): string | null {
  const given = controls.models[spec]
  if (given) return given
  const text = spec.trim()
  if (!text || text.includes(',')) return null
  const [alias, , ...rest] = text.split(':')
  const harness = rest.join(':')
  const row = (controls.registry?.[alias] ?? []).find((r) => r.length >= 2 && (!harness || r[0] === harness))
  if (row) return `${row[1]} on ${row[0]}`
  return harness ? `${alias} on ${harness} (an id forge's registry does not list)` : null
}

// list joins words as a sentence does: "P0, P1 and P2".
export function list(words: string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

// blocking lists the severities that fail a review at a threshold: P2 blocks P0, P1 and P2.
export function blocking(level: Level): Level[] {
  return LEVELS.slice(0, LEVELS.indexOf(level) + 1)
}

function isLevel(value: string | null | undefined): value is Level {
  return (LEVELS as readonly string[]).includes(value ?? '')
}

// runLevel is the run's threshold, and whether the plan sets it (else forge's default applies).
export function runLevel(controls: Controls): { level: Level; set: boolean } {
  const level = controls.run.qa_threshold
  return { level: isLevel(level) ? level : DEFAULT_LEVEL, set: controls.run.qa_threshold_source === 'set' }
}

// taskLevel is a task's threshold: its own (none means P3), else the run's.
export function taskLevel(controls: Controls, id: string): { level: Level; own: boolean } {
  const own = controls.tasks[id]?.qa_threshold
  if (own === 'none') return { level: 'P3', own: true }
  if (isLevel(own)) return { level: own, own: true }
  return { level: runLevel(controls).level, own: false }
}

// finished: no scheduler runs the plan and every task merged, so no control has anything left to do.
export function finished(controls: Controls): boolean {
  const tasks = Object.values(controls.tasks)
  return !controls.live && tasks.length > 0 && tasks.every((t) => t.status === 'MERGED')
}

// canRetry: Retry now is offered while the run is live, for a task that ended without passing or that
// the escalation policy stopped. Never for one that waits for a person.
export function canRetry(controls: Controls, id: string): boolean {
  const task = controls.tasks[id]
  if (!controls.live || !task || task.status === 'MERGED' || WAITING.has(task.status)) return false
  return RETRYABLE.has(task.status) || task.escalation_stop
}

// planAgent is the agent a role takes from the plan, leaving the task's own aside: the tier's, else the
// role's ("-" is none).
export function planAgent(controls: Controls, id: string, role: Role): string | null {
  const roles = controls.agents?.roles[role] ?? {}
  const tier = controls.tasks[id]?.difficulty
  const name = (tier && roles[tier]) || roles.any
  return name && name !== '-' ? name : null
}

export interface RoleAgent {
  agent: string | null // the agent the role runs with
  own: boolean // the task names its own (an agent, or none)
  plan: string | null // the plan's, which inherit goes back to
}

export function roleAgent(controls: Controls, id: string, role: Role): RoleAgent {
  const entry = controls.agents?.tasks[id]?.[role]
  return { agent: entry?.agent ?? null, own: entry?.from === 'task', plan: planAgent(controls, id, role) }
}

export interface SkillLine {
  role: Role | null // null: both roles
  sign: '+' | '-'
  name: string
  text: string
}

// skillLines are a task's own lines of forced (+S) and blocked (-S) skills, "qa:+lint" for one role.
export function skillLines(controls: Controls, id: string): SkillLine[] {
  const lines: SkillLine[] = []
  for (const text of controls.agents?.tasks[id]?.skills ?? []) {
    const m = text.trim().match(/^(?:(dwarf|qa):)?([+-])(.+)$/)
    if (m && m[3].trim()) lines.push({ role: (m[1] as Role | undefined) ?? null, sign: m[2] as '+' | '-', name: m[3].trim(), text: text.trim() })
  }
  return lines
}

// The keys `forge control set` takes, as the panels name them.
const KEY_LABEL: Record<string, string> = {
  'qa-threshold': 'Reviews block from',
  timeout: 'Timeout',
  'escalate-after': 'Escalate after',
  'escalate-effort': 'Effort step',
  'verify-retries': 'Verify retries',
  'retry-budget': 'Retry budget',
  'infra-retries': 'Infra retries',
  'infra-backoff': 'Infra backoff',
  'infra-fallback': 'Infra fallback',
  'max-parallel': 'At once',
  'pre-review-tests': 'Tests before review',
  'pre-review-parallel': 'Test slots',
  'max-attempts': 'Attempt cap',
  'converge-window': 'Converge window',
  summaries: 'Summaries',
  'summaries-model': 'Summaries model',
  'brief-model': 'Brief model',
}

const ACTION_LABEL: Record<string, string> = {
  drain: 'Drain',
  resume: 'Resume',
  stop: 'Stop',
  retry: 'Retry',
  accept: 'Accept',
  add: 'Add a task',
  done: 'Done outside forge',
  pin: 'Pin',
  unpin: 'Unpin',
  skills: 'Skills',
  steer: 'Steer',
  'steer-requeued': 'Steer requeued',
  'steer-delivered': 'Steer delivered',
  'steer-sent': 'Steer sent',
  'files-added': 'Files added',
}

export interface LogLine {
  who: string
  what: string // what changed, and for which task
  change: string // previous → new, or the outcome
  at: number | null
}

// logLine is one line of the change log (control.log), as the Change log panel shows it.
export function logLine(entry: ControlChange): LogLine {
  const action = entry.action ?? '?'
  const key = entry.key ?? ''
  const agent = action === 'agent' || key.startsWith('agent.')
  let label: string
  if (action === 'models') label = `Models · ${key}`
  else if (action === 'agents') label = `Agents · ${key}`
  else if (agent) label = `Agent · ${ROLE_LABEL[key.slice(6) as Role] ?? key.slice(6)}`
  else if (action === 'set') label = KEY_LABEL[key] ?? key
  else label = ACTION_LABEL[action] ?? action
  const what = entry.task ? `${label} · ${entry.task}` : label
  const empty = key === 'pin' ? 'no pin' : agent ? "the plan's" : 'unset'
  const shown = (v: unknown): string => {
    if (v === null || v === undefined || v === '') return empty
    if (agent && v === '-') return 'none'
    if (key === 'timeout' && typeof v !== 'object' && /^[0-9]+$/.test(String(v))) return `${minutesOf(Number(v))} min`
    return typeof v === 'object' ? JSON.stringify(v) : String(v)
  }
  let change: string
  if (entry.outcome) change = entry.outcome === 'applied' ? 'applied' : `refused${typeof entry.reason === 'string' && entry.reason ? `: ${entry.reason}` : ''}`
  else if (action === 'drain' || action === 'resume') change = ''
  else if (action === 'stop') change = entry.value === 'now' ? 'now' : 'once running tasks finish'
  else if (action === 'retry' || action === 'accept' || action === 'add' || action === 'steer' || action === 'done') change = entry.value ? String(entry.value) : ''
  else change = `${shown(entry.previous)} → ${shown(entry.value)}`
  return { who: entry.actor ?? '?', what, change, at: entry.at }
}

export interface ControlsData {
  run: Live<RunDetail>
  controls: Live<Controls>
  again: () => void // reads the controls again now, as after a change
}

// useControls is a run's controls, read again whenever the run's details move: forge-ui stamps a run
// `updated` when control.log or a control file changes, so a change made in a terminal shows at the
// next update. Only a plan has controls.
export function useControls(key: string | null): ControlsData {
  const run = useRun(key)
  const detail = run.value
  const path = detail && detail.kind === 'plan' ? `/api/runs/${encodeURIComponent(detail.key)}/controls` : null
  const [controls, again] = useRead(path, Controls, detail?.updated)
  return { run, controls: path ? controls : NOTHING, again }
}

// useAgentList is the agents this machine has, for a run's pickers (its repository's and the user's).
export function useAgentList(key: string | null): Live<AgentList> {
  return useRead(key ? `/api/agents?run=${encodeURIComponent(key)}` : null, AgentList)[0]
}
