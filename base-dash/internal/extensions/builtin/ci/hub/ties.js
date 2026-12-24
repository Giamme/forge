// ties.js: which of forge's own runs a branch belongs to. Nothing is kept for it: a run's work is on a branch of its
// own name.
import { firstLine } from './words.js'

// runsHere are forge's runs of the project at a folder, the newest first.
export const runsHere = (runs, root) => runs.filter((run) => (run.repo_root ?? run.repo) === root).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))

// workOf is the branch forge collects a run's work on.
export const workOf = (run) => (run.run_id ? `forge/${run.run_id}-integration` : null)
export const runOf = (branch, runs) => runs.find((run) => workOf(run) === branch) ?? null
export const titleOf = (run) => firstLine(run.goal) || run.run_id || run.key

// branchesOf are the branches the checks of one of forge's runs may be of, the likeliest first: the one its work is on,
// then the one the project was on, unless that is where everybody's work goes.
export const branchesOf = ({ work, base }, main) => [work, base].filter((branch) => branch && branch !== main)
