// spread.js: the design system's components have copies on every board that uses it. Those on the board where a component is
// changed follow as a part of that step (refreshAll of components.js). Those on the project's other boards follow here, once
// the step is written, and are no step there: whoever takes the change back does so where it was made, and they follow again.
import { Board, boardsOf, isShared, SHARED } from './board.js'
import { catchUp, lostIn, markupOf, release } from './components.js'
import { copiesOn, fileOf, rootOf } from './home.js'
import { outer, Page, setAttr } from './markup.js'

// onOthers does some work on each of the project's other boards that use the design system, as a change without a step: work
// gets a draft. from is the board that it comes from. It answers what copies there had no place for any more, [{title, lost}], of
// those boards alone where there is any: as lostIn lists it, or as work answers it.
export async function onOthers(bridge, from, work) {
  const told = []
  const others = (await boardsOf(bridge)).filter((one) => one.uses && one.name !== from && !one.broken)
  for (const { name, title } of others) {
    const board = new Board(bridge, name)
    await board.load((path) => !path.endsWith('comments.json'))
    const draft = board.draft()
    const left = work(draft)
    const lost = Array.isArray(left) ? left : lostIn(draft)
    await board.bring(draft)
    if (lost.length) told.push({ title, lost })
  }
  return told
}

// partIn is a component of the design system by the text of its page, as home.js says it; null where there is none.
function partIn(name, text) {
  const page = text === null ? null : Page.of(text)
  const node = page && rootOf(page)
  return node ? { name, file: SHARED + fileOf(name), page, node } : null
}
const bodyOf = ({ page, node }) => outer(page.text, node)

// renamed pairs the components that went with those that came in the same step and are the same: a Map(was -> now).
function renamed(parts) {
  const [went, came] = [parts.filter(({ was, now }) => was && !now), parts.filter(({ was, now }) => !was && now)]
  return new Map(
    went.flatMap(({ name, was }) => {
      const to = came.find(({ now }) => bodyOf(now) === bodyOf(was))
      return to ? [[name, to.name]] : []
    }),
  )
}

const waits = new WeakMap() // a project's files -> what is on its way: {from, changes, run}

// spread has the copies on the other boards follow what became of components: changes is a Map(name -> {was, now}), the texts of
// their pages, null for none. What comes while it is at it goes together after that. It answers what was lost there (onOthers).
export function spread(bridge, from, changes) {
  const { files } = bridge
  if (!waits.has(files)) waits.set(files, { from: new Map(), run: Promise.resolve() })
  const its = waits.get(files)
  if (!its.from.has(from)) its.from.set(from, new Map())
  const mine = its.from.get(from)
  for (const [name, { was, now }] of changes) mine.set(name, { was: mine.has(name) ? mine.get(name).was : was, now })
  its.run = its.run.catch(() => {}).then(() => {
    const all = its.from.get(from)
    its.from.delete(from)
    return all?.size ? bringAll(bridge, from, all) : []
  })
  return its.run
}

async function bringAll(bridge, from, changes) {
  const parts = [...changes].filter(([, { was, now }]) => was !== now).map(([name, { was, now }]) => ({ name, was: partIn(name, was), now: partIn(name, now) }))
  const names = renamed(parts)
  const matters = parts.filter(({ was, now }) => was && (!now || markupOf(was) !== markupOf(now)))
  if (!matters.length) return []
  return onOthers(bridge, from, (draft) => {
    for (const { name, was, now } of matters) {
      // The copies on a board that has one of that name itself are of that one.
      const copies = draft.text(fileOf(name)) === null ? copiesOn(draft, name, (file) => !isShared(file)) : []
      if (now) catchUp(draft, copies, () => now, () => was)
      else for (const copy of copies) call(draft, copy, names.get(name))
    }
  })
}
// call has a copy be one of a component with another name, or of none.
function call(draft, { file, key }, name) {
  if (!name) return release(draft, file, key)
  const page = draft.page(file)
  return draft.edit(file, setAttr(page.text, page.node(key), 'data-component', name))
}
