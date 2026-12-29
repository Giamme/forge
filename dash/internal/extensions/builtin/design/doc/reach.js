// reach.js: how far a change of a page's looks goes. Frames that show one page at several widths have one text between them:
// what it says holds at every size, unless it stands in a condition, @media (max-width: 768px). The first frame of a page is
// the one that its words for every size are made on; what is changed on another one holds up to its width, or from it on.
import { nameIn } from './home.js'
import { sheetsFor } from './links.js'

const STEPS = [480, 640, 768, 1024, 1280, 1536, 1920] // widths at which pages turn from one layout to the next
const LIMIT = /^(?:(?:only\s+)?(?:screen|all)\s+and\s+)?\(\s*(?:(min|max)-width\s*:|width\s*([<>]=?))\s*([\d.]+)(px|em|rem)\s*\)$/i

// limitOf is how far a condition goes that asks for a width and nothing else: {most} or {least} in pixels, null for any other.
export function limitOf(query) {
  const [, side, sign = '', n, unit] = LIMIT.exec(query.trim()) ?? []
  if (!n) return null
  const at = parseFloat(n) * (/^px$/i.test(unit) ? 1 : 16)
  if (side ? /^max$/i.test(side) : sign.startsWith('<')) return { most: sign === '<' ? at - 0.02 : at }
  return { least: sign === '>' ? at + 0.02 : at }
}

export const sameLimit = (a, b) => a.most === b.most && a.least === b.least
// isTighter says that a condition holds at fewer widths than another one of its kind: on a phone, and not on a tablet too.
export const isTighter = (a, b) => (b.most !== undefined ? a.most < b.most : a.least > b.least)

// limitsOf are the conditions of that kind that dress a page: [{query, most or least}].
const limitsOf = (from, file) =>
  sheetsFor(from, file).flatMap(({ items }) =>
    items.flatMap((item) => {
      const limit = item.kind === 'at' && item.name === 'media' && item.items ? limitOf(item.prelude) : null
      return limit ? [{ query: item.prelude, ...limit }] : []
    }),
  )

// reachOf is how far a change on a frame goes, of a board or a draft of one: {query, most or least, others}, others the widths
// of the page's other frames that it leaves alone. null where it holds at every size: on the first frame of a page, and for a
// component, whose frame is as large as it is and no window.
export function reachOf(from, frame) {
  const all = nameIn(frame.file) ? [] : (from.frames ?? from.data.frames).filter((one) => one.file === frame.file)
  if (!all.length || all[0].width === frame.width) return null
  const isLess = frame.width < all[0].width
  const others = [...new Set(all.map((one) => one.width).filter((width) => (isLess ? width > frame.width : width < frame.width)))]
  const next = isLess ? Math.min(...others) : Math.max(...others)
  const side = isLess ? 'most' : 'least'
  const fits = (at) => (isLess ? at >= frame.width && at < next : at <= frame.width && at > next)
  // The page's own come first, the tightest of them: what a wider one says, that one wins over.
  const said = limitsOf(from, frame.file).filter((one) => one[side] !== undefined && fits(one[side]))
  if (said.length) return { ...said.reduce((best, one) => (isTighter(one, best) ? one : best)), others }
  // Between the two, a little nearer to the wider one: what is made for less room has enough of it there, and not the other
  // way round.
  const [low, high] = [frame.width, next].sort((a, b) => a - b)
  const middle = low ** 0.45 * high ** 0.55
  const [at = frame.width] = STEPS.filter(fits).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  return { ...limited(side, at), others }
}

// windowOf is the window that a page is seen in, as conditions ask for it, {width, height}. The frame of a component is as
// large as that one is and no window: it shows what the component looks like for every size, as on the first page of the board.
export function windowOf(from, file, { width, height }) {
  if (!nameIn(file)) return { width, height }
  const page = (from.frames ?? from.data.frames).find((frame) => !nameIn(frame.file)) ?? { width: 1280, height: 800 }
  return { width: page.width, height: page.height }
}

// limited is a condition in the words that most pages use.
const limited = (side, at) => ({ query: `(${side === 'most' ? 'max' : 'min'}-width: ${at}px)`, [side]: at })

// reachTo is how far a change goes that somebody says a width for: up to it (most), or from it on (least).
export function reachTo(from, file, side, at) {
  const said = limitsOf(from, file).findLast((one) => one[side] === at)
  const widths = (from.frames ?? from.data.frames).filter((one) => one.file === file).map((one) => one.width)
  const others = widths.filter((width) => (side === 'most' ? width > at : width < at))
  return { ...(said ?? limited(side, at)), others: [...new Set([...others, side === 'most' ? at + 1 : at - 1])] }
}

// saysReach is that as a person reads it.
export const saysReach = ({ most, least }) => (most !== undefined ? `Up to ${Math.round(most)} px` : `From ${Math.round(least)} px`)
