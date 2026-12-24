// past.js: what the runs before say: which branches are broken, since when something fails, whether it comes and goes
// on the same code, how long it takes as a rule. Runs come as shapes.js makes them, the newest first.
import { queueOf, worst } from './shapes.js'
import { listed, plural, short } from './words.js'

export const passed = ({ state }) => state.word === 'passed'
export const failed = ({ state }) => state.bad
export const waitsForYes = ({ state }) => state.word === 'waiting for approval' || state.word === 'waiting to be let in'
const counts = (run) => passed(run) || failed(run) // cancelled and left out say nothing about the code

// branchOf names the branch of a run. One of a fork may have the name of one of ours.
export const branchOf = (run) => (run.fork ? `${run.by}:${run.branch}` : run.branch)
// calledOf is a branch as the page says it: those of the merge queue have long names that nobody gave them.
export const calledOf = (branch) => {
  const queue = queueOf(branch)
  return queue ? `#${queue.pull} in the merge queue` : branch
}
// whereOf is where a run ran: a few have no branch.
export const whereOf = (run) => (run.branch ? calledOf(branchOf(run)) : `commit ${short(run.sha)}`)
export const newestFirst = (runs) => [...runs].sort((a, b) => b.made - a.made || Number(b.id) - Number(a.id))
// merged makes one list, the newest first, of the runs that several answers brought. Of a run in two the later counts.
export const merged = (...answers) => newestFirst(new Map(answers.flat().map((run) => [run.id, run])).values())

