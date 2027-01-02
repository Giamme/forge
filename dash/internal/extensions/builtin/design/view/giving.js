// giving.js: what has too little room on a page gives way there, for the width of its frame alone. Things that are alike do so
// alike, in one rule for all of them; and what stands in a copy does so in its component, which says how all its copies look:
// then every page that has one fits at that width.
import { alike } from '../doc/alike.js'
import { refreshAll } from '../doc/components.js'
import { isNumber } from '../doc/fitting.js'
import { copyIn, fileOf, isSpot, rootOf } from '../doc/home.js'
import { isAround, through } from '../doc/linking.js'
import { elements, inside, texts, value } from '../doc/markup.js'
import { makeRoom } from '../doc/room.js'
import { setStyle } from '../doc/style.js'
import { ofAll } from '../doc/within.js'
import { spareView } from './spare.js'

// pathTo is where an element stands in one that holds it, null outside of it, and atPath what stands there in another one that is
// built alike. A link that was put around a thing counts for nothing.
const holder = ({ parent }) => (isAround(parent) ? parent.parent : parent)
const steps = (outer, node) => (node === outer ? [] : [...steps(outer, holder(node)), elements(holder(node)).map(through).indexOf(node)])
const pathTo = (outer, node) => (node === outer || inside(node, outer) ? steps(outer, node) : null)
const atPath = (outer, path) => path.reduce((node, i) => (node && elements(node).map(through)[i]) ?? null, outer)
const nameOf = (copy) => copy && value(copy, 'data-component')

// strongest is the way in which each of several alike things has room.
const STRENGTH = ['closer', 'wrap', 'scroll', 'hug', 'columns', 'stack', 'edges']
const strongest = (ways) =>
  ways.reduce((a, b) => {
    const more = STRENGTH.indexOf(b.how) - STRENGTH.indexOf(a.how)
    return more > 0 || (more === 0 && b.n < a.n) ? b : a
  })

// partsIn draws the pages of components as the window of a page shows them: of(name) is one, null where it is not there.
const spares = []
function partsIn(board, { width, height, scheme, modes, reach }) {
  const drawn = new Map()
  const of = (name) => {
    if (drawn.has(name)) return drawn.get(name)
    const page = board.page(fileOf(name, board))
    const part = page && rootOf(page) ? (spares[drawn.size] ??= spareView()) : null
    part?.draw(board, fileOf(name, board), { width, height, scheme, modes, port: { width, height } })
    drawn.set(name, part && Object.create(part, { reach: { value: reach } }))
    return drawn.get(name)
  }
  return { of, end: () => spares.slice(0, drawn.size).forEach((one) => one?.stop()) }
}

const told = new WeakMap() // draft -> what its components were told: where that was not enough, the page says it itself

// give has some things of a page give way in a draft, {key, how, n} each, as roomFor and narrowed say (doc/fitting.js), but for
// those that keeps(node) says stay. wide is the page as a wider frame shows it. It answers all that did: {node, how, n, name},
// name the component that says so now. What holds at every size, each says by itself where it stands.
export function give(draft, board, view, list, wide = null, keeps = () => false) {
  const ways = list.map((one) => ({ ...one, node: view.page.node(one.key) }))
  if (!view.reach || view.reach.wide) {
    for (const one of ways) makeRoom(draft, view, one, wide)
    return ways
  }
  const groups = [] // things that are alike, and the ways in which some of them have room
  for (const way of ways) {
    const { node } = way
    const same = groups.find(({ nodes }) => nodes.includes(node))
    const sizeOf = ({ key }) => view.style(key).fontSize
    // Two texts side by side may be built alike and be of two sizes, as a price and what is said beside it.
    const isSame = (one) => (/^(type|larger)$/.test(way.how) ? sizeOf(one) === sizeOf(node) : way.how !== 'whole' || isNumber(texts(view.page.text, one)))
    const isLike = (one) => view.box(one.key) && nameOf(copyIn(one)) === nameOf(copyIn(node)) && !keeps(one) && isSame(one)
    if (same) same.ways.push(way)
    else groups.push({ ways: [way], nodes: [node, ...alike(view.page, node).filter(isLike)] })
  }
  const parts = partsIn(board, view)
  if (!told.has(draft)) told.set(draft, new Set())
  // homeOf is the element of a component that one in a copy of it is, {view, node}, null for one that stands otherwise there.
  const homeOf = (copy, node) => {
    const part = copy && parts.of(nameOf(copy))
    const path = part && pathTo(copy, node)
    const there = path && atPath(rootOf(part.page), path)
    return there && (node === copy || there.tag === node.tag) ? { view: part, node: there } : null
  }
  const says = new Map() // a view -> what its elements say, by their keys, and the groups that have them say it
  const note = (at, { key }, entries, group) => {
    if (!entries.length) return
    if (!says.has(at)) says.set(at, new Map())
    const { values, by = [] } = says.get(at).get(key) ?? {}
    says.get(at).set(key, { values: { ...values, ...Object.fromEntries(entries) }, by: [...new Set([...by, group])] })
  }
  const done = []
  for (const [i, { ways: found, nodes }] of groups.entries()) {
    const { node: lead, how, n } = strongest(found)
    const home = homeOf(copyIn(lead), lead)
    if (home && keeps(home.node)) continue
    const line = home && `${nameOf(copyIn(lead))} ${home.node.key} ${how}`
    const isHere = !home || told.get(draft).has(line)
    if (!isHere) told.get(draft).add(line)
    const list = []
    makeRoom(draft, Object.create(view, { says: { value: (key, values) => list.push([view.page.node(key), Object.entries(values)]) } }), { key: lead.key, how, n }, wide)
    for (const [one, entries] of list) {
      const path = pathTo(lead, one)
      for (const node of path ? nodes : [lead]) {
        const it = path ? atPath(node, path) : one
        const copy = isHere ? null : copyIn(node)
        const there = it && homeOf(copy, it)
        // Where a copy itself stands is a matter of its page.
        const isNear = ([name, to]) => !there || (it === copy && isSpot(name, to))
        if (it) note(view, it, entries.filter(isNear), i)
        if (there) note(there.view, there.node, entries.filter((entry) => !isNear(entry)), i)
      }
    }
    done.push(...(isHere ? nodes : [lead]).map((node) => ({ node, how, n, name: isHere ? null : nameOf(copyIn(node)) })))
  }
  for (const [at, all] of says) {
    for (const same of Map.groupBy(all, ([, said]) => JSON.stringify(said)).values()) {
      const one = same.length > 1 ? Object.create(at, { reach: { value: { ...at.reach, all: ofAll(at, same.map(([key]) => key)) } } }) : at
      for (const [key, { values }] of same) setStyle(draft, one, key, values)
    }
  }
  if (says.size > (says.has(view) ? 1 : 0)) refreshAll(draft)
  parts.end()
  return done
}
