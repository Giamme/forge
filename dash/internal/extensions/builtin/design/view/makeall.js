// makeall.js: several components at once, of what comes back often on the frames (doc/suggest.js): for the dialog that offers them
// (often.js), and for an AI that takes them.
import { setContract } from '../doc/contract.js'
import { ABOUT } from '../doc/landing.js'
import { makeOfAll } from '../doc/making.js'
import { inside, value } from '../doc/markup.js'
import { away, spareView } from './spare.js'

// makeAll makes components of some suggestions, each with the title it gets, in one step that commit(draft, title, names) writes, names
// being what they are called now. It answers those that could not be: [{title, why}].
export async function makeAll(board, chosen, { scheme = 'light', commit }) {
  const about = await board.readAside(ABOUT).catch(() => null)
  const files = about ? (JSON.parse(about).components ?? {}) : {}
  const failed = []
  // What stands in another one of them comes first: that one is made of copies of it then.
  const nodeOf = ({ file, key }) => board.page(file)?.node(key)
  const holds = (one, other) => one !== other && one.items.some((a) => other.items.some((b) => a.file === b.file && inside(nodeOf(b), nodeOf(a))))
  const inTurn = []
  const visit = (one) => {
    if (inTurn.includes(one)) return
    for (const other of chosen) if (holds(one, other)) visit(other)
    inTurn.push(one)
  }
  chosen.forEach(visit)
  const views = new Map()
  try {
    for (;;) {
      const draft = board.draft()
      const made = []
      const at = inTurn.find((one) => !failed.some(({ of }) => of === one) && !tried({ board, scheme, draft, files, views, failed, made }, one))
      if (at) continue // the draft has half of it: from the start, without that one
      board.show(null)
      const names = inTurn.length - failed.length
      if (names) await commit(draft, names === 1 ? `Make ${inTurn.find((one) => !failed.some(({ of }) => of === one)).title} a component` : `Make ${names} components`, made)
      return failed
    }
  } catch (error) {
    board.show(null)
    throw error
  } finally {
    for (const view of views.values()) away(view)
  }
}

// tried says whether a draft has one of them by now.
function tried({ board, scheme, draft, files, views, failed, made }, one) {
  // Each is made on the pages as the ones before it left them.
  board.show(draft)
  const drawn = new Set()
  const viewOf = (file) => {
    if (!views.has(file)) views.set(file, spareView())
    const view = views.get(file)
    const frame = board.frames.find((it) => it.file === file)
    if (!drawn.has(file)) view.draw(board, file, { width: frame.width, height: frame.height, scheme })
    drawn.add(file)
    return view
  }
  const hint = one.items.map(({ file, key }) => board.page(file)?.node(key)).map((node) => node && value(node, 'data-name')).find((name) => name && files[name])
  try {
    const name = makeOfAll(draft, one.items, one.title.trim(), viewOf)
    if (hint) setContract(draft, name, { source: { file: files[hint], export: hint } })
    made.push(name)
    return true
  } catch (error) {
    failed.push({ of: one, title: one.title, why: error.message })
    return false
  }
}
