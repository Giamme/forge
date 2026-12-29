// cursor.js: the arrows over what is sized or turned by hand, for a page with a canvas:
// import { sizing, turning } from './~kit/cursor.js'. They lean as the thing does.

const WAYS = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 }
const SIZING = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize']
const within = (n, all) => ((n % all) + all) % all

// sizing is the arrow for a side of a box, 'e', or a corner of it, 'ne', where that is turned by so many degrees.
export const sizing = (side, by = 0) => SIZING[within(Math.round((WAYS[side] + by) / 45), 4)]

// turning is the one for a corner that the box is turned at: an arc around it. Where a browser draws no such picture it is
// the arrow that comes nearest.
const ARC = 'M5 15.5a8.4 8.4 0 0 1 14 0M4.6 10.6l.4 4.9 4.8-.9M19.4 10.6l-.4 4.9-4.8-.9'
const drawn = new Map()
export function turning(corner, by = 0) {
  const at = within(Math.round((WAYS[corner] + 90 + by) / 15) * 15, 360)
  if (!drawn.has(at)) {
    const line = (color, width) => `<path d="${ARC}" stroke="${color}" stroke-width="${width}"/>`
    const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${at} 12 12)">${line('#fff', 4.5)}${line('#111', 1.8)}</g></svg>`
    drawn.set(at, `url("data:image/svg+xml,${encodeURIComponent(picture)}") 12 12, alias`)
  }
  return drawn.get(at)
}
