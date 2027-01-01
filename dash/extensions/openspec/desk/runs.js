// runs.js: how one of forge's runs stands, by the same rules as the app's own list of runs, and how long it has worked.

const DONE = ['MERGED', 'PASS', 'NOCHANGES']
const ASKS = ['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL']
const BROKEN = ['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT']

// partsOf are the parts of tasks that were split, but for those of a task that is in: what became of them is over.
function partsOf({ task_statuses: tasks = [], decomposition }) {
  const over = new Set(tasks.filter(({ status }) => DONE.includes(status)).map(({ id }) => id))
  return (decomposition?.statuses ?? []).filter(({ id, status }) => {
    const gone = over.has(id.slice(0, id.lastIndexOf('/')))
    if (gone || DONE.includes(status)) over.add(id)
    return !gone
  })
}

const isAtWork = (run) => (run.counts?.RUNNING ?? 0) > 0 || run.verification_status === 'RUNNING' || !!run.at_work

// inOf is how many of a run's tasks are in.
export const inOf = ({ counts = {} }) => DONE.reduce((all, word) => all + (counts[word] ?? 0), 0)

// standOf is a run's state in a word: running, needs-you, planned, failed, finished or stopped. The pieces that the app
// asks for (background.js) are given the same words.
export function standOf(run) {
  const counts = run.counts ?? {}
  const sum = (words) => words.reduce((all, word) => all + (counts[word] ?? 0), 0)
  const parts = partsOf(run)
  const has = (words) => sum(words) > 0 || parts.some(({ status }) => words.includes(status))
  if (isAtWork(run)) return 'running'
  if (has(ASKS)) return 'needs-you'
  const all = Math.max(run.task_count ?? 0, Object.values(counts).reduce((a, b) => a + b, 0))
  if (!all) return 'planned'
  if (sum(['PENDING']) === all) return run.approval === 'waiting' ? 'planned' : run.approval === 'failed' ? 'failed' : 'stopped'
  if (has(BROKEN)) return 'failed'
  if (inOf(run) < all) return 'stopped'
  if (run.landed) return 'finished'
  const review = run.final_review_outdated ? null : (run.final_review?.verdict ?? run.final_review)
  if (run.verification_status === 'FAIL' || review === 'FAIL') return 'failed'
  return !review || typeof review !== 'string' || ['PASS', 'ACCEPTED'].includes(review) ? 'finished' : 'stopped'
}

// workedOf is how long forge has worked on a run so far, in seconds, or null where nothing ran yet.
export function workedOf(run, now = Date.now()) {
  if (run.approval) return null
  const at = isAtWork(run) ? (run.at_work?.at ?? run.created) : null
  if (at) return (run.worked ?? 0) + Math.max(0, now / 1000 - at)
  return run.worked ?? (run.created ? Math.max(0, (run.updated ?? run.created) - run.created) : null)
}

// runsIn are the runs of the project at a folder, the newest first.
export const runsIn = (runs, root) => runs.filter((run) => (run.repo_root ?? run.repo) === root).sort((a, b) => (b.created ?? b.updated ?? 0) - (a.created ?? a.updated ?? 0))

// branchOf is the branch that forge brings a run's work together on. A run in a terminal has none: its work is in the
// person's own files.
export const branchOf = (run) => (run?.run_id && run.kind !== 'solo' ? `forge/${run.run_id}-integration` : null)
