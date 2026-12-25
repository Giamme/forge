// A run's diffs as forge-ui serves them (DiffDetail in ui/docs/api.md): the whole of what the run changed,
// each try of a task, the diff each review read, and a final review's combined diff, with the review
// findings forge-ui pinned to the file and line they name. Here: the answer's shape, its endpoints, which source an endpoint
// names, and the rows the Diff panel draws, each finding after the line it names.
import type { FinalReviewSummary, RunDetail, Task } from './forge'
import { named, oddIn } from './hidden'
import { everyTask, findTask, homeOf, partsLeft, partsOf } from './parts'
import { arr, bool, int, type Infer, literal, nullable, obj, optional, str } from './shape'
import { taskGroup } from './tasknow'
import { clock } from './time'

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
  type: optional(nullable(str)), // link, submodule or program
  mode: optional(nullable(arr(str))), // the file's mode before and now ("100644", "100755"), when that changed
  ends: optional(nullable(obj('line ends', { now: str, only: bool }))), // how its lines end now (crlf, lf), when that changed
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
    kind: str, // run, task, execution, final_review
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
  run: (run: string) => `/api/runs/${run}/diff`,
  task: (run: string, task: string, which = 'current') => `/api/runs/${run}/tasks/${enc(task)}/diff${which === 'current' ? '' : `/${which}`}`,
  execution: (run: string, execution: string) => `/api/runs/${run}/executions/${enc(execution)}/diff`,
  review: (run: string, name: string) => `/api/runs/${run}/final-reviews/${enc(name)}/diff`,
}

// taskDiff is where the changes of a task of the run, or of a part of one, are read.
export function taskDiff(run: Pick<RunDetail, 'key' | 'tasks'>, id: string): string {
  const task = findTask(run, id)
  const at = task ? homeOf(run, task) : { run: run.key, task: id }
  return diffURL.task(at.run, at.task)
}

// The two things the Diff panel shows: the whole run, as it is now or as a final review read it, and one task's diffs.
export type DiffKind = 'run' | 'task'

export interface DiffWhere {
  kind: DiffKind
  review: string | null // run: the review whose reading it is, null for the run as it is now
  task: string | null // task: the task's id
}

const RUN_URL = /^\/api\/runs\/[^/]+\/diff$/
const URL_PARTS = /^\/api\/runs\/([^/]+)\/(final-reviews|tasks|executions)\/([^/]+)\/diff(?:\/[a-z]+)?$/

// whereOf is the source a diff endpoint of run, or of the plan of a task of it that was split, names, or null for one the
// panel does not offer.
export function whereOf(url: string, run: Pick<RunDetail, 'key' | 'tasks'>): DiffWhere | null {
  if (RUN_URL.test(url)) return { kind: 'run', review: null, task: null }
  const [, key, what, name] = URL_PARTS.exec(url) ?? []
  if (!key) return null
  let id: string
  try {
    id = decodeURIComponent(name)
  } catch {
    return null
  }
  if (what === 'final-reviews') return { kind: 'run', review: id, task: null }
  const named = (task: Task) => {
    const at = homeOf(run, task)
    return at.run === key && (what === 'tasks' ? at.task === id : task.executions.some((step) => step.id === id))
  }
  return { kind: 'task', review: null, task: everyTask(run.tasks).find(named)?.id ?? (what === 'tasks' ? id : null) }
}

const VERDICT: Record<string, string> = { PASS: 'passed', FAIL: 'asks for changes' }
const NO_VERDICT: Record<string, string> = { running: 'at work', infra: 'stopped by the provider', orphaned: 'cut off' }

// reviewLabel names a final review by what it read, and when: "Final review, 14:02 · asks for changes".
export function reviewLabel(review: Pick<FinalReviewSummary, 'source' | 'name' | 'verdict' | 'state' | 'at'>, now: number): string {
  const what = review.source === 'integrate' || isIntegration(review.name) ? 'Review on the way in' : 'Final review'
  const how = review.verdict ? (VERDICT[review.verdict] ?? review.verdict.toLowerCase()) : (NO_VERDICT[review.state] ?? 'no verdict')
  return `${what}, ${clock(review.at, now)} · ${how}`
}

