// rulers.js: the rulers along the top and the left of the canvas, and the guides that are pulled out of them.
// A ruler counts from the corner of the frame that something is picked on, and marks how far that reaches. A
// guide is of a frame (doc/guides.js): what is moved or drawn there lines up with it.
import { html, nothing, svg } from '../~kit/html.js'
import { snap } from '../~kit/snap.js'
import { guidesOf, setGuides } from '../doc/guides.js'
import { elements } from '../doc/markup.js'
import { edges } from './columns.js'

const WIDE = 20 // px a ruler takes of the canvas
const APART = 60 // px between two of its numbers, at least
const REACH = 5 // px from which a guide snaps to an edge
const SIZES = { x: 'width', y: 'height' }
const other = (axis) => (axis === 'x' ? 'y' : 'x')

// stepOf is how far apart a ruler's numbers are on the board: 1, 2 or 5 times a power of ten.
export function stepOf(zoom) {
  const least = APART / zoom
  const ten = 10 ** Math.floor(Math.log10(least))
  return Math.max(1, [1, 2, 5, 10].map((n) => n * ten).find((n) => n >= least))
}

// marksOf are the marks of a ruler over a stretch of the board that begins at from: {at, n}, at in px of the
// view, n the number that stands there, or null. zero is the place on the board it counts from.
export function marksOf({ from, length, zero, zoom }) {
  const step = stepOf(zoom)
  const small = Math.max(1, step / 10)
  const marks = []
  for (let i = Math.ceil((from - zero) / small); i * small <= from + length - zero; i++) marks.push({ at: (zero + i * small - from) * zoom, n: (i * small) % step ? null : i * small })
  return marks
}

// rulers draws them, over all else on the canvas.
export function rulers(canvas) {
  const { studio, stage } = canvas
  const ids = new Set(studio.picked.map((item) => item.frame))
  const frame = ids.size === 1 ? studio.board.frame([...ids][0]) : null
  const box = canvas.around()
  return html`${['x', 'y'].map((axis) => ruler(canvas, axis, { zero: frame?.[axis] ?? 0, box, seen: stage.seen(), zoom: stage.at.zoom }))}<i class="ruler-corner"></i>`
}

const sharp = (at) => Math.round(at) + 0.5

function ruler(canvas, axis, { zero, box, seen, zoom }) {
  const ends = box ? [box[axis], box[axis] + box[SIZES[axis]]].map((place) => ({ at: (place - seen[axis]) * zoom, n: Math.round(place - zero) })) : []
  const marks = marksOf({ from: seen[axis], length: seen[SIZES[axis]], zero, zoom })
  const line = ({ at, n }) => (axis === 'x' ? `M${sharp(at)} ${WIDE}v${n === null ? -4 : -8}` : `M${WIDE} ${sharp(at)}h${n === null ? -4 : -8}`)
  // Down the side the numbers stand turned, as on a yardstick.
  const words = ({ at, n }, on) => svg`<text ?data-on=${on} transform=${axis === 'x' ? `translate(${sharp(at) + 3} 10)` : `translate(10 ${sharp(at) - 3}) rotate(-90)`}>${n}</text>`
  // A number gives way to those of what is picked.
  const free = ({ at, n }) => n !== null && ends.every((end) => Math.abs(end.at - at) > 30)
  return html`<svg class="ruler" data-axis=${axis} aria-hidden="true" data-tip=${canvas.studio.readOnly ? nothing : 'Drag out a guide'} @pointerdown=${(event) => pull(canvas, event, other(axis))}>
    ${ends.length ? svg`<path class="reach" d=${axis === 'x' ? `M${ends[0].at} 0H${ends[1].at}V${WIDE}H${ends[0].at}Z` : `M0 ${ends[0].at}V${ends[1].at}H${WIDE}V${ends[0].at}Z`} />` : nothing}
    <path d=${marks.map(line).join('')} />
    ${marks.filter(free).map((mark) => words(mark, false))}
    ${ends.map((end, i) => (i && ends[1].at - ends[0].at < 24 ? nothing : words(end, true)))}
    <path class="here" d=${axis === 'x' ? `M0 0V${WIDE}` : `M0 0H${WIDE}`} />
  </svg>`
}

// point marks on the rulers where the pointer is; null when it left.
export function point(canvas, event) {
  const lines = canvas.layer.querySelectorAll('.ruler > .here')
  if (!lines.length) return
  const { left, top } = canvas.el.getBoundingClientRect()
  for (const line of lines) {
    const x = line.parentNode.dataset.axis === 'x'
    line.style.display = event ? 'block' : ''
    if (event) line.style.transform = x ? `translateX(${sharp(event.clientX - left)}px)` : `translateY(${sharp(event.clientY - top)}px)`
  }
}

