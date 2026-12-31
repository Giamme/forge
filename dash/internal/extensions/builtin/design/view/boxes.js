// boxes.js: what a person picks goes into a new box, out of one, or out of the flow of its page, and stands where
// it stood on the canvas.
import { touch, union } from '../~kit/snap.js'
import { drop, hold, isFree, lift, roomOf, settle } from '../doc/box.js'
import { beside, group, moveTo, ungroup } from '../doc/edit.js'
import { isHome } from '../doc/framing.js'
import { isInCopy } from '../doc/home.js'
import { bulk, isBare, laying, lined, looseIn, lying, partsOf, wayOf } from '../doc/laying.js'
import { bare, keepLook, lookOf, moveIn, takenAlong } from '../doc/looks.js'
import { elements, inside, isText, walk } from '../doc/markup.js'
import { shownIn } from '../doc/modes.js'
import { fitIn } from '../doc/room.js'
import { setStyle } from '../doc/style.js'
import { stepsOf } from '../doc/tokens.js'
import { around, handed, heldIn, px, strung, tagIn } from '../doc/wrap.js'
import { spareView } from './spare.js'
import { keepSizes, stand, stay } from './stand.js'
import { tops } from './studio.js'

const named = (studio, items) => (items.length === 1 ? studio.called(items[0]) : `${items.length} things`)
const picks = (frame, keys) => keys.map((key) => ({ frame: frame.id, key }))

// shown are those of some elements that have a place on the canvas: what is hidden has none.
export function shown(studio, items) {
  const there = items.filter(({ view, key }) => view.box(key))
  if (!there.length) throw new Error(items.length === 1 ? `Show ${studio.called(items[0])} first: what is hidden has no place` : 'Show them first: what is hidden has no place')
  return there
}

// refuse stops a change that would take a part out of what it stands in.
function refuse(items) {
  const why = items.map(({ node }) => heldIn(node)).find(Boolean)
  if (why) throw new Error(why)
}

// boxed puts what is picked into a new box, at every size of its page; row has the box lay it out in a line, as it stands now.
export const boxed = (studio, how) => studio.throughout(() => box(studio, how))
function box(studio, { row = false } = {}) {
  const items = tops(studio.items)
  const [{ frame, file, view, page }] = items
  refuse(items)
  shown(studio, items)
  const held = items.map((item) => ({ ...studio.hold(item), corner: roomOf(view, item.key) }))
  const seen = held.filter((one) => one.box)
  const flowing = seen.filter((one) => !one.free)
  const keys = held.map(({ key }) => key)
  const draft = studio.board.draft()
  const done = (made) => {
    keepSizes(studio, draft, frame, seen)
    return studio.commit(draft, `${row ? 'Lay out' : 'Group'} ${named(studio, items)}`, { picks: picks(frame, [made]) })
  }
  const spaces = stepsOf(studio, 'space')
  if (!flowing.length) {
    // A box that all the others lie on holds them from now on, and needs none around it.
    const { parent } = page.node(keys[0])
    const on = row && keys.every((key) => page.node(key).parent === parent) ? lying(view, parent.key, frame, keys) : []
    const [ground, ...rest] = keys.filter((key) => !on.some(([, kids]) => kids.includes(key)))
    if (on.length && !rest.length) {
      tidied(studio, draft, itemOf(studio, items[0], parent.key), { spaces, among: keys })
      return done(ground)
    }
    const { made, all } = enclose(studio, draft, items[0], held)
    const item = row ? tidied(studio, draft, itemOf(studio, items[0], made), { spaces }) : itemOf(studio, items[0], made)
    const way = row && wayOf(looseIn(item.view, made, frame, all))
    // Things that lie over each other all the way are no line: they stay as they stand.
    if (way) arrange(studio, draft, item, way, { spaces, all })
    return done(made)
  }
  const line = strung(seen.map(({ box }) => box))
  const [home, ...others] = new Set(flowing.map(({ key }) => page.node(key).parent))
  const { tag, style, kids } = others.length
    ? { tag: tagIn(home), ...lined(view, flowing.map(({ key }) => key), line.axis, { spaces, all: union(flowing.map(({ box }) => box)) }) }
    : around(view, flowing.map(({ key }) => key), { row, apart: !beside(page, keys) })
  const loose = held.filter((one) => one.free)
  if (loose.length) style.position = 'relative'
  const says = Object.entries(style).map((entry) => entry.join(': ')).join('; ')
  const made = wrapped(draft, view, keys, says ? `<${tag} style="${says.replace(/"/g, '&quot;')}">` : `<${tag}>`, `</${tag}>`, { flow: flowing.length > 1 })
  if (kids.size) {
    studio.show(draft)
    const now = studio.canvas.viewOf(frame.id)
    if (others.length) lay(draft, { view: now, file, node: now.page.node(made) }, kids)
    else for (const [key, values] of kids) setStyle(draft, now, key, values)
  }
  stay(studio, draft, frame, loose)
  return done(made)
}

