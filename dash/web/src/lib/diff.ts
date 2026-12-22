// A run's diffs as forge-ui serves them (DiffDetail in ui/docs/api.md): each attempt of a task, the
// diff each review read, and a final review's combined diff, with the review findings forge-ui pinned
// to the file and line they name. Here: the answer's shape, its endpoints, which source an endpoint
// names, and the rows the Diff panel draws, each finding after the line it names.
import type { FinalReviewSummary, RunDetail, Task } from './forge'
import { arr, bool, int, type Infer, literal, nullable, obj, optional, str } from './shape'
import { taskGroup } from './tasknow'

const enc = encodeURIComponent

const DiffReview = obj('diff review', { kind: str, execution: nullable(str), attempt: nullable(int), spec: nullable(str) })

export const DiffFinding = obj('diff finding', {
  id: str, // `<execution>:<n>` (`primary:<n>`, `final:<n>` for a reply without one), as RunFindings names it
  review: DiffReview,
  severity: nullable(literal('P0', 'P1', 'P2', 'P3')),
  status: str,
  location: nullable(str),
  summary: str,
  text: str,
  // Where it points: the file (its index in files), the line, and the hunk line; hunk and index are
  // null when the line is outside the changed hunks.
  pin: nullable(
    obj('pin', { file: int, path: nullable(str), line: nullable(int), side: str, hunk: nullable(int), index: nullable(int) }),
  ),
  off_diff: nullable(str), // why it is not on a line: no location, file not in this diff, ambiguous path…
})
export type DiffFinding = Infer<typeof DiffFinding>

const Hunk = obj('hunk', {
  old_start: int,
  old_lines: int,
  new_start: int,
  new_lines: int,
  section: nullable(str),
  lines: arr(str), // each raw line with its marker: ' ', '-', '+', '\'
})

export const DiffFile = obj('diff file', {
  old: nullable(str),
  new: nullable(str),
  status: str, // modified added deleted renamed copied
  binary: bool,
  additions: int,
  deletions: int,
  truncated: bool,
  hunks: arr(Hunk),
})
export type DiffFile = Infer<typeof DiffFile>

const DiffSource = obj('diff source', {
  id: str, // a task diff's which (current, prev, committed, existing), else an execution or a review's name
  label: str,
  bytes: optional(nullable(int)),
  url: optional(str),
  attempt: optional(nullable(int)),
  verdict: optional(nullable(str)),
  kind: optional(str), // primary, shadow, final
})
export type DiffSource = Infer<typeof DiffSource>

export const DiffDetail = obj('DiffDetail', {
  run: str,
  source: obj('diff origin', {
    kind: str, // task, execution, final_review
    id: str,
    which: nullable(str),
    execution: nullable(str),
    attempt: nullable(int),
    file: nullable(str),
  }),
  sources: arr(DiffSource),
  available: bool,
  reason: nullable(str),
  bytes: nullable(int),
  truncated: bool,
  files: arr(DiffFile),
  findings: arr(DiffFinding),
  warnings: arr(str),
})
export type DiffDetail = Infer<typeof DiffDetail>

// ---- where a diff comes from

export const diffURL = {
  task: (run: string, task: string, which = 'current') => `/api/runs/${run}/tasks/${enc(task)}/diff${which === 'current' ? '' : `/${which}`}`,
  execution: (run: string, execution: string) => `/api/runs/${run}/executions/${enc(execution)}/diff`,
  review: (run: string, name: string) => `/api/runs/${run}/final-reviews/${enc(name)}/diff`,
}

// The three sources the Diff panel offers: the final result (what a final review read: the integration
// branch against the base, combined.diff), the integration branch as an integration's review read it
// (`forge integrate`), and one task's diffs.
export type DiffKind = 'final' | 'integration' | 'task'

export interface DiffWhere {
  kind: DiffKind
  review: string | null // final and integration: the review's name
  task: string | null // task: the task's id
}

const URL_PARTS = /^\/api\/runs\/[^/]+\/(final-reviews|tasks|executions)\/([^/]+)\/diff(?:\/[a-z]+)?$/

// whereOf is the source a diff endpoint of run names, or null for one the panel does not offer.
export function whereOf(url: string, run: Pick<RunDetail, 'tasks'>): DiffWhere | null {
  const parts = URL_PARTS.exec(url)
  if (!parts) return null
  let id: string
  try {
    id = decodeURIComponent(parts[2])
  } catch {
    return null
  }
  if (parts[1] === 'final-reviews') return { kind: isIntegration(id) ? 'integration' : 'final', review: id, task: null }
  if (parts[1] === 'tasks') return { kind: 'task', review: null, task: id }
  const task = run.tasks.find((t) => t.executions.some((e) => e.id === id))
  return { kind: 'task', review: null, task: task?.id ?? null }
}

