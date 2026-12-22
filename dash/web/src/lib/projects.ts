// Projects (H1, #340): the repositories forge's runs worked in, as forge-ui's Projects screen reads them
// (/api/projects...): each one's findings, every review finding and what happened to it, its memories
// (the learnings forge gives its dwarves), and the triage of its findings. A project is named by
// forge-ui's 8-hex id; the app finds its folders from that id (internal/command/library.go).
import { repoOf, working, type RunSummary } from './forge'
import { usePref } from './prefs'
import { useFollow, useRead, useRuns } from './live'
import { arr, bool, literal, nullable, num, obj, optional, rec, str, unknown, type Infer } from './shape'

export const ProjectRow = obj('project', {
  id: str,
  name: str,
  root: str,
  exists: bool,
  runs: num,
  live: num,
  last: optional(nullable(num)),
  checkouts: optional(num),
  memory_lines: optional(nullable(num)),
  open_findings: optional(nullable(num)),
})
export type ProjectRow = Infer<typeof ProjectRow>

export const ProjectList = obj('the project list', { projects: arr(ProjectRow) })
export type ProjectList = Infer<typeof ProjectList>

export const Checkout = obj('checkout', { path: str, exists: bool, branch: optional(nullable(str)), runs: num, root: optional(bool) })
export type Checkout = Infer<typeof Checkout>

export const ProjectRun = obj('project run', {
  key: optional(str),
  run_id: optional(nullable(str)),
  goal: optional(nullable(str)),
  state: optional(nullable(str)),
  started: optional(nullable(num)),
  updated: optional(nullable(num)),
})

export const ProjectDetail = obj('project', {
  id: str,
  name: str,
  root: str,
  exists: bool,
  live: num,
  checkouts: arr(Checkout),
  runs: arr(ProjectRun),
})
export type ProjectDetail = Infer<typeof ProjectDetail>

export const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const
// The states forge-ui gives a finding; "open" also counts the ones marked to file (still open work).
export const FINDING_STATES = ['open', 'to-file', 'filed', 'fixed', 'swept', 'dismissed', 'duplicate', 'shadow', 'unlabelled', 'superseded'] as const
export type FindingState = (typeof FINDING_STATES)[number]

export const Finding = obj('finding', {
  fp: nullable(str),
  record_fp: optional(nullable(str)),
  status: str,
  severity: nullable(str),
  confidence: optional(nullable(str)),
  location: optional(nullable(str)),
  summary: str,
  text: optional(str),
  run: optional(nullable(str)),
  run_id: optional(nullable(str)),
  task: optional(nullable(str)),
  kind: optional(nullable(str)),
  reviewer: optional(nullable(str)),
  verdict: optional(nullable(str)),
  at: optional(nullable(num)),
  count: optional(num),
  superseded: optional(bool),
  tags: optional(arr(str)),
  origin: optional(nullable(str)),
  fileable: optional(bool),
  draft: optional(unknown),
  record: optional(unknown),
})
export type Finding = Infer<typeof Finding>

export const Findings = obj('findings', {
  id: str,
  rows: arr(Finding),
  notes: optional(arr(str)),
  computed: optional(num),
})
export type Findings = Infer<typeof Findings>

export const Learning = obj('learning', {
  category: str,
  key: str,
  text: str,
  count: num,
  states: rec(str),
  last: optional(nullable(str)),
  dataset_only: optional(bool),
})
export type Learning = Infer<typeof Learning>

export const Memories = obj('memories', {
  id: str,
  sources: arr(obj('memory source', { path: str, root: optional(bool), branch: optional(nullable(str)), ok: optional(bool) })),
  differs: optional(bool),
  learnings: arr(Learning),
  notes: optional(arr(str)),
})
export type Memories = Infer<typeof Memories>

export const TriageState = obj('triage state', {
  state: literal('running', 'done', 'failed'),
  triage: optional(nullable(num)),
  spec: optional(nullable(str)),
  started: optional(nullable(str)),
  finished: optional(nullable(str)),
  findings: optional(nullable(num)),
  proposals: optional(nullable(num)),
  reason: optional(nullable(str)),
})
export type TriageState = Infer<typeof TriageState>

