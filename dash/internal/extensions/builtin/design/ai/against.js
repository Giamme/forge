// against.js: one drawn page beside another, in words: which of its boxes stand elsewhere or have another size, and which look
// another way. measured keeps what there is to tell of a view, so that the next can be drawn in its place.
import { nameOf, refOf } from '../doc/edit.js'
import { flat } from '../doc/says.js'
import { isText, texts, walk } from '../doc/markup.js'
import { twinsOf } from '../doc/twins.js'

const LOOKS = ['color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'border-radius', 'border-top-width', 'border-bottom-width', 'border-top-color', 'box-shadow', 'opacity', 'padding', 'gap', 'display', 'flex-direction']
const HANDED = /^(color|font|line-height|letter-spacing|text-align)/

// measured reads a drawn page: {page, frame, at: Map(key -> {node, box, looks, words})}.
export function measured(view) {
  const { page } = view
  const at = new Map()
  for (const node of walk(page.body)) {
    if (node.type !== 'element' || (node.svg && node.tag !== 'svg')) continue
    const [box, style] = [view.box(node.key), view.style(node.key)]
    if (!style) continue
    at.set(node.key, { node, box, looks: Object.fromEntries(LOOKS.map((name) => [name, style.getPropertyValue(name)])), words: isText(page.text, node) ? flat(texts(page.text, node)) : null })
  }
  return { page, at }
}

const round = (box) => box && { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }

// against tells what one of them, now, has otherwise than another, was: lines, the ones that are the cause of others alone.
export function against(was, now, { most = 24 } = {}) {
  // Two versions of one page know their elements by their keys; two pages pair by what they have in common.
  const isOne = now.at.size > 0 && [...now.at.keys()].filter((key) => was.at.has(key)).length > now.at.size / 3
  const pairs = isOne ? [...now.at.keys()].filter((key) => was.at.has(key)).map((key) => [key, key]) : [...twinsOf({ page: now.page, root: now.page.body }, { page: was.page, root: was.page.body })].map(([mine, its]) => [mine.key, its.key])
  const twin = new Map(pairs)
  const paired = new Set(twin.values())
  const [lines, moved] = [[], new Map()]
  const name = ({ page }, { node }) => refOf(page, node)
  const what = ({ page }, { node, words }) => (words ? ` "${words.slice(0, 40)}"` : ` (${nameOf(page, node)})`)
  for (const [key, one] of now.at) {
    const parent = one.node.parent?.key
    if (!twin.has(key)) {
      if (twin.has(parent) || one.node === now.page.body) lines.push(`${name(now, one)}${what(now, one)}: only here now`)
      continue
    }
    const before = was.at.get(twin.get(key))
    if (!before) continue
    const says = []
    const [a, b] = [round(before.box), round(one.box)]
    if (!a !== !b) says.push(b ? 'shows now' : 'does not show any more')
    if (a && b) {
      const by = { x: b.x - a.x, y: b.y - a.y }
      const up = moved.get(parent) ?? { x: 0, y: 0 }
      moved.set(key, by)
      // What only went along with the box it stands in is no news.
      if (Math.abs(by.x - up.x) > 1 || Math.abs(by.y - up.y) > 1) says.push(`from ${a.x},${a.y} to ${b.x},${b.y}`)
      if (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1) says.push(`${a.width}×${a.height} → ${b.width}×${b.height}`)
    }
    if (before.words !== one.words && (before.words ?? one.words) !== null) says.push(`"${(before.words ?? '').slice(0, 60)}" → "${(one.words ?? '').slice(0, 60)}"`)
    const above = now.at.get(parent)
    const aboveWas = twin.has(parent) ? was.at.get(twin.get(parent)) : null
    for (const look of LOOKS) {
      const [from, to] = [before.looks[look], one.looks[look]]
      if (from === to || (HANDED.test(look) && above && aboveWas && above.looks[look] === to && aboveWas.looks[look] === from)) continue
      says.push(`${look} ${from.slice(0, 60)} → ${to.slice(0, 60)}`)
    }
    if (says.length) lines.push(`${name(now, one)}${what(now, one)}: ${says.join('; ')}`)
  }
  for (const [key, one] of was.at) if (!paired.has(key) && paired.has(one.node.parent?.key)) lines.push(`${name(was, one)}${what(was, one)}: not here any more`)
  return lines.length > most ? [...lines.slice(0, most), `… and ${lines.length - most} more`] : lines
}

// whereOf calls the elements of a drawn page that some boxes of it are about: the innermost that holds each.
export function whereOf(view, boxes) {
  const names = new Map()
  for (const box of boxes) {
    let found = null
    for (const node of walk(view.page.body)) {
      if (node.type !== 'element' || (node.svg && node.tag !== 'svg')) continue
      const at = view.box(node.key)
      if (at && at.x <= box.x + 9 && at.y <= box.y + 9 && at.x + at.width >= box.x + box.width - 9 && at.y + at.height >= box.y + box.height - 9) found = node
    }
    const ref = found ? refOf(view.page, found) : 'the page'
    if (!names.has(ref)) names.set(ref, box)
  }
  return [...names].map(([ref, { x, y, width, height }]) => `${ref} at ${Math.round(x)},${Math.round(y)}, ${Math.round(width)}×${Math.round(height)}`)
}
