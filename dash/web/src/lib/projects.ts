// Projects (H1, #340): the repositories forge's runs worked in, as forge-ui's Projects screen reads them
// (/api/projects...): each one's findings, every review finding and what happened to it, its memories
// (the learnings forge gives its dwarves), and the triage of its findings. A project is named by
// forge-ui's 8-hex id; the app finds its folders from that id (internal/command/library.go).
import { useCallback, useEffect, useMemo } from 'react'
import type { LampState } from '@/components/forge/states'
import { rootsOf, type InRepos, type RunSummary } from './forge'
import type { Live } from './forgedata'
import { onComeBack, useFresh } from './fresh'
import { useKept } from './kept'
import { useFollow, useForgeData, useRead, useRuns, useTopic } from './live'
import { inAll, needsOf, useAside, type Aside } from './needs'
import { usePref } from './prefs'
import { withoutMarks } from './results'
import { arr, bool, literal, nullable, num, obj, optional, rec, str, unknown, type Infer, type Shape } from './shape'
import { useNow } from './time'
import { begun } from './words'

export const ProjectRow = obj('project', {
  id: str,
  name: str,
  root: str,
  exists: bool,
  git: optional(nullable(bool)), // whether it is a git repository, which a run needs
  runs: num,
  live: num,
  last: optional(nullable(num)),
  opened: optional(nullable(num)), // when its folder was opened as a project; null where only its runs make it one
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
  fileable: optional(bool), // forge can file it: a finished review of a run that is still here left it open
  filed: optional(nullable(obj('issue of a finding', { url: optional(nullable(str)), state: optional(nullable(str)) }))),
  draft: optional(unknown),
  record: optional(unknown),
})
export type Finding = Infer<typeof Finding>

export const Findings = obj('findings', {
  id: str,
  rows: arr(Finding),
  notes: optional(arr(str)),
  computed: optional(num),
  repo: optional(nullable(str)), // where on GitHub an issue goes: '' for a project GitHub does not have, null when forge could not tell
})
export type Findings = Infer<typeof Findings>

