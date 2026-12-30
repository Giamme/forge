// reach.js: how far a change of a page's looks goes. Frames that show one page at several widths have one text between them:
// what it says holds at every size, unless it stands in a condition, @media (max-width: 768px). The first frame of a page is
// the one that its words for every size are made on; what is changed on another one holds up to its width, or from it on.
import { queryOf, walk } from './css.js'
import { nameIn } from './home.js'
import { sheetsFor } from './links.js'

const STEPS = [480, 640, 768, 1024, 1280, 1536, 1920] // widths at which pages turn from one layout to the next
const NEAR = 0.02 // px: how near a width may come to one that it is not to reach

// limitOf is how far a condition goes that asks for a width and nothing else: {most}, {least} or both in pixels, null for any
// other.
export function limitOf(query) {
  const limit = within(queryOf(query))
  return limit && (limit.most !== undefined || limit.least !== undefined) ? limit : null
}
function within({ all, any, not, type, name, from, to }) {
  if (all) return all.map(within).reduce((a, b) => a && b && narrower(a, b), {})
  if (type) return /^(all|screen)$/.test(type) ? {} : null
  if (not) return beyond(within(not))
  if (any || name !== 'width' || (!from && !to) || (from && to && from.is === to.is)) return null
  const limit = { ...(to && { most: to.open ? to.is - NEAR : to.is }), ...(from && { least: from.open ? from.is + NEAR : from.is }) }
  return Object.values(limit).every(Number.isFinite) ? limit : null
}
// beyond is every width that a limit leaves out: null where that is no single stretch of them.
function beyond(limit) {
  if (!limit || (limit.most === undefined) === (limit.least === undefined)) return null
  return limit.most === undefined ? { most: limit.least - NEAR } : { least: limit.most + NEAR }
}
// narrower is what two limits have in common, null for nothing.
export function narrower(a, b) {
  const [least, most] = [Math.max(a.least ?? -Infinity, b.least ?? -Infinity), Math.min(a.most ?? Infinity, b.most ?? Infinity)]
  return least > most ? null : { ...(most < Infinity && { most }), ...(least > -Infinity && { least }) }
}
// isIn says that a limit holds at a width.
export const isIn = ({ most = Infinity, least = -Infinity }, width) => width <= most && width >= least

export const sameLimit = (a, b) => a.most === b.most && a.least === b.least
// isTighter says that a condition holds at fewer widths than another one of its kind: on a phone, and not on a tablet too.
export const isTighter = (a, b) => !sameLimit(a, b) && (a.most ?? Infinity) <= (b.most ?? Infinity) && (a.least ?? -Infinity) >= (b.least ?? -Infinity)

// limitsOf are the conditions of that kind that dress a page, wherever they stand: [{query, most or least}].
const limitsOf = (from, file) => {
  const found = new Map()
  for (const { items } of sheetsFor(from, file)) {
    for (const item of walk(items)) {
      const limit = item.kind === 'at' && item.name === 'media' && item.items ? limitOf(item.prelude) : null
      if (limit) found.set(item.prelude, { query: item.prelude, ...limit })
    }
  }
  return [...found.values()]
}

// upTo is the condition for all widths under one that a page has a condition from, in the words of that one.
function upTo({ query, least, most }) {
  if (least === undefined || most !== undefined) return null
  const at = /^\(\s*width\s*>=\s*([^()\s]+)\s*\)$/i.exec(query.trim())?.[1]
  const under = Math.round((least - NEAR) * 100) / 100
  return { query: at ? `(width < ${at})` : `(max-width: ${under}px)`, most: under }
}

// reachOf is how far a change on a frame goes, of a board or a draft of one: {query, most or least, others}, others the widths
// of the page's other frames that it leaves alone. null where it holds at every size: on the first frame of a page, and for a
// component, whose frame is as large as it is and no window.
export function reachOf(from, frame) {
  const all = nameIn(frame.file) ? [] : (from.frames ?? from.data.frames).filter((one) => one.file === frame.file)
  if (!all.length || all[0].width === frame.width) return null
  const isLess = frame.width < all[0].width
  const far = [...new Set(all.map((one) => one.width).filter((width) => (isLess ? width > frame.width : width < frame.width)))]
  const next = isLess ? Math.min(...far) : Math.max(...far)
  const side = isLess ? 'most' : 'least'
  const fits = (at) => (isLess ? at >= frame.width && at < next : at <= frame.width && at > next)
  const apart = (limit) => ({ ...limit, others: [...new Set(all.map((one) => one.width).filter((width) => !isIn(limit, width)))] })
  // The page's own come first, the tightest of them: what a wider one says, that one wins over. One that is made for the
  // narrow first and says what is so from a width on says by that how far the narrow goes.
  const says = limitsOf(from, frame.file)
  const holds = (limit) => limit && isIn(limit, frame.width) && limit[side] !== undefined && fits(limit[side])
  for (const said of [says.filter(holds), isLess ? says.map(upTo).filter(holds) : []]) if (said.length) return apart(said.reduce((best, one) => (isTighter(one, best) ? one : best)))
  // Between the two, a little nearer to the wider one: what is made for less room has enough of it there, and not the other
  // way round.
  const [low, high] = [frame.width, next].sort((a, b) => a - b)
  const middle = low ** 0.45 * high ** 0.55
  const [at = frame.width] = STEPS.filter(fits).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  return apart(limited(side, at))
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
  const said = limitsOf(from, file).findLast((one) => sameLimit(one, { [side]: at }))
  const widths = (from.frames ?? from.data.frames).filter((one) => one.file === file).map((one) => one.width)
  const others = widths.filter((width) => (side === 'most' ? width > at : width < at))
  return { ...(said ?? limited(side, at)), others: [...new Set([...others, side === 'most' ? at + 1 : at - 1])] }
}

// saysReach is that as a person reads it.
export function saysReach({ most, least }) {
  if (most !== undefined && least !== undefined) return `${Math.round(least)} to ${Math.round(most)} px`
  if (least !== undefined) return `From ${Math.round(least)} px`
  return `${Number.isInteger(most) ? 'Up to' : 'Under'} ${Math.round(most)} px`
}
