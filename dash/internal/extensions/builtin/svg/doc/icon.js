// icon.js: an icon of the set (~kit/lucide.js) in a style of one's own: as large, with lines as wide, with such ends and
// corners and in that colour.
import { number, plain } from '../geo/number.js'
import { Draft, Drawing } from './drawing.js'
import { rescale } from './edit.js'

const BOX = 24 // what they are drawn in
const MOST = 128 // a folder whose drawings are larger holds no icons
export const OWN = { width: BOX, height: BOX, lines: 2, ends: 'round', corners: 'round', paint: 'currentColor' } // how they are drawn

const scaleOf = ({ width, height }) => Math.min(width, height) / BOX
// linesFor is how wide their lines are at a size, as they are drawn.
export const linesFor = (size) => plain(OWN.lines * scaleOf(size))

// styleOf is how a family's icons look, as far as an icon of lines can: what the family does not say is their own.
export function styleOf(set) {
  const { size, lines, ends, corners, paint } = set?.shared ?? {}
  const [width, height] = size?.value.split(' × ').map(Number) ?? []
  const box = width > 0 && height > 0 && Math.max(width, height) <= MOST ? { width, height } : { width: BOX, height: BOX }
  return {
    ...box,
    lines: Number(lines?.value) || Number(linesFor(box)),
    ends: ends?.value ?? OWN.ends,
    corners: corners?.value ?? OWN.corners,
    paint: paint && paint.value !== 'currentcolor' ? paint.value : OWN.paint,
  }
}

const inks = (drawing, paint) => (paint === OWN.paint ? drawing : drawing.replaceAll(OWN.paint, paint))

// shownAs is an icon in a style, to look at: made at once, for a wall of them.
export const shownAs = (drawing, style) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOX} ${BOX}" fill="none" stroke="${style.paint}" stroke-width="${number(style.lines / scaleOf(style), 3)}" stroke-linecap="${style.ends}" stroke-linejoin="${style.corners}">${inks(drawing, style.paint)}</svg>`

// writtenAs is the same as a file: its numbers are those of its size, and it says whose it is.
export function writtenAs(drawing, style, licence) {
  const { width, height, lines, ends, corners, paint } = style
  const parts = inks(drawing, paint).match(/<[^>]+>/g) ?? []
  const draft = new Draft(new Drawing(`${licence ? `<!-- @license ${licence} -->\n` : ''}<svg xmlns="http://www.w3.org/2000/svg" width="${BOX}" height="${BOX}" viewBox="0 0 ${BOX} ${BOX}" fill="none" stroke="${paint}" stroke-width="${OWN.lines}" stroke-linecap="${ends}" stroke-linejoin="${corners}">\n${parts.map((part) => `  ${part}\n`).join('')}</svg>\n`))
  if (width !== BOX || height !== BOX) rescale(draft, { width, height })
  draft.do((change, { root }) => change.set(root, 'stroke-width', number(lines, 3)))
  return draft.drawing.text
}
