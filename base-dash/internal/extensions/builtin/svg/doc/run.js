// run.js: the drawings that a run of Forge changed, or one task of it: as they were where it began, and as they are where
// its work stands (the kit's run-files.js, by the actions of the manifest).
import { bothOf, changesOf as changes, read } from '../~kit/run-files.js'
import { nameOf } from './library.js'

// What can have become of a drawing, as a page says it.
export const HOW = { changed: 'Changed', new: 'New', moved: 'Moved', gone: 'Gone' }

// Icons are much alike as texts: git takes one that came for another that went, unless one looks at their names.
const drawings = (files) =>
  files.flatMap((one) => {
    const { path, was, how } = one
    if (how !== 'changed' || nameOf(path) === nameOf(was)) return one
    return [{ path: was, was, how: 'gone' }, { path, was: null, how: 'new' }]
  })

// changesOf are those of a run, and with a task its own: {goal, list: [{path, was, how, from, to}]}, how being one of HOW.
export const changesOf = (bridge, about) => changes(bridge, about, drawings)

// textsOf reads what some of them said before and say now: each gets {before, after}, null where there was or is none.
export const textsOf = (bridge, list, came) => bothOf(list, (commit, path) => read(bridge, 'drawing', { at: `${commit}:${path}` }), came)