// ---- guides

// guides draws those of some frames, each to take and move.
export function guides(canvas, frames) {
  const { gesture, readOnly } = canvas.studio
  const line = (frame, axis, at) => {
    const spot = canvas.screen({ x: frame.x, y: frame.y, width: frame.width, height: frame.height, [axis]: frame[axis] + at, [SIZES[axis]]: 0 })
    const held = gesture?.guide && gesture.guide.frame === frame.id && gesture.guide.axis === axis && gesture.guide.at === at
    return html`<i class="rule" data-axis=${axis} ?data-on=${held} ?data-still=${readOnly} style="transform: translate(${spot.x}px, ${spot.y}px); ${SIZES[other(axis)]}: ${spot[SIZES[other(axis)]]}px" @pointerdown=${(event) => pull(canvas, event, axis, { frame: frame.id, at })}></i>`
  }
  return frames.flatMap((frame) => ['x', 'y'].flatMap((axis) => guidesOf(frame)[axis].map((at) => line(frame, axis, at))))
}

// rulesOf are a frame's guides, and the edges of its columns, as boxes on the board, for things to line up with; none while
// they do not show.
export const rulesOf = (studio, frame) => [
  ...edges(studio, frame),
  ...(studio.rulers ? ['x', 'y'] : []).flatMap((axis) => guidesOf(frame)[axis].map((at) => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height, [axis]: frame[axis] + at, [SIZES[axis]]: 0 }))),
]

// pull drags a guide for places along an axis: a new one out of a ruler, or was, {frame, at}, one that is there.
// It is of the frame it is over: let go beside the frames, or back on the ruler, it is none.
function pull(canvas, event, axis, was = null) {
  const { studio, stage } = canvas
  if (event.button !== 0 || studio.readOnly) return
  event.stopPropagation()
  canvas.pressed = { guide: true }
  const mine = new Map(studio.board.frames.map((frame) => [frame.id, guidesOf(frame)]))
  if (was) mine.get(was.frame)[axis] = mine.get(was.frame)[axis].filter((at) => at !== was.at)
  const near = new Map()
  let last = null
  let now = null
  canvas.drag(event, {
    cursor: axis === 'x' ? 'ew-resize' : 'ns-resize',
    pans: false,
    move: ({ to, event: at, free }) => {
      const edge = canvas.el.getBoundingClientRect()
      const back = (axis === 'x' ? at.clientX - edge.left : at.clientY - edge.top) < WIDE
      const frame = back ? null : canvas.frameAt(to)
      last = studio.board.draft()
      if (was) setGuides(last, was.frame, mine.get(was.frame))
      now = null
      if (frame) {
        if (!near.has(frame.id)) near.set(frame.id, edgesOf(canvas, frame))
        const by = free ? 0 : snap({ ...to, width: 0, height: 0 }, near.get(frame.id), REACH / stage.at.zoom, { [axis]: [0, 0.5] })[axis]
        now = { frame: frame.id, axis, at: Math.round(to[axis] + by - frame[axis]) }
        const said = mine.get(frame.id)
        setGuides(last, frame.id, { ...said, [axis]: [...said[axis], now.at] })
      }
      studio.show(last)
      const seen = stage.seen()
      const cross = other(axis)
      studio.gesture = {
        carries: true,
        guide: now,
        lines: now || back ? [] : [{ axis, at: to[axis], from: seen[cross], to: seen[cross] + seen[SIZES[cross]] }],
        tag: { at: to, off: !now, words: now ? String(now.at) : was ? 'Let go to take it away' : 'Let it go on a frame' },
      }
    },
    drop: () => studio.commit(last, now ? `${was ? 'Move' : 'Set'} a guide` : 'Take a guide away'),
  })
}

// edgesOf are the boxes that a guide snaps to: the frame, what stands in its page, and what is picked there.
function edgesOf(canvas, frame) {
  const view = canvas.viewOf(frame.id)
  const keys = [...(view.page ? elements(view.page.body) : []).map((node) => node.key), ...canvas.studio.items.filter((item) => item.frame.id === frame.id).map((item) => item.key)]
  return [frame, ...keys.map((key) => view.box(key)).filter((box) => box?.width && box.height).map((box) => ({ ...box, x: box.x + frame.x, y: box.y + frame.y }))]
}