// newestOf are the newest runs of each workflow, by name.
export function newestOf(runs) {
  const byFlow = new Map()
  for (const run of runs) if (!byFlow.has(run.flow)) byFlow.set(run.flow, run)
  return [...byFlow.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// commitsOf puts the runs of a branch under their commits: [{sha, title, by, at, runs, state}]. A schedule runs on a
// commit again and again: of each workflow the newest counts, and the clock made none of them.
export function commitsOf(runs) {
  const bySha = new Map()
  for (const run of runs) bySha.set(run.sha, [...(bySha.get(run.sha) ?? []), run])
  return [...bySha].map(([sha, all]) => {
    const own = newestOf(all)
    return { sha, title: all.find(({ said }) => said)?.said ?? all[0].title, by: all.findLast(({ event }) => event !== 'schedule')?.who ?? '', at: all[0].made, runs: own, more: all.length - own.length, state: worst(own.map(({ state }) => state)) }
  })
}

// standing is how a branch stands: what the newest runs of each workflow (last) said, about its newest commit that has any.
// The main branch has workflows that run by the clock: there the newest of each counts, whatever its commit.
export function standing(runs, main = false) {
  const own = main ? newestOf(runs) : newestOf(runs.filter(({ sha }) => sha === runs[0]?.sha))
  return { last: own, state: own.length ? worst(own.map(({ state }) => state)) : null, bad: own.filter(failed), live: own.filter(({ state }) => state.live) }
}

// branchesOf lists the branches: those GitHub has (heads, a Heads of heads.js, or null while they are not read) and those
// that only runs name, such as tags, forks and branches that are gone: [{name, head, runs, state, at, main, here, fork,
// gone}], the last changed first.
export function branchesOf(runs, heads, { main = null, here = null } = {}) {
  const own = Map.groupBy(runs.filter(({ branch }) => branch), branchOf)
  return [...new Set([...(heads?.list ?? []).map(({ name }) => name), ...own.keys()])].map((name) => {
    const [mine, head] = [own.get(name) ?? [], heads?.get(name) ?? null]
    const { state, last, bad, live } = standing(mine, name === main)
    return { name, head, runs: mine, last, bad, live, state, at: Math.max(head?.at ?? 0, mine[0]?.made ?? 0), main: name === main, here: name === here, fork: !!mine[0]?.fork, gone: !!heads?.lacks(name) && !mine[0]?.fork }
  }).sort((a, b) => b.at - a.at)
}

// waitingOf are the runs that wait for somebody to say yes, the newest first: [{runs, older}]. What a newcomer's commit
// began takes one look, so those stand together. Of a workflow on a branch the newest counts, and older says how many
// before it wait too.
export function waitingOf(runs) {
  const groups = Map.groupBy(runs.filter(waitsForYes), (run) => (run.held ? `held ${branchOf(run)}` : `${run.flow} ${branchOf(run)}`))
  return [...groups.values()].map((all) => {
    const own = all[0].held ? all.filter(({ held, sha }) => held && sha === all[0].sha) : all.slice(0, 1)
    return { runs: own, older: all.length - own.length }
  })
}

// GROUPS are the parts of the list of branches, those that need somebody first.
export const GROUPS = [
  ['first', ''],
  ['bad', 'Failed'],
  ['live', 'Running'],
  ['waits', 'Waiting'],
  ['good', 'Passed'],
  ['none', 'Without a result'],
  ['gone', 'Tags, and branches that are gone'],
]
export function groupOf({ main, here, gone, state }) {
  if (main || here) return 'first'
  if (gone) return 'gone'
  if (!state) return 'none'
  if (state.bad) return 'bad'
  if (state.lamp === 'amber') return 'live'
  if (state.lamp === 'hollow-amber') return 'waits'
  return state.lamp === 'green' ? 'good' : 'none'
}

// saysOf says how the checks of a branch stand, in a few words.
export function saysOf({ last, bad, live: going, state }) {
  if (!last.length) return 'no checks ran'
  const names = (runs) => {
    const all = [...new Set(runs.map(({ name }) => name))]
    return all.length > 3 ? plural(all.length, 'workflow') : listed(all)
  }
  const running = going.filter(({ state: own }) => own.lamp === 'amber')
  const parts = [
    bad.length && `${names(bad)} failed`,
    running.length && `${names(running)} ${running.length > 1 ? 'are' : 'is'} running`,
    ...going.filter(({ state: own }) => own.lamp !== 'amber').map((run) => `${run.name} ${run.state.word.replace(/^waiting/, 'waits')}`),
  ].filter(Boolean)
  if (parts.length) return parts.slice(0, 2).join(', ')
  return last.every(passed) ? (last.length > 1 ? `${last.length > 2 ? `all ${last.length}` : 'both'} passed` : `${last[0].name} passed`) : `${last.find((run) => run.state === state)?.name ?? last[0].name} ${state.word}`
}

// sinceOf says how a run stands among the others of its workflow, those that are known and what came before it on its
// branch (before: {runs, total}, where that was read):
//   same    one that passed on the same commit: it comes and goes, or something outside the code changed
//   green   the last that passed on this branch before it, and first, the first that failed after that
//   n       how many failed in a row, up to this one
//   whole   that n and first are so: false where the row may have begun before what is known
//   later   the newest after it on this branch, where that one passed
//   base    the newest that ended on the main branch
export function sinceOf(run, runs, main = null, before = null) {
  const all = before ? merged(before.runs, runs) : runs
  const own = all.filter((one) => one.flow === run.flow && one.id !== run.id && counts(one))
  const here = own.filter((one) => branchOf(one) === branchOf(run))
  const past = here.filter(({ made }) => made < run.made)
  const at = past.findIndex(passed)
  const row = past.slice(0, at < 0 ? undefined : at)
  const newer = here.find(({ made }) => made > run.made)
  return {
    same: own.find((one) => one.sha === run.sha && passed(one)) ?? null,
    green: past[at] ?? null,
    first: row.at(-1) ?? null,
    n: row.length + 1,
    whole: at >= 0 || (!!before && before.total <= before.runs.length),
    later: newer && passed(newer) ? newer : null,
    base: branchOf(run) === main ? null : (own.find((one) => branchOf(one) === main) ?? null),
  }
}

const middle = (numbers) => {
  const all = [...numbers].sort((a, b) => a - b)
  return all.length ? all[Math.floor(all.length / 2)] : null
}

// usual is how long a workflow takes that passes, in ms: the middle one of its last twenty.
export const usual = (runs) => middle(runs.filter((run) => passed(run) && run.attempt === 1 && run.to > run.from).slice(0, 20).map(({ from, to }) => to - from))
export const usualOf = (list) => middle(list.filter((ms) => ms > 0))

// rateOf is how often a workflow passed among its last runs that say something: {good, all}. One that passed only when
// it was tried again counts as again.
export function rateOf(runs, most = 50) {
  const all = runs.filter(counts).slice(0, most)
  return { all: all.length, good: all.filter(passed).length, again: all.filter((run) => passed(run) && run.attempt > 1).length }
}

// share is how far a run is, from 0 to 1, by the time it takes as a rule; past that time it goes on more slowly.
export function share(run, ms, now = Date.now()) {
  if (!ms || !run.from || run.state.lamp !== 'amber') return null
  const part = Math.max(0, now - run.from) / ms
  return part <= 0.9 ? part : 0.9 + 0.09 * (1 - Math.exp(0.9 - part))
}
