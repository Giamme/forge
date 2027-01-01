// The goal of a plan that puts right what a finished run left wrong: its checks fail, alone or together with what is new
// in the user's branch, or its final review asks for changes. The planner reads the run's work and what went wrong with
// it; you read the goal first, and change it.
import type { Finding, RunDetail, TakeIn, Verification } from './forge'
import { allSaid } from './results'
import { triedText } from './run-repos'
import { runTitle } from './runview'
import { shortened } from './words'

const MOST = 12 // tests or findings told one by one
const LONGEST = 2_000 // characters of one finding
const LINES = 40 // of what the checks printed last

type Failing = NonNullable<Verification['failing']>[number]

// A run that was itself a fix is called as this file has it, or forge cut that short. The fix after it is about the same
// run, and is counted.
const FIX = /^(Make the checks pass (?:after|with)|Fix what the final review found in) "(?:(.*?)"(?: in [^"]+?)?(?: \((\d+)\))?|(.*…))$/s

type Titled = Parameters<typeof runTitle>[0]

// about is the run that a fix is for, by its name in quotes, and which fix of its kind it is: "" for the first.
function about(run: Titled, kind: 'Make' | 'Fix'): { name: string; count: string; again: boolean } {
  const title = runTitle(run)
  const [, begins, whole, count, cut] = FIX.exec(title) ?? []
  const again = !!begins?.startsWith(kind)
  return { name: `"${shortened(whole ?? cut ?? title)}"`, count: again ? ` (${Number(count ?? 1) + 1})` : '', again }
}
const more = (all: readonly unknown[]) => (all.length > MOST ? [`- and ${all.length - MOST} more`] : [])

// The checks ran in a copy of the whole run, or of the branch with it: its paths are the repository's own. Those of a run's
// further repositories are in a folder for each.
const own = (text: string, run: Pick<RunDetail, 'run_id'>) =>
  run.run_id
    ? text.replace(new RegExp(`[^\\s"'(]*[\\\\/]${escaped(run.run_id)}[\\\\/](?:_repo-[^\\\\/\\s]+[\\\\/])?_(?:integration|candidate-\\d+)[\\\\/]`, 'g'), '')
    : text
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const fenced = (text: string) => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)))
  return `${fence}\n${text}\n${fence}`
}

const firstLine = (text: string | null | undefined) => text?.trim().split('\n')[0]?.trim()

