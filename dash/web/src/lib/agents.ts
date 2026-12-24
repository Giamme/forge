// Agents (H4, #343): the named agents forge hands to a task's implementer or reviewer, as forge-ui's
// Agents screen reads them (GET /api/agents[?project=ID]: `forge agents list --json --check`), worded
// and checked by forge-ui's own agentsview.js helpers. A save replaces the agent with exactly the
// editor's fields (`forge agents create NAME --force`, as forge-ui saves one).
import { useCallback } from 'react'
import type { Ask } from './ask'
import { useForgeUI } from './forge-ui'
import { useFresh } from './fresh'
import { useKept } from './kept'
import { usePref } from './prefs'
import { arr, nullable, obj, optional, str, unknown, type Infer } from './shape'
import { upper } from './words'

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
  return useFresh(project ? `/api/agents?project=${encodeURIComponent(project)}` : '/api/agents', AgentList, version)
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

// What the user changed of an agent. Saved, it shows until forge has read the agent again.
export interface Changed {
  draft: Draft
  of: Agent | null // as it was then
  over?: DraftField[]
  saved?: true
}

const DRAFT_FIELDS = ['description', 'roles', 'skills', 'mode', 'fallback', 'instructions'] as const
export type DraftField = (typeof DRAFT_FIELDS)[number]

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)

// follow puts what the user changed on top of what the agent's file holds now: another program may have changed that
// since. A field they did not touch is the file's; over are those that both changed, where a save puts theirs in place of
// the file's.
export function follow(changed: Changed, agent: Agent | null, view: Pick<AgentsView, 'draftOf'>): { draft: Draft; over: DraftField[] } {
  const { draft, of, over = [] } = changed
  if (!agent || !of) return { draft, over: [] }
  const began = view.draftOf(of)
  const now = view.draftOf(agent)
  const mine = DRAFT_FIELDS.filter((field) => !same(draft[field], began[field]) || over.includes(field))
  return {
    draft: { ...now, ...Object.fromEntries(mine.map((field) => [field, draft[field]])) },
    over: mine.filter((field) => !same(draft[field], now[field]) && (over.includes(field) || !same(now[field], began[field]))),
  }
}

// useChanged is what the user changed of the agent with this key, until it is saved or let go.
export function useChanged(project: string, key: string) {
  return useKept<Changed | null>(`agent:${project}:${key}`, null)
}

// leftOf is an agent that is not there any more, as it was, while what the user wrote of it is not saved.
export function leftOf(changed: Changed | null, view: Pick<AgentsView, 'draftOf'>): Agent | null {
  return changed?.of && !changed.saved && !same(changed.draft, view.draftOf(changed.of)) ? changed.of : null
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

// An agent the app made just now, and the list that did not have it yet.
interface Made {
  agent: Agent
  list: AgentList | undefined
}

// useAgentShown is agentShown for the pages: an agent made here just now is there at once, while forge is asked for the
// list again. Its second value says that one was made.
export function useAgentShown(picked: string, list: AgentList | undefined): [Agent | 'new' | null, (draft: Draft) => void] {
  const [made, setMade] = useKept<Made | null>('agents:made', null)
  const agent = agentShown(picked, list?.agents ?? []) ?? (made && made.list === list && agentKey(made.agent) === picked ? made.agent : null)
  const make = useCallback(
    ({ name, level, description, skills, mode, fallback, roles, instructions }: Draft) => setMade({ agent: { name, level, description, skills, mode, fallback, roles, instructions }, list }),
    [setMade, list],
  )
  return [agent, make]
}

// whyUnread is what forge says of an agent's file that it cannot read, without the file's path in front.
export function whyUnread(agent: Pick<Agent, 'error' | 'path'>): string | null {
  if (!agent.error) return null
  const at = `${agent.path}: `
  return upper(agent.path && agent.error.startsWith(at) ? agent.error.slice(at.length) : agent.error)
}

// deletion is the question that deletes an agent, for the editor and for the pane of one that cannot be read.
export function deletion(name: string, level: Draft['level'], project: string): Ask {
  return {
    title: `Delete the agent ${name}?`,
    text: 'A run that already took it keeps its own copy; new tasks can no longer pick it.',
    action: 'Delete',
    destructive: true,
    request: { kind: 'agents.remove', ...(project ? { project } : {}), name, level },
    closeOnDone: true,
  }
}

// The roles in the words the runs' pages use.
export function worksAs(roles: string[] | undefined): string {
  return roles?.length === 1 ? (roles[0] === 'qa' ? 'Reviewer' : 'Implementer') : 'Implementer and reviewer'
}
