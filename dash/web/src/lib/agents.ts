// Agents (H4, #343): the named agents forge hands to a task's implementer or reviewer, as forge-ui's
// Agents screen reads them (GET /api/agents[?project=ID]: `forge agents list --json --check`), worded
// and checked by forge-ui's own agentsview.js helpers. A save replaces the agent with exactly the
// editor's fields (`forge agents create NAME --force`, as forge-ui saves one).
import { useCallback } from 'react'
import { useForgeUI } from './forge-ui'
import { useKept } from './kept'
import { useRead } from './live'
import { usePref } from './prefs'
import { arr, nullable, obj, optional, str, unknown, type Infer } from './shape'

export const Agent = obj('agent', {
  name: str,
  level: optional(nullable(str)),
  path: optional(nullable(str)),
  description: optional(nullable(str)),
  skills: optional(arr(str)),
  mode: optional(nullable(str)),
  fallback: optional(nullable(str)),
  roles: optional(arr(str)),
  instructions: optional(nullable(str)),
  error: optional(nullable(str)),
  check: optional(nullable(unknown)),
  shadows: optional(nullable(unknown)),
  shadowed_by: optional(nullable(unknown)),
})
export type Agent = Infer<typeof Agent>

export const AgentList = obj('the agents', {
  agents: arr(Agent),
  shadowed: optional(arr(Agent)),
  repo: optional(nullable(str)),
})
export type AgentList = Infer<typeof AgentList>

export interface Draft {
  name: string
  level: 'user' | 'repo'
  editing: boolean
  description: string
  mode: 'isolated' | 'additive'
  fallback: 'refuse' | 'additive'
  roles: ('dwarf' | 'qa')[]
  skills: string[]
  instructions: string
}

export interface CheckLine {
  tone: 'ok' | 'warn' | 'bad' | 'none'
  text: string
  lines: string[]
}

// What the app calls in forge-ui's agentsview.js (ui/forge_ui/static/agentsview.js documents each).
export interface AgentsView {
  NAME: RegExp
  draftOf(agent: Agent | null): Draft
  validate(draft: Draft, project: string | null): { ok: boolean; errors: Partial<Record<'name' | 'description' | 'instructions' | 'skills' | 'level', string>> }
  skillRef(entry: unknown, catalogue: unknown): string
  resolve(ref: string, catalogue: unknown): { name: string; id?: string; harnesses?: Record<string, unknown>; skipped?: Record<string, unknown> } | null
  pickable(catalogue: unknown, filter: { text?: string; harness?: string }, chosen: string[]): { name: string; id?: string; description?: string | null }[]
  checkOf(agent: Agent): CheckLine
  whereText(agent: Agent, listing: AgentList | null): string
  rolesText(roles: string[] | undefined): string
}

export function useAgentsView(): { view: AgentsView | null; failure: string | null } {
  const { module, failure } = useForgeUI<AgentsView>('agents')
  return { view: module, failure }
}

export function useAgents(project: string, version: unknown) {
  return useRead(project ? `/api/agents?project=${encodeURIComponent(project)}` : '/api/agents', AgentList, version)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

// The project whose repository's agents show beside yours ('' for yours only), and the agent picked:
// "user:NAME", "repo:NAME", "+" for a new one, or '' for none.
export function useAgentsProject() {
  return usePref('agents.project', '', isString)
}

export function usePickedAgent() {
  return usePref('agents.picked', '', isString)
}

// The version of the agents on screen, and how to say that they changed: the list, the editor and the pane read
// them again together.
export function useAgentsVersion(): [number, () => void] {
  const [version, setVersion] = useKept('agents:version', 0)
  const changed = useCallback(() => setVersion((n) => n + 1), [setVersion])
  return [version, changed]
}

export function agentKey(agent: Pick<Agent, 'name' | 'level'>): string {
  return `${agent.level === 'repo' ? 'repo' : 'user'}:${agent.name}`
}

// The harnesses that cannot hide their own skills (scripts/forge_skillset.py SUPPORT): an isolated
// agent there refuses the task or runs with both, as its fallback says.
export const CANNOT_HIDE = ['openclaude', 'antigravity', 'grok']

export interface HarnessLine {
  harness: string
  tone: 'ok' | 'warn' | 'bad'
  text: string // what the agent does there, in full
  short: string // the same for a column of the list: "loads 2", "loads 1 of 2", "refuses"
  skips: { skill: string; why: string }[] // its skills this harness leaves out, each with the catalogue's reason
}

// harnessLines says what the agent does on each harness: only its own skills, its own and the
// harness's, runs with both or refuses where the harness cannot hide its own, and the skills a harness
// skips (the catalogue says why).
export function harnessLines(draft: Pick<Draft, 'mode' | 'fallback' | 'skills'>, harnesses: string[], view: AgentsView, catalogue: unknown): HarnessLine[] {
  const all = draft.skills.length
  return harnesses.map((harness) => {
    const shows = draft.mode === 'isolated' && CANNOT_HIDE.includes(harness) // it shows its own skills whatever the agent says
    if (shows && draft.fallback !== 'additive') return { harness, tone: 'bad', text: 'Refuses the task: it cannot hide its own skills.', short: 'refuses', skips: [] }
    const skips = draft.skills.flatMap((ref) => {
      const why = view.resolve(ref, catalogue)?.skipped?.[harness]
      return typeof why === 'string' ? [{ skill: ref, why: why.replace(new RegExp(`^${harness} `), '') }] : []
    })
    return {
      harness,
      tone: skips.length || shows ? 'warn' : 'ok',
      text: shows ? 'Runs with both: it cannot hide its own skills.' : draft.mode === 'additive' ? "Its skills and the harness's own." : 'Only its skills.',
      short: !all ? 'no skills' : skips.length ? `loads ${all - skips.length} of ${all}` : `loads ${all}`,
      skips,
    }
  })
}

// agentShown is the agent the Agents pages show: the one picked, the first before any pick, 'new' for one that is
// being made (also where there is none yet), null for a pick that is not there now.
export function agentShown(picked: string, agents: Agent[]): Agent | 'new' | null {
  if (picked === '+' || (!picked && !agents.length)) return 'new'
  return (picked ? agents.find((a) => agentKey(a) === picked) : agents[0]) ?? null
}

// The roles in the words the runs' pages use.
export function worksAs(roles: string[] | undefined): string {
  return roles?.length === 1 ? (roles[0] === 'qa' ? 'Reviewer' : 'Implementer') : 'Implementer and reviewer'
}
