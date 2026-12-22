// kept.js: what the extension keeps for a project, in its own store. `last` is the lists as they were, which show at
// once the next time. `drafts` is what was typed and not sent (draft.js). `seen` is the files of each diff that were
// looked at, with a print of what they held. `filed` is the issue that a finding became.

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
