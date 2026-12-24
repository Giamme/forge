// paint.js: what a box is painted with, as its CSS says it and as a person thinks of it: gradients, the pictures and
// gradients that lie over each other, shadows and blurs. Each is read into its parts and written again; for one that says
// more than those parts hold, the answer is null, and it stays as it is written.
import { FIRST, split } from './css.js'

const round = (n, digits = 2) => Number(n.toFixed(digits))
const TURN = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }
const ANGLE = /^([-+]?(?:\d+\.?\d*|\.\d+))(deg|grad|rad|turn)$/i
const PERCENT = /^([-+]?(?:\d+\.?\d*|\.\d+))%$/
const LENGTH = /^[-+]?(\d+\.?\d*|\.\d+)([a-z%]+)?$/i
const degrees = (text) => {
  const [, n, unit] = ANGLE.exec(text) ?? []
  return unit ? Number(n) * TURN[unit.toLowerCase()] : Number(text) === 0 ? 0 : null
}

// ---- gradients

const GRADIENT = /^(repeating-)?(linear|radial|conic)-gradient\(([^]*)\)$/i
const LEAD = {
  linear: (words, shows) => /^(to|in|0)$|^calc\(/.test(words[0]) || ANGLE.test(shows(words[0])),
  radial: (words) => /^(circle|ellipse|at|in|(closest|farthest)-(side|corner))$/.test(words[0]) || words.every((word) => LENGTH.test(word)),
  conic: (words) => /^(from|at|in)$/.test(words[0]),
}

// readGradient gives {kind, repeats, line, shape, at, space, stops}. line is where a linear one goes to, or from where a
// conic one turns, as it is said ('to right', '45deg', '' when nothing is); shape is that of a radial one with its size,
// at is the middle of a radial or a conic one, space is what the colours between are made in ('in oklch'). A stop is
// {color, at, said}: at from 0 to 1, and said how its place is written, while nobody has moved one. shows gives what a
// token comes to: one may be the angle.
export function readGradient(text, shows = (word) => word) {
  const [, repeats, kind, inner] = GRADIENT.exec(text?.trim() ?? '') ?? []
  if (!kind || split(text, ' ').length > 1 || split(text).length > 1) return null
  const parts = split(inner)
  const gradient = { kind: kind.toLowerCase(), repeats: !!repeats, line: '', shape: '', at: '', space: '', turns: false, stops: [] }
  const words = split(parts[0] ?? '', ' ').map((word) => word.toLowerCase())
  if (words.length && LEAD[gradient.kind](words, shows)) lead(gradient, split(parts.shift(), ' '))
  for (const part of parts) {
    const all = split(part, ' ')
    const places = all.filter((word) => LENGTH.test(word))
    const [color, more] = all.filter((word) => !LENGTH.test(word))
    // A place alone says where two colours meet, which no stop here can; nor is one of a token's length known.
    if (!color || more || places.length > 2) return null
    for (const place of places.length ? places : ['']) {
      const at = place ? placeOf(place, gradient) : null
      if (place && at === null) return null
      gradient.stops.push({ color, at, said: place })
    }
  }
  if (!gradient.stops.length) return null
  settle(gradient.stops)
  return gradient
}

function lead(gradient, words) {
  // Each word goes with the last that says what is meant.
  let part = gradient.kind === 'radial' ? 'shape' : 'line'
  for (const word of words) {
    const says = word.toLowerCase()
    if (says === 'at') part = 'at'
    else if (says === 'from') part = 'line'
    else {
      if (says === 'in') part = 'space'
      else if (part === 'space' && (says === 'to' || ANGLE.test(says))) part = 'line'
      gradient[part] = gradient[part] ? `${gradient[part]} ${word}` : word
    }
  }
}

function placeOf(text, gradient) {
  const percent = PERCENT.exec(text)
  if (percent) return Number(percent[1]) / 100
  if (Number(text) === 0) return 0
  if (gradient.kind !== 'conic' || !ANGLE.test(text)) return null
  gradient.turns = true
  return degrees(text) / 360
}

// settle gives each stop a place, as a browser does: the first is at the start and the last at the end, one between has
// its share, and none is before the one it follows.
function settle(stops) {
  stops[0].at ??= 0
  stops.at(-1).at ??= 1
  let most = -Infinity
  for (const stop of stops) if (stop.at !== null) most = stop.at = Math.max(most, stop.at)
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].at !== null) continue
    const next = stops.findIndex((stop, k) => k > i && stop.at !== null)
    const [from, to] = [stops[i - 1].at, stops[next].at]
    for (let k = i; k < next; k++) stops[k].at = from + ((to - from) * (k - i + 1)) / (next - i + 1)
  }
}

