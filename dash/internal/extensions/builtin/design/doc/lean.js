// lean.js: things that are turned, or drawn larger than they say, by themselves or with what they stand in. A browser tells only
// the box around one (view.box). Its own box is as large as the thing itself is, about the same middle, with turn, the degrees
// that it leans by.
import { middle } from '../~kit/snap.js'
import { said, unsaid } from './style.js'

const num = (text) => parseFloat(text) || 0
const rad = (degrees) => (degrees * Math.PI) / 180
const degrees = (rad) => (rad * 180) / Math.PI

// turned is a step, once the way it goes is turned by so many degrees.
export function turned({ x, y }, by) {
  const [cos, sin] = [Math.cos(rad(by)), Math.sin(rad(by))]
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

// ---- how one leans

// A matrix is the four numbers of one in CSS: where it takes a step to the right, and one down.
const PLAIN = [1, 0, 0, 1]
const times = ([a, b, c, d], [e, f, g, h]) => [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h]
const step = ([a, b, c, d], { x, y }) => ({ x: a * x + c * y, y: b * x + d * y })
function back([a, b, c, d], { x, y }) {
  const area = a * d - b * c
  return { x: (d * x - c * y) / area, y: (a * y - b * x) / area }
}

const isNone = (value) => !value || value === 'none'
const byRotate = (rotate) => (isNone(rotate) ? 0 : Number(/^(?:z )?(-?[\d.e-]+)deg$/.exec(rotate)?.[1] ?? NaN))
const byMatrix = (transform) => (isNone(transform) ? PLAIN : (/^matrix\((.+)\)$/.exec(transform)?.[1].split(',').slice(0, 4).map(Number) ?? null))

// matrixOf is what a style does to an element; null for what turns it in space.
function matrixOf({ rotate, scale, transform }) {
  if ([rotate, scale, transform].every(isNone)) return PLAIN
  const by = byRotate(rotate)
  const [x, y = x, z = 1] = isNone(scale) ? [1] : scale.split(' ').map(Number)
  const own = byMatrix(transform)
  if (!own || Number.isNaN(by) || z !== 1 || !(x && y)) return null
  const [right, down] = [turned({ x, y: 0 }, by), turned({ x: 0, y }, by)]
  return times([right.x, right.y, down.x, down.y], own)
}

// isTurnable says that a turn of an element shows: words in a line are not turned, but what stands there as one thing is.
const WHOLE = /^(img|svg|video|canvas|iframe|embed|object)$/
export const isTurnable = ({ tag }, { display }) => !/^(contents|none)$/.test(display) && (display !== 'inline' || WHOLE.test(tag))

// leanOf says how an element leans: turn, by how many degrees; grows, how much larger it is drawn, along itself; own, what is
// done to itself, and within, to what it stands in. null is one that does not, as nearly all, one that is gone, and one with
// no more than a box around it: a skewed one, or one that is turned in space.
export function leanOf(view, key) {
  let [own, within] = [PLAIN, PLAIN]
  const mine = view.page.node(key)
  if (!mine || (mine.svg && mine.tag !== 'svg')) return null
  for (let node = mine; node?.type === 'element'; node = node.parent) {
    const style = view.style(node.key)
    const does = style && isTurnable(node, style) ? matrixOf(style) : PLAIN
    if (!does) return null
    if (node === mine) own = does
    else if (does !== PLAIN) within = times(does, within)
  }
  if (own === PLAIN && within === PLAIN) return null
  const [a, b, c, d] = times(within, own)
  const grows = { x: Math.hypot(a, b), y: Math.hypot(c, d) }
  if (!(grows.x && grows.y) || Math.abs(a * c + b * d) > 0.001 * grows.x * grows.y) return null
  // Turned halfway round, the box is the same again.
  const turn = degrees(Math.atan2(b, a))
  const least = turn > 90.001 ? turn - 180 : turn < -89.999 ? turn + 180 : turn
  return { turn: Math.abs(least) < 0.001 ? 0 : least, grows, own, within: within === PLAIN ? null : within }
}

// around is what an element is larger by than the width, or the height, that it says.
const SIDES = { width: ['Left', 'Right'], height: ['Top', 'Bottom'] }
export const around = (style, size) => (style.boxSizing === 'border-box' ? 0 : SIDES[size].reduce((sum, side) => sum + num(style[`padding${side}`]) + num(style[`border${side}Width`]), 0))

// ownOf is the own box of an element. One that is upright has the box around it.
export function ownOf(view, key, lean = leanOf(view, key)) {
  const box = view.box(key)
  if (!box || !lean?.turn) return box
  const { turn, grows } = lean
  const style = view.style(key)
  const said = [style.width, style.height].every((one) => /px$/.test(one))
  const { width, height } = said ? { width: (num(style.width) + around(style, 'width')) * grows.x, height: (num(style.height) + around(style, 'height')) * grows.y } : fitted(box, turn)
  if (!(width > 0 && height > 0)) return box
  const { x, y } = middle(box)
  return { x: x - width / 2, y: y - height / 2, width, height, turn }
}

// fitted is how large something is that has such a box around it: a word in a line does not say so itself.
function fitted({ width, height }, turn) {
  const [cos, sin] = [Math.abs(Math.cos(rad(turn))), Math.abs(Math.sin(rad(turn)))]
  const by = cos * cos - sin * sin
  return Math.abs(by) < 0.1 ? {} : { width: (width * cos - height * sin) / by, height: (height * cos - width * sin) / by }
}

// ---- changes of one, as a hand makes them on the canvas

// leaned is the box that one becomes when it changes along its own ways: to is what it would be if it stood upright.
export function leaned(from, to) {
  if (!from.turn) return to
  const [a, b] = [middle(from), middle(to)]
  const by = turned({ x: b.x - a.x, y: b.y - a.y }, from.turn)
  return { ...to, x: a.x + by.x - to.width / 2, y: a.y + by.y - to.height / 2, turn: from.turn }
}

// inside is a step on the canvas as it is counted in what an element stands in; held is what box.js says of it.
export const inside = ({ lean }, by) => (lean?.within ? back(lean.within, by) : by)

// runs is how far the middle of one goes by itself, when it gets larger by so many of its own pixels: the point that it is
// turned about may go along with an edge or the middle.
function runs({ lean, style, box }, more) {
  const at = (style.transformOrigin ?? '').split(' ').map(parseFloat)
  const goes = (i, axis, size) => {
    const part = Number.isFinite(at[i]) ? at[i] / (box[size] / lean.grows[axis]) : 0.5
    return ([0, 0.5, 1].find((one) => Math.abs(one - part) < 0.01) ?? 0) * more[axis]
  }
  const about = { x: goes(0, 'x', 'width'), y: goes(1, 'y', 'height') }
  const rest = step(lean.own, { x: more.x / 2 - about.x, y: more.y / 2 - about.y })
  return { x: about.x + rest.x, y: about.y + rest.y }
}

// stepsTo is what another box comes to for an element: by, how far its start goes in what it stands in, and more, how much
// larger it gets, both in the pixels that its page says.
export function stepsTo(held, to) {
  const { box, lean } = held
  const by = { x: to.x - box.x, y: to.y - box.y }
  const more = { x: to.width - box.width, y: to.height - box.height }
  if (!lean) return { by, more }
  const own = { x: more.x / lean.grows.x, y: more.y / lean.grows.y }
  const [goes, itself] = [inside(held, { x: by.x + more.x / 2, y: by.y + more.y / 2 }), runs(held, own)]
  return { by: { x: goes.x - itself.x, y: goes.y - itself.y }, more: own }
}

// ---- what a page says of it

// The turn that a transform says, in one of its words: transform: translate(-50%, -50%) rotate(-2deg).
const TURN = /\s*\brotate[zZ]?\(\s*(-?[\d.]+)(deg|turn|rad|grad)?\s*\)\s*/
const UNITS = { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 }
const plain = (n) => String(Math.round(n * 100) / 100)
const isMirrored = (scale) => !isNone(scale) && scale.split(' ').slice(0, 2).filter((n) => Number(n) < 0).length === 1

// turnOf is how many degrees an element is turned by, in whichever words it says so.
export function turnOf({ rotate, scale, transform }) {
  const [a, b, c, d] = byMatrix(transform) ?? PLAIN
  // One in a mirror is not turned halfway round, and what turns it in there shows the other way.
  const by = degrees(a * d < b * c && a < 0 ? Math.atan2(-b, -a) : Math.atan2(b, a))
  return Math.round(((byRotate(rotate) || 0) + (isMirrored(scale) ? -by : by)) * 100) / 100
}

// turnTo is what one says to be turned by so many degrees, {name: value}. One with a transform says it there, after what moves
// it, which would go another way in one that is turned first.
export function turnTo(held, to) {
  const { rules, style } = held
  const more = to - turnOf(style)
  const words = said(rules, 'transform')?.value ?? 'none'
  const [before, now = 0, unit = 'deg', after, ...others] = words.split(TURN)
  if (said(rules, 'rotate') || words === 'none' || others.length) {
    const by = plain((byRotate(style.rotate) || 0) + more)
    return { rotate: by === '0' ? unsaid(held, 'rotate', 'none') : `${by}deg` }
  }
  const by = plain(now * UNITS[unit] + (isMirrored(style.scale) ? -more : more))
  const next = [before, by !== '0' && `rotate(${by}deg)`, after].filter(Boolean).join(' ')
  return { transform: next || unsaid(held, 'transform', 'none') }
}