export const Proposal = obj('proposal', {
  id: str,
  kind: str,
  hash: str,
  fp: optional(nullable(str)),
  of: optional(nullable(str)),
  fps: optional(arr(str)),
  commit: optional(nullable(str)),
  tags: optional(arr(str)),
  title: optional(nullable(str)),
  why: optional(nullable(str)),
  decided: optional(unknown),
  state: optional(nullable(str)),
})
export type Proposal = Infer<typeof Proposal>

export const Triage = obj('triage', {
  state: nullable(TriageState),
  proposals: nullable(obj('proposals', { triage: optional(nullable(num)), proposals: arr(Proposal) })),
})
export type Triage = Infer<typeof Triage>

// ---- reads

// useProjects is the list of them, read again when a run is added and when one starts or ends.
export function useProjects() {
  const runs = useRuns().value?.runs
  const version = runs && `${runs.length} ${runs.filter(working).length}`
  return useRead('/api/projects', ProjectList, version)
}

export function useProject(id: string | null) {
  return useRead(id ? `/api/projects/${encodeURIComponent(id)}` : null, ProjectDetail)
}

export function useFindings(id: string | null, version?: unknown) {
  return useRead(id ? `/api/projects/${encodeURIComponent(id)}/findings` : null, Findings, version)
}

export function useMemories(id: string | null, version?: unknown) {
  return useRead(id ? `/api/projects/${encodeURIComponent(id)}/memories` : null, Memories, version)
}

// useTriage reads the project's triage, again every 5 s while one runs.
export function useTriage(id: string | null, running: boolean, version?: unknown) {
  return useFollow(id ? `/api/projects/${encodeURIComponent(id)}/triage` : null, Triage, running ? 5000 : null, version)
}

// ---- the picked project

const PICKED = 'projects.picked'
const isId = (value: unknown): value is string | null => value === null || (typeof value === 'string' && /^[0-9a-f]{8}$/.test(value))

// newestFirst are the projects, the one a run last worked in first.
export function newestFirst(list: readonly ProjectRow[]): ProjectRow[] {
  return [...list].sort((a, b) => (b.last ?? 0) - (a.last ?? 0))
}

// usePickedProject is the project the Projects panels show: the one picked, else the newest.
export function usePickedProject(list: ProjectRow[] | undefined): [string | null, (id: string) => void] {
  const [picked, setPicked] = usePref<string | null>(PICKED, null, isId)
  if (picked && (!list || list.some((p) => p.id === picked))) return [picked, setPicked]
  return [newestFirst(list ?? [])[0]?.id ?? null, setPicked]
}

// projectMeta is a project's line under its name: "3 runs · 1 live · 13 open findings · folder gone".
export function projectMeta(p: ProjectRow): string {
  const bits = [`${p.runs} ${p.runs === 1 ? 'run' : 'runs'}`]
  if (p.live > 0) bits.push(`${p.live} live`)
  if (p.open_findings) bits.push(`${p.open_findings} open ${p.open_findings === 1 ? 'finding' : 'findings'}`)
  if (!p.exists) bits.push('folder gone')
  return bits.join(' · ')
}

// ---- findings

export interface FindingFilter {
  status: 'open' | 'all' | FindingState
  severity: 'all' | (typeof SEVERITIES)[number]
  shadow: boolean // shadow reviews' findings too
  text: string
}

export const ALL_FINDINGS: FindingFilter = { status: 'open', severity: 'all', shadow: false, text: '' }

const OPEN: string[] = ['open', 'to-file']

export function isOpen(row: Finding): boolean {
  return OPEN.includes(row.status)
}

export function filterFindings(rows: Finding[], filter: FindingFilter): Finding[] {
  const words = filter.text.trim().toLowerCase()
  return rows.filter(
    (row) =>
      (filter.shadow || row.kind !== 'shadow' || filter.status === 'shadow') &&
      (filter.severity === 'all' || row.severity === filter.severity) &&
      (filter.status === 'all' || (filter.status === 'open' ? isOpen(row) : row.status === filter.status)) &&
      (!words || `${row.summary} ${row.location ?? ''} ${row.task ?? ''} ${row.reviewer ?? ''}`.toLowerCase().includes(words)),
  )
}

// countsOf counts the rows by state, with "open" counting the ones to file too.
export function countsOf(rows: Finding[], shadow: boolean): Record<string, number> {
  const counts: Record<string, number> = { all: 0, open: 0 }
  for (const row of rows) {
    if (!shadow && row.kind === 'shadow') continue
    counts.all += 1
    counts[row.status] = (counts[row.status] ?? 0) + 1
    if (isOpen(row) && row.status !== 'open') counts.open += 1
  }
  return counts
}

