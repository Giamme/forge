// paint-press.js: what one press of a hand that paints does (painting.js): it fills a part of the body, or puts a picture or
// words on it; and taking up how the body looks at a place.
import { flatOf } from '../paint/flat.js'
import { READY_LABELS, through } from './paint-tools.js'
import { digitsFor, shortly, tidied } from './sculpting.js'

const mirrored = ({ mirror }) => (mirror.length ? { mirror: [...mirror] } : {})

// PRESSES has them by the tool: each gets the hand, the place that was pressed, and how far the brush reaches there.
export const PRESSES = {
  fill({ own, held, ways, works, erases }, hit) {
    const at = shortly(hit.at, 4)
    const near = ways.chosen
    const select = { all: null, side: { side: at }, part: { part: at }, face: { near: at }, picked: near?.name === held.name && near.key === held.key ? near.choice : null }[own.scope]
    if (own.scope === 'picked' && !select) throw new Error('Pick faces in Mesh first, then come back to fill them')
    const title = `Fill ${own.scope === 'all' ? held.name : `a part of ${held.name}`}`
    if (works.masks) works.addMask(works.one, { by: 'select', select: select ?? { all: true }, how: erases ? 'less' : 'plus' }, title)
    else works.addPaint({ kind: 'fill', ...through(own), ...(select ? { select } : {}) }, title)
  },
  decal({ own, held, works }, hit, radius) {
    if (!own.file) throw new Error('Choose a picture first, or drop one on the body')
    works.addPaint({ kind: 'decal', file: own.file, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius * 2), ...mirrored(own), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }, `Picture on ${held.name}`)
  },
  text({ own, held, works }, hit, radius) {
    if (!own.text.trim()) throw new Error('Write the words first, in the strip above the view')
    works.addPaint({ kind: 'text', text: own.text, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius), ...(own.font === 'block' ? {} : { font: own.font }), ...through(own), ...mirrored(own) }, `Words on ${held.name}`)
  },
  // What is on it is then written in its layer, which is picked.
  label({ own, held, works }, hit, radius) {
    const { rows, sign, own: looks } = READY_LABELS[own.label]
    works.addPaint({ kind: 'label', rows, at: shortly(hit.at, digitsFor(radius)), size: tidied(radius * 2), ...(sign ? { sign } : {}), ...looks, ...mirrored(own), ...(own.opacity === 1 ? {} : { opacity: own.opacity }) }, `Label on ${held.name}`)
  },
}

// lookAt is how a body looks at a place, as a brush would have it: its colour, and how rough and how much metal it is there.
export function lookAt(held, place) {
  const spot = (map) => {
    const { made, data, size, byte, plain } = held.sheet(map) ?? {}
    if (!data) return plain?.startsWith('rgb') ? [Number(/\d+/.exec(plain)[0])] : plain
    const [u, v] = flatOf(made).to(place)
    const i = (Math.min(size - 1, Math.floor(v * size)) * size + Math.min(size - 1, Math.floor(u * size))) * 4
    return byte === null ? `#${[...data.subarray(i, i + 3)].map((n) => n.toString(16).padStart(2, '0')).join('')}` : [data[i + byte]]
  }
  const [color, rough, metal] = ['colour', 'roughness', 'metalness'].map(spot)
  const part = (one) => (one ? Math.round((one[0] / 255) * 100) / 100 : null)
  return { ...(color ? { color } : {}), roughness: part(rough), metalness: part(metal) }
}
