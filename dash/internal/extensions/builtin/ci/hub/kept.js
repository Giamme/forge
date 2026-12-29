// kept.js: what the extension keeps for a project, in its own store. `last` is the page as it was, which shows at once
// the next time. `followed` is the runs somebody wants to hear of, `seen` how far the bell has looked (bell.js), and
// `causes` what was found out about failed jobs, by a person's AI.

// keptOf is what is kept under a name, or null. The store refuses while no project is picked, which can come between
// two questions: there is nothing to show then, and the page says so itself.
export async function keptOf(store, key) {
  try {
    const { found, value } = await store.get({ key, scope: 'project' })
    return found ? value : null
  } catch {
    return null
  }
}

// keep writes it. What cannot be kept is no loss that anybody needs to hear of.
export const keep = (store, key, value) => store.set({ key, value, scope: 'project' }).catch(() => {})

// update makes something new of it, as it is at that moment: another page of the extension and the tools of an AI write
// here too. does gets what is kept, or {}, and answers what is to be kept, or undefined to leave it.
export const update = (store, key, does) => store.update({ key, scope: 'project' }, (value) => does(value ?? {}))

const CAUSES = 60 // failed jobs that keep what was found out about them

// The causes that were written down: {job: {run, name, cause, sure, goal, flaky, by, at}}.
export const causesOf = async (store) => (await keptOf(store, 'causes')) ?? {}
const latest = (all) => Object.fromEntries(Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, CAUSES))
export const addCause = (store, job, cause) => update(store, 'causes', (all) => latest({ ...all, [job]: cause }))
export const dropCause = (store, job) => update(store, 'causes', ({ [job]: _gone, ...rest }) => rest).catch(() => {})