// wrapped puts elements into a new box, which looks like nothing unless it is said how it does (looks), and has them look as they
// did in it (keepLook). It answers the box's key.
function wrapped(draft, view, keys, open, close, { looks = false, ...how } = {}) {
  const { file } = view
  const look = lookOf(view, keys)
  const made = group(draft, file, keys, open, close)
  keepLook(draft, file, look, { ...how, box: made, hands: takenAlong(view, keys, draft.page(file).node(made).parent.key) })
  if (!looks) bare(draft, file, made)
  return made
}

// itemOf is an element of the page of item as a draft has it now.
function itemOf(studio, { frame, file }, key) {
  const view = studio.canvas.viewOf(frame.id)
  return { frame, file, view, page: view.page, node: view.page.node(key), key, held: hold(view, key) }
}

// enclose puts free things into a new box as large as they are together, all, where they stand free as they did: made is its key.
// It goes around what is seen of one that is turned. looks is what the box says besides.
function enclose(studio, draft, { frame }, held, { all = union(held.map(({ view, key }) => view.box(key))), looks = null } = {}) {
  const style = Object.entries({ position: 'absolute', left: '0', top: '0', width: px(Math.ceil(all.width)), height: px(Math.ceil(all.height)), ...looks }).map((entry) => entry.join(': ')).join('; ')
  const made = wrapped(draft, held[0].view, held.map(({ key }) => key), `<div style="${style}">`, '</div>', { looks: !!looks })
  studio.show(draft)
  settle(draft, studio.canvas.viewOf(frame.id), made, all)
  stay(studio, draft, frame, held)
  studio.show(draft)
  return { made, all }
}

// drawnAround is a new box that was pulled around free things of a page: it holds them from then on, as a frame of Figma does.
export function drawnAround(studio, { frame, view }, keys, all, looks, title) {
  const draft = studio.board.draft()
  const { made } = enclose(studio, draft, { frame }, keys.map((key) => ({ ...studio.hold({ view, key }), corner: roomOf(view, key) })), { all, looks })
  return studio.commit(draft, title, { picks: picks(frame, [made]) })
}

// tidied has the boxes in a box, or on a page, lay out what stands free in them before that does so itself, the innermost first.
// What only lies on one, as words do on a card that was drawn under them, goes into it. Copies of a component stay as they are.
// It answers the item as it is then. among has it do so with those things alone.
function tidied(studio, draft, item, { spaces, among }) {
  const { frame, key } = item
  let now = item
  const again = () => {
    studio.show(draft)
    now = itemOf(studio, item, key)
  }
  for (const [home, keys] of lying(item.view, key, frame, among)) {
    const { view } = now
    const held = keys.map((kid) => ({ ...hold(view, kid), corner: roomOf(view, kid) }))
    moveIn(draft, now, keys, home, Infinity, { hands: takenAlong(view, keys, home) })
    stay(studio, draft, frame, held)
    again()
  }
  for (const { key: kid } of elements(now.node).filter((node) => isBare(now.view, node) && !isInCopy(node) && (!among || among.includes(node.key)))) {
    if (!looseIn(now.view, kid, frame).length) continue
    const box = tidied(studio, draft, itemOf(studio, item, kid), { spaces })
    const way = wayOf(looseIn(box.view, kid, frame))
    if (way) arrange(studio, draft, box, way, { spaces, wide: true })
    again()
  }
  return now
}