// fpOf is the fingerprint forge findings takes for a row: its record's, which a finding repeated over
// rounds shares.
export function fpOf(row: Finding): string | null {
  const fp = row.record_fp ?? row.fp
  return fp && /^[0-9a-f]{12}$/.test(fp) ? fp : null
}

// summaryOf is a finding's text without forge's "- [P1][CONFIRMED] file:line —" lead.
export function summaryOf(row: Finding): string {
  return row.summary.replace(/^\s*-\s*(\[[^\]]*\]\s*)*/, '').replace(/^\S+:\d+(-\d+)?\s+[—-]\s+/, '').trim() || row.summary
}

export const STATE_WORD: Record<string, string> = {
  open: 'Open',
  'to-file': 'To file',
  filed: 'Filed',
  fixed: 'Fixed',
  swept: 'Swept',
  dismissed: 'Dismissed',
  duplicate: 'Duplicate',
  shadow: 'Shadow',
  unlabelled: 'Unlabelled',
  superseded: 'Superseded',
}

// ---- memories

export const LEARNING_STATE: Record<string, string> = {
  in_memory: 'In memory',
  waiting: 'Waiting for a second run',
  stale: 'Dropped: stale',
  capped: 'Trimmed by the cap',
  muted: 'Not given (curated out)',
  dropped: 'Dropped',
  gone: 'From a checkout that is gone',
}

export const CATEGORY_WORD: Record<string, string> = { verify: 'Verify', trap: 'Known trap', finding: 'Recurring finding' }

// learningState is what forge does with a learning: in memory in any checkout wins.
export function learningState(learning: Learning): string {
  const states = Object.values(learning.states)
  if (states.length === 0) return learning.dataset_only ? 'gone' : 'dropped'
  for (const word of ['in_memory', 'waiting', 'capped', 'stale', 'muted']) if (states.includes(word)) return word
  return states[0]
}

export const keyOf = (learning: Learning) => `${learning.category}:${learning.key}`

// ---- triage

export const PROPOSAL_KINDS: Record<string, string> = {
  duplicate: 'Duplicates',
  fixed: 'Already fixed',
  tag: 'Tags',
  issue: 'Issues to file',
  plan: 'Plans',
}

export function proposalFps(p: Proposal): string[] {
  const raw = p.kind === 'duplicate' || p.kind === 'fixed' ? [p.fp] : (p.fps ?? [])
  return [...new Set(raw.filter((fp): fp is string => typeof fp === 'string' && fp !== ''))]
}

const noun = (n: number) => `${n} finding${n === 1 ? '' : 's'}`

export function proposalLine(p: Proposal): string {
  const n = proposalFps(p).length
  switch (p.kind) {
    case 'duplicate':
      return `${p.fp ?? '?'} repeats ${p.of ?? '?'}`
    case 'fixed':
      return `${p.fp ?? '?'} is fixed${p.commit ? ` by ${p.commit.slice(0, 12)}` : ''}`
    case 'tag':
      return `Tag ${noun(n)}: ${(p.tags ?? []).join(', ')}`
    case 'issue':
      return `An issue for ${noun(n)}: ${p.title ?? ''}`
    case 'plan':
      return `A plan for ${noun(n)}: ${p.title ?? ''}`
  }
  return p.kind
}

export function decided(p: Proposal): string | null {
  if (p.state && p.state !== 'pending' && p.state !== 'open') return p.state
  if (p.decided && typeof p.decided === 'object') {
    const d = p.decided as { action?: unknown; state?: unknown }
    if (typeof d.action === 'string') return d.action
    if (typeof d.state === 'string') return d.state
  }
  return typeof p.decided === 'string' ? p.decided : null
}

// sameFolder compares two folders as forge writes them, a trailing slash or a Windows case aside.
export function sameFolder(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const norm = (p: string) => p.replace(/[\\/]+$/, '').replace(/\\/g, '/')
  const x = norm(a)
  const y = norm(b)
  return x === y || (/^[a-z]:\//i.test(x) && x.toLowerCase() === y.toLowerCase())
}

export function runsIn(runs: readonly RunSummary[], root: string): RunSummary[] {
  return runs.filter((run) => sameFolder(repoOf(run), root)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
}
