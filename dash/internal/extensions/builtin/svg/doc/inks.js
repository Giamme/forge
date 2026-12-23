// inks.js: how much of a drawing is of which colour, and so on which ground, light or dark, all of it is seen.
import { contrast, fromLab, read, toLab, write } from './color.js'
import { colorKey } from './colors.js'
import { gradientOf, stopsOf } from './gradient.js'
import { boxOf, isShape, kindOf, shownIn } from './measure.js'
import { stylesOf } from './style.js'

export const TAB = { light: '#ffffff', dark: '#202124' } // a browser's tab
export const LOST = 1.9 // contrast below which a colour is lost on a ground
const GONE = 1.25 // the same for one that its hue tells from the ground, as it does a yellow on white
const HUED = 0.13 // the chroma of such a one
const LINE = 0.2 // how much a line, or words, fill of the box around them
const APART = 0.1 // how much more of a drawing fades on one ground than on the other, for the other to be the better one
const UNDER = 50 // parts that others are looked for on

export const isLost = (color, on) => contrast(read(color), read(on)) < LOST
// chroma is how much colour is in a colour: none in a grey.
export const chroma = (color) => Math.hypot(...toLab(read(color)).slice(1))
const fades = (color, on) => contrast(read(color), read(on)) < (chroma(color) < HUED ? LOST : GONE)

// tonesOf are the colours of a paint, [{key, much (of it, from 0 to 1)}]: one, or those that a gradient names.
export function tonesOf(drawing, paint) {
  const own = colorKey(paint)
  if (own) return [{ key: own, much: 1 }]
  const found = gradientOf(drawing, paint)
  const stops = found ? stopsOf(drawing, found).filter(({ color }) => read(color)) : []
  return stops.map(({ color, opacity }) => ({ key: colorKey(color), much: opacity / stops.length }))
}
// colorOf is the colour of a paint, of a gradient the one in the middle of its own; null where it has none.
export function colorOf(drawing, paint) {
  const tones = tonesOf(drawing, paint)
  if (tones.length < 2) return tones[0]?.key ?? null
  return write(fromLab([0, 1, 2].map((i) => meanOf(tones, ({ key }) => toLab(read(key))[i]))))
}
// meanOf is what many come to, each by how much of it there is.
export const meanOf = (list, value) => list.reduce((sum, one) => sum + value(one) * one.much, 0) / (list.reduce((sum, { much }) => sum + much, 0) || 1)

// paintsOf is what the shapes and the words of a drawing are painted with, [{paint, much, box, solid (nothing is seen
// through it)}]: a line counts for less than a shape.
export function paintsOf(drawing) {
  const styles = stylesOf(drawing)
  return shownIn(drawing).flatMap((node) => {
    if (!isShape(node) && kindOf(node) !== 'text') return []
    const filled = styles.get(node, 'fill') !== 'none'
    const box = boxOf(drawing, node, { ink: !filled }) ?? { x: 0, y: 0, width: 0, height: 0 }
    return {
      paint: styles.get(node, filled ? 'fill' : 'stroke'),
      much: box.width * box.height * (filled && isShape(node) ? 1 : LINE),
      box,
      solid: filled && isShape(node) && styles.number(node, 'opacity') * styles.number(node, 'fill-opacity') > 0.5,
    }
  })
}
// inksOf are the colours of a drawing with how much of it each is, [{key, much}].
export function inksOf(drawing) {
  const all = new Map()
  for (const { paint, much } of paintsOf(drawing)) {
    const key = colorOf(drawing, paint)
    if (key) all.set(key, (all.get(key) ?? 0) + much)
  }
  return [...all].map(([key, much]) => ({ key, much }))
}
// shareOf is how much of a drawing has colours of a kind.
export const shareOf = (inks, is) => meanOf(inks, ({ key }) => (is(key) ? 1 : 0))

// piecesOf are the parts of a drawing that stand on the ground themselves, [{much, inks}], each with the colours of all
// that lies on it: one that is as dark as the ground still shows by a light mark on it.
function piecesOf(drawing) {
  const [pieces, under] = [[], []]
  const holds = (one, box) => {
    const slip = Math.max(one.width, one.height) * 0.01
    return box.x >= one.x - slip && box.y >= one.y - slip && box.x + box.width <= one.x + one.width + slip && box.y + box.height <= one.y + one.height + slip
  }
  for (const { paint, much, box, solid } of paintsOf(drawing)) {
    const ink = colorOf(drawing, paint)
    const on = ink && under.find((one) => holds(one.box, box))
    if (on) on.inks.push(ink)
    else if (ink) pieces.push({ much, box, inks: [ink] })
    if (ink && !on && solid && under.length < UNDER) under.push(pieces.at(-1))
  }
  return pieces
}

// betterOn is the ground, light or dark, on which more of a drawing is seen; null where one is as good as the other, or the
// drawing sees to it itself.
export function betterOn(drawing) {
  if (!drawing.root || drawing.problem || /prefers-color-scheme/.test(drawing.text) || !boxOf(drawing, drawing.root, { ink: true })) return null
  const pieces = piecesOf(drawing)
  const faded = (on) => meanOf(pieces, ({ inks }) => (inks.every((key) => key !== 'currentcolor' && fades(key, on)) ? 1 : 0))
  const [light, dark] = [faded(TAB.light), faded(TAB.dark)]
  return Math.abs(light - dark) < APART ? null : light < dark ? 'light' : 'dark'
}
