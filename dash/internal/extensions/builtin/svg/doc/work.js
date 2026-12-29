// work.js: the work on a drawing that takes a while with a large one. It takes a text and answers plain values, so that
// it can be done in a thread of its own (aside.js): an element is its place in the file, counted from 0.
import { check, told } from './check.js'
import { colorsOf } from './colors.js'
import { Drawing } from './drawing.js'
import { traits } from './family.js'
import { betterOn } from './inks.js'
import { tidy as tidyUp } from './tidy.js'

const COLORS = 12 // of a drawing, for others beside it to be painted in

const placesOf = (drawing) => new Map([...drawing.elements.keys()].map((key, place) => [key, place]))

// spare is how many characters a tidy-up would take out.
function spare(drawing) {
  try {
    return drawing.root && !drawing.problem ? tidyUp(drawing).saved : 0
  } catch {
    return 0 // what else is known of the drawing still holds
  }
}

// look answers what the gallery and the checks say of a drawing: {traits, problems: [{id, lamp, say, title, at, nodes}],
// better (the ground that more of it is seen on), colors: [{key, value}], those used most first, spare (how much smaller it could be)}. only leaves out what takes longest.
export function look({ text, name, only = false }) {
  const drawing = new Drawing(text)
  const places = placesOf(drawing)
  return {
    traits: traits(drawing),
    problems: check(drawing, { name }).map((one) => ({ ...told(one), nodes: one.nodes.map((key) => places.get(key)) })),
    better: betterOn(drawing),
    colors: colorsOf(drawing).slice(0, COLORS).map(({ key, value }) => ({ key, value })),
    ...(!only && { spare: spare(drawing) }),
  }
}

// tidy answers what a tidy-up makes of it: {text, saved, did, from}; from says for each element which one it was before.
export function tidy({ text, ...settings }) {
  const drawing = new Drawing(text)
  const places = placesOf(drawing)
  const { drawing: next, saved, did } = tidyUp(drawing, settings)
  return { text: next.text, saved, did, from: [...next.elements.keys()].map((key) => places.get(key) ?? -1) }
}
