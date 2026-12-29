// framing.js: the frame that shows a component's own page is as large as the component, and stays so as the component
// changes, until somebody gives that frame another size.
import { SIDE } from './board.js'
import { isRecolored } from './css.js'
import { nameIn, rootOf } from './home.js'
import { SCREENS, sheetOf } from './sizes.js'

const px = (length) => parseFloat(length) || 0
const near = (a, b) => Math.abs(a - b) <= 1
const whole = (n) => Math.min(SIDE.most, Math.max(SIDE.least, Math.ceil(n)))
// More room than a component asks for.
const ROOM = 8000

// wants is how large a component is, drawn in the frame of its own page: {wide, high, tall}. wide is how wide it is by
// itself, null when it takes the width of what it stands in, and high its height then; tall is its height in the frame as
// that is now. Null where it does not show.
function wants(view) {
  const { page } = view
  const root = page && rootOf(page)
  const body = root && view.el(page.body.key)
  const now = body && view.box(root.key)
  if (!now?.width || !now.height) return null
  const { x, y } = view.box(page.body.key)
  const { paddingLeft, paddingTop } = view.style(page.body.key)
  // What a page leaves around it, on all sides.
  const edge = { x: 2 * (x + px(paddingLeft)), y: 2 * (y + px(paddingTop)) }
  const was = body.getAttribute('style')
  const at = (width) => (body.style.setProperty('width', `${width}px`, 'important'), view.box(root.key))
  const [one, two] = [at(ROOM), at(2 * ROOM)]
  if (was === null) body.removeAttribute('style')
  else body.setAttribute('style', was)
  return { wide: near(one.width, two.width) ? whole(one.width + edge.x) : null, high: whole(one.height + edge.y), tall: whole(now.height + edge.y) }
}

// isHome says that a frame shows a component's own page.
export const isHome = (frame) => !!nameIn(frame.file)

// ownSize is how large the frame of a component is to be to show all of it, and nothing else: its width where the component
// takes any is the one it has.
export function ownSize(frame, view) {
  const it = wants(view)
  return it && { width: it.wide ?? frame.width, height: it.wide === null ? it.tall : it.high }
}

// aloneIn is how wide a component is drawn that has no copy on the board: a part of a page, such as its header, as wide as the
// board's pages, and anything else as a phone is. Where it has no room then (isFull), WIDER are the widths to try.
const BAND = /^(header|footer|nav|main|section)$/
export const aloneIn = ({ frames }, { tag }) => (BAND.test(tag) ? (frames.find((frame) => !isHome(frame) && !sheetOf(frame))?.width ?? 1280) : 390)
export const WIDER = [768, 1280]
export const isFull = (el) => !!el && el.scrollWidth > el.clientWidth

// sidesOf says how a component's frame holds it, along its {width, height}: 'as' where it is as long as the component, 'in'
// where there is room left, and null where the component goes past it.
export function sidesOf(frame, view) {
  const it = wants(view)
  if (!it) return { width: null, height: null }
  const how = (own, side) => (near(own, side) ? 'as' : own < side ? 'in' : null)
  // One that takes any width is as wide as its frame, whatever that is.
  const width = it.wide === null ? 'as' : how(it.wide, frame.width)
  return { width, height: how(it.wide !== null && width ? it.high : it.tall, frame.height) }
}

// fitted is the size of that frame for the component as it is drawn now, null where it has that size: a side that was as long
// as the component stays so, and one with room left is made longer once there is none.
export function fitted(frame, sides, view) {
  const it = wants(view)
  if (!it) return null
  const side = (how, now, own) => (how === 'as' ? own : how === 'in' ? Math.max(now, own) : now)
  const width = side(sides.width, frame.width, it.wide ?? frame.width)
  const height = side(sides.height, frame.height, it.wide !== null && it.wide <= width ? it.high : it.tall)
  return width === frame.width && height === frame.height ? null : { width, height }
}

// follows lists the frames of components that a draft may give another size: {frame, now, free}, a frame as the board has it
// and as the draft does, and its sides that the draft says nothing of. uses(frame) are the files that one was drawn from, null
// when it is not drawn yet.
export function follows(draft, frames, uses) {
  if (!frames.some(isHome)) return []
  const touched = touches(draft, uses)
  const next = new Map(draft.data.frames.map((frame) => [frame.id, frame]))
  return frames.flatMap((frame) => {
    const now = next.get(frame.id)
    if (!isHome(frame) || now?.file !== frame.file) return []
    const free = { width: now.width === frame.width, height: now.height === frame.height }
    // What takes any width gets higher or lower with its frame.
    return (free.width || free.height) && (!free.width || touched(frame)) ? [{ frame, now, free }] : []
  })
}

// touches tells the frames whose pages may take another size by a draft: it says something else in the page itself, or in a stylesheet
// that it is drawn with, but for a colour. One that is not drawn yet may be with any.
function touches(draft, uses) {
  const changed = [...draft.texts].filter(([path, text]) => text !== (draft.base.get(path) ?? null)).map(([path]) => path)
  const sheets = changed.filter((path) => path.endsWith('.css') && !isRecolored(draft.base.get(path), draft.texts.get(path)))
  return (frame) => changed.includes(frame.file) || (sheets.length > 0 && (uses(frame) ?? sheets).some((path) => sheets.includes(path)))
}

// grows lists the frames of pages that a draft may make longer: {frame, now}. A slide or a sheet of paper stays as high as it
// is, and so does a frame that the draft gives a height, or that goes away.
export function grows(draft, frames, uses) {
  const touched = touches(draft, uses)
  const next = new Map(draft.data.frames.map((frame) => [frame.id, frame]))
  return frames.flatMap((frame) => {
    const now = next.get(frame.id)
    if (isHome(frame) || sheetOf(frame) || now?.file !== frame.file || now.height !== frame.height) return []
    return now.width !== frame.width || touched(frame) ? [{ frame, now }] : []
  })
}

// freed are the sides that a frame's component still has a say in.
export const freed = (sides, free) => ({ width: free.width ? sides.width : null, height: free.height ? sides.height : null })

// longer is how high a frame is to be that showed all of its page, was so high, now that the page is another height; null for
// as it is. One that ended with its page goes on to, but is no shorter than a screen of its width.
export function longer(frame, was, now) {
  if (was > frame.height + 1) return null
  const screen = SCREENS.find(({ width }) => width === frame.width)?.height ?? 0
  const height = near(was, frame.height) ? Math.max(now, Math.min(screen, frame.height)) : Math.max(now, frame.height)
  return near(height, frame.height) ? null : whole(height)
}
