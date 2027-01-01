// sheet.js: a model as others are shown it: some views of it side by side, each lit from the same side, with a thin frame, a
// caption and what it is called. The page and the tool export make the same (files.js, ai/tools.js).
import { poseOf } from '../anim/pose.js'
import { Space } from '../ai/place.js'
import { RAD, boxSize, clamp, isNothing } from '../geo/vec.js'
import { roomFor, pictured, sidesFor } from '../ai/look.js'
import { VIEWS } from './eye.js'
import { World } from './world.js'

export const SHOWN = ['corner', 'front', 'right'] // what a sheet shows when nobody says what
export const MOST = 9 // views on one
const [WIDE, WIDEST] = [1920, 4096] // dots across
const GAP = 3
const LIFT = 6 // degrees from which a front is seen, so that it stands on a floor and not on a line
const SAMPLES = { soft: 24, card: 128 } // of how many pictures each is the mean

const FONT = '"Barlow", "DIN Alternate", "Roboto", "Helvetica Neue", "Segoe UI", system-ui, sans-serif'
const LINE = 'rgba(226, 232, 230, 0.34)'

// shotsOf are the pictures of a sheet: each of views is the name of a side or of a camera, or { turn, lift, at, wide, from, blur,
// caption } for one of its own.
export function shotsOf(scene, views, { user = null } = {}) {
  return views.map((view) => {
    if (typeof view !== 'string') {
      const { caption = '', ...from } = view
      return { caption, view: { ...(from.at || from.wide ? { blur: 0.35 } : {}), ...from } }
    }
    const [shot] = sidesFor(scene, [view], { user })
    const side = VIEWS[shot.caption]
    return side ? { caption: side.label.replace(/^From a /, ''), view: { ...shot.view, ...(side.lift ? {} : { lift: LIFT }) } } : shot
  })
}

// shapeOf is how wide a picture has to be for its height, for a thing to fill it from some sides.
export function shapeOf(points, shots) {
  const shapes = shots.flatMap(({ view }) => {
    if (typeof view === 'string' || view.at || view.wide || view.from || view.target) return []
    const [a, b] = [(view.turn ?? 34) * RAD, (view.lift ?? 22) * RAD]
    const ends = [Infinity, -Infinity, Infinity, -Infinity]
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i], points[i + 1], points[i + 2]]
      const across = x * Math.cos(a) - z * Math.sin(a)
      const up = -x * Math.sin(a) * Math.sin(b) + y * Math.cos(b) - z * Math.cos(a) * Math.sin(b)
      ends[0] = Math.min(ends[0], across)
      ends[1] = Math.max(ends[1], across)
      ends[2] = Math.min(ends[2], up)
      ends[3] = Math.max(ends[3], up)
    }
    return [(ends[1] - ends[0]) / Math.max(ends[3] - ends[2], 1e-9)]
  })
  const mean = shapes.length ? Math.exp(shapes.reduce((sum, n) => sum + Math.log(Math.max(n, 1e-3)), 0) / shapes.length) : 1.3
  return clamp(mean, 0.6, 1.5)
}

// litFor is a scene in the light of a sheet: its own, or a dark studio where it says none; light is another one.
export function litFor(scene, light = null) {
  const { world = {} } = scene
  if (!light && Object.keys(world).length) return scene
  const { ground: _ground, background: _background, ...rest } = world // these went with the light that it had
  return { ...scene, world: { ...rest, light: light ?? 'dark' } }
}