// isIntegration: a review `forge integrate` had made of the run and the branch it goes into together.
export function isIntegration(name: string): boolean {
  return name.startsWith('integrate-')
}

// taskFor is the task the By task source shows: the one named, the picked one, else the first that
// merged, else the first.
export function taskFor(run: Pick<RunDetail, 'tasks'>, ...wanted: (string | null | undefined)[]): string | null {
  for (const id of wanted) if (id && findTask(run, id)) return id
  return (run.tasks.find((t) => t.status === 'MERGED') ?? run.tasks[0])?.id ?? null
}

// hasWhole tells whether there is a diff of the whole run: once something merged, and never of a solo run, whose one
// task is all of it.
export const hasWhole = (run: Pick<RunDetail, 'kind' | 'tasks'>) => run.kind === 'plan' && run.tasks.some((task) => task.merged_at !== null || task.status === 'MERGED')

// defaultDiff is the diff a run opens on: the whole of it once something merged, else a task's.
export function defaultDiff(run: Pick<RunDetail, 'key' | 'kind' | 'tasks'>, picked: string | null): string | null {
  if (hasWhole(run)) return diffURL.run(run.key)
  const task = taskFor(run, picked)
  return task ? taskDiff(run, task) : null
}

// noDiff says in plain words why a diff is not there: forge-ui's own reason is a short note, often the name of
// the file that is missing. One that is there and empty changed nothing. task is the one whose diff it would be; merged
// says that some work of the run is in.
export function noDiff(detail: Pick<DiffDetail, 'reason' | 'source' | 'warnings'> & { available?: boolean }, task: Task | undefined, merged = false): { title: string; text: string } {
  const working = detail.source.kind === 'task' && !!task && taskGroup(task) === 'work'
  if (detail.available && !working) return { title: 'No file changed', text: task ? `${task.id} left every file as it was.` : 'Every file is as it was.' }
  const reason = detail.reason ?? ''
  if (reason.startsWith('not inlined')) {
    return { title: 'Too large to keep', text: 'forge keeps no copy of a diff over 400 KB. Its reviewer read it in the worktree.' }
  }
  if (reason.startsWith('unreadable')) return { title: 'forge could not read this diff', text: detail.warnings[0] ?? 'Its file is there, but it does not open.' }
  if (reason === 'no review of this attempt') return { title: 'Nobody reviewed this try', text: "A try's diff is the one its reviewer read." }
  if (reason === 'no review prompt' || reason === 'no diff in the review prompt') {
    return { title: 'This review kept no diff', text: 'What its reviewer was sent has no copy of the changes in it.' }
  }
  if (detail.source.kind === 'run') return wholeMissing(reason, merged)
  if (!task || detail.source.kind !== 'task') return { title: 'No diff to show', text: reason ? `forge-ui says: ${reason}.` : 'forge-ui found none.' }
  if (partsLeft(task).length) return { title: 'Its changes are in its parts', text: `${task.id} was split into ${partsOf(task).length} parts. What they changed together shows here once all of them are in.` }
  if (working || !task.executions.length) {
    return { title: 'No changes yet', text: `${task.id} ${working ? 'is at work' : 'has not started'}. Its changes show here once they go to review.` }
  }
  return { title: 'No changes kept', text: task.status === 'MERGED' ? `${task.id} is merged, and forge kept no copy of its changes.` : `${task.id} stopped before its changes went to review.` }
}

function wholeMissing(reason: string, merged: boolean): { title: string; text: string } {
  if (reason === 'no task has merged yet') {
    if (merged) return { title: 'No diff of the whole run', text: 'forge did not note where this run began and ended. Each task keeps a copy of its own changes.' }
    return { title: 'Nothing merged yet', text: 'What the run changes shows here as its tasks merge.' }
  }
  if (/repository|commit/.test(reason)) return { title: 'Its work is not in the repository any more', text: 'The repository moved, or its branches were cleaned up. Each task keeps a copy of its own changes.' }
  return { title: 'forge could not read the whole change', text: reason ? `It says: ${reason}.` : 'It gave no reason.' }
}