export const Learning = obj('learning', {
  category: str,
  key: str,
  text: str,
  count: num,
  states: rec(str),
  rows: optional(arr(obj('learning row', { role: optional(nullable(str)), text: optional(nullable(str)) }))), // who wrote it down each time, and how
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
  memory: optional(nullable(arr(obj('memory section', { category: str, lines: arr(obj('memory line', { text: str })) })))),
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
  reason: optional(nullable(str)), // why it failed, in forge's word for it (triageWhy says it)
  detail: optional(nullable(str)), // what the model or its harness said last, of one that failed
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
  plan_dir: optional(nullable(str)), // where forge wrote a plan that was approved
  run: optional(nullable(str)), // and its key among the runs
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

// progressOf says how far runs are, in a word that changes when there is one more, when a task goes on to another state and
// when a review is in: what they found and learned may be more then.
const progress = new WeakMap<readonly RunSummary[], string>()
export function progressOf(runs: readonly RunSummary[]): string {
  const known = progress.get(runs)
  if (known !== undefined) return known
  const counts = new Map<string, number>()
  const count = (what: string, n: number) => counts.set(what, (counts.get(what) ?? 0) + n)
  for (const run of runs) {
    for (const [state, n] of Object.entries(run.counts)) count(state, n)
    if (run.final_review) count(`review ${run.final_review}`, 1)
  }
  const word = [`${runs.length} runs`, ...[...counts].map(([what, n]) => `${what} ${n}`).sort()].join(', ')
  progress.set(runs, word)
  return word
}

export const PROJECTS = '/api/projects'

// useProjects is the list of them, read again as the runs go on, when a window opened a folder as one or took it off, and
// after the app changed what it counts.
export function useProjects() {
  const runs = useRuns().value?.runs
  const changed = useTopic<{ at: number }>('projects')?.at ?? ''
  return useRead(PROJECTS, ProjectList, runs && `${changed} ${progressOf(runs)}`)
}

// useProjectsAgain has the list read again for a project in which no run can start yet, when the person comes back to the
// app and a moment after a line in one of its terminals: nothing else tells the app of a `git init`, or that the folder of
// the picked one is back.
export function useProjectsAgain(projects: readonly ProjectRow[] | undefined) {
  const data = useForgeData()
  const [picked] = usePref<string | null>(PICKED, null, isId)
  const lacks = projects?.some(({ id, exists, git }) => (exists ? git === false : id === picked)) ?? false
  useEffect(() => (lacks ? onComeBack((since) => data.refresh(PROJECTS, since)) : undefined), [data, lacks])
}

// useProject is a project's own answer, asked for again once the list has the project, or has it no more.
export function useProject(id: string | null) {
  const listed = useProjects()[0].value?.projects.some((project) => project.id === id)
  return useFresh(id ? `/api/projects/${encodeURIComponent(id)}` : null, ProjectDetail, listed)
}

// useOfProject is an answer about a project that its runs add to, and that other programs change. changed() reads it again
// after a command of the app changed it, and the list, which counts it.
function useOfProject<T>(id: string | null, what: 'findings' | 'memories', shape: Shape<T>): [Live<T>, () => void] {
  const data = useForgeData()
  const [version, setVersion] = useKept(`${what}:${id}:version`, 0)
  const root = useProjects()[0].value?.projects.find((p) => p.id === id)?.root
  const runs = useRuns().value?.runs
  const far = useMemo(() => (root && runs ? progressOf(runsIn(runs, root)) : ''), [root, runs])
  const [live] = useFresh(id ? `/api/projects/${encodeURIComponent(id)}/${what}` : null, shape, `${version}: ${far}`)
  const changed = useCallback(() => {
    setVersion((n) => n + 1)
    data.refresh(PROJECTS, Date.now())
  }, [data, setVersion])
  return [live, changed]
}

// useFindings are a project's findings, for each panel that shows them, and useMemories what forge learned in it.
export const useFindings = (id: string | null) => useOfProject(id, 'findings', Findings)
export const useMemories = (id: string | null) => useOfProject(id, 'memories', Memories)

// useTriage reads the project's triage, again every 5 s while one runs.
export function useTriage(id: string | null, running: boolean, version?: unknown) {
  return useFollow(id ? `/api/projects/${encodeURIComponent(id)}/triage` : null, Triage, running ? 5000 : null, version)
}

// ---- what a project does now

export interface ProjectNow {
  lamp: LampState
  word: string
  waits: number // what waits for you there: questions, decisions, steps, runs that stopped and plans to approve
  alert: boolean // it needs you, or its folder is gone
}

// projectNow is what a project does now, the first that is true of it: its folder is gone, something there
// waits for you, a run is at work, or nothing. now is in epoch seconds.
export function projectNow(project: Pick<ProjectRow, 'root' | 'exists' | 'live'>, runs: readonly RunSummary[], now: number, aside?: Aside): ProjectNow {
  const waits = inAll(needsOf(runsIn(runs, project.root), now, aside))
  if (!project.exists) return { lamp: 'hollow-red', word: 'Folder gone', waits, alert: true }
  if (waits > 0) return { lamp: 'hollow-red', word: waits === 1 ? '1 needs you' : `${waits} need you`, waits, alert: true }
  if (project.live > 0) return { lamp: 'amber', word: project.live === 1 ? '1 run at work' : `${project.live} runs at work`, waits, alert: false }
  return { lamp: 'off', word: 'Idle', waits, alert: false }
}

// useProjectNow says it wherever projects are listed, so that a project has the same lamp in all of them.
export function useProjectNow(): (project: ProjectRow) => ProjectNow {
  const runs = useRuns().value?.runs
  const now = useNow(60_000)
  const [aside] = useAside()
  return useCallback((project) => projectNow(project, runs ?? [], now / 1000, aside), [runs, now, aside])
}

// ---- the picked project

const PICKED = 'projects.picked'
const isId = (value: unknown): value is string | null => value === null || (typeof value === 'string' && /^[0-9a-f]{8}$/.test(value))

// newestFirst are the projects, the one that a run last worked in, or that was opened last, first.
export function newestFirst(list: readonly ProjectRow[]): ProjectRow[] {
  return [...list].sort((a, b) => lastAt(b) - lastAt(a))
}

const lastAt = ({ last, opened }: ProjectRow): number => Math.max(last ?? 0, opened ?? 0)

// workFirst orders them with the ones at work first, and then the newest.
export const workFirst = (a: ProjectRow, b: ProjectRow): number => b.live - a.live || lastAt(b) - lastAt(a)

// usePickedProject is the project the Projects panels show: the one picked, else the newest.
export function usePickedProject(list: ProjectRow[] | undefined): [string | null, (id: string) => void] {
  const [picked, setPicked] = usePref<string | null>(PICKED, null, isId)
  if (picked && (!list || list.some((p) => p.id === picked))) return [picked, setPicked]
  return [newestFirst(list ?? [])[0]?.id ?? null, setPicked]
}

// usePickedRow is the picked project as the list has it; null while there is none.
export function usePickedRow(): ProjectRow | null {
  const projects = useProjects()[0].value?.projects
  const [picked] = usePickedProject(projects)
  return projects?.find((project) => project.id === picked) ?? null
}

// projectsToPick is what a menu lists to pick from: the newest whose folder is there, and the picked one in any case.
export function projectsToPick(list: readonly ProjectRow[], picked: string | null, most = 10): ProjectRow[] {
  const there = newestFirst(list).filter((project) => project.exists || project.id === picked)
  const near = there.slice(0, most)
  const own = there.find((project) => project.id === picked)
  return !own || near.includes(own) ? near : [...near.slice(0, most - 1), own]
}

// ---- findings

export interface FindingFilter {
  status: 'open' | 'all' | FindingState
  severity: 'all' | (typeof SEVERITIES)[number]
  shadow: boolean // second reviews' findings too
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

// withoutLead is a finding's text without forge's "- [P1][CONFIRMED] file:line —" lead and without the marks that its
// reviewer wrote for forge at its end, as a sentence.
function withoutLead(all: string): string {
  const text = withoutMarks(all)
  const said = text.replace(/^\s*-\s*(\[[^\]]*\]\s*)*/, '').replace(/^\S+:\d+(-\d+)?\s+[—-]\s+/, '').trim() || text
  return begun(said)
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
  ['draft', 'Its draft'],
  ['issue', 'Issue'],
  ['note', 'Note'],
]

const fields = (value: unknown) => (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>

// recordedOf is what forge wrote down about a finding when its state changed. href is where one of them leads: its issue.
export function recordedOf(row: Finding): { name: string; text: string; href?: string }[] {
  const record = { ...fields(row.record), draft: draftOf(row), issue: row.filed?.url || fields(row.record).issue }
  return RECORDED.flatMap(([key, name]) => {
    const value = (record as Record<string, unknown>)[key]
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
    return text ? [{ name, ...(key === 'issue' ? issueNamed(text) : { text }) }] : []
  })
}

// draftOf is the title of the issue that forge keeps a draft of for a finding: '' for one that has no title of its own.
export function draftOf(row: Finding): string {
  const title = row.status === 'to-file' ? fields(row.draft).title : ''
  return typeof title === 'string' ? title.trim() : ''
}

// issueNamed is an issue's address as people say it: #12, which leads there.
export function issueNamed(address: string): { text: string; href?: string } {
  if (!/^https:\/\/\S+$/.test(address)) return { text: address }
  const number = /\/issues\/(\d+)$/.exec(address)?.[1]
  return { text: number ? `#${number}` : address, href: address }
}

export const STATE_WORD: Record<string, string> = {
  open: 'Open',
  'to-file': 'To file',
  filed: 'Filed',
  fixed: 'Fixed',
  swept: 'Swept',
  dismissed: 'Dismissed',
  duplicate: 'Duplicate',
  shadow: 'Second review',
  unlabelled: 'Unlabelled',
  superseded: 'Superseded',
}

// ---- memories

// What forge does with a learning, in words and as a lamp.
export const LEARNING_LOOK: Record<string, { word: string; lamp: LampState }> = {
  in_memory: { word: 'Told to the agents', lamp: 'green' },
  unwritten: { word: 'Not in memory.md now: told again once an agent has worked here', lamp: 'hollow-amber' },
  waiting: { word: 'Waits until a second run finds it too', lamp: 'hollow-amber' },
  stale: { word: 'Dropped: the path it is about is gone', lamp: 'off' },
  capped: { word: 'Left out: the memory is full', lamp: 'hollow-amber' },
  muted: { word: 'Not told: curated out', lamp: 'off' },
  dropped: { word: 'Dropped', lamp: 'off' },
  gone: { word: 'From a checkout that is gone', lamp: 'off' },
}

export const CATEGORIES = ['verify', 'trap', 'finding'] as const
export type Category = (typeof CATEGORIES)[number]
export const isCategory = (kind: string): kind is Category => (CATEGORIES as readonly string[]).includes(kind)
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

// A run is told what the memory.md of its checkout holds, whoever wrote that, and forge writes the file again from the
// learnings at the end of each agent's work. So what is in a file that was changed by hand is told once.
const textsOf = (learning: Learning) => [learning.text, ...(learning.rows ?? []).flatMap((row) => row.text ?? [])]

const holds = (source: MemorySource, learning: Learning) =>
  (source.memory ?? []).some((part) => part.category === learning.category && part.lines.some((line) => textsOf(learning).includes(line.text)))

// learningState is what forge does with a learning: in memory in any checkout wins, where its memory.md holds it.
export function learningState(learning: Learning, sources: MemorySource[]): string {
  const states = Object.values(learning.states)
  if (states.length === 0) return learning.dataset_only ? 'gone' : 'dropped'
  const kept = sources.filter((source) => learning.states[source.path] === 'in_memory')
  if (kept.length) return kept.some((source) => holds(source, learning)) ? 'in_memory' : 'unwritten'
  for (const word of ['waiting', 'capped', 'stale', 'muted']) if (states.includes(word)) return word
  return states[0]
}

// A line of a memory.md that no learning has: somebody wrote it into the file, under one of its headings.
export interface FileLine {
  category: Category
  text: string
}

export const sameLine = (one: { category: string; text: string }, other: { category: string; text: string }) => one.category === other.category && one.text === other.text

// onlyInFile are the lines that go when forge writes memory.md again.
export function onlyInFile({ sources, learnings }: Pick<Memories, 'sources' | 'learnings'>): FileLine[] {
  const known = learnings.flatMap((learning) => textsOf(learning).map((text) => ({ category: learning.category, text })))
  const lines = sources.flatMap((source) => (source.memory ?? []).flatMap(({ category, lines }) => (isCategory(category) ? lines.map(({ text }) => ({ category, text })) : [])))
  return lines.filter((line, n) => !known.some((one) => sameLine(one, line)) && lines.findIndex((one) => sameLine(one, line)) === n)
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

// findingsByFp finds the findings a proposal names. forge names them by their record's fingerprint, which counts the
// repository's name in, so a row's own is not the same one in a project with a GitHub address; that one is known too,
// for a triage made before the project had it. Of the runs that found it, one where it is open comes first, then the newest.
export function findingsByFp(rows: readonly Finding[]): Map<string, Finding> {
  const found = new Map<string, Finding>()
  for (const row of [...rows].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)))) {
    for (const fp of [row.record_fp, row.fp]) if (fp && !found.has(fp)) found.set(fp, row)
  }
  return found
}

// triageable is how many findings a triage reads: those forge can file or mark, and one that came back in several runs
// once. The list shows more as open: each run's own, those of work that goes on, those of runs whose folder is gone.
export function triageable(rows: readonly Finding[]): number {
  return new Set(rows.flatMap((row) => (row.fileable && isOpen(row) ? [row.record_fp ?? row.fp ?? findingKey(row)] : []))).size
}

// WHY says why a triage failed, from the word forge keeps for it (forge_findings/triage.py and forge_side in scripts/).
const WHY: Record<string, string> = {
  error: 'The model could not be asked, or stopped before it was done.',
  timeout: 'The model took too long, so forge stopped it.',
  lost: 'It was stopped before it ended: this computer slept or restarted, or its process was ended.',
  'no-proposals-block': 'The model answered twice, and not in the form forge can read.',
  env: 'Triage is switched off on this computer, with FORGE_TRIAGE.',
  'never-send': 'This project is set never to be sent to a model.',
  missing: 'A part of forge is missing on this computer. Installing it again brings it back.',
}

// triageWhy is why a triage failed, in words, and what the model or its harness said last, where that tells more.
export function triageWhy(state: TriageState): { why: string; said: string | null } {
  const reason = state.reason?.trim() ?? ''
  if (reason.startsWith('invalid: ')) return { why: `The model answered twice, and forge could not take it: ${reason.slice(9)}`, said: null }
  const why = WHY[reason] ?? (reason.startsWith('error: ') ? WHY.error : reason)
  return { why: why || 'forge gave no reason.', said: state.detail?.trim() || null }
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

// sameFolder compares two folders as forge writes them, a trailing slash aside, and on Windows the kind of slash
// (git writes C:/code/shop, the system C:\code\shop) and the case.
export function sameFolder(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const norm = (p: string) => p.replace(/[\\/]+$/, '').replace(/\\/g, '/')
  const x = norm(a)
  const y = norm(b)
  return x === y || (/^[a-z]:\//i.test(x) && x.toLowerCase() === y.toLowerCase())
}

// runsIn are the runs of a project, the newest first. One that works in several is in each of them.
export function runsIn(runs: readonly RunSummary[], root: string): RunSummary[] {
  return runs.filter((run) => worksIn(run, root)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
}

export const worksIn = (run: InRepos, root: string | null | undefined): boolean => rootsOf(run).some((repo) => sameFolder(repo, root))

// decidedAt is when a proposal was approved or rejected, in milliseconds; 0 when nobody wrote it down.
export function decidedAt(p: Proposal): number {
  const at = p.decided && typeof p.decided === 'object' ? (p.decided as { at?: unknown }).at : undefined
  return typeof at === 'string' ? Date.parse(at) || 0 : 0
}
