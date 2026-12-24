// left.js: where a person is in the studio, kept for when its page is opened again: on a drawing, with what is picked in it
// and how near it is, or at a shelf of the gallery.
import { selectorOf } from '../doc/names.js'
import { find } from '../doc/style.js'

const PROJECTS = 12
const PICKED = 20

// whereIs is where the person is now. {} is the gallery with everything in it.
export function whereIs({ doc, nodes, shelf, canvas }) {
  if (doc) return { open: doc.path, picked: nodes.slice(0, PICKED).map((node) => selectorOf(doc.drawing, node)), view: canvas.stage.place }
  return shelf.kind === 'folder' ? { folder: shelf.path } : {}
}

// remembered is where people were, by the project's id, with this one's now. The oldest go.
export const remembered = (all, studio) =>
  Object.fromEntries([[studio.project.id, whereIs(studio)], ...Object.entries(all ?? {}).filter(([id]) => id !== studio.project.id)].slice(0, PROJECTS))

// goBack brings the person where they were, as far as that is still there. A page for one drawing opens that.
export async function goBack(studio, at) {
  const { library, canvas, tab } = studio
  if (tab) await tab.show()
  else if (at?.folder && library.entries.some((entry) => entry.folder === at.folder)) {
    studio.shelf = { kind: 'folder', path: at.folder }
    studio.draw()
  }
  if (!at?.open || !library.entry(at.open)) return
  const doc = tab ? studio.doc : await studio.open(at.open)
  if (!doc || studio.doc !== doc || doc.path !== at.open) return // they went somewhere else meanwhile
  studio.now()
  canvas.back(at.view)
  studio.pick(at.picked.flatMap((selector) => find(doc.drawing, selector)).map((node) => node.key))
}
