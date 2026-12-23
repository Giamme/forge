// Runs for the tests of the CI and GitHub extensions that the invented repository lacks: jobs that are told step by step,
// and crowds that push the others out of the newest hundred.
import { NOW } from './github-world.js'

export const HOUR = 3_600_000
export const isoAt = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
export const ago = (hours) => isoAt(NOW - hours * HOUR)
export const hex = (n) => n.toString(16).padStart(40, '0') // the number of a commit
export const many = (n, make) => Array.from({ length: n }, (_, i) => make(i))

// ---- the jobs of a run: own(['build', seconds until it begins, steps, {machine, after, gate}], …)

export const own = (...jobs) => ({ of: 'own', jobs })
export const around = (...steps) => [['Set up job', 1, ['Current runner version: 2.321.0']], ...steps, ['Complete job', 0, ['Cleaning up orphan processes'], { always: true }]]
export const step = (seconds, lines, more) => ['Run make', seconds, ['##[group]Run make', 'make', '##[endgroup]', ...lines], more]
export const good = around(step(20, ['It is made.']))
export const bad = (...says) => around(step(20, [...says.map((one) => `##[error]${one}`), '##[error]Process completed with exit code 2.'], { out: 'failure' }))
export const RED = own(['build', 1, bad('no member named dusk in Sky')])

// ---- runs and workflows

let ids = 20_000
// add puts runs into the repository and says their numbers. What is not said of one is that it passed on the main branch
// an hour ago.
export function add(data, ...runs) {
  const all = runs.map((run) => ({ id: ++ids, flow: 'Tests', title: 'A usual one', branch: 'main', sha: data.trunk[0].sha, event: 'push', by: 'okan', at: ago(1), jobs: own(['build', 1, good]), ...run }))
  data.runs.push(...all)
  return all.map(({ id }) => id)
}
// crowd are runs of others that are newer than all that is there, each on a branch of its own.
export const crowd = (data, n = 150) => add(data, ...many(n, (i) => ({ title: `One of many ${i}`, branch: `many/${i}`, sha: hex(9000 + i), at: ago(0.05 + 0.001 * i) })))
export const flows = (data, n, name = (i) => `Part ${i}`) => data.workflows.push(...many(n, (i) => ({ id: 3000 + i, name: name(i), path: `.github/workflows/part-${i}.yml`, state: 'active' })))
