// A new model profile as the app builds one: the models this machine can run (forge models --json, read
// with forge's setup), what can be picked from them, and the profile body `forge config profile create
// NAME --file -` saves. Pure: the setup page, the Profiles panel and their tests share it. forge checks
// every spec again when it saves the profile.
import { TIERS, type Profile, type Routing } from './setup'

export interface RunsOn {
  harness: string
  model: string
  efforts: string[]
  here: boolean
}

// A model of forge's registry, as forge models scanned it.
export interface MachineModel {
  alias: string
  model: string
  older: boolean
  usable: boolean
  harness: string | null // the first harness here that runs it
  efforts: string[] // what forge accepts on that harness, weakest first
  spec: string | null // the alias alone, or alias:effort:harness when its first harness is not here
  runs_on: RunsOn[]
}

// A model of a provider in opencode's own config (a local Ollama, say): a literal id on opencode.
export interface OpencodeModel {
  id: string
  provider: string
  name?: string | null
  here: boolean
  spec: string | null
  source: string
}

// A model a profile could name, on one harness (forge models --json, version 2): from forge's registry,
// from the harness's own list (forge models --scan asked it), or from opencode's config.
export interface CatalogRow {
  key: string // model@harness
  model: string // the id the harness takes
  harness: string
  name: string | null // the harness's own name for it, when it gave one
  alias: string | null // forge's alias, when the registry knows it
  spec: string | null // what a profile names: alias, alias:effort:harness or id:effort:harness; null when it cannot
  efforts: string[]
  here: boolean // its harness is on this machine
  listed: boolean | null // its harness was asked and listed it (false: asked, not listed; null: not asked)
  default: boolean // the harness's own default
  older: boolean // an alias that keeps an older version (sol-6.1)
  family: string // read from the id: claude-opus, gpt-sol, gemini-pro
  version: string // 5.5, 6.2; '' for a moving name
  snapshot: string
  sources: string[] // registry, codex, opencode, grok, antigravity, opencode.json
  live: boolean // here, named by a spec, and not left out of its harness's list
  latest: boolean // the newest version of its family (among the live ones, when it is live)
}

export interface HarnessFound {
  binary: string
  path: string | null
  can_list?: boolean // forge models --scan can ask it for its models
  listed?: { ok: boolean; error: string | null; at: string | null; count: number } | null
}

export interface ModelScan {
  version: number
  harnesses: Record<string, HarnessFound>
  models: MachineModel[]
  opencode: OpencodeModel[]
  catalog?: CatalogRow[] // version 2
  scanned_at?: string | null // when forge models --scan last asked the harnesses
  problems: string[]
}

// A model a profile can name: its alias (or literal id), the harness that runs it here, its efforts.
export interface Choice {
  key: string
  alias: string
  model: string
  harness: string
  efforts: string[]
  named: boolean // the harness must be named in the spec: it is not the alias's first
  older: boolean // not the newest version of its family
  family?: string
  version?: string
  name?: string | null
}

// versionKey orders versions as numbers: 4.10 after 4.9.
export function versionKey(version: string): number[] {
  return version.split('.').map((p) => Number.parseInt(p, 10) || 0)
}

function newerFirst(a: string, b: string): number {
  const x = versionKey(a)
  const y = versionKey(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (y[i] ?? -1) - (x[i] ?? -1)
    if (d) return d
  }
  return 0
}

const HARNESS_RANK = ['claude', 'codex', 'openclaude', 'opencode', 'antigravity', 'grok']

// compareRows sorts a catalogue by family, newest version first, then by harness.
export function compareRows(a: { family: string; version: string; harness: string; model: string }, b: typeof a): number {
  return (
    a.family.localeCompare(b.family) ||
    newerFirst(a.version, b.version) ||
    HARNESS_RANK.indexOf(a.harness) - HARNESS_RANK.indexOf(b.harness) ||
    a.model.localeCompare(b.model)
  )
}

export function choicesOf(scan: ModelScan | null | undefined): Choice[] {
  if (!scan) return []
  if (scan.catalog) {
    return scan.catalog
      .filter((r) => r.live && r.spec)
      .sort(compareRows)
      .map((r) => {
        const alias = r.alias ?? r.model
        return { key: r.key, alias, model: r.model, harness: r.harness, efforts: r.efforts, named: r.spec !== alias, older: !r.latest, family: r.family, version: r.version, name: r.name }
      })
  }
  const out: Choice[] = []
  for (const m of scan.models) {
    if (!m.usable || !m.harness || !m.spec) continue
    out.push({ key: m.alias, alias: m.alias, model: m.model, harness: m.harness, efforts: m.efforts, named: m.spec !== m.alias, older: m.older })
  }
  for (const m of scan.opencode) {
    if (!m.here || !m.spec) continue
    out.push({ key: m.id, alias: m.id, model: m.name || m.id, harness: 'opencode', efforts: [], named: true, older: false })
  }
  return out
}

export const DEFAULT_EFFORT = 'medium'

// specOf names a choice at an effort as forge reads it: alias[:effort], or alias:effort:harness.
export function specOf(choice: Choice, effort: string): string {
  if (!choice.named) return effort ? `${choice.alias}:${effort}` : choice.alias
  return `${choice.alias}:${effort || DEFAULT_EFFORT}:${choice.harness}`
}

