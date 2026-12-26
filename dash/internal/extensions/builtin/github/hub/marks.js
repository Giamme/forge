// marks.js: what the app's own panels show of GitHub: for a run its pull request, for a finding its issue; and what the
// bell offers for a run that has ended. Many rows are asked about at once and again and again, so all of it comes from
// the lists, which are kept a while.
import { stateWord } from './shapes.js'
import { branchesOf, pullOfRun } from './ties.js'
import { clip } from './words.js'

const OPEN = 45_000 // ms the open ones are taken as they were read
const PAST = 5 * 60_000 // the same for the closed ones

const CHECKS = { green: 'its checks passed', amber: 'its checks are running', red: 'a check failed' }

// markOf is a pull request or an issue as a mark: its number and state, with the lamp of its checks while it is open.
function markOf(item) {
  const live = item.state === 'open' || item.state === 'draft'
  const lamp = live && item.kind === 'pr' && CHECKS[item.lamp] ? item.lamp : undefined
  const word = stateWord(item)
  return {
    lamp,
    text: `#${item.number}${item.state === 'open' ? '' : ` ${word}`}`,
    title: `${item.kind === 'pr' ? 'pull request' : 'issue'} #${item.number}, ${clip(item.title, 100)}: ${lamp ? `${word}, ${CHECKS[lamp]}` : word}`,
  }
}

// pullsOfRuns is the pull request of each of some runs, or null. A run is {branch, base}: the branch its work is on,
// and the one the project was on when it began.
export async function pullsOfRuns(reader, rows) {
  const repo = await reader.calm()
  if (!repo) return rows.map(() => null)
  const open = await reader.list('pr', { age: OPEN })
  const find = (pulls) => (row) => pullOfRun(branchesOf({ work: row.branch, base: row.base }, repo.base), pulls)
  const found = rows.map(find(open.items))
  if (found.every(Boolean)) return found
  const { items } = await reader.list('pr', { state: 'closed', age: PAST })
  return rows.map(find([...open.items, ...items]))
}

// runsSay is what to show on each of some runs: {pull, mark, may}. may: its work is on a branch of this computer that
// no pull request is for yet, forge has not taken it in, and the person may push it.
export async function runsSay(reader, rows) {
  const pulls = await pullsOfRuns(reader, rows)
  const alone = rows.some((row, i) => !pulls[i] && row.status === 'finished' && row.branch) && (await reader.calm())?.writes
  const [local, runs] = alone ? await Promise.all([reader.local().catch(() => []), reader.runs()]) : [[], []]
  const waits = ({ run, status, branch }) => status === 'finished' && local.some(({ name }) => name === branch) && !runs.some((one) => one.key === run && one.landed)
  return rows.map((row, i) => ({ pull: pulls[i], mark: pulls[i] && markOf(pulls[i]), may: !pulls[i] && waits(row) }))
}

// offerOf is the note that offers a pull request for a run that has just finished, or null when it has one, or nothing
// to open it from. It leads to the form, which has the push first: a run's work is on this computer only.
export async function offerOf(reader, { run, branch, base, goal }) {
  const [{ may }] = await runsSay(reader, [{ branch, base, status: 'finished' }])
  if (!may) return null
  const [title] = (goal || `Run ${run}`).split('\n')
  return {
    key: `offer ${run}`,
    title: `Open a pull request for "${clip(title, 120)}"`,
    meta: `The run is finished, and its work is on ${branch}`,
    panel: 'github',
    context: { run, branch, base, goal: clip(title, 300) },
  }
}

const OPEN_FINDING = new Set(['open', 'to-file'])

// findingsSay is what to show on each of some findings: {mark, may}: the issue it was filed as, or that it may be.
export async function findingsSay(reader, rows, { readOnly = false } = {}) {
  const repo = await reader.calm()
  if (!repo?.issues) return rows.map(() => ({ mark: null, may: false }))
  const filed = await reader.filed()
  const known = rows.some(({ finding }) => filed[finding]) ? (await reader.list('issue', { age: OPEN })).items : []
  return rows.map(({ finding, status }) => {
    const number = filed[finding]
    if (!number) return { mark: null, may: !readOnly && !repo.archived && !!finding && OPEN_FINDING.has(status) }
    const issue = known.find((one) => one.number === number)
    return { mark: issue ? markOf(issue) : { text: `#${number}`, title: `issue #${number}, filed from this finding` }, may: false }
  })
}
