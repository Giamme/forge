// meet.js: what the app's other extensions can do with what the map shows. Each is asked for by the page it opens on:
// one that is not there, or off, leaves no key. What is sent to it is what it says it takes.
const GITHUB = { extension: 'github', panel: 'github' }

// meet answers which of them are there: {github: {title, icon}} or {}.
export async function meet(forge) {
  try {
    const { openers } = await forge.ui.openers(GITHUB)
    return openers.length ? { github: openers[0] } : {}
  } catch {
    return {} // an older app
  }
}

// pullOf is the branch of a comparison that a pull request could be about: {branch, base, pull}; null when it is about
// anything else, such as one commit, or files that are not committed.
export function pullOf({ branch, base, pull, step, now } = {}) {
  return branch && base && branch !== base && !step && !now ? { branch, base, ...(pull && { pull }) } : null
}

// toPull shows the pull request of a branch, and toNewPull begins one that says what it does to the architecture: the
// person reads it there and sends it.
export const toPull = (forge, { branch, base, pull }, { run, title }) => forge.ui.open({ ...GITHUB, context: pull ? { pr: pull } : { ...(run && { run }), branch, base, goal: title } })
export const toNewPull = (forge, { branch, base }, { title, body }) => forge.ui.open({ ...GITHUB, context: { newPull: { title: title.split('\n')[0].slice(0, 200), body, branch, base } } })
