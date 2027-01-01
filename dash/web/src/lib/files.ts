// The files a run touched (forge-ui's Files answer, ui/docs/api.md) and the findings that name them
// (RunFindings), for the Files panel: how many tasks touched each file and in how many tries, counted by
// forge-ui's own heatmap matrix (files.js, loaded as it is), and how many review findings name it.
import type { RunDetail } from './forge'
import { useForgeUI, type Loaded } from './forge-ui'
import { arr, bool, int, nullable, obj, optional, str } from './shape'
import type { Infer } from './shape'

export const FilesAnswer = obj('Files', {
  run: str,
  files: arr(
    obj('file', { path: str, dir: str, planned_by: arr(str), touched_by: arr(str), drift_by: arr(str), conflict_by: arr(str) }),
  ),
  planned_dirs: arr(obj('planned dir', { path: str, planned_by: arr(str) })),
  tasks: arr(
    obj('file task', {
      id: str,
      wave: nullable(int),
      status: str,
      planned: arr(str),
      planned_all: bool,
      attempts: arr(obj('file attempt', { attempt: nullable(int), execution: nullable(str), files: arr(str) })),
      current: arr(str),
      drift: arr(str),
      conflicts: arr(str),
    }),
  ),
  truncated: bool,
  warnings: arr(str),
})
export type FilesAnswer = Infer<typeof FilesAnswer>

const ListedFinding = obj('listed finding', {
  id: str,
  severity: nullable(str),
  status: str,
  location: nullable(str),
  summary: str,
})

const ListedReview = obj('listed review', {
  kind: str,
  execution: nullable(str),
  attempt: nullable(int),
  spec: nullable(str),
  verdict: nullable(str),
  findings: arr(ListedFinding),
})

export const RunFindings = obj('RunFindings', {
  run: str,
  available: bool,
  tasks: arr(obj('task findings', { id: str, repo: optional(str), reviews: arr(ListedReview) })),
  final_reviews: arr(
    obj('final review findings', {
      name: str,
      execution: nullable(str),
      spec: nullable(str),
      verdict: nullable(str),
      outdated: optional(nullable(bool)),
      findings: arr(ListedFinding),
    }),
  ),
  truncated: arr(str),
  warnings: arr(str),
})
export type RunFindings = Infer<typeof RunFindings>

// What the app calls of files.js (window.ForgeFiles).
export interface MatrixRow {
  kind: 'file' | 'dir'
  path: string
  heat: number // the tries that touched it: each task's attempts summed
  ntasks: number // the tasks with something to show on it
  cells: Record<string, { touched: number; drift: boolean; conflict: boolean; current: boolean }>
}

export interface FilesView {
  matrix(
    data: unknown,
    run: unknown,
    opts: { sort?: string; filter?: string; show?: Partial<Record<'planned' | 'touched' | 'drift' | 'conflict', boolean>> },
  ): { rows: MatrixRow[]; counts: { files: number; shown: number } }
}

export function useFilesView(): Loaded<FilesView> {
  return useForgeUI<FilesView>('files')
}

export type FileSort = 'tasks' | 'tries' | 'findings' | 'path'

export interface FileHeat {
  path: string
  tasks: number
  tries: number
  findings: number
  worst: string | null // the worst severity of its findings
  drift: boolean
  conflict: boolean
}

// pathOfLocation is the file a finding's location names ("ui/reader.py:42" → "ui/reader.py"), as forge-ui
// matches paths: backslashes as slashes, without "./" or a/ b/.
export function pathOfLocation(location: string | null): string | null {
  if (!location) return null
  let path = location.replace(/:\d+(?:[-–:]\d+)?$/, '').replace(/\\/g, '/')
  while (path.startsWith('./')) path = path.slice(2)
  if (/^[ab]\//.test(path) && path.length > 2) path = path.slice(2)
  return path || null
}

const RANK: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 }

// findingsByFile counts every review's findings by the file each names: each attempt's reviews of each
// task, and the final reviews. In a run of several repositories a task's names it from the top of its own one, and a file
// of the run has that one's name in front.
export function findingsByFile(findings: RunFindings | undefined): Map<string, { count: number; worst: string | null }> {
  const out = new Map<string, { count: number; worst: string | null }>()
  if (!findings) return out
  const all = [
    ...findings.tasks.flatMap(({ repo, reviews }) => reviews.flatMap((r) => r.findings.map((finding) => ({ finding, repo })))),
    ...findings.final_reviews.flatMap((r) => r.findings.map((finding) => ({ finding, repo: undefined }))),
  ]
  for (const { finding, repo } of all) {
    const named = pathOfLocation(finding.location)
    if (!named) continue
    const path = repo ? `${repo}/${named}` : named
    const seen = out.get(path) ?? { count: 0, worst: null }
    seen.count += 1
    if (finding.severity && finding.severity in RANK && (seen.worst === null || RANK[finding.severity] < RANK[seen.worst])) seen.worst = finding.severity
    out.set(path, seen)
  }
  return out
}

// heatOf lists the files the run's tasks touched (or drifted into, or conflicted on), each with its
// tasks, tries and findings: files.js's matrix without the plan, one row per file.
export function heatOf(view: FilesView, data: FilesAnswer, run: Pick<RunDetail, 'tasks'>, findings: RunFindings | undefined): FileHeat[] {
  const named = findingsByFile(findings)
  const { rows } = view.matrix(data, run, { sort: 'path', show: { planned: false } })
  return rows
    .filter((row) => row.kind === 'file')
    .map((row) => {
      const cells = Object.values(row.cells)
      const found = named.get(row.path)
      return {
        path: row.path,
        tasks: row.ntasks,
        tries: row.heat,
        findings: found?.count ?? 0,
        worst: found?.worst ?? null,
        drift: cells.some((c) => c.drift),
        conflict: cells.some((c) => c.conflict),
      }
    })
}

const MEASURE: Record<Exclude<FileSort, 'path'>, (row: FileHeat) => number> = {
  tasks: (row) => row.tasks,
  tries: (row) => row.tries,
  findings: (row) => row.findings,
}

// sortHeat orders the rows by the measure, most first (ties by the other measures, then by path), or by path.
export function sortHeat(rows: FileHeat[], sort: FileSort): FileHeat[] {
  const byPath = (a: FileHeat, b: FileHeat) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  if (sort === 'path') return [...rows].sort(byPath)
  const order = [MEASURE[sort], ...Object.values(MEASURE).filter((m) => m !== MEASURE[sort])]
  return [...rows].sort((a, b) => {
    for (const measure of order) {
      const d = measure(b) - measure(a)
      if (d) return d
    }
    return byPath(a, b)
  })
}

// level is a value's step out of four against the largest: 0 for none, 1 to 4 otherwise.
export function level(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0
  return Math.max(1, Math.min(4, Math.ceil((value / max) * 4)))
}
