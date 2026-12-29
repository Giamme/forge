// flip.js: what is picked as a mirror shows it, left to right or top to bottom, in its place. Several things that stand free
// change sides among them, as one drawing would.
import { union } from '../~kit/snap.js'
import { shift } from '../doc/box.js'
import { unsaid } from '../doc/style.js'
import { shown } from './boxes.js'
import { tops } from './studio.js'
import { dressed } from './turning.js'

// Along each axis: where a box starts, how large it is, which part of scale mirrors it, and where a matrix has the way it moves.
const AXES = { x: { from: 'x', size: 'width', part: 0, moves: 4 }, y: { from: 'y', size: 'height', part: 1, moves: 5 } }

export function flip(studio, axis) {
  const { from, size, part, moves } = AXES[axis]
  const items = shown(studio, tops(studio.items)).map((item) => ({ ...item, held: studio.hold(item) }))
  const all = union(items.map(({ view, key }) => view.box(key)))
  const isFree = items.every(({ held }) => held.free)
  return studio.act(`Flip ${items.length === 1 ? studio.called(items[0]) : `${items.length} things`}`, (draft) => {
    for (const item of items) {
      const { held, view, key } = item
      const { scale = 'none', rotate, transform } = view.style(key)
      const [x = 1, y = x] = scale === 'none' ? [] : scale.split(' ').map(Number)
      const to = [x, y].map((n, i) => (i === part ? -n : n))
      const turned = parseFloat(rotate)
      // One that is turned leans the other way in a mirror.
      dressed(studio, draft, item, { scale: to.every((n) => n === 1) ? unsaid(held, 'scale', 'none') : to.join(' '), ...(turned && { rotate: `${-turned}deg` }) })
      if (!isFree) continue
      const across = 2 * all[from] + all[size] - 2 * held.box[from] - held.box[size]
      // What transform moves a thing by goes the other way in the mirror, too: that is taken back.
      const moved = Number(/^matrix\((.+)\)$/.exec(transform)?.[1].split(',')[moves]) || 0
      shift(draft, held, { [axis]: Math.round(across - 2 * to[part] * moved) })
    }
  })
}