// lastMerged is the task that merged last, other than one: the diff to look at while that one has none.
export function lastMerged(run: Pick<RunDetail, 'tasks'>, other: string | null): string | null {
  const merged = run.tasks.filter((task) => task.id !== other && task.merged_at !== null)
  return merged.sort((a, b) => (b.merged_at ?? 0) - (a.merged_at ?? 0))[0]?.id ?? null
}

// insteadOf are the tasks to look at while one has no changes to show: its parts whose work a reviewer had, else the one
// that merged last.
export function insteadOf(run: Pick<RunDetail, 'tasks'>, id: string | null): string[] {
  const task = findTask(run, id)
  const parts = task && partsLeft(task).length ? partsOf(task).filter((part) => part.merged_at !== null || part.trail.some((one) => one.verdict)) : []
  if (parts.length) return parts.map((part) => part.id)
  const last = lastMerged(run, id)
  return last ? [last] : []
}

// reviewWords names the review a finding comes from: "review, try 2 · opus:xhigh".
export function reviewWords(review: { kind: string; attempt: number | null; spec: string | null }): string {
  const kind = review.kind === 'final' ? 'final review' : review.kind === 'shadow' ? 'second review' : 'review'
  return [kind + (review.attempt !== null ? `, try ${review.attempt}` : ''), review.spec].filter(Boolean).join(' · ')
}

export function pathOf(file: Pick<DiffFile, 'old' | 'new'>): string {
  return file.new ?? file.old ?? ''
}

const STATUS_WORD: Record<string, string> = { deleted: 'deleted', renamed: 'renamed', copied: 'copied' }
const NOT_A_FILE: Record<string, string> = { link: 'link', submodule: 'submodule' }
const ITS_LINE: Record<string, string> = { link: 'its line is where it leads', submodule: 'its line is the commit it stands at' }

// fileWords says what happened to a file besides its lines, and what its lines do not say of themselves: "new file,
// empty", "made executable", "new link, its line is where it leads".
export function fileWords(file: DiffFile): string {
  const added = file.status === 'added'
  const type = file.type ?? ''
  const what = added ? `new ${NOT_A_FILE[type] ?? 'file'}` : [STATUS_WORD[file.status], NOT_A_FILE[type]].filter(Boolean).join(' ')
  return [
    what,
    file.status !== 'deleted' && ITS_LINE[type],
    added && type === 'program' && 'executable',
    file.binary && 'binary',
    added && !file.binary && !file.additions && !file.hunks.length && 'empty',
    file.mode && modeWords(file.mode),
    file.ends && endWords(file.ends),
  ]
    .filter(Boolean)
    .join(', ')
}

function modeWords([before, now]: string[]): string {
  if (before === '100644' && now === '100755') return 'made executable'
  if (before === '100755' && now === '100644') return 'no longer executable'
  return `mode ${before} to ${now}`
}

function endWords({ now, only }: { now: string; only: boolean }): string {
  const how = now === 'crlf' ? 'CR LF now, as on Windows' : 'LF now, not CR LF as on Windows'
  return only ? `only the ends of its lines changed: ${how}` : `its lines end in ${how}`
}

// OddFile is what of a file is not what it looks like, in what stays of it or is new.
export interface OddFile {
  hidden: string[] // the numbers of its letters that do not show, or turn the words around them
  alike: boolean // it has letters that only look like Latin ones
}

// oddOf finds what of a file is not what it looks like, in its name and in its lines, or null.
export function oddOf(file: DiffFile): OddFile | null {
  const hidden = new Set<string>()
  let alike = false
  const look = (text: string, first = false) => {
    for (const odd of oddIn(text)) {
      if (odd.alike) alike = true
      else if (!first || odd.from || odd.name !== 'U+FEFF') hidden.add(odd.name) // that one begins many a file
    }
  }
  look(pathOf(file))
  for (const hunk of file.hunks) {
    let line = hunk.new_start
    for (const raw of hunk.lines) {
      if (raw.startsWith('-') || raw.startsWith('\\')) continue
      look(raw.slice(1), line === 1)
      line += 1
    }
  }
  return hidden.size || alike ? { hidden: [...hidden], alike } : null
}