// arrange has a box, or a page, lay out one way what stands free in it. What stands side by side on its way down, or over each
// other on its way across, does so in a box of its own first, and what is in there likewise. all is the box around the things
// where the one that holds them is made for them, and wide has it stay as wide as it is; values are what a box says that has
// nothing free in it.
function arrange(studio, draft, item, way, { spaces, values = {}, all, wide = false }) {
  const { frame, key } = item
  let now = item
  for (const things of studio.state ? [] : partsOf(item.view, key, way, { window: frame, all })) {
    const inner = enclose(studio, draft, item, things.map((thing) => ({ ...hold(now.view, thing.key), corner: roomOf(now.view, thing.key) })))
    const how = wayOf(things)
    if (how) arrange(studio, draft, itemOf(studio, item, inner.made), how, { spaces, all: inner.all, wide: true })
    studio.show(draft)
    now = itemOf(studio, item, key)
  }
  const { view, page } = now
  const { style = values, kids = new Map(), fills } = (studio.state || way === 'block' ? null : laying(view, key, way, { window: frame, spaces, all, wide })) ?? {}
  const held = [...kids.keys()].filter((kid) => !isText(page.text, page.node(kid)) && !kids.get(kid)['align-self']).map((kid) => ({ ...studio.hold({ view, key: kid }), fills: fills.has(kid) && (way === 'row' ? 'y' : 'x') }))
  if (all) setStyle(draft, view, key, style)
  else studio.dress(draft, style, [now])
  lay(draft, now, kids)
  if (held.length) keepSizes(studio, draft, frame, held)
  // What stood side by side may be wider than there is room for it now.
  if (way === 'column' && !kids.size && !studio.state) fitIn(draft, view, key)
}

// lay has things in a box say what they do once it lays them out, and stand in the order of kids, key -> style.
function lay(draft, { view, file, node }, kids) {
  const at = elements(node).findIndex((kid) => kids.has(kid.key))
  for (const [n, [kid, says]] of [...kids].entries()) {
    setStyle(draft, view, kid, says)
    moveTo(draft, file, [kid], node.key, at + n)
  }
}

// laidOut has the boxes that are picked, or the page of a frame, lay out what they hold: way is 'row', 'column' or
// 'grid', and values are what a box says for it. What stands free in one comes into its layout, from where it stands.
export function laidOut(studio, way, title, values) {
  const spaces = stepsOf(studio, 'space')
  const draft = studio.board.draft()
  for (const item of studio.ready) {
    const whole = !studio.state && !studio.reachOf(item.frame.id) && way !== 'block' && looseIn(item.view, item.key, item.frame).length > 0
    layOut(studio, draft, whole ? tidied(studio, draft, item, { spaces }) : item, way, { spaces, values })
  }
  return studio.commit(draft, title)
}
const layOut = (studio, draft, item, way, { spaces, values }) => arrange(studio, draft, studio.state || way !== 'column' ? item : gathered(studio, draft, item, spaces), way, { spaces, values })

// laidFor has a page lay out what was only placed on it, or in a box of it, before a frame of a narrower size shows it too, where
// that would go past the edge there, or over each other: what stands free makes no room. Nothing moves by that. It says whether
// there was any.
const spares = []
export function laidFor(studio, draft, frame, size) {
  if (isHome(frame) || size.width >= frame.width || studio.reachOf(frame.id)) return false
  const { board, canvas } = studio
  const view = canvas.viewOf(frame.id, null)
  const narrow = (spares[0] ??= spareView())
  narrow.draw(board, frame.file, { ...size, ...shownIn(frame, studio) })
  const isPast = (from, key) => from.box(key).x + from.box(key).width > from.width + 1
  const isOver = (from, [one, other]) => touch(from.box(one), from.box(other))
  const isLost = (node) => {
    if (!isBare(view, node) || isInCopy(node) || !view.box(node.key)) return false
    const keys = looseIn(view, node.key, frame).map(({ key }) => key).filter((key) => narrow.box(key))
    const pairs = keys.flatMap((one, i) => keys.slice(i + 1).map((other) => [one, other]))
    return keys.length > 1 && (keys.some((key) => isPast(narrow, key) && !isPast(view, key)) || pairs.some((two) => isOver(narrow, two) && !isOver(view, two)))
  }
  const boxes = [...walk(view.page.body)].filter((node) => node.type === 'element' && isLost(node))
  narrow.stop()
  let isDone = false
  for (const { key } of boxes.filter((one) => !boxes.some((other) => other !== one && inside(one, other)))) {
    const spaces = stepsOf(studio, 'space')
    const item = tidied(studio, draft, itemOf(studio, { frame, file: frame.file }, key), { spaces })
    const things = looseIn(item.view, key, frame)
    const way = wayOf(things)
    if (way) layOut(studio, draft, item, way, { spaces })
    studio.show(draft)
    isDone ||= !!way
  }
  return isDone
}