// sheetOf makes one: { canvas, shots, tiles }. tools is { painter, builder, pictures }, with all ready for the scene. captions, frame
// and facts say whether each is written; title is what stands under the first picture; light is that of litFor.
export function sheetOf(tools, own, { light = null, views = SHOWN, user = null, width = WIDE, height = null, title = '', captions = true, frame = true, facts = true, samples = tools.painter.soft ? SAMPLES.soft : SAMPLES.card } = {}) {
  if (!views.length || views.length > MOST) throw new Error(`a sheet has 1 to ${MOST} views, not ${views.length}`)
  const scene = litFor(own, light)
  const shots = shotsOf(scene, views, { user })
  const { points, size, triangles } = aboutOf(tools, scene)
  const across = shots.length <= 3 ? shots.length : shots.length === 4 ? 2 : 3
  const rows = Math.ceil(shots.length / across)
  const w = Math.floor((Math.min(width, WIDEST) - GAP * (across - 1)) / across)
  const h = height ? Math.floor((Math.min(height, WIDEST) - GAP * (rows - 1)) / rows) : Math.round(w / shapeOf(points, shots))
  const room = { ...roomFor(scene.world ?? {}), between: '#6d7270' }
  const last = shots.length - 1
  const over = (paper, { w: wide, h: high, caption, i }) => {
    const k = Math.min(wide, high) / 640
    if (frame) framed(paper, wide, high, k)
    const [left, top] = [frame ? 0.045 * wide + 11 * k : 14 * k, frame ? 0.03 * high + 27 * k : 26 * k]
    if (captions && caption) told(paper, caption.toUpperCase(), left, top, { k, room })
    if (i === 0 && title) told(paper, title.toUpperCase(), left, high - top + 14 * k, { k, room })
    if (i === last && facts && size) told(paper, `${size}  ·  ${triangles} triangles`, wide - left, high - top + 14 * k, { k: k * 0.8, room, end: true })
  }
  const made = pictured(tools, scene, shots, { width: w, height: h, across, gap: GAP, margin: frame || captions ? 0.21 : 0.12, room, samples, latest: 20_000, over })
  return { canvas: made.canvas, shots, tiles: made.tiles }
}

// aboutOf is what a sheet has to know of a model: places on its surface, its size in words, and its triangles.
function aboutOf({ painter, builder, pictures }, scene) {
  const world = new World(builder, { patch: painter.patch, picture: (...of) => pictures.texture(...of) })
  try {
    world.show(scene, {})
    world.pose(poseOf(scene))
    const box = world.boxOf()
    if (isNothing(box)) return { points: [], size: '', triangles: 0 }
    const long = boxSize(new Space(scene, builder).around(scene.objects.filter((one) => !one.hidden).map((one) => one.name))) // as every answer tells it
    const digits = Math.max(...long) < 1 ? 3 : 2
    return { points: world.pointsOf(), size: `${long.map((n) => Number(n.toFixed(digits))).join(' × ')} m`, triangles: world.count().triangles.toLocaleString('en') }
  } finally {
    world.dispose()
  }
}

function told(paper, text, x, y, { k, room, end = false }) {
  paper.font = `500 ${Math.round(19 * k)}px ${FONT}`
  paper.letterSpacing = `${(0.9 * k).toFixed(2)}px`
  paper.textAlign = end ? 'right' : 'left'
  paper.fillStyle = room.ink
  paper.globalAlpha = 0.78
  paper.fillText(text, x, y)
  paper.globalAlpha = 1
  paper.textAlign = 'left'
  paper.letterSpacing = '0px'
}

// framed draws a frame as on a drawing board: four thin lines that run a little past their corners, and a tick in the middle of each.
function framed(paper, w, h, k) {
  const [x0, x1, y0, y1] = [0.045 * w, 0.955 * w, 0.03 * h, 0.97 * h].map((n) => Math.round(n) + 0.5)
  const [past, tick] = [9 * k, 7 * k]
  const [cx, cy] = [Math.round(w / 2) + 0.5, Math.round(h / 2) + 0.5]
  paper.strokeStyle = LINE
  paper.lineWidth = Math.max(1, k)
  paper.beginPath()
  const line = (...at) => (paper.moveTo(at[0], at[1]), paper.lineTo(at[2], at[3]))
  for (const y of [y0, y1]) line(x0 - past, y, x1 + past, y)
  for (const x of [x0, x1]) line(x, y0 - past, x, y1 + past)
  for (const y of [y0, y1]) line(cx, y - tick, cx, y + tick)
  for (const x of [x0, x1]) line(x - tick, cy, x + tick, cy)
  paper.stroke()
}
