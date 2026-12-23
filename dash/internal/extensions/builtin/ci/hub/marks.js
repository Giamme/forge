// marks.js: what the app's own panels show of the checks: for a run of forge, those of the branch its work is on. Many
// rows are asked about at once and again and again, so all of it comes from the newest runs, which are kept a while.
import { branchOf, saysOf, standing } from './past.js'
import { branchesOf } from './ties.js'

const AGE = 45_000 // ms the runs are taken as they were read
const WORDS = { red: 'checks failed', amber: 'checks running', 'hollow-amber': 'checks waiting', green: 'checks passed' }

const stands = (name, runs, main) => (runs.length ? { name, ...standing(runs, name === main), newest: runs[0] } : null)

// checksOf are the checks of the branch that each of some runs of forge is about, or null where nothing ran:
// {name, last, state, bad, live, newest}. A run is {branch, base}: the branch its work is on, and the one the project was
// on when it began. For one alone it is looked for further back than the newest runs of all go.
export async function checksOf(reader, rows) {
  const repo = await reader.calm()
  if (!repo) return rows.map(() => null)
  const { runs } = await reader.runs({ age: AGE })
  const by = Map.groupBy(runs, branchOf)
  return Promise.all(rows.map(async (row) => {
    const names = branchesOf({ work: row.branch, base: row.base }, repo.base)
    const name = names.find((one) => by.has(one))
    if (name) return stands(name, by.get(name), repo.base)
    if (rows.length > 1) return null
    for (const one of names) {
      const own = (await reader.runs({ branch: one, age: AGE })).runs.filter(({ fork }) => !fork)
      if (own.length) return stands(one, own, repo.base)
    }
    return null
  }))
}

// mainOf are those of the main branch: of each workflow the newest.
export async function mainOf(reader) {
  const repo = await reader.calm()
  if (!repo) return null
  const { runs } = await reader.latest({ age: AGE })
  return stands(repo.base, runs.filter((run) => branchOf(run) === repo.base), repo.base)
}

// markOf is a branch's checks as a mark. Ones that say nothing, such as cancelled ones, are none.
export function markOf(checks) {
  const text = WORDS[checks?.state?.lamp]
  return text ? { lamp: checks.state.lamp, text, title: `${checks.name}: ${saysOf(checks)}` } : null
}