// gathered has what stands in the middle of a page all together do so in one box, and answers the page as it is then.
function gathered(studio, draft, item, spaces) {
  const { frame, view, key } = item
  const things = studio.reachOf(frame.id) ? [] : bulk(view, key, frame)
  if (!things.length) return item
  const { made, all } = enclose(studio, draft, item, things.map((thing) => ({ ...studio.hold({ view, key: thing.key }), corner: roomOf(view, thing.key) })))
  arrange(studio, draft, itemOf(studio, item, made), wayOf(things) ?? 'column', { spaces, all, wide: true })
  studio.show(draft)
  return itemOf(studio, item, key)
}

// looseOf are the things that stand free in the one box, or frame, that is picked: canLay says that it could lay them out.
const looseOf = ({ styled: [one, ...more], state }) => (one && !more.length && !state && one.view?.box(one.key) ? looseIn(one.view, one.key, one.frame) : [])
export const canLay = (studio) => looseOf(studio).length > 0

// laid lays out what is picked: a box, or a frame, whose things stand free in it does so itself, and anything else goes
// into a new box that does.
export function laid(studio) {
  const things = looseOf(studio)
  if (!things.length) return boxed(studio, { row: true })
  const [one] = studio.ready
  const name = studio.items.length ? studio.called(one) : one.frame.title || one.frame.id
  const way = wayOf(things)
  if (!way) throw new Error(`The things in ${name} lie over each other, so there is no line to lay them out in`)
  return laidOut(studio, way, `Lay out ${name}`)
}

// unboxed takes the boxes away that are picked, and leaves what was in them where it stands. canUnbox says that they are boxes: a
// drawing is none, and neither is what holds parts of its own, as a table does.
export const canUnbox = ({ items }) => items.length > 0 && items.every(({ node }) => isBox(node))
const isBox = (node) => node.tag !== 'svg' && elements(node).length > 0 && ![node, ...elements(node)].some(heldIn)
export const unboxed = (studio) => studio.throughout(() => unbox(studio))
function unbox(studio) {
  const items = tops(studio.items)
  const [{ frame, file, view }] = items
  const draft = studio.board.draft()
  const loose = []
  for (const item of items) {
    const kids = elements(item.node)
    const free = isFree(view, item.key)
    for (const { key } of kids) {
      const one = { ...studio.hold({ view, key }), corner: roomOf(view, key) }
      // What a free box laid out has nothing to lay it out any more.
      if (free && !one.free && one.box) lift(draft, one)
      if (one.free || (free && one.box)) loose.push(one)
      else if (kids.length === 1) setStyle(draft, view, key, handed(studio.hold(item).rules, one.rules), 'element')
    }
  }
  const made = items.flatMap((item) => {
    const kids = elements(item.node).map((kid) => kid.key)
    const [look, hands] = [lookOf(view, kids), takenAlong(view, kids, item.node.parent.key)]
    ungroup(draft, file, item.key)
    keepLook(draft, file, look, { hands })
    return kids
  })
  stay(studio, draft, frame, loose)
  keepSizes(studio, draft, frame, loose.filter((one) => one.box))
  return studio.commit(draft, `Ungroup ${named(studio, items)}`, { picks: picks(frame, made) })
}

// free takes what is picked out of the flow where it stands, or puts it back in.
export function free(studio) {
  const items = tops(studio.items)
  const [{ frame, view }] = items
  if (items.every((item) => isFree(view, item.key))) return studio.act(`Put ${named(studio, items)} back in the flow`, (draft) => items.forEach((item) => drop(draft, studio.hold(item))))
  refuse(items)
  const held = shown(studio, items).map(studio.hold)
  const draft = studio.board.draft()
  for (const one of held) lift(draft, one)
  return stand(studio, draft, frame, held.map(({ key }) => key), held.map(({ box }) => box), `Lift ${named(studio, items)} out of the flow`, held)
}