// inOrder are stops as they follow each other.
export const inOrder = (stops) => stops.map((stop, i) => ({ stop, i })).sort((a, b) => a.stop.at - b.stop.at || a.i - b.i).map(({ stop }) => stop)

// writeGradient writes one again. The places are written as they were said, while no stop has moved, come or gone; else
// all of them, or none where they have the same share each.
export function writeGradient({ kind, repeats, line, shape, at, space, turns, stops }) {
  const list = inOrder(stops)
  const kept = list.every((stop) => stop.said !== undefined)
  const even = !kept && list.every((stop, i) => Math.abs(stop.at - (list.length > 1 ? i / (list.length - 1) : 0)) < 0.0005)
  const place = (stop) => (kept ? stop.said : even ? '' : turns ? `${round(stop.at * 360, 1)}deg` : `${round(stop.at * 100)}%`)
  const first = [kind === 'conic' && line ? `from ${line}` : kind === 'linear' ? line : shape, kind !== 'linear' && at ? `at ${at}` : '', space].filter(Boolean).join(' ')
  return `${repeats ? 'repeating-' : ''}${kind}-gradient(${[first, ...list.map((stop) => [stop.color, place(stop)].filter(Boolean).join(' '))].filter(Boolean).join(', ')})`
}

// placed are stops whose places are written anew.
export const placed = (stops) => stops.map(({ color, at }) => ({ color, at }))

// angleOf is where a linear gradient goes to, or a conic one begins, in degrees from the top, clockwise. To a corner it
// depends on the box: the middle colour goes through the two corners beside it.
export function angleOf({ kind, line }, { width = 1, height = 1 } = {}) {
  if (!line) return kind === 'linear' ? 180 : 0
  const said = degrees(line)
  if (said !== null) return ((said % 360) + 360) % 360
  const words = line.toLowerCase().split(/\s+/)
  const [up, right, down, left] = ['top', 'right', 'bottom', 'left'].map((side) => words.includes(side))
  if (!(up || down) || !(left || right)) return up ? 0 : right ? 90 : down ? 180 : left ? 270 : 180
  const lean = (Math.atan2(height, width) * 180) / Math.PI
  return up ? (right ? lean : 360 - lean) : right ? 180 - lean : 180 + lean
}

export const turned = (gradient, angle) => ({ ...gradient, line: `${round(((angle % 360) + 360) % 360, 1)}deg` })

const SPOTS = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 }
// middleOf is where the middle of a radial or conic gradient is, as shares of the box; null where it is said in another way.
export function middleOf({ at }) {
  const words = split(at || 'center', ' ').map((word) => word.toLowerCase())
  if (words.length > 2) return null
  if (/^(top|bottom)$/.test(words[0]) || /^(left|right)$/.test(words[1])) words.reverse()
  if (words.length === 1) words[/^(top|bottom)$/.test(words[0]) ? 'unshift' : 'push']('center')
  const spot = words.map((word) => SPOTS[word] ?? (PERCENT.test(word) ? parseFloat(word) / 100 : Number(word) === 0 ? 0 : null))
  return spot.includes(null) ? null : spot
}
export const moved = (gradient, [x, y]) => ({ ...gradient, at: Math.abs(x - 0.5) + Math.abs(y - 0.5) < 0.0005 ? '' : `${round(x * 100, 1)}% ${round(y * 100, 1)}%` })

export const isCircle = ({ shape }) => /\bcircle\b/i.test(shape) || /^[-+]?[\d.]+[a-z]+$/i.test(shape)
export const rounded = (gradient, circle) => ({ ...gradient, shape: circle ? 'circle' : '' })

// madeInto is a gradient of another kind with the same colours.
export const madeInto = (gradient, kind) => ({ ...gradient, kind, line: '', shape: '', turns: false, at: kind === 'linear' ? '' : gradient.at, stops: gradient.turns ? placed(gradient.stops) : gradient.stops })

// ---- the pictures and gradients that lie over each other, the first in front

const BESIDE = ['size', 'position', 'repeat', 'attachment', 'origin', 'clip', 'blend-mode']
const first = (part) => (part === 'blend-mode' ? 'normal' : FIRST[`background-${part}`])
const ADDRESS = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)$/

// readLayers gives the layers of a background: {text, gradient, address, size, position, …}. of(part) is what the styles
// say of background-image, and of the lists beside it.
export function readLayers(of, shows) {
  const said = (part) => split(of(part) ?? '')
  const beside = BESIDE.map((part) => [part, said(part)])
  return said('image').flatMap((text, i) => {
    if (text === 'none') return []
    const [, a, b, c] = ADDRESS.exec(text) ?? []
    return [{ text, gradient: readGradient(text, shows), address: a ?? b ?? c ?? null, ...Object.fromEntries(beside.map(([part, list]) => [part, list.length ? list[i % list.length] : first(part)])) }]
  })
}

