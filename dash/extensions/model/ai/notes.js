// notes.js: what is written on a picture for an AI: the names of objects beside them, numbers at places of a surface, and
// how large something is.
import { find, walk } from '../doc/scene.js'
import { dot, isNothing, boxCentre } from '../geo/vec.js'
import { Vector3 } from '../vendor/three.js'
import { clip as cut, plain } from './words.js'

const NAMED = 36 // objects whose names one picture has room for

// onto is where a place of the scene is in a picture: { x, y }, or null when it lies behind the eye.
export function onto(camera, [x, y, z], { w, h }) {
  const p = new Vector3(x, y, z).project(camera)
  return p.z < 1 && p.z > -1 ? { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h } : null
}

// rayOf is what lies behind a dot of a picture: { from, way }.
export function rayOf(camera, x, y, { w, h }) {
  const at = (z) => new Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, z).unproject(camera).toArray()
  const [from, to] = [at(-1), at(0.5)]
  const way = to.map((n, k) => n - from[k])
  const long = Math.hypot(...way)
  return { from, way: way.map((n) => n / long) }
}

// namesFor are the objects that are told by name: those asked for and what lies in them, else all that have a body,
// and the groups in their place where that would be too many.
export function namesFor(scene, world, fit) {
  const bodies = []
  const all = fit ? { objects: fit.map((name) => find(scene, name)?.object).filter(Boolean) } : scene
  walk(all, (object) => {
    if (object.hidden) return false
    if (world.nodes.has(object.name) && (object.join || object.shape)) bodies.push(object.name)
    return !object.join
  })
  if (bodies.length <= NAMED) return bodies
  const tops = []
  walk(all, (object, _, depth) => {
    if (object.hidden || !world.nodes.has(object.name)) return false
    if (depth === 1 || !object.children) tops.push(object.name)
    return depth < 1
  })
  return tops.slice(0, NAMED)
}

// named writes names at both sides of a picture, each with a line to the middle of what it is the name of.
export function named(paper, world, eye, names, { w, h, room }) {
  const camera = eye.camera
  const at = names
    .map((name) => {
      const box = world.boxOf([name])
      if (isNothing(box)) return null
      const at = onto(camera, boxCentre(box), { w, h })
      return at && { name, ...at }
    })
    .filter((one) => one && one.x > 0 && one.x < w && one.y > 0 && one.y < h)
  const middle = at.length ? at.reduce((sum, one) => sum + one.x, 0) / at.length : w / 2
  const sides = [at.filter((one) => one.x < middle), at.filter((one) => one.x >= middle)]
  // Neither side has many more than the other.
  while (sides[0].length > sides[1].length + 3) sides[1].push(sides[0].splice(sides[0].indexOf(sides[0].reduce((a, b) => (b.x > a.x ? b : a))), 1)[0])
  while (sides[1].length > sides[0].length + 3) sides[0].push(sides[1].splice(sides[1].indexOf(sides[1].reduce((a, b) => (b.x < a.x ? b : a))), 1)[0])
  sides.forEach((list, side) => {
    list.sort((a, b) => a.y - b.y)
    const step = Math.min(22, (h - 60) / Math.max(list.length, 1))
    const rows = list.map(({ y }) => y)
    // Each keeps its height where it can, and makes room for its neighbours where it cannot.
    for (let i = 1; i < rows.length; i++) rows[i] = Math.max(rows[i], rows[i - 1] + step)
    const over = Math.max(0, (rows.at(-1) ?? 0) - (h - 16))
    if (over) for (let i = rows.length - 1, low = h - 16; i >= 0; i--, low -= step) rows[i] = Math.min(rows[i], low)
    for (let i = 0, top = 40; i < rows.length; i++, top += step) rows[i] = Math.max(rows[i], top)
    list.forEach(({ name, x, y }, i) => {
      const text = cut(name, 26)
      paper.font = `500 13px ${FONT}`
      const from = side ? w - 14 - paper.measureText(text).width : 14
      const edge = side ? from - 5 : from + paper.measureText(text).width + 5
      paper.strokeStyle = room.back
      paper.lineWidth = 3.5
      line(paper, edge, rows[i], x, y)
      paper.strokeStyle = room.ink
      paper.lineWidth = 1
      line(paper, edge, rows[i], x, y)
      paper.fillStyle = room.ink
      paper.beginPath()
      paper.arc(x, y, 2.6, 0, Math.PI * 2)
      paper.fill()
      written(paper, text, from, rows[i] + 4.5, { room, size: 13 })
    })
  })
}

const FONT = 'Inter, system-ui, sans-serif'
function line(paper, ax, ay, bx, by) {
  paper.beginPath()
  paper.moveTo(ax, ay)
  paper.lineTo(bx, by)
  paper.stroke()
}

export function written(paper, text, x, y, { room, size, bold }) {
  paper.font = `${bold ? 600 : 500} ${size}px ${FONT}`
  paper.lineJoin = 'round'
  paper.lineWidth = 4
  paper.strokeStyle = room.back
  paper.strokeText(text, x, y)
  paper.fillStyle = room.ink
  paper.fillText(text, x, y)
}

// ---- numbers at places

