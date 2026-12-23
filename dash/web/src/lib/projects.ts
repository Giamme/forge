// Projects (H1, #340): the repositories forge's runs worked in, as forge-ui's Projects screen reads them
// (/api/projects...): each one's findings, every review finding and what happened to it, its memories
// (the learnings forge gives its dwarves), and the triage of its findings. A project is named by
// forge-ui's 8-hex id; the app finds its folders from that id (internal/command/library.go).
import { useCallback } from 'react'
import type { LampState } from '@/components/forge/states'
import { repoOf, working, type RunSummary } from './forge'
import type { Live } from './forgedata'
import { useKept } from './kept'
import { useFollow, useRead, useRuns } from './live'
import { needsOf } from './needs'
import { usePref } from './prefs'
import { arr, bool, literal, nullable, num, obj, optional, rec, str, unknown, type Infer } from './shape'
import { useNow } from './time'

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
  open_findings: optional(nullable(num)), // null while forge still counts them
})
export type ProjectRow = Infer<typeof ProjectRow>

// counting: the list came before the findings of every run were read, and is asked for again (forgedata.ts).
export const ProjectList = obj('the project list', { projects: arr(ProjectRow), counting: optional(bool) })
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

// Occurrence is one review that found it: a finding repeated over rounds is one row with each of them.
export const Occurrence = obj('occurrence', {
  run: optional(nullable(str)),
  run_id: optional(nullable(str)),
  task: optional(nullable(str)),
  attempt: optional(nullable(num)),
  kind: optional(nullable(str)),
  reviewer: optional(nullable(str)),
  at: optional(nullable(num)),
})
export type Occurrence = Infer<typeof Occurrence>

export const Finding = obj('finding', {
  id: optional(nullable(str)), // its id in a diff (lib/diff.ts): <execution>:<n>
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
  final_review: optional(nullable(str)), // the final review that found it, when one did
  attempt: optional(nullable(num)),
  kind: optional(nullable(str)),
  reviewer: optional(nullable(str)),
  verdict: optional(nullable(str)),
  at: optional(nullable(num)),
  count: optional(num),
  occurrences: optional(arr(Occurrence)),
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
  rows: optional(arr(obj('learning row', { role: optional(nullable(str)) }))), // who wrote it down, each time
  last: optional(nullable(str)),
  dataset_only: optional(bool),
})
export type Learning = Infer<typeof Learning>

// MemorySource is a checkout's memory.md: what it holds now, by category, and the most lines it may. A
// checkout that has no memory yet, or whose memory forge could not read (ok is false), says null for it.
export const MemorySource = obj('memory source', {
  path: str,
  root: optional(bool),
  branch: optional(nullable(str)),
  ok: optional(bool),
  memory: optional(nullable(arr(obj('memory section', { category: str, lines: arr(unknown) })))),
  max_lines: optional(nullable(num)),
})
export type MemorySource = Infer<typeof MemorySource>

