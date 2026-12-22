// text.js: what the model writes, as a drawing: while it is still at it, when it goes round in circles, and when it is done.
import { Draft, Drawing } from '../doc/drawing.js'
import { rescale, setView } from '../doc/edit.js'
import { isShape, viewOf } from '../doc/measure.js'
import { tidy } from '../doc/tidy.js'
import { SIDE } from './about.js'
import { placeOf } from './see.js'

const TAG = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w:.-]*)(?:[^<>"']|"[^"]*"|'[^']*')*?(\/?)>/g
const LINE = /^\s*<(path|polyline|polygon)\b[^<>]*?\s(d|points)="([^"]*)$/ // one that is being drawn

// shown is a drawing that is still being written as one that can be looked at: up to its last whole element, and what is
// open is closed. The shape that it is at shows as a line of a colour, as far as it is: its own may still come.
export function shown(text, color = null) {
  const start = text.indexOf('<svg')
  if (start < 0) return null
  const open = []
  let end = 0
  TAG.lastIndex = start
  for (let tag; (tag = TAG.exec(text)); ) {
    const [, closes, name, whole] = tag
    end = TAG.lastIndex
    if (closes) open.length = Math.max(0, open.lastIndexOf(name))
    else if (name && !whole) open.push(name)
    if (!open.length) return text.slice(start, end)
  }
  if (!end) return null
  const [, name, numbers, line] = (color && LINE.exec(text.slice(end))) || []
  // Its last number may not be whole.
  const wet = line ? `<${name} ${numbers}="${line.replace(/[^\s,]*$/, '')}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` : ''
  return `${text.slice(start, end)}${wet}${open.toReversed().map((one) => `</${one}>`).join('')}`
}

const LOOK = 1200 // characters at the end of a text
const PIECE = 24
const SHORT = 20 // an element that says no more than <g> can stand in itself three times

// loops says whether a text goes round in circles at its end, as a small model does when it is lost: the same few words
// again and again, or the same element three times.
export function loops(text) {
  const elements = text.slice(-10 * LOOK).split(/(?=<\w)/).slice(-4, -1)
  if (elements.length === 3 && elements[0].length > SHORT && elements.every((one) => one === elements[0])) return true
  const end = text.slice(-LOOK)
  if (end.length < LOOK) return false
  const last = end.slice(-PIECE)
  for (let at = end.lastIndexOf(last, LOOK - PIECE - 1); at >= 0.75 * LOOK; at = end.lastIndexOf(last, at - 1)) {
    const by = LOOK - PIECE - at
    if (end.slice(by) === end.slice(0, -by)) return true
  }
  return false
}

// cut has a drawing show the picture alone: the model draws on the whole of the square that it sees the picture on.
function cut(draft, picture) {
  const { x, y, width, height } = viewOf(draft.drawing)
  if (Math.abs(width - height) > 0.01 * width) return
  const by = width / SIDE
  const at = placeOf(picture)
  setView(draft, { x: x + at.x * by, y: y + at.y * by, width: at.width * by, height: at.height * by })
}

// half is a drawing that is still being written, to lay over the picture; null before there is anything to see.
export function half(text, picture, color) {
  const drawing = new Drawing(shown(text, color) ?? '')
  if (drawing.problem || !drawing.root) return null
  const draft = new Draft(drawing)
  cut(draft, picture)
  return draft.drawing.text
}

// finished is the drawing of a picture as it is kept: in the picture's own size, each element on a line of its own; null
// where nothing is drawn yet. The names that the model gave to its layers stay.
export function finished(text, { width, height }) {
  const drawing = new Drawing(shown(text) ?? '')
  if (drawing.problem || !drawing.root || ![...drawing.elements.values()].some(isShape)) return null
  const draft = new Draft(drawing)
  // An element twice in a row draws nothing that the first does not.
  draft.do((change) => {
    for (const { kids } of drawing.elements.values()) {
      const all = kids.filter((kid) => kid.kind === 'element')
      change.remove(...all.filter((kid, i) => i && drawing.source(kid) === drawing.source(all[i - 1])))
    }
  })
  cut(draft, { width, height })
  rescale(draft, { width, height })
  return tidy(draft.drawing, { skip: ['groups', 'ids'], lines: true }).drawing.text
}
