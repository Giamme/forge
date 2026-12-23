// kept.js: what the extension keeps for a project, in its own store. `last` is the lists as they were, which show at
// once the next time. `drafts` is what was typed and not sent (draft.js). `looked` is what the person
// had before them (looked.js), `seen` the files of a change that they ticked (ticks.js). `filed` is the issue that a
// finding became.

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
