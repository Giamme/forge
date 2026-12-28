// ties.js: which of forge's runs belong to which pull request and issue. Nothing is kept for it: a run's work is
// on a branch of its own name, and a run from an issue says so in its goal.
import { bare } from './hidden.js'
import { asShown } from './shown.js'
import { clip, cutTo, firstLine } from './words.js'

const DONE = new Set(['MERGED', 'PASS', 'ACCEPTED', 'NOCHANGES'])
const BAD = new Set(['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'BLOCKED', 'BOUNCED', 'INCOMPLETE', 'CUTOFF'])

// issuesNamed is the numbers a goal names: #7, not a#7.
export const issuesNamed = (goal) => new Set([...(goal ?? '').matchAll(/(?<![\w&#])#(\d{1,8})(?!\d)/g)].map((m) => Number(m[1])))

// runsHere are the runs of the project at a folder, the newest first.
export const runsHere = (runs, root) => runs.filter((run) => (run.repo_root ?? run.repo) === root).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))

// workOf is the branch forge collects a run's work on, and titleOf what a pull request with it is called.
export const workOf = (run) => (run.run_id ? `forge/${run.run_id}-integration` : null)
export const titleOf = (run) => clip(firstLine(run.goal), 200)

// branchesOf are the branches a pull request of the run may be on, the likeliest first: the one its work is on,
// then the one the project was on, unless that is where everybody's work goes.
export function branchesOf({ work, base }, main) {
  return [work, base].filter((branch) => branch && branch !== main)
}
export const branchesOfRun = (run, main) => branchesOf({ work: workOf(run), base: run.repo_branch }, main)

// pullOfRun is the run's pull request among those that are known, an open one first.
export function pullOfRun(branches, pulls) {
  for (const branch of branches) {
    const found = pulls.filter(({ head, fork }) => head === branch && !fork)
    // A branch other pull requests go into is a common one: what is on it is not this run's alone.
    if (found.length && !pulls.some(({ base }) => base === branch)) return found.find(({ state }) => state === 'open' || state === 'draft') ?? found[0]
  }
  return null
}

// branchesFor are what a pull request can be made of, those of this computer first: [{name, at, title, state}], where
// state is here (only on this computer), behind (GitHub has an older one), there, or unsure: GitHub gave none or
// only a part of its branches, this is not among them, and it was not asked for by its name.
export function branchesFor({ local, remote, part = false, asked = new Set(), base, pulls }) {
  const open = new Set(pulls.filter(({ state }) => state === 'open' || state === 'draft').map(({ head }) => head))
  const there = new Map((remote ?? []).map((one) => [one.name, one]))
  const missing = (name) => (!remote || (part && !asked.has(name)) ? 'unsure' : 'here')
  const own = (local ?? []).map((one) => ({ ...one, state: !there.has(one.name) ? missing(one.name) : there.get(one.name).sha === one.sha ? 'there' : 'behind' }))
  const names = new Set(own.map(({ name }) => name))
  return [...own, ...(remote ?? []).filter(({ name }) => !names.has(name)).map((one) => ({ ...one, state: 'there' }))].filter(({ name }) => name !== base && !open.has(name))
}

export const runsOfPull = (pull, runs, main) => runs.filter((run) => branchesOfRun(run, main).includes(pull.head) || pull.closes.some((n) => issuesNamed(run.goal).has(n)))
export const runsOfIssue = (issue, runs) => runs.filter((run) => issuesNamed(run.goal).has(issue.number))

// runState is how far a run is: {title, lamp, done, all, ended}.
export function runState(run) {
  const counts = Object.entries(run.counts ?? {})
  const sum = (set) => counts.reduce((all, [status, n]) => all + (set.has(status) ? n : 0), 0)
  const [done, bad, running] = [sum(DONE), sum(BAD), run.counts?.RUNNING ?? 0]
  const all = run.task_count ?? 0
  return { title: firstLine(run.goal) || run.run_id || run.key, lamp: bad ? 'red' : running ? 'amber' : all && done >= all ? 'green' : 'off', done, all, ended: all > 0 && done >= all && !running }
}

const RECENT = 14 * 24 * 3600_000

// loneRuns are the runs that finished of late and whose work waits on a branch of its own without a pull request: not one
// that forge has taken in. pulls are the pull requests that are known; since (ms) is how far back they reach, and local are
// the branches of this computer, once they were read.
export function loneRuns(runs, { pulls, base, since = 0, local = null }, now = Date.now()) {
  return runs.filter((run) => {
    const { ended, lamp } = runState(run)
    const work = workOf(run)
    return ended && !run.landed && lamp === 'green' && work && (run.updated ?? 0) * 1000 > Math.max(since, now - RECENT) && (!local || local.some(({ name }) => name === work)) && !pullOfRun(branchesOfRun(run, base), pulls)
  })
}

const GOAL = 10_000 // letters that the app takes of a goal

// goalOf is what a run from an issue is asked for: its title and number, its text as far as there is room, its address.
// Whoever wrote the issue can be a stranger, so a run gets what the person saw of it, and no more.
export function goalOf({ title, number, body, url }) {
  const [head, foot] = [`${bare(title)} (#${number})`, url ? `The GitHub issue: ${url}` : '']
  return [head, cutTo(bare(asShown(body ?? '')).trim(), GOAL - head.length - foot.length - 4), foot].filter(Boolean).join('\n\n')
}

// findingLine is how forge's own list of findings knows an issue again: its script puts the same line in.
export const findingLine = (finding) => `<!-- forge:finding fp=${finding} source=forge:dashboard -->`

// issueFrom is what a finding of forge's is filed as: {title, body}. where is an address for a line of a file.
export function issueFrom({ title = '', severity = '', file = '' }, where = () => null) {
  const [, path, line] = /^(.*?)(?::(\d+)(?:[-:]\d+)?)?$/.exec(file) ?? []
  const first = firstLine(title)
  const rest = title.trim().slice(first.length).trim()
  const address = path && where(path, line)
  const head = (/^[a-z]+[ ,]/.test(first) ? first[0].toUpperCase() + first.slice(1) : first).replace(/([^.])\.$/, '$1')
  return {
    title: head.length > 200 ? `${head.slice(0, 199).trimEnd()}…` : head,
    body: [
      first.length > 200 ? first : '',
      rest,
      path && `Where: ${address ? `[\`${file}\`](${address})` : `\`${file}\``}`,
      severity && `Severity: ${severity}, where P0 is the worst and P3 the least`,
      'Found by a review of forge.',
    ].filter(Boolean).join('\n\n'),
  }
}