// usableHere says whether a spec's model runs here: its alias is one the scan found usable (on the
// harness it names, if it names one).
export function usableHere(spec: string, scan: ModelScan | null | undefined): boolean {
  if (!scan) return true
  const [alias, , harness] = spec.split(':')
  if (scan.catalog) {
    const rows = scan.catalog.filter((r) => (r.alias ?? r.model) === alias || r.model === alias)
    if (rows.length) return rows.some((r) => r.here && (!harness || r.harness === harness))
  }
  const model = scan.models.find((m) => m.alias === alias)
  if (model) return model.runs_on.some((r) => r.here && (!harness || r.harness === harness))
  return !!harness && !!scan.harnesses[harness]?.path
}

// startEffort is the effort a model is picked at.
export function startEffort(choice: Choice): string {
  return choice.efforts.includes(DEFAULT_EFFORT) ? DEFAULT_EFFORT : (choice.efforts[choice.efforts.length - 1] ?? '')
}

// effortsOf are the efforts the model of a spec takes here, none when it does not run here.
export function effortsOf(spec: string, choices: Choice[]): string[] {
  const [alias, , harness] = spec.split(':')
  return choices.find((c) => c.alias === alias && (!harness || c.harness === harness))?.efforts ?? []
}

// withEffort is a spec at another effort.
export function withEffort(spec: string, effort: string): string {
  const [alias, , harness] = spec.split(':')
  return [alias, effort, harness].filter(Boolean).join(':')
}

export type Pool = Record<(typeof TIERS)[number], string[]>

// A profile as it is written on the page. The numbers and the level are as typed, '' for forge's own.
export interface Draft {
  name: string
  from: string // the profile it started from, '' for none
  dwarf: Pool
  qa: Pool
  planner: string
  final: string // who reviews the whole run at its end
  blocks: string // the least severe finding that holds work back, P0 to P3
  stronger: string // failed tries on one model before the next is stronger; 0 never
  retries: string // how often a run takes a failed task up again by itself
}

const emptyPool = (): Pool => ({ low: [], medium: [], high: [] })

// poolOf is a role's models by difficulty. The models a profile names for any difficulty stand where it names none.
export function poolOf(routing: Record<string, string[]> | undefined): Pool {
  const pool = emptyPool()
  for (const tier of TIERS) pool[tier] = [...(routing?.[tier]?.length ? routing[tier] : (routing?.any ?? []))]
  return pool
}

const asTyped = (value: unknown): string => (typeof value === 'number' || typeof value === 'string' ? String(value) : '')

// draftFrom starts a draft from a profile, or empty.
export function draftFrom(profile: Profile | null, name = ''): Draft {
  const routing = profile?.body?.routing
  const policy = profile?.body?.policy
  return {
    name,
    from: profile?.name ?? '',
    dwarf: poolOf(routing?.dwarf),
    qa: poolOf(routing?.qa),
    planner: routing?.planner ?? '',
    final: routing?.final_reviewer ?? '',
    blocks: asTyped(policy?.qa_threshold),
    stronger: asTyped(routing?.escalate_after),
    retries: asTyped(policy?.retry_failed),
  }
}

// copyName is a free name for a copy: balanced-2, or mine-3 for one of mine-2.
export function copyName(name: string, taken: string[]): string {
  const stem = name.replace(/-\d+$/, '')
  for (let n = 2; ; n++) if (!taken.includes(`${stem}-${n}`)) return `${stem}-${n}`
}

export const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

// problemOf says why a draft cannot be saved yet, or null.
export function problemOf(draft: Draft, taken: string[]): string | null {
  if (!draft.name) return 'Name it first.'
  if (!PROFILE_NAME.test(draft.name)) return 'A name is letters, digits, dots, dashes and underscores, and starts with a letter or a digit.'
  if (taken.includes(draft.name)) return `A profile is already called ${draft.name}.`
  if (!TIERS.some((t) => draft.dwarf[t].length)) return 'Pick at least one implementer.'
  return null
}

// bodyOf is the body forge saves: the profile it started from (its gates, its budget and the policies the page does not
// show kept), with what the draft says.
export function bodyOf(draft: Draft, base: Profile | null): Record<string, unknown> {
  const body: Record<string, unknown> = JSON.parse(JSON.stringify(base?.body ?? {}))
  delete body.source
  const routing: Record<string, unknown> = { ...((body.routing as Routing | undefined) ?? {}) }
  const policy: Record<string, unknown> = { ...((body.policy as Record<string, unknown> | undefined) ?? {}) }
  const put = (into: Record<string, unknown>, key: string, value: unknown) => {
    if (value === '' || value === undefined) delete into[key]
    else into[key] = value
  }
  for (const role of ['dwarf', 'qa'] as const) {
    const pool = Object.fromEntries(TIERS.filter((t) => draft[role][t].length).map((t) => [t, draft[role][t]]))
    put(routing, role, Object.keys(pool).length ? pool : undefined)
  }
  put(routing, 'planner', draft.planner)
  put(routing, 'final_reviewer', draft.final)
  put(routing, 'escalate_after', draft.stronger && Number(draft.stronger))
  put(policy, 'qa_threshold', draft.blocks)
  put(policy, 'retry_failed', draft.retries && Number(draft.retries))
  body.routing = routing
  if (Object.keys(policy).length) body.policy = policy
  else delete body.policy
  return body
}