function isIntegration(name: string): boolean {
  return name.startsWith('integrate-')
}

// reviewsOf lists a run's final reviews of one kind, newest first: a final review's, or an integration's.
export function reviewsOf(run: Pick<RunDetail, 'final_reviews'>, kind: 'final' | 'integration'): FinalReviewSummary[] {
  return run.final_reviews.filter((r) => (r.source === 'integrate' || isIntegration(r.name)) === (kind === 'integration'))
}

// bestReview is the review a source starts on: the published one, else the newest that finished.
export function bestReview(reviews: FinalReviewSummary[]): FinalReviewSummary | undefined {
  return reviews.find((r) => r.published) ?? reviews.find((r) => r.state === 'done') ?? reviews[0]
}

// taskFor is the task the By task source shows: the one named, the picked one, else the first that
// merged, else the first.
export function taskFor(run: Pick<RunDetail, 'tasks'>, ...wanted: (string | null | undefined)[]): string | null {
  for (const id of wanted) if (id && run.tasks.some((t) => t.id === id)) return id
  return (run.tasks.find((t) => t.status === 'MERGED') ?? run.tasks[0])?.id ?? null
}

// defaultDiff is the diff a run opens on: the final result, else the integration branch, else a task's.
export function defaultDiff(run: Pick<RunDetail, 'key' | 'tasks' | 'final_reviews'>, picked: string | null): string | null {
  const review = bestReview(reviewsOf(run, 'final')) ?? reviewsOf(run, 'integration')[0]
  if (review) return diffURL.review(run.key, review.name)
  const task = taskFor(run, picked)
  return task ? diffURL.task(run.key, task) : null
}

// noDiff says in plain words why a diff is not there: forge-ui's own reason is a short note, often the name of
// the file that is missing. task is the one whose diff it would be.
export function noDiff(detail: Pick<DiffDetail, 'reason' | 'source' | 'warnings'>, task: Task | undefined): { title: string; text: string } {
  const reason = detail.reason ?? ''
  if (reason.startsWith('not inlined')) {
    return { title: 'Too large to keep', text: 'forge keeps no copy of a diff over 400 KB. Its reviewer read it in the worktree.' }
  }
  if (reason.startsWith('unreadable')) return { title: 'forge could not read this diff', text: detail.warnings[0] ?? 'Its file is there, but it does not open.' }
  if (reason === 'no review of this attempt') return { title: 'Nobody reviewed this attempt', text: "An attempt's diff is the one its reviewer read." }
  if (reason === 'no review prompt' || reason === 'no diff in the review prompt') {
    return { title: 'This review kept no diff', text: 'What its reviewer was sent has no copy of the changes in it.' }
  }
  if (!task || detail.source.kind !== 'task') return { title: 'No diff to show', text: reason ? `forge-ui says: ${reason}.` : 'forge-ui found none.' }
  const works = taskGroup(task) === 'work'
  if (works || !task.executions.length) {
    return { title: 'No changes yet', text: `${task.id} ${works ? 'is at work' : 'has not started'}. Its changes show here once they go to review.` }
  }
  return { title: 'No changes kept', text: `${task.id} stopped before its changes went to review.` }
}

// lastMerged is the task that merged last, other than one: the diff to look at while that one has none.
export function lastMerged(run: Pick<RunDetail, 'tasks'>, other: string | null): string | null {
  const merged = run.tasks.filter((task) => task.id !== other && task.merged_at !== null)
  return merged.sort((a, b) => (b.merged_at ?? 0) - (a.merged_at ?? 0))[0]?.id ?? null
}

// ---- what a finding says

// said is what a finding says after its "- [P1][CONFIRMED] path:line —" head (forge-ui's diffview.js).
export function said(finding: { summary: string; text: string }): string {
  const line = (finding.summary || finding.text || '').split('\n')[0].replace(/^\s*-\s*\[P\d\]\s*(\[[A-Z]+\]\s*)?/, '')
  const at = line.indexOf(' — ')
  return at >= 0 && at < 200 ? line.slice(at + 3) : line
}

// reviewWords names the review a finding comes from: "review, attempt 2 · opus:xhigh".
export function reviewWords(review: { kind: string; attempt: number | null; spec: string | null }): string {
  const kind = review.kind === 'final' ? 'final review' : review.kind === 'shadow' ? 'shadow review' : 'review'
  return [kind + (review.attempt !== null ? `, attempt ${review.attempt}` : ''), review.spec].filter(Boolean).join(' · ')
}

export function pathOf(file: Pick<DiffFile, 'old' | 'new'>): string {
  return file.new ?? file.old ?? ''
}

// ---- the rows the panel draws

