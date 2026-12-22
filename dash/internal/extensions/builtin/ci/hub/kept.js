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

const CAUSES = 60 // failed jobs that keep what was found out about them

// The causes that were written down: {job: {run, name, cause, sure, goal, flaky, by, at}}.
export const causesOf = async (store) => (await keptOf(store, 'causes')) ?? {}
export async function addCause(store, job, cause) {
  const all = Object.entries({ ...(await causesOf(store)), [job]: cause }).sort(([, a], [, b]) => b.at - a.at)
  await store.set({ key: 'causes', value: Object.fromEntries(all.slice(0, CAUSES)), scope: 'project' })
}
export async function dropCause(store, job) {
  const { [job]: _gone, ...rest } = await causesOf(store)
  await keep(store, 'causes', rest)
}
