// How runs ended, for the panels that look back: what the final review and the verification said of one,
// and how many ended on each day.
import type { LampState } from '@/components/forge/states'
import { finalVerdict, type FindingsSummary, type RunDetail, type RunLanding, type RunSummary, type Task } from './forge'
import { allDone, countTasks, judgedBy, runState, verdictLook, type Judged, type RunState } from './status'
import { counted, listed } from './words'

export type Ending = Extract<RunState, 'finished' | 'stopped' | 'failed'>

// ENDINGS in the order a chart stacks them: what went well at the bottom.
export const ENDINGS: readonly Ending[] = ['finished', 'stopped', 'failed']

export const ENDING_LAMP: Record<Ending, LampState> = { finished: 'green', stopped: 'hollow-amber', failed: 'red' }

export function endingOf(run: RunSummary): Ending | null {
  const state = runState(run)
  return state === 'finished' || state === 'stopped' || state === 'failed' ? state : null
}

export interface Verdict {
  text: string
  word: string // under a heading that says what of: a table's column
  lamp: LampState
  alert: boolean
}

const REVIEW: Record<Judged, Omit<Verdict, 'lamp'>> = {
  passed: { text: 'Review passed', word: 'Passed', alert: false },
  changes: { text: 'Review asks for changes', word: 'Failed', alert: true },
  unclear: { text: 'Review has no clear verdict', word: 'No verdict', alert: false },
}

// wentOn: another run took up this one's work. What was wrong with it is put right there.
const wentOn = (run: Pick<RunSummary, 'followed_by'>): boolean => !!run.followed_by?.length

// reviewOf is what the final review said of a run, in words. A run of one task has one review, which its state tells.
export function reviewOf(run: Pick<RunSummary, 'kind' | 'counts' | 'final_review_outdated' | 'followed_by'> & { final_review?: RunSummary['final_review'] | RunDetail['final_review'] }): Verdict | null {
  const verdict = run.kind === 'solo' ? ['PASS', 'FAIL'].find((word) => run.counts[word]) : finalVerdict(run)
  if (!verdict) return null
  if (run.final_review_outdated) return { text: 'Review outdated', word: 'Outdated', lamp: 'off', alert: false }
  const said = judgedBy(verdict)
  if (said === 'changes' && wentOn(run)) return { text: 'Review asked for changes', word: 'Failed', lamp: 'off', alert: false }
  return { ...REVIEW[said], lamp: verdictLook(verdict).lamp }
}

// verificationOf is what the checks after the last merge said. While tasks are left it is about a part of the run, and
// says so: a run with two of five tasks in is not verified. With none in they ran on the code as it was before the run:
// that they pass says nothing of it.
export function verificationOf(run: Pick<RunSummary, 'verification_status' | 'counts' | 'task_count' | 'followed_by'>): Verdict | null {
  const whole = allDone(run)
  switch (run.verification_status) {
    case 'PASS':
      if (!countTasks(run).done) return null
      return whole ? { text: 'Checks pass', word: 'Passed', lamp: 'green', alert: false } : { text: 'Checks pass so far', word: 'So far', lamp: 'hollow-green', alert: false }
    case 'FAIL':
      return wentOn(run) ? { text: 'Checks failed', word: 'Failed', lamp: 'off', alert: false } : { text: 'Checks fail', word: 'Failed', lamp: 'red', alert: true }
    case 'RUNNING':
      return { text: 'Checks run', word: 'Running', lamp: 'amber', alert: false }
    case 'INTERRUPTED':
      return { text: 'Checks stopped', word: 'Stopped', lamp: 'hollow-amber', alert: false }
    default:
      return null
  }
}

// foundIn is what the last review of a task found, null for nothing. The task's own count is of its latest try, which
// has none when that try changed nothing or broke before its review.
export function foundIn(task: Pick<Task, 'trail' | 'findings'>): FindingsSummary | null {
  const last = task.trail.findLast((entry) => entry.findings || entry.verdict === 'PASS')
  return last ? last.findings : task.findings
}

// sizeOf is how much a run changed: "12 files, 340 lines added and 25 removed."
export function sizeOf({ files, added, removed }: NonNullable<RunLanding['change']>): string {
  const n = removed.toLocaleString('en')
  const lines = added ? `, ${counted(added, 'line')} added${removed ? ` and ${n} removed` : ''}` : removed ? `, ${counted(removed, 'line')} removed` : ''
  return `${counted(files, 'file')}${lines}.`
}

// bySeverity is how many findings a review confirmed of each severity, the worst first. null stands for those that its
// reviewer gave none: forge holds a task back for them as well.
export function bySeverity(found: Pick<FindingsSummary, 'P0' | 'P1' | 'P2' | 'P3' | 'confirmed'>): [severity: 0 | 1 | 2 | 3 | null, n: number][] {
  const { P0, P1, P2, P3, confirmed } = found
  const all: [0 | 1 | 2 | 3 | null, number][] = [[0, P0], [1, P1], [2, P2], [3, P3], [null, confirmed - P0 - P1 - P2 - P3]]
  return all.filter(([, n]) => n > 0)
}