// oddWords says it over the file's lines, each with why it matters.
export function oddWords({ hidden, alike }: OddFile): string[] {
  return [
    hidden.length > 0 && `Some letters in it do not show, or turn the words around them: ${named(hidden)}. A line can do other than it says with them, so they stand here by their numbers.`,
    alike && 'Some letters in it are of another alphabet and only look like Latin ones. They are underlined here: a name with one of them is not the name it looks like.',
  ].filter((words) => words !== false)
}

// sizeOf is how many lines a diff adds and removes.
export function sizeOf(files: Pick<DiffFile, 'additions' | 'deletions'>[]): { additions: number; deletions: number } {
  return files.reduce((sum, file) => ({ additions: sum.additions + file.additions, deletions: sum.deletions + file.deletions }), { additions: 0, deletions: 0 })
}

// ---- a diff's files, by folder

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// inFolders puts a diff's files in the order the list beside it shows them: the files of one folder together, a
// folder before the ones inside it.
export function inFolders<T extends Pick<DiffDetail, 'files' | 'findings'>>(detail: T): T {
  const order = detail.files.map((file, was) => ({ file, was, path: pathOf(file) }))
  order.sort((a, b) => byText(folderOf(a.path), folderOf(b.path)) || byText(a.path, b.path) || a.was - b.was)
  if (order.every(({ was }, i) => was === i)) return detail
  const now = new Map(order.map(({ was }, i) => [was, i]))
  return {
    ...detail,
    files: order.map(({ file }) => file),
    findings: detail.findings.map((finding) => (finding.pin ? { ...finding, pin: { ...finding.pin, file: now.get(finding.pin.file) ?? -1 } } : finding)),
  }
}

// foldersOf groups the files of an inFolders diff, each by its index: the folder ('' for the top one) and its files.
export function foldersOf(files: Pick<DiffFile, 'old' | 'new'>[]): { folder: string; files: number[] }[] {
  const out: { folder: string; files: number[] }[] = []
  files.forEach((file, i) => {
    const folder = folderOf(pathOf(file))
    if (out.at(-1)?.folder === folder) out.at(-1)!.files.push(i)
    else out.push({ folder, files: [i] })
  })
  return out
}

// ---- the rows the panel draws

export type DiffRow =
  | { kind: 'file'; key: string; file: number }
  | { kind: 'hunk'; key: string; file: number; text: string }
  | { kind: 'line'; key: string; file: number; sign: '+' | '-' | ' ' | '\\'; number: number | null; text: string }
  | { kind: 'finding'; key: string; file: number | null; finding: DiffFinding }
  | { kind: 'folded'; key: string; file: number; lines: number }
  | { kind: 'odd'; key: string; file: number; text: string }
  | { kind: 'note'; key: string; file: number; text: string }

export interface DiffModel {
  rows: DiffRow[]
  fileRow: number[] // the row of each file's header
  findings: DiffFinding[] // in the order they show
  findingRow: Map<string, number>
  count: number[] // each file's findings
  worst: (DiffFinding['severity'] | null)[] // each file's worst finding
  odd: number[] // the files with letters that do not show, or that look like others
}

const RANK = { P0: 0, P1: 1, P2: 2, P3: 3 } as const

// A file with more lines than this starts folded, so that one long file does not hide the others.
const LONG = 800

const linesOf = (file: DiffFile) => file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0)

// foldedFiles are the files to draw without their lines: the ones folded by hand (by their paths), else the long ones
// and those of which only the ends of the lines changed, but for one with a finding on it.
export function foldedFiles(detail: Pick<DiffDetail, 'files' | 'findings'>, byHand: Record<string, boolean>): Set<number> {
  const found = new Set(detail.findings.map((finding) => finding.pin?.file))
  const quiet = (file: DiffFile, i: number) => (linesOf(file) > LONG || file.ends?.only === true) && !found.has(i)
  return new Set(detail.files.flatMap((file, i) => ((byHand[pathOf(file)] ?? quiet(file, i)) ? [i] : [])))
}