// placesSeen are places spread over what is seen in a picture: [{ x, y, hit }], from top to bottom. reach (surface.js) says
// what a ray meets. Each is as far from the others as it goes, and none is on a face that hardly shows.
const RAYS = 44 // across a picture
export function placesSeen(reach, camera, { w, h }, count) {
  const step = Math.max(w, h) / RAYS
  const all = []
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) {
      const { from, way } = rayOf(camera, x, y, { w, h })
      const hit = reach.meet(from, way)
      if (hit) all.push({ x, y, hit, faces: Math.abs(dot(hit.looks, way)) })
    }
  }
  const good = all.filter((one) => one.faces > 0.3)
  const from = good.length >= count ? good : all
  if (!from.length) return []
  const middle = [w / 2, h / 2]
  const picked = [from.reduce((a, b) => (Math.hypot(a.x - middle[0], a.y - middle[1]) <= Math.hypot(b.x - middle[0], b.y - middle[1]) ? a : b))]
  const far = from.map((one) => Math.hypot(one.x - picked[0].x, one.y - picked[0].y))
  while (picked.length < count) {
    const best = far.indexOf(Math.max(...far))
    if (far[best] < Math.max(26, step)) break // no room for another number
    picked.push(from[best])
    from.forEach((one, i) => (far[i] = Math.min(far[i], Math.hypot(one.x - from[best].x, one.y - from[best].y))))
  }
  const row = h / 12
  return picked.sort((a, b) => Math.floor(a.y / row) - Math.floor(b.y / row) || a.x - b.x)
}

export function numbered(paper, places, room) {
  for (const { x, y, n } of places) {
    paper.beginPath()
    paper.arc(x, y, 4, 0, Math.PI * 2)
    Object.assign(paper, { fillStyle: room.mark, strokeStyle: room.back, lineWidth: 2 })
    paper.stroke()
    paper.fill()
    written(paper, String(n), x + 6, y - 5, { room, size: 14, bold: true })
  }
}

// ---- how large it is

// rulersFor are the lines beside a box that say its three sizes, where they are seen: [{ a, b, text, out }], a and b in the
// picture and out the way from the box.
export function rulersFor(camera, box, { w, h }) {
  const middle = onto(camera, boxCentre(box), { w, h })
  if (!middle) return []
  return [0, 1, 2].flatMap((axis) => {
    const [u, v] = [0, 1, 2].filter((k) => k !== axis)
    const sides = [0, 1, 2, 3].flatMap((i) => {
      const at = (end) => {
        const p = [0, 0, 0]
        Object.assign(p, { [axis]: box[end][axis], [u]: box[i & 1 ? 'max' : 'min'][u], [v]: box[i & 2 ? 'max' : 'min'][v] })
        return onto(camera, p, { w, h })
      }
      const [a, b] = [at('min'), at('max')]
      return a && b ? [{ a, b, long: Math.hypot(b.x - a.x, b.y - a.y), off: Math.hypot((a.x + b.x) / 2 - middle.x, (a.y + b.y) / 2 - middle.y), low: (a.y + b.y) / 2 }] : []
    })
    // The side that is furthest out in the picture; of two alike the lower one, as people write it.
    const [best] = sides.sort((p, q) => q.off + q.low * 0.02 - (p.off + p.low * 0.02))
    if (!best || best.long < 28) return []
    const { a, b, long } = best
    const across = { x: (b.y - a.y) / long, y: (a.x - b.x) / long }
    const sign = (a.x + b.x) / 2 - middle.x === 0 && (a.y + b.y) / 2 - middle.y === 0 ? 1 : Math.sign(across.x * ((a.x + b.x) / 2 - middle.x) + across.y * ((a.y + b.y) / 2 - middle.y)) || 1
    return [{ a, b, out: { x: across.x * sign, y: across.y * sign }, text: `${plain(box.max[axis] - box.min[axis])} m` }]
  })
}

export function ruled(paper, rulers, { w, h, room }) {
  for (const { a, b, out, text } of rulers) {
    const [p, q] = [a, b].map(({ x, y }) => ({ x: x + out.x * 16, y: y + out.y * 16 }))
    for (const [colour, width] of [[room.back, 4], [room.mark, 1.6]]) {
      Object.assign(paper, { strokeStyle: colour, lineWidth: width })
      line(paper, p.x, p.y, q.x, q.y)
      for (const { x, y } of [p, q]) line(paper, x - out.x * 6, y - out.y * 6, x + out.x * 6, y + out.y * 6)
    }
    paper.font = `600 14px ${FONT}`
    const wide = paper.measureText(text).width
    // Beside the line on its outer side, or on the inner one where the picture ends.
    const beside = (way) => (p.x + q.x) / 2 + way * 12 - (way < -0.4 ? wide : way > 0.4 ? 0 : wide / 2)
    const fits = (at) => at >= 6 && at + wide <= w - 6
    const x = fits(beside(out.x)) ? beside(out.x) : Math.min(w - wide - 6, Math.max(6, beside(-out.x)))
    written(paper, text, x, Math.min(h - 6, Math.max(38, (p.y + q.y) / 2 + out.y * 12 + (out.y > 0.4 ? 12 : out.y < -0.4 ? 0 : 5))), { room, size: 14, bold: true })
  }
}