// leftToYou says what the reviews of a run's tasks leave to the person who asked for the work, and in which tasks. They
// hold nothing back, so nothing else says it before the run is taken in.
export function leftToYou(tasks: readonly Pick<Task, 'id' | 'trail' | 'findings'>[]): string | null {
  const left = tasks.filter((task) => foundIn(task)?.decision)
  const n = left.reduce((sum, task) => sum + (foundIn(task)?.decision ?? 0), 0)
  if (!n) return null
  const names = left.slice(0, 3).map((task) => task.id)
  const where = tasks.length > 1 ? `, in ${listed(left.length > 3 ? [...names, `${left.length - 3} more`] : names)}` : ''
  return `${counted(n, 'finding')} ${n === 1 ? 'is' : 'are'} left for you to decide${where}.`
}

// foundWords tells how much a review found, after its subject: "confirmed 2 findings, the worst P1, and suspects 1
// more". Only what it confirmed can hold a run back, but the lists of findings show what it suspects as well, and what it
// leaves to the person who asked for the work.
export function foundWords(found: Pick<FindingsSummary, 'confirmed' | 'plausible' | 'decision' | 'worst'> | null | undefined): string | undefined {
  if (!found) return undefined
  const { confirmed, plausible, decision, worst } = found
  const sure = confirmed && (confirmed === 1 ? `confirmed 1 finding${worst ? `, a ${worst}` : ''}` : `confirmed ${confirmed} findings${worst ? `, the worst ${worst}` : ''}`)
  const less = plausible && (confirmed ? `suspects ${plausible} more` : `is not sure of ${plausible === 1 ? 'its one finding' : `any of its ${plausible} findings`}`)
  const yours = decision && `leaves ${confirmed || plausible ? decision : counted(decision, 'finding')} for you to decide`
  const said = [sure, less, yours].filter(Boolean)
  // After a finding with its severity a comma comes before "and" too.
  return said.length > 1 ? `${said.slice(0, -1).join(', ')}, and ${said[said.length - 1]}` : said[0] || undefined
}

function withoutHead(line: string): string {
  const said = line.replace(/^\s*-\s*\[P\d\]\s*(\[[A-Z]+\]\s*)?/, '')
  const at = said.indexOf(' — ')
  return at >= 0 && at < 200 ? said.slice(at + 3) : said
}

// withoutMarks leaves out what a reviewer writes for forge's gate at the end of a finding, such as {reach=unusual
// origin=existing evidence=ran}, {tasks=a,b} or {outside=c.py} (split_facts in forge-contract.py).
export const withoutMarks = (text: string): string => text.replace(/([ \t]*[`*_]*\{[ \t]*(reach|origin|evidence|tasks|outside)[ \t]*[=:][^{}\n]*\}[`*_.]*)+[ \t]*$/gim, '')

// sureWord is how sure a reviewer is of a finding, beside it: "confirmed", "plausible", "for you to decide".
export const sureWord = (status: string): string => (status === 'DECISION' ? 'for you to decide' : status.toLowerCase())

// said is what a finding says after its "- [P1][CONFIRMED] path:line —" head, in one line (forge-ui's diffview.js), and
// allSaid all of it: forge cuts the line where it is long.
export const said = (finding: { summary: string; text: string }): string => withoutHead(withoutMarks((finding.summary || finding.text || '').split('\n')[0]))

export function allSaid(finding: { summary: string; text: string }): string {
  const [first, ...rest] = withoutMarks((finding.text || finding.summary || '').trim()).split('\n')
  return [withoutHead(first), ...rest].join('\n').trimEnd()
}

export interface Day {
  at: number // its first moment, ms
  key: string // 2026-12-14
  counts: Record<Ending, number>
  total: number
}

const two = (n: number) => String(n).padStart(2, '0')

// dayKey names the local day of a moment (ms).
export function dayKey(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

// endedOn says whether a run ended on a day.
export function endedOn(run: RunSummary, day: string): boolean {
  return endingOf(run) !== null && !!run.updated && dayKey(run.updated * 1000) === day
}

// endedByDay counts the runs that ended on each of the last days, today last. A run's end is when it last
// changed.
export function endedByDay(runs: readonly RunSummary[], days: number, now: number): Day[] {
  const today = new Date(now)
  // By the calendar, not by 24 hours: a day the clocks change has 23 or 25.
  const list: Day[] = Array.from({ length: days }, (_, i) => {
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i)).getTime()
    return { at, key: dayKey(at), counts: { finished: 0, stopped: 0, failed: 0 }, total: 0 }
  })
  const byKey = new Map(list.map((day) => [day.key, day]))
  for (const run of runs) {
    const ending = endingOf(run)
    const day = ending && run.updated ? byKey.get(dayKey(run.updated * 1000)) : undefined
    if (!ending || !day) continue
    day.counts[ending]++
    day.total++
  }
  return list
}

// sumOf adds up days.
export function sumOf(days: readonly Day[]): Record<Ending, number> {
  const sum = { finished: 0, stopped: 0, failed: 0 }
  for (const day of days) for (const ending of ENDINGS) sum[ending] += day.counts[ending]
  return sum
}

// countWords: "5 finished, 1 failed", or "none".
export function countWords(counts: Record<Ending, number>): string {
  return ENDINGS.filter((e) => counts[e] > 0).map((e) => `${counts[e]} ${e}`).join(', ') || 'none'
}
