// work.js: how far the work on a change is: which of its tasks are ticked, and which test carries the name of which
// scenario. The branches of its run say it while there are any, and then the files as they are here. No branch is checked
// out for it, and no model is asked.
import { against } from '../read/against.js'
import { changeOf, deltasOf } from '../read/change.js'
import { doneOf } from '../read/tasks.js'
import { folderOf } from './goal.js'

const keyOf = ({ n, text }) => `${n} ${text.toLowerCase().replace(/\s+/g, ' ')}`

// ticksOf are the tasks of a change as the first of some says them, each done where any of them has it ticked: each task of
// a run ticks its own on a branch of its own.
function ticksOf(changes) {
  const done = new Set(changes.flatMap(({ tasks }) => tasks.flatMap((group) => group.tasks.filter((one) => one.done).map(keyOf))))
  return changes[0].tasks.map((group) => ({ ...group, tasks: group.tasks.map((one) => ({ ...one, done: done.has(keyOf(one)) })) }))
}

// scenariosOf are those that a change wants to be true: [{spec, requirement, kind, how, scenario}]. specOf(id) is a spec as
// it is now, or null.
export const scenariosOf = (change, specOf) => deltasOf(change).filter(({ kind }) => kind !== 'removed').flatMap((delta) =>
  against(delta, specOf(delta.spec)).scenarios.filter(({ how }) => how !== 'gone').map(({ how, old: _old, ...scenario }) => ({ spec: delta.spec, requirement: delta.name, kind: delta.kind, how, scenario })))

// proofOf puts the tests beside them, by requirement: {groups: [{spec, requirement, kind, rows: [{scenario, places}]}], all, have, lacking}.
export function proofOf(change, tests, specOf) {
  const groups = []
  for (const one of scenariosOf(change, specOf)) {
    const { spec, requirement, kind, scenario } = one
    const last = groups.at(-1)
    const row = { ...one, scenario, places: tests.get(scenario.name) ?? [] }
    if (last?.spec === spec && last.requirement === requirement) last.rows.push(row)
    else groups.push({ spec, requirement, kind, rows: [row] })
  }
  const rows = groups.flatMap((group) => group.rows)
  const lacking = rows.filter(({ places }) => !places.length)
  return { groups, all: rows.length, have: rows.length - lacking.length, lacking }
}

// workOn reads it: {change, where, commits, tests}. where is branch or here, change is as it stands there, and tests are
// Map(name of a scenario -> [{path, line}]). branches are those of forge's runs, here says that the work is in the files.
export async function workOn(git, change, { run = null, branches = new Map(), here = false, way } = {}) {
  const tips = run && !here ? await git.tipsOf(run, branches) : []
  const there = (await Promise.all(tips.map(async (commit) => ({ commit, files: await git.filesAt(commit, folderOf(change.name)) })))).filter(({ files }) => files.size)
  const changes = there.map(({ files }) => changeOf(change.name, files, way))
  const own = changes.length ? { ...changes[0], tasks: ticksOf(changes) } : change
  const now = changes.length ? { ...own, count: doneOf(own.tasks) } : change
  const names = [...new Set(deltasOf(now).flatMap(({ scenarios }) => scenarios.map(({ name }) => name)))]
  const commits = tips.length ? tips : [null]
  const found = await Promise.all(commits.map((commit) => git.testsAt(commit, names)))
  const tests = new Map(names.map((name) => {
    const places = new Map(found.flatMap((one) => one.get(name) ?? []).map((place) => [`${place.path}:${place.line}`, place]))
    return [name, [...places.values()]]
  }))
  return { change: now, where: tips.length ? 'branch' : 'here', commits: tips, tests }
}