export const Memories = obj('memories', {
  id: str,
  sources: arr(MemorySource),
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
  why: optional(nullable(str)), // of a duplicate
  evidence: optional(nullable(str)), // of one that is fixed
  body: optional(nullable(str)), // an issue's text
  request: optional(nullable(str)), // what a plan would be asked for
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

// useFindings are a project's findings, for each panel that shows them; changed() reads them again after
// a command changed one.
export function useFindings(id: string | null): [Live<Findings>, () => void] {
  const [version, setVersion] = useKept(`findings:${id}:version`, 0)
  const [live] = useRead(id ? `/api/projects/${encodeURIComponent(id)}/findings` : null, Findings, version)
  return [live, useCallback(() => setVersion((n) => n + 1), [setVersion])]
}

// useMemories is what forge learned in a project; changed() reads it again.
export function useMemories(id: string | null): [Live<Memories>, () => void] {
  const [version, setVersion] = useKept(`memories:${id}:version`, 0)
  const [live] = useRead(id ? `/api/projects/${encodeURIComponent(id)}/memories` : null, Memories, version)
  return [live, useCallback(() => setVersion((n) => n + 1), [setVersion])]
}

// useTriage reads the project's triage, again every 5 s while one runs.
export function useTriage(id: string | null, running: boolean, version?: unknown) {
  return useFollow(id ? `/api/projects/${encodeURIComponent(id)}/triage` : null, Triage, running ? 5000 : null, version)
}

// ---- what a project does now

export interface ProjectNow {
  lamp: LampState
  word: string
  waits: number // what waits for you there: questions, decisions, steps and plans to approve
  alert: boolean // it needs you, or its folder is gone
}

// projectNow is what a project does now, the first that is true of it: its folder is gone, something there
// waits for you, a run is at work, or nothing. now is in epoch seconds.
export function projectNow(project: Pick<ProjectRow, 'root' | 'exists' | 'live'>, runs: readonly RunSummary[], now: number): ProjectNow {
  const waits = Object.values(needsOf(runsIn(runs, project.root), now)).reduce((sum, n) => sum + n, 0)
  if (!project.exists) return { lamp: 'hollow-red', word: 'Folder gone', waits, alert: true }
  if (waits > 0) return { lamp: 'hollow-red', word: waits === 1 ? '1 needs you' : `${waits} need you`, waits, alert: true }
  if (project.live > 0) return { lamp: 'amber', word: project.live === 1 ? '1 run at work' : `${project.live} runs at work`, waits, alert: false }
  return { lamp: 'off', word: 'Idle', waits, alert: false }
}

// useProjectNow says it wherever projects are listed, so that a project has the same lamp in all of them.
export function useProjectNow(): (project: ProjectRow) => ProjectNow {
  const runs = useRuns().value?.runs
  const now = useNow(60_000)
  return useCallback((project) => projectNow(project, runs ?? [], now / 1000), [runs, now])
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

// withoutLead is a finding's text without forge's "- [P1][CONFIRMED] file:line —" lead, as a sentence.
function withoutLead(text: string): string {
  const said = text.replace(/^\s*-\s*(\[[^\]]*\]\s*)*/, '').replace(/^\S+:\d+(-\d+)?\s+[—-]\s+/, '').trim() || text
  return said.charAt(0).toUpperCase() + said.slice(1)
}

// summaryOf is a finding in a line, textOf all its reviewer wrote.
export const summaryOf = (row: Finding): string => withoutLead(row.summary)
export const textOf = (row: Finding): string => withoutLead(row.text || row.summary)

// findingKey tells a project's findings apart, for a list's rows and for the one that is picked.
export function findingKey(row: Finding): string {
  return `${row.fp ?? row.record_fp ?? ''}:${row.run ?? ''}:${row.task ?? ''}:${row.summary.slice(0, 40)}`
}

// severityOf is a finding's severity as a number, or null when its reviewer gave none.
export function severityOf(row: Finding): 0 | 1 | 2 | 3 | null {
  const at = SEVERITIES.indexOf(row.severity as (typeof SEVERITIES)[number])
  return at < 0 ? null : (at as 0 | 1 | 2 | 3)
}

// fileOf is the file a finding is about, without its line.
export function fileOf(row: Finding): string | null {
  return row.location?.replace(/:\d+(-\d+)?$/, '').trim() || null
}

const RECORDED: [string, string][] = [
  ['reason', 'Why'],
  ['commit', 'Fixed by'],
  ['duplicate_of', 'Repeats'],
  ['issue', 'Issue'],
  ['note', 'Note'],
]

// recordedOf is what forge wrote down about a finding when its state changed.
export function recordedOf(row: Finding): { name: string; text: string }[] {
  const record = (typeof row.record === 'object' && row.record !== null ? row.record : {}) as Record<string, unknown>
  return RECORDED.flatMap(([key, name]) => {
    const value = record[key]
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
    return text ? [{ name, text }] : []
  })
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

// What forge does with a learning, in words and as a lamp.
export const LEARNING_LOOK: Record<string, { word: string; lamp: LampState }> = {
  in_memory: { word: 'Told to the agents', lamp: 'green' },
  waiting: { word: 'Waits until a second run finds it too', lamp: 'hollow-amber' },
  stale: { word: 'Dropped: the path it is about is gone', lamp: 'off' },
  capped: { word: 'Left out: the memory is full', lamp: 'hollow-amber' },
  muted: { word: 'Not told: curated out', lamp: 'off' },
  dropped: { word: 'Dropped', lamp: 'off' },
  gone: { word: 'From a checkout that is gone', lamp: 'off' },
}

export const CATEGORIES = ['verify', 'trap', 'finding'] as const
export type Category = (typeof CATEGORIES)[number]
export const CATEGORY_WORD: Record<string, string> = { verify: 'Check to run', trap: 'Known trap', finding: 'Recurring finding' }
export const CATEGORY_HEAD: Record<Category, string> = { verify: 'Checks to run', trap: 'Known traps', finding: 'Findings that recur' }

// byHand says that you wrote a learning down, not a run.
export const byHand = (learning: Learning) => !!learning.rows?.length && learning.rows.every((row) => row.role === 'person')

// learningParts are a learning's words and the paths it is about, which forge keeps at its end: "Money is
// integer cents [src/payments]".
export function learningParts(text: string): { words: string; paths: string[] } {
  const found = /\s*\[([^\][]+)\]\s*$/.exec(text)
  if (!found) return { words: text, paths: [] }
  return { words: text.slice(0, found.index), paths: found[1].split(',').map((path) => path.trim()).filter(Boolean) }
}

// linesOf is how many lines a checkout's memory holds.
export const linesOf = (source: MemorySource): number => (source.memory ?? []).reduce((sum, part) => sum + part.lines.length, 0)

// ROLES are who forge tells its memory, and TOLD what of it each gets (docs/memory.md, Slices).
export const ROLES = { planner: 'The planner', dwarf: 'The dwarves', qa: 'The reviewers' } as const
export type Role = keyof typeof ROLES
export const TOLD: Record<Category, readonly Role[]> = { verify: ['planner', 'dwarf'], trap: ['planner', 'dwarf', 'qa'], finding: ['planner', 'dwarf', 'qa'] }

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