// writeLayers gives the properties that say layers: null for one that says nothing more than it does unsaid.
export function writeLayers(layers) {
  const values = { 'background-image': layers.map((layer) => layer.text).join(', ') || null }
  for (const part of BESIDE) {
    const list = layers.map((layer) => layer[part] ?? first(part))
    values[`background-${part}`] = list.every((one) => one === first(part)) ? null : new Set(list).size > 1 ? list.join(', ') : list[0]
  }
  return values
}

export const layerOf = (text) => ({ text, gradient: readGradient(text), address: ADDRESS.exec(text)?.slice(1).find((part) => part !== undefined) ?? null })
// pictureLayer is a picture that covers the box, from its middle.
export const pictureLayer = (address) => ({ ...layerOf(`url("${address}")`), size: 'cover', position: 'center', repeat: 'no-repeat' })

// How a picture lies in its box: over all of it, whole in it, stretched to it, again and again, or as large as it is.
const FITS = { cover: { size: 'cover', repeat: 'no-repeat' }, contain: { size: 'contain', repeat: 'no-repeat' }, stretch: { size: '100% 100%', repeat: 'no-repeat' }, tile: { size: 'auto', repeat: 'repeat' } }
export function fitOf({ size, repeat }) {
  if (/^(cover|contain)$/.test(size)) return size
  if (/^(repeat|repeat-x|repeat-y|round|space)( |$)/.test(repeat)) return 'tile'
  return size === '100% 100%' ? 'stretch' : null
}
export const fitted = (layer, fit) => ({ ...layer, ...FITS[fit] })

// spotOf is where a picture stands in its box, as shares of what is left beside it; null where it is said in another way.
export const spotOf = ({ position }) => middleOf({ at: position })
export const stood = (layer, [x, y]) => ({ ...layer, position: x === 0.5 && y === 0.5 ? 'center' : `${round(x * 100, 1)}% ${round(y * 100, 1)}%` })

// ---- shadows

const lengthOf = (text) => (/^[-+]?(\d+\.?\d*|\.\d+)(px)?$/i.test(text) ? parseFloat(text) : text)
const lengthText = (length) => (typeof length === 'string' ? length : length === 0 ? '0' : `${round(length)}px`)

// readShadow gives {inset, x, y, blur, spread, color}: lengths in pixels, or as they are said in another unit. null for one
// that says more, or that is a token.
export function readShadow(text) {
  const words = split(text, ' ')
  const lengths = words.filter((word) => LENGTH.test(word) || /^calc\(/i.test(word))
  const rest = words.filter((word) => !lengths.includes(word))
  const inset = rest.some((word) => /^inset$/i.test(word))
  const colors = rest.filter((word) => !/^inset$/i.test(word))
  if (lengths.length < 2 || lengths.length > 4 || colors.length > 1) return null
  const [x, y, blur = 0, spread = 0] = lengths.map(lengthOf)
  return { inset, x, y, blur, spread, color: colors[0] ?? 'currentcolor' }
}

export function writeShadow({ inset, x, y, blur, spread = 0, color }) {
  const lengths = [x, y, blur, spread].map(lengthText)
  while (lengths.length > 2 && lengths.at(-1) === '0') lengths.pop()
  return [inset ? 'inset' : '', ...lengths, color].filter(Boolean).join(' ')
}

// readShadows reads a box-shadow or a text-shadow, the first in front, as a list of {text, shadow}.
export const shadowOf = (text) => ({ text, shadow: readShadow(text) })
export const readShadows = (text) => (!text || /^none$/i.test(text) ? [] : split(text).map(shadowOf))
export const writeShadows = (list) => list.map(({ text }) => text).join(', ') || null

// ---- blurs, which stand in a filter among others

const BLUR = /^blur\((.*)\)$/i
// readBlur is how far a filter blurs, in pixels or as it is said; null where it does not.
export function readBlur(filter) {
  const said = split(filter ?? '', ' ').map((word) => BLUR.exec(word)).find(Boolean)
  return said ? lengthOf(said[1].trim() || '0') : null
}
// writeBlur is a filter that blurs so far, null for not at all, with all else that it does; null when it does nothing more.
export function writeBlur(filter, blur) {
  const words = split(filter ?? '', ' ').filter((word) => !/^none$/i.test(word))
  const at = words.findIndex((word) => BLUR.test(word))
  const said = blur === null ? [] : [`blur(${lengthText(blur)})`]
  words.splice(at < 0 ? words.length : at, at < 0 ? 0 : 1, ...said)
  return words.join(' ') || null
}
