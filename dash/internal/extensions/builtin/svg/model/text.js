// text.js: what the model writes, as a drawing: while it is still at it, when it goes round in circles, and when it is done.
import { Draft, Drawing } from '../doc/drawing.js'
import { rescale, setView } from '../doc/edit.js'
import { drawnKids, isGroup, viewOf } from '../doc/measure.js'
import { tidy } from '../doc/tidy.js'
import { SIDE } from './about.js'
import { placeOf } from './see.js'

// A comment, some CDATA, or a tag that is whole: a < in an attribute says that the tag broke off before it.
const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z][\w:.-]*)((?:[^<>"']|"[^"<]*"|'[^'<]*')*?)(\/?)>/g
const ATTRIBUTE = /([A-Za-z_:][\w:.-]*)\s*=\s*("[^"]*"|'[^']*')/g
const STRAY = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi // an & that begins no name of a character
const LINE = /^\s*<(path|polyline|polygon)\b[^<>]*?\s(d|points)="([^"<]*)$/ // one that is being drawn

// attributes are those of a tag, each once, and words what stands between two tags, both as a file may have them.
function attributes(text) {
  const names = new Set()
  const once = [...text.matchAll(ATTRIBUTE)].filter(([, name]) => !names.has(name) && names.add(name))
  return once.map(([one]) => ` ${one.replace(STRAY, '&amp;')}`).join('')
}

const words = (text) => text.replace(/<[\s\S]*/, '').replace(STRAY, '&amp;')

// shown is a drawing that is still being written as one that can be looked at: up to its last whole element, and what is
// open is closed. In a long one the model slips now and then: it closes what is not open, breaks a tag off, or says a thing
// twice. That is left out, and the rest is drawn. The shape that it is at shows as a line of a colour, as far as it is: its
// own may still come.
export function shown(text, color = null) {
  const start = text.indexOf('<svg')
  if (start < 0) return null
  const open = []
  let so = ''
  const close = (from) => {
    for (const name of open.splice(from).toReversed()) so += `</${name}>`
  }
  let end = start
  TAG.lastIndex = start
  for (let tag; (tag = TAG.exec(text)); ) {
    const [whole, closes, name, said, bare] = tag
    if (!open.length && (closes || name !== 'svg')) return null
    so += words(text.slice(end, tag.index))
    end = TAG.lastIndex
    if (!name) so += whole
    else if (!closes) so += `<${name}${attributes(said)}${bare}>`
    else if (open.includes(name)) close(open.lastIndexOf(name))
    if (name && !closes && !bare) open.push(name)
    if (!open.length) return so
  }
  if (!open.length) return null
  const [, name, numbers, line] = (color && LINE.exec(text.slice(end))) || []
  // Its last number may not be whole.
  if (line) so += `<${name} ${numbers}="${line.replace(/[^\s,]*$/, '')}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`
  close(0)
  return so
}

const LOOK = 24_000 // characters at the end of a text
const LONG = 1200 // so many of them that say a few words again and again are no pattern any more
const PIECE = 24
const SHORT = 20 // an element that says no more than <g> can stand in itself three times
const NAMES = / id="[^"]*"/g // they draw nothing, and the model counts them on

// loops says whether a text goes round in circles at its end, as a small model does when it is lost: the same element three
// times, or the same few of them or words.
export function loops(text) {
  const end = text.slice(-LOOK).replace(NAMES, '').replace(/\s+/g, ' ')
  const elements = end.split(/(?=<\w)/).slice(-4, -1)
  if (elements.length === 3 && elements[0].length > SHORT && elements.every((one) => one === elements[0])) return true
  // Where its last few characters stood before, as much as lies between is there three times.
  const last = end.slice(-PIECE)
  const start = end.length - PIECE
  for (let at = end.lastIndexOf(last, start - 1); at > 0; at = end.lastIndexOf(last, at - 1)) {
    const by = start - at
    const all = Math.max(LONG, 3 * by)
    if (all > end.length) return false
    if (end.slice(by - all) === end.slice(-all, -by)) return true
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

// draws says that something in an element shows: what a long drawing begins with, its defs, do not.
const draws = (node) => drawnKids(node).some((kid) => !isGroup(kid) || draws(kid))

// half is a drawing that is still being written, to lay over the picture; null before there is anything to see.
export function half(text, picture, color) {
  const drawing = new Drawing(shown(text, color) ?? '')
  if (drawing.problem || !drawing.root || !draws(drawing.root)) return null
  const draft = new Draft(drawing)
  cut(draft, picture)
  return draft.drawing.text
}

// finished is the drawing of a picture as it is kept: in the picture's own size, each element on a line of its own; null
// where nothing is drawn yet. The names that the model gave to its layers stay.
export function finished(text, { width, height }) {
  const drawing = new Drawing(shown(text) ?? '')
  if (drawing.problem || !drawing.root || !draws(drawing.root)) return null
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
