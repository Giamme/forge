// boxes.js: what a person picks goes into a new box, out of one, or out of the flow of its page, and stands where
// it stood on the canvas.
import { union } from '../~kit/snap.js'
import { corner, drop, isFree, lift, settle } from '../doc/box.js'
import { beside, group, moveTo, ungroup } from '../doc/edit.js'
import { elements } from '../doc/markup.js'
import { setStyle } from '../doc/style.js'
import { around, handed, isPart, px, rowOf, strung } from '../doc/wrap.js'
import { keepSizes, stand, stay } from './stand.js'
import { tops } from './studio.js'

const named = (studio, items) => (items.length === 1 ? studio.called(items[0]) : `${items.length} things`)
const picks = (frame, keys) => keys.map((key) => ({ frame: frame.id, key }))
const PART = 'Rows and cells stand in a table only: pick the table'

// shown are those of some elements that have a place on the canvas: what is hidden has none.
export function shown(studio, items) {
  const there = items.filter(({ view, key }) => view.box(key))
  if (!there.length) throw new Error(items.length === 1 ? `Show ${studio.called(items[0])} first: what is hidden has no place` : 'Show them first: what is hidden has no place')
  return there
}

// boxed puts what is picked into a new box; row has the box lay it out in a line, as it stands now.
export function boxed(studio, { row = false } = {}) {
  const items = tops(studio.items)
  const [{ frame, file, view, page }] = items
  if (items.some(({ node }) => isPart(node))) throw new Error(PART)
  shown(studio, items)
  const held = items.map((item) => ({ ...studio.hold(item), corner: corner(view, item.key) }))
  const seen = held.filter((one) => one.box)
  const flowing = seen.filter((one) => !one.free)
  const keys = held.map(({ key }) => key)
  const all = union(seen.map(({ box }) => box))
  const line = strung(seen.map(({ box }) => box))
  const { tag, style, kids } = flowing.length
    ? around(view, flowing.map(({ key }) => key), { row, apart: !beside(page, keys) })
    : { tag: 'div', kids: new Map(), style: { position: 'absolute', left: '0', top: '0', ...(row ? rowOf(line) : { width: px(Math.ceil(all.width)), height: px(Math.ceil(all.height)) }) } }
  const loose = row && !flowing.length ? [] : held.filter((one) => one.free)
  if (flowing.length && loose.length) style.position = 'relative'

  const draft = studio.board.draft()
  const says = Object.entries(style).map((entry) => entry.join(': ')).join('; ')
  const made = group(draft, file, keys, says ? `<${tag} style="${says.replace(/"/g, '&quot;')}">` : `<${tag}>`, `</${tag}>`)
  for (const one of held) if (kids.has(one.key)) setStyle(draft, view, one.key, kids.get(one.key), null, one.rules)
  if (!flowing.length) {
    if (row) {
      seen.toSorted((a, b) => a.box[line.axis] - b.box[line.axis]).forEach(({ key }, i) => moveTo(draft, file, [key], made, i))
      for (const one of seen) {
        drop(draft, one)
        if (['Left', 'Right', 'Top', 'Bottom'].some((side) => parseFloat(one.style[`margin${side}`]))) setStyle(draft, view, one.key, { margin: '0' }, null, one.rules)
      }
    }
    studio.show(draft)
    settle(draft, studio.canvas.viewOf(frame.id), made, all)
  }
  stay(studio, draft, frame, loose)
  keepSizes(studio, draft, frame, seen)
  return studio.commit(draft, `${row ? 'Lay out' : 'Group'} ${named(studio, items)}`, { picks: picks(frame, [made]) })
}

// unboxed takes the boxes away that are picked, and leaves what was in them where it stands.
export function unboxed(studio) {
  const items = tops(studio.items)
  const [{ frame, file, view }] = items
  const draft = studio.board.draft()
  const loose = []
  for (const item of items) {
    const kids = elements(item.node)
    const free = isFree(view, item.key)
    for (const { key } of kids) {
      const one = { ...studio.hold({ view, key }), corner: corner(view, key) }
      // What a free box laid out has nothing to lay it out any more.
      if (free && !one.free && one.box) lift(draft, one)
      if (one.free || (free && one.box)) loose.push(one)
      else if (kids.length === 1) setStyle(draft, view, key, handed(studio.hold(item).rules, one.rules), 'element')
    }
  }
  const made = items.flatMap((item) => ungroup(draft, file, item.key))
  stay(studio, draft, frame, loose)
  keepSizes(studio, draft, frame, loose.filter((one) => one.box))
  return studio.commit(draft, `Ungroup ${named(studio, items)}`, { picks: picks(frame, made) })
}

// free takes what is picked out of the flow where it stands, or puts it back in.
export function free(studio) {
  const items = tops(studio.items)
  const [{ frame, view }] = items
  if (items.every((item) => isFree(view, item.key))) return studio.act(`Put ${named(studio, items)} back in the flow`, (draft) => items.forEach((item) => drop(draft, studio.hold(item))))
  if (items.some(({ node }) => isPart(node))) throw new Error(PART)
  const held = shown(studio, items).map(studio.hold)
  const draft = studio.board.draft()
  for (const one of held) lift(draft, one)
  return stand(studio, draft, frame, held.map(({ key }) => key), held.map(({ box }) => box), `Lift ${named(studio, items)} out of the flow`, held)
}