export type DiffRow =
  | { kind: 'file'; key: string; file: number }
  | { kind: 'hunk'; key: string; file: number; text: string }
  | { kind: 'line'; key: string; file: number; sign: '+' | '-' | ' ' | '\\'; number: number | null; text: string }
  | { kind: 'finding'; key: string; file: number | null; finding: DiffFinding }
  | { kind: 'note'; key: string; file: number; text: string }

export interface DiffModel {
  rows: DiffRow[]
  fileRow: number[] // the row of each file's header
  findings: DiffFinding[] // in the order they show
  findingRow: Map<string, number>
  count: number[] // each file's findings
  worst: (DiffFinding['severity'] | null)[] // each file's worst finding
}

const RANK = { P0: 0, P1: 1, P2: 2, P3: 3 } as const

// diffModel lays a diff out as rows: first the findings on no file of it, then each file's header, the
// findings on that file but outside its changed lines, and its hunks line by line, each pinned finding
// right after its line. A line's number is its new one, a removed line's its old one.
export function diffModel(detail: Pick<DiffDetail, 'files' | 'findings'>): DiffModel {
  const { files } = detail
  const rows: DiffRow[] = []
  const fileRow: number[] = []
  const findings: DiffFinding[] = []
  const findingRow = new Map<string, number>()
  const count = files.map(() => 0)
  const worst: (DiffFinding['severity'] | null)[] = files.map(() => null)
  const loose: DiffFinding[] = []
  const outside = new Map<number, DiffFinding[]>()
  const at = new Map<string, DiffFinding[]>()
  const add = <K>(map: Map<K, DiffFinding[]>, key: K, finding: DiffFinding) => map.set(key, [...(map.get(key) ?? []), finding])
  for (const finding of detail.findings) {
    const pin = finding.pin
    if (!pin || pin.file < 0 || pin.file >= files.length) {
      loose.push(finding)
      continue
    }
    count[pin.file] += 1
    const seen = worst[pin.file]
    if (finding.severity && (!seen || RANK[finding.severity] < RANK[seen])) worst[pin.file] = finding.severity
    if (finding.off_diff || pin.hunk === null || pin.index === null) add(outside, pin.file, finding)
    else add(at, `${pin.file}:${pin.hunk}:${pin.index}`, finding)
  }
  const put = (finding: DiffFinding, file: number | null) => {
    findingRow.set(finding.id, rows.length)
    findings.push(finding)
    rows.push({ kind: 'finding', key: `finding:${finding.id}`, file, finding })
  }
  for (const finding of loose) put(finding, null)
  files.forEach((file, i) => {
    fileRow[i] = rows.length
    rows.push({ kind: 'file', key: `file:${i}`, file: i })
    for (const finding of outside.get(i) ?? []) put(finding, i)
    if (file.binary) rows.push({ kind: 'note', key: `binary:${i}`, file: i, text: 'A binary file: git shows no lines of it.' })
    file.hunks.forEach((hunk, h) => {
      const counts = `@@ -${hunk.old_start},${hunk.old_lines} +${hunk.new_start},${hunk.new_lines} @@`
      rows.push({ kind: 'hunk', key: `hunk:${i}:${h}`, file: i, text: hunk.section ? `${counts} ${hunk.section}` : counts })
      let old = hunk.old_start
      let next = hunk.new_start
      hunk.lines.forEach((raw, k) => {
        const mark = raw.slice(0, 1)
        const sign = mark === '+' || mark === '-' || mark === '\\' ? mark : ' '
        let number: number | null = null
        if (sign === '-') number = old++
        else if (sign === '+') number = next++
        else if (sign === ' ') {
          number = next++
          old++
        }
        rows.push({ kind: 'line', key: `line:${i}:${h}:${k}`, file: i, sign, number, text: raw.slice(1) })
        for (const finding of at.get(`${i}:${h}:${k}`) ?? []) put(finding, i)
      })
    })
    if (file.truncated) rows.push({ kind: 'note', key: `cut:${i}`, file: i, text: 'The rest of this file was cut: forge-ui reads at most 20,000 lines of a diff, 2,000 characters a line.' })
  })
  return { rows, fileRow, findings, findingRow, count, worst }
}

// placeOf is the row a pick from another panel goes to: its finding's, else its file's header.
export function placeOf(model: DiffModel, files: Pick<DiffFile, 'old' | 'new'>[], pick: { file: string | null; finding: string | null }): { file: number; finding: string | null } | null {
  if (pick.finding !== null) {
    const row = model.findingRow.get(pick.finding)
    if (row !== undefined) {
      const file = model.rows[row].file
      return { file: file ?? 0, finding: pick.finding }
    }
  }
  if (pick.file !== null) {
    const index = files.findIndex((f) => f.new === pick.file || f.old === pick.file)
    if (index >= 0) return { file: index, finding: null }
  }
  return null
}