function testLine(test: Failing, run: Pick<RunDetail, 'run_id'>): string {
  const said = firstLine(test.message) ?? firstLine(test.excerpt)
  return `- \`${test.name}\`${test.file ? ` in \`${test.file}\`` : ''}${said ? `: ${own(said, run)}` : ''}`
}

// whatRan are the commands of the checks: the lanes that failed, else the one there is.
function whatRan(checks: Verification): string[] {
  const failed = (checks.lanes ?? []).filter((lane) => lane.state === 'fail').flatMap((lane) => (lane.command ? [lane.command] : []))
  return failed.length ? [...new Set(failed)] : checks.command ? [checks.command] : []
}

// atOf is where the fix of what a try to take the run in found begins: the merge it was found in, of several repositories
// that of each, as forge takes them.
export function atOf(tried: Pick<TakeIn, 'commit' | 'repos'> | null | undefined): { at?: string | string[] } {
  if (!tried?.repos) return tried?.commit ? { at: tried.commit } : {}
  const all = tried.repos.flatMap(({ name, commit }) => (commit ? [`${name}=${commit}`] : []))
  return all.length ? { at: all } : {}
}

// A failure is what one repository's checks said; it has a name in a run of several.
interface Failure {
  name?: string
  checks: Verification | null | undefined
}

const fails = (checks: Verification | null | undefined) => checks?.status === 'FAIL' || !!checks?.failing?.some((test) => !test.known)

function failuresOf(run: Pick<RunDetail, 'verification' | 'repos'>, together?: TakeIn | null): Failure[] {
  const each: Failure[] | undefined = together
    ? together.repos?.filter(({ state }) => state === 'checks').map(({ name, checks }) => ({ name, checks }))
    : run.repos?.filter(({ verification }) => fails(verification)).map(({ name, verification }) => ({ name, checks: verification }))
  return each?.length ? each : [{ checks: together ? together.checks : run.verification }]
}

// failureLines are what ran in a repository and what it said, with a word before each.
function failureLines({ name, checks }: Failure, run: Pick<RunDetail, 'run_id'>): string[] {
  const tests = (checks?.failing ?? []).filter((test) => !test.known)
  const ran = checks ? whatRan(checks) : []
  const printed = tests.length ? '' : own(checks?.log_tail ?? '', run).trimEnd().split('\n').slice(-LINES).join('\n').trim()
  const here = name ? ` in ${name}` : ''
  return [
    ...(ran.length ? [`${ran.length === 1 ? `What ran${here}` : `What ran and failed${here}`}:`, fenced(ran.join('\n'))] : []),
    ...(tests.length ? [`What fails${here}:`, [...tests.slice(0, MOST).map((test) => testLine(test, run)), ...more(tests)].join('\n')] : []),
    ...(printed ? [`How it ended${here}:`, fenced(printed)] : []),
  ]
}

// together is the try to take the run in whose checks failed, for those of the user's branch and the run together.
export function checksGoal(run: Pick<RunDetail, 'goal' | 'run_id' | 'key' | 'verification' | 'repos'>, together?: TakeIn | null): string {
  const branch = (together && triedText(together)) ?? 'the branch it goes into'
  const { name, count, again } = about(run, 'Make')
  const where = !together
    ? 'The checks fail on the work of that run, which this plan starts from.'
    : `The checks fail on ${branch} and the work of that run together, ${atOf(together).at ? 'which this plan starts from' : `though this plan starts from that work alone: first merge what is new in ${branch}`}.`
  const tried = again ? ' A run before this one was to put them right, and they still fail: what it changed is in that work too, right or not.' : ''
  return [
    `Make the checks pass ${together ? `with ${name} in ${branch}` : `after ${name}`}${count}`,
    `${where}${tried} Find out why, and put it right without weakening or skipping a test.`,
    ...failuresOf(run, together).flatMap((failure) => failureLines(failure, run)),
  ].join('\n\n')
}

// A finding's further lines stay in its entry of the list.
function findingLine(finding: Finding): string {
  const words = shortened(allSaid(finding), LONGEST).replace(/\n+(?=.)/g, '\n  ')
  return `- ${finding.severity ? `**${finding.severity}**` : 'One'}${finding.location ? ` in \`${finding.location}\`` : ''}: ${words}`
}

const rank = (finding: Finding) => finding.severity ?? 'P9'

// The findings its reviewer is sure of come first, the worst on top; one it only holds possible is said to be that, and
// so is one that it left to the person who asked for the work: no agent is to settle that on its own.
export function reviewGoal(run: Titled, findings: readonly Finding[]): string {
  const sorted = [...findings].sort((a, b) => rank(a).localeCompare(rank(b)))
  const sure = sorted.filter((finding) => finding.status !== 'PLAUSIBLE' && finding.status !== 'DECISION')
  const maybe = sorted.filter((finding) => finding.status === 'PLAUSIBLE')
  const yours = sorted.filter((finding) => finding.status === 'DECISION')
  const list = (some: Finding[]) => [...some.slice(0, MOST).map(findingLine), ...more(some)].join('\n')
  const { name, count } = about(run, 'Fix')
  return [
    `Fix what the final review found in ${name}${count}`,
    'A reviewer read all the work of that run, which this plan starts from, and asks for changes before it is taken in.',
    ...(sure.length ? ['What it found:', list(sure)] : []),
    ...(maybe.length ? ['What it holds possible, to look into:', list(maybe)] : []),
    ...(yours.length ? ['What it leaves for a person to decide, so leave it as it is:', list(yours)] : []),
  ].join('\n\n')
}

// reviewToFix is the name of the review that asks for the changes: the one that kept the run out of the user's branch,
// when it came last, else the run's own.
export function reviewToFix(run: Pick<RunDetail, 'final_review' | 'integration'>): string | null {
  const last = run.integration?.integrations[0]
  if (last?.state === 'review' && last.at >= (run.final_review?.at ?? 0)) return last.name
  return run.final_review?.name ?? null
}