// cutShort says that a diff is not all here, or null: a file that is cut says so itself.
export function cutShort(detail: Pick<DiffDetail, 'truncated' | 'bytes' | 'files'>): string | null {
  if (!detail.truncated) return null
  if (detail.files.length >= 300) return 'Only the first 300 files are here.'
  if ((detail.bytes ?? 0) > 8 * 1024 * 1024 || !detail.files.some((file) => file.truncated)) return 'This diff is too long to show whole: its end is not here.'
  return null
}

// cutNote says what of one file is not here: its last lines, else the end of its long ones.
function cutNote(file: DiffFile): string {
  const kept = file.hunks.reduce((sum, hunk) => sum + hunk.lines.filter((line) => line.startsWith('+') || line.startsWith('-')).length, 0)
  return kept < file.additions + file.deletions ? 'The rest of this file is not here: the diff is longer than 20,000 lines.' : 'Its longest lines are cut at 2,000 characters.'
}

// diffModel lays a diff out as rows: first the findings on no file of it, then each file's header, what of it is not
// what it looks like, the findings on that file but outside its changed lines, and its hunks line by line, each pinned
// finding right after its line. A line's number is its new one, a removed line's its old one. A folded file has its
// findings, and how many lines it has.
export function diffModel(detail: Pick<DiffDetail, 'files' | 'findings'>, folded: ReadonlySet<number> = new Set()): DiffModel {
  const { files } = detail
  const rows: DiffRow[] = []
  const fileRow: number[] = []
  const findings: DiffFinding[] = []
  const findingRow = new Map<string, number>()
  const count = files.map(() => 0)
  const worst: (DiffFinding['severity'] | null)[] = files.map(() => null)
  const odd: number[] = []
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
    const strange = oddOf(file)
    if (strange) {
      odd.push(i)
      oddWords(strange).forEach((text, k) => rows.push({ kind: 'odd', key: `odd:${i}:${k}`, file: i, text }))
    }
    for (const finding of outside.get(i) ?? []) put(finding, i)
    if (folded.has(i)) {
      file.hunks.forEach((hunk, h) => hunk.lines.forEach((_, k) => (at.get(`${i}:${h}:${k}`) ?? []).forEach((finding) => put(finding, i))))
      rows.push({ kind: 'folded', key: `folded:${i}`, file: i, lines: linesOf(file) })
      return
    }
    const whole = (file.status === 'added' || file.status === 'deleted') && file.hunks.length === 1 // all of it: no part to name
    file.hunks.forEach((hunk, h) => {
      const counts = `@@ -${hunk.old_start},${hunk.old_lines} +${hunk.new_start},${hunk.new_lines} @@`
      if (!whole) rows.push({ kind: 'hunk', key: `hunk:${i}:${h}`, file: i, text: hunk.section ? `${counts} ${hunk.section}` : counts })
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
    if (file.truncated) rows.push({ kind: 'note', key: `cut:${i}`, file: i, text: cutNote(file) })
  })
  return { rows, fileRow, findings, findingRow, count, worst, odd }
}

// FIRST is a pick of whatever finding comes first, for who does not know the findings.
export const FIRST = 'first'

// placeOf is the row a pick from another panel goes to: its finding's, else its file's header.
export function placeOf(model: DiffModel, files: Pick<DiffFile, 'old' | 'new'>[], pick: { file: string | null; finding: string | null }): { file: number; finding: string | null } | null {
  if (pick.finding !== null) {
    const finding = pick.finding === FIRST ? model.findings[0]?.id : pick.finding
    const row = finding === undefined ? undefined : model.findingRow.get(finding)
    if (finding !== undefined && row !== undefined) return { file: model.rows[row].file ?? 0, finding }
  }
  if (pick.file !== null) {
    const index = files.findIndex((f) => f.new === pick.file || f.old === pick.file)
    if (index >= 0) return { file: index, finding: null }
  }
  return null
}
