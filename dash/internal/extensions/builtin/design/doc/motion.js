// motion.js: how a link goes to the frame it leads to. The link says it in attributes of its own, which Play reads (view/play.js)
// and so does whoever builds the product:
//
//   data-motion="fade"          how the next screen comes: fade, slide-left, slide-right, slide-up, or alike, where what stands
//                               on both screens moves from one place to the other. Two things are alike that have one data-name,
//                               or are copies of one component with the same words
//   data-motion-time="250ms"    how long it takes, a time or a token's var()
//   data-motion-ease="ease-out" its easing, likewise
//   data-motion-opens="sheet"   the frame opens over this one, as a dialog, a sheet or a menu, and Escape or a press beside it
//                               closes it
//   data-motion-back            it leads back to where one came from: it closes what lies over, or shows the screen before
//   data-motion-scroll="keep"   the next screen is scrolled as far as this one
import { linkOf, linksOf } from './edit.js'
import { find, setAttr, value } from './markup.js'

export const WAYS = [
  { value: 'fade', title: 'It fades in' },
  { value: 'slide-left', title: 'It slides in from the right' },
  { value: 'slide-right', title: 'It slides in from the left' },
  { value: 'slide-up', title: 'It slides up from below' },
  { value: 'alike', title: 'What is alike moves' },
]
export const OPENS = [
  { value: 'dialog', title: 'A dialog over this one' },
  { value: 'sheet', title: 'A sheet at the side' },
  { value: 'menu', title: 'A menu by what is pressed' },
]
export const USUAL = { time: 250, ease: 'ease' } // where a link says none
const LONGEST = 5000 // ms

const PARTS = { way: 'data-motion', time: 'data-motion-time', ease: 'data-motion-ease', opens: 'data-motion-opens', back: 'data-motion-back', scroll: 'data-motion-scroll' }
const has = (list, said) => (list.some(({ value: is }) => is === said) ? said : '')

// senderOf is what leads somewhere: the link around an element, the button that sends a form, or the form.
export function senderOf(page, node) {
  const link = linkOf(node)
  if (link) return link
  const sends = linksOf(page).map(({ key }) => key)
  for (let at = node; at; at = at.parent) if (at.type === 'element' && sends.includes(at.key)) return value(at, 'formaction') === null ? formOf(at) : at
  return null
}
const formOf = (node) => {
  for (let at = node; at; at = at.parent) if (at.tag === 'form') return at
  return node
}

// motionOf is what a link says of how it goes: {way, time, ease, opens, back, scroll}, '' for what it does not say.
export function motionOf(node) {
  const said = Object.fromEntries(Object.entries(PARTS).map(([part, name]) => [part, value(node, name)]))
  return { way: has(WAYS, said.way), time: said.time ?? '', ease: said.ease ?? '', opens: has(OPENS, said.opens), back: said.back !== null, scroll: said.scroll === 'keep' ? 'keep' : '' }
}

// setMotion has a link say some of it, by the same names; '' or false takes one away.
export function setMotion(draft, file, key, wanted) {
  for (const [part, to] of Object.entries(wanted)) {
    const { text } = draft.page(file)
    draft.edit(file, setAttr(text, draft.page(file).node(key), PARTS[part], to === true ? '' : to || null))
  }
}

// goingOf is how a page in Play says that a link goes, with nothing taken for granted: what it says is as little to be trusted
// as the page.
export function goingOf({ path, way, time, ease, opens, back, scroll, box, boxes } = {}) {
  const number = (n, most = 1e5) => (Number.isFinite(n) ? Math.min(most, Math.max(-most, n)) : 0)
  const boxIn = (one) => ({ x: number(one?.x), y: number(one?.y), width: number(one?.width), height: number(one?.height) })
  return {
    path: String(path ?? ''),
    way: has(WAYS, way),
    time: Number.isFinite(time) ? Math.min(LONGEST, Math.max(0, time)) : USUAL.time,
    ease: typeof ease === 'string' && /^(ease|linear|ease-in|ease-out|ease-in-out|(cubic-bezier|steps|linear)\([-\d., a-z%]{1,400}\))$/.test(ease) ? ease : USUAL.ease,
    opens: has(OPENS, opens),
    back: back === true,
    scroll: scroll ? { x: number(scroll.x), y: number(scroll.y) } : null,
    box: boxIn(box),
    boxes: (Array.isArray(boxes) ? boxes : []).slice(0, 200).map((one) => ({ name: String(one?.name ?? '').slice(0, 200), ...boxIn(one) })),
  }
}

// placed is where a frame lies over another one, in a window of some size: a dialog in the middle, a sheet at the side it comes
// from, a menu under what was pressed, or over it where there is no room.
export function placed({ opens, way, width, height, box }, port) {
  const [wide, high] = [Math.min(width, port.width), Math.min(height, port.height)]
  if (opens === 'sheet') {
    if (way === 'slide-up') return { x: (port.width - wide) / 2, y: port.height - high, width: wide, height: high }
    return { x: way === 'slide-right' ? 0 : port.width - wide, y: 0, width: wide, height: port.height }
  }
  if (opens === 'dialog') return { x: (port.width - wide) / 2, y: (port.height - high) / 2, width: wide, height: high }
  const [under, above] = [box.y + box.height + 4, box.y - high - 4]
  const y = under + high <= port.height || above < 0 ? under : above
  const inside = (at, most) => Math.min(Math.max(0, at), Math.max(0, most))
  return { x: inside(box.x, port.width - wide), y: inside(y, port.height - high), width: wide, height: high }
}

// saysMotion is all of it in words, for who reads the board; '' for a link that says nothing.
export function saysMotion(node) {
  const { way, time, opens, back, scroll } = motionOf(node)
  const how = { fade: 'fades in', 'slide-left': 'from the right', 'slide-right': 'from the left', 'slide-up': 'from below', alike: 'what is alike moves' }[way]
  return [back && 'back to where one came from', opens && `opens over it as a ${opens}`, how, how && time, scroll && 'scrolled as far'].filter(Boolean).join(', ')
}

// moves says whether a page has a link that goes by what is alike.
export const movesAlike = (page) => !!find(page.root, (node) => value(node, PARTS.way) === 'alike')
