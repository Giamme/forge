// shape.js: a new shape as somebody who knows the drawing would write it: in the group that holds everything, in its
// numbers, and painted to go with the others (brush.js), with nothing said that is so anyway.
import { invert } from '../geo/matrix.js'
import { digitsFor, length, number } from '../geo/number.js'
import { write } from '../geo/path.js'
import { ring } from '../geo/shapes.js'
import { homeOf, lookFor } from './brush.js'
import { add, place } from './edit.js'
import { insideOf, kindOf, viewOf } from './measure.js'
import { stylesOf } from './style.js'
import { escaped, quoted } from './xml.js'

const attributes = (values) => Object.entries(values).map(([name, value]) => ` ${name}="${quoted(value)}"`).join('')

// markupOf writes a shape: rect and ellipse from a box, a line from two points, polygon and star from a box and how many
// corners they have, path from its commands. A circle is one where both its radii agree.
export function markupOf(kind, { box, from, to, many = 5, inner = 0.5, commands }, look = {}, digits = 3) {
  const n = (v) => number(v, digits)
  const { x, y, width, height } = box ?? {}
  const ending = `${attributes(look)}/>`
  // One that begins at the corner of the drawing says no place.
  const at = (name, v) => (n(v) === '0' ? '' : ` ${name}="${n(v)}"`)
  if (kind === 'rect') return `<rect${at('x', x)}${at('y', y)} width="${n(width)}" height="${n(height)}"${ending}`
  if (kind === 'ellipse') {
    const [rx, ry] = [n(width / 2), n(height / 2)]
    return rx === ry ? `<circle cx="${n(x + width / 2)}" cy="${n(y + height / 2)}" r="${rx}"${ending}` : `<ellipse cx="${n(x + width / 2)}" cy="${n(y + height / 2)}" rx="${rx}" ry="${ry}"${ending}`
  }
  if (kind === 'line') return `<line x1="${n(from.x)}" y1="${n(from.y)}" x2="${n(to.x)}" y2="${n(to.y)}"${ending}`
  if (kind === 'polygon' || kind === 'star') {
    const corners = ring(x + width / 2, y + height / 2, width / 2, height / 2, many, kind === 'star' ? inner : null)
    return `<polygon points="${corners.map(([px, py]) => `${n(px)},${n(py)}`).join(' ')}"${ending}`
  }
  return `<path d="${write(commands, digits)}"${ending}`
}

// draw puts a new shape into a drawing and answers its key. brush is what its paint goes by, as lookFor takes it.
export function draw(draft, kind, said, brush = {}) {
  const { drawing } = draft
  const into = homeOf(drawing)
  const open = kind === 'line' || (kind === 'path' && !said.commands.some(([name]) => name === 'Z'))
  const view = viewOf(drawing)
  const [key] = add(draft, markupOf(kind, said, lookFor(drawing, { ...brush, open, into }), digitsFor(Math.max(view.width, view.height))), { into: into.key })
  // It was said in the drawing's own coordinates.
  const back = invert(insideOf(draft.drawing, draft.get(into.key)))
  if (back) draft.do((change) => place(change, draft.get(key), back, { whole: true, strokes: false }))
  return key
}

// words puts a line of text into a drawing, as large as a sixth of it or as the text that is there or was picked last, in
// the colour of that or of what is drawn there: letters are filled, also among lines.
export function words(draft, text, { x, y }, brush = {}) {
  const { drawing } = draft
  const view = viewOf(drawing)
  const other = [drawing.get(brush.last), ...drawing.elements.values()].find((node) => node && kindOf(node) === 'text')
  const styles = stylesOf(drawing)
  const said = (name) => (other ? styles.get(other, name) : undefined)
  const size = length(said('font-size')) ?? Number(number(Math.max(1, view.height / 6), view.height < 60 ? 1 : 0))
  const into = homeOf(drawing)
  const around = { fill: styles.get(into, 'fill'), stroke: styles.get(into, 'stroke') }
  const others = { ...around, ...lookFor(drawing, { ...brush, last: other?.key ?? brush.last, into }) }
  const ink = [around.stroke === 'none' ? null : said('fill'), others.fill, others.stroke].find((one) => one && one !== 'none' && !/^url/.test(one)) ?? 'currentColor'
  const paint = { ...(ink === around.fill ? {} : { fill: ink }), ...(around.stroke === 'none' ? {} : { stroke: 'none' }) }
  const digits = digitsFor(Math.max(view.width, view.height))
  const [key] = add(draft, `<text x="${number(x, digits)}" y="${number(y, digits)}" font-family="${quoted(said('font-family') || 'sans-serif')}" font-size="${size}"${attributes(paint)}>${escaped(text)}</text>`, { into: into.key })
  return key
}
