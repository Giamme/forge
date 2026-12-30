// look.js: pictures of a model for an AI: from some sides, at some moments of a clip, of some of its objects, or with
// their names beside them, together on one sheet. It is the page's own painter that takes them.
import { poseOf } from '../anim/pose.js'
import { filled } from '../doc/fields.js'
import { CAMERA, find, kindOf, walk } from '../doc/scene.js'
import { RAD, boxCentre, dot, isNothing, sub } from '../geo/vec.js'
import { Vector3 } from '../vendor/three.js'
import { START, VIEWS, Eye, fitting, seenBy } from '../view/eye.js'
import { World } from '../view/world.js'
import { Space } from './place.js'
import { clip as cut } from './words.js'

const GAP = 6 // between two pictures of a sheet
const NAMED = 36 // objects whose names one picture has room for

// How large one of so many is, and how many stand side by side.
const TILES = [[1, 1024, 768, 1], [2, 640, 560, 2], [3, 480, 460, 3], [4, 640, 480, 2], [6, 512, 400, 3], [9, 460, 345, 3], [12, 380, 300, 4]] // prettier-ignore

// What a picture for an AI stands on: light, or dark where the scene has little light of its own.
const ROOMS = {
  light: { back: '#dfe2dd', grid: '#8b938c', floor: '#d6dad4', pool: '#ffffff', light: 0.55, picked: '#1c4fd8', pointed: '#1c4fd8', ink: '#141a16' },
  dark: { back: '#191e1c', grid: '#5b665f', floor: '#7d8581', pool: '#c9d4ce', light: 0.09, picked: '#8ab4f8', pointed: '#8ab4f8', ink: '#f2f4f1' },
}
export const roomFor = ({ light = 'studio', strength = 1 }) => (light === 'night' || light === 'none' || strength < 0.35 ? ROOMS.dark : ROOMS.light)

// sheet takes pictures of a scene, all on one canvas. tools is { painter, builder, pictures }, with all ready for the
// scene. Each shot is { caption, view: { turn, lift, … } or the name of a camera, clip, time, fit }. fit are the objects
// that fill a picture, of one shot or of all, only has just those shown, names writes the objects' names beside them, and
// clear leaves out what is behind them. bones shows those of true or of some names over all else, and weights whose a skin is:
// "all", or how much one bone holds; both also of one shot.
export function sheet({ painter, builder, pictures }, scene, shots, { mode = 'material', fit = null, only = false, names = false, width, height, grid = false, clear = false, bones = null, weights = null, room = roomFor(scene.world) } = {}) {
  const [, wide, high, across] = TILES.find(([most]) => shots.length <= most) ?? TILES.at(-1)
  const [w, h] = [width ?? wide, height ?? high]
  const rows = Math.ceil(shots.length / across)
  const canvas = Object.assign(document.createElement('canvas'), { width: w * Math.min(across, shots.length) + GAP * (Math.min(across, shots.length) - 1), height: h * rows + GAP * (rows - 1) })
  const paper = canvas.getContext('2d')
  if (!clear) {
    paper.fillStyle = room.ink
    paper.fillRect(0, 0, canvas.width, canvas.height)
  }
  const world = new World(builder, { patch: painter.patch, picture: (map) => pictures.texture(map) })
  const worn = { ...painter.colours }
  Object.assign(painter.colours, room)
  try {
    const seen = only && fit ? shownWith(scene, fit) : null
    world.show(scene, { mode, seen, weights })
    const samples = painter.soft ? (shots.length > 4 ? 4 : 7) : shots.length > 4 ? 16 : 32
    // Moments of one movement are seen from one place, which has room for all of them.
    const moving = shots.some(({ clip }) => clip)
    const points = moving ? shots.flatMap((shot) => (world.pose(poseOf(scene, shot.clip, shot.time)), world.pointsOf(there(world, fit)))) : null
    shots.forEach((shot, i) => {
      const held = shot.weights === undefined ? weights : shot.weights
      if (held !== world.weights) world.show(scene, { mode, seen, weights: held })
      world.skeleton(shot.bones === undefined ? bones : shot.bones)
      world.pose(poseOf(scene, shot.clip, shot.time))
      const eye = new Eye(stateOf(world, shot, { points: points ?? world.pointsOf(there(world, shot.fit ?? fit)), shape: w / h, names }))
      const picture = painter.picture(world, eye, { width: w, height: h, samples, grid, clear })
      const [x, y] = [(i % across) * (w + GAP), Math.floor(i / across) * (h + GAP)]
      paper.drawImage(picture, x, y)
      paper.save()
      paper.beginPath()
      paper.rect(x, y, w, h)
      paper.clip()
      paper.translate(x, y)
      if (names) named(paper, world, eye, namesFor(scene, world, fit), { w, h, room })
      if (shot.caption) written(paper, shot.caption, 12, 22, { room, size: 14, bold: true })
      paper.restore()
    })
    return canvas
  } finally {
    Object.assign(painter.colours, worn)
    world.dispose()
  }
}

// sideFor is the side from which a movement shows best: where what moves goes the furthest way across the picture. The
// corner is taken where another is hardly better, since it shows the forms best.
export function sideFor(scene, builder, clip, times) {
  const names = Object.keys(scene.clips[clip].tracks)
  const places = times.map((time) => {
    const space = new Space(scene, builder, poseOf(scene, clip, time))
    return names.flatMap((name) => {
      const box = space.around([name])
      return isNothing(box) ? [space.pivot(name)] : [box.min, box.max, boxCentre(box)]
    })
  })
  let best = [0, SIDES[0]]
  for (const side of SIDES) {
    const [a, b] = [side.turn * RAD, side.lift * RAD]
    const right = [Math.cos(a), 0, -Math.sin(a)]
    const up = [-Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)]
    let way = 0
    places.slice(1).forEach((now, i) => now.forEach((p, k) => (way += Math.hypot(dot(right, sub(p, places[i][k])), dot(up, sub(p, places[i][k]))))))
    if (way * (side === SIDES[0] ? 1.3 : 1) > best[0]) best = [way * (side === SIDES[0] ? 1.3 : 1), side]
  }
  return best[1]
}
const SIDES = [{ turn: 34, lift: 22 }, { turn: 0, lift: 8 }, { turn: 90, lift: 8 }, { turn: 0, lift: 89 }]

// A part of a join has no body of its own: the join is looked at in its place.
const there = (world, names) => names?.filter((name) => world.nodes.has(name)) ?? undefined

// stateOf is where the eye is for a shot.
function stateOf(world, { view }, { points, shape, names }) {
  if (typeof view === 'string') return seenBy(world.matrixOf(view), filled(CAMERA, world.objectOf(view)), 1)
  if (view.target) return { ...START, ...view }
  return fitting({ ...START, ...view }, points, shape, names ? 0.34 : 0.12)
}

// shownWith says which objects stay when only some are shown: those, what lies in them, and what they lie in.
export function shownWith(scene, names) {
  const keep = new Set()
  for (const name of names) {
    const { object, path } = find(scene, name)
    for (const one of path) keep.add(one)
    walk({ objects: [object] }, (one) => void keep.add(one))
  }
  // Without their lamps they would be in the dark.
  walk(scene, (object, parent) => void (kindOf(object) === 'light' && (!parent || keep.has(parent)) && keep.add(object)))
  return (object) => keep.has(object)
}

// ---- names beside what they are of

// namesFor are the objects that are told by name: those asked for and what lies in them, else all that have a body,
// and the groups in their place where that would be too many.
function namesFor(scene, world, fit) {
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
function named(paper, world, eye, names, { w, h, room }) {
  const camera = eye.camera
  const at = names
    .map((name) => {
      const box = world.boxOf([name])
      if (isNothing(box)) return null
      const p = new Vector3(...boxCentre(box)).project(camera)
      return p.z < 1 ? { name, x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h } : null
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

function written(paper, text, x, y, { room, size, bold }) {
  paper.font = `${bold ? 600 : 500} ${size}px ${FONT}`
  paper.lineJoin = 'round'
  paper.lineWidth = 4
  paper.strokeStyle = room.back
  paper.strokeText(text, x, y)
  paper.fillStyle = room.ink
  paper.fillText(text, x, y)
}

// ---- from which side

// sidesFor are the shots of the sides an AI asked for: names of views, of cameras, or "user", as the person looks.
export function sidesFor(scene, views, { user = null } = {}) {
  return views.map((said) => {
    const words = String(said).trim()
    const key = words.toLowerCase()
    if (VIEWS[key]) return { caption: key, view: { turn: VIEWS[key].turn, lift: VIEWS[key].lift } }
    if (key === 'user') {
      if (!user) throw new Error('The user does not have this model open: say another view.')
      return { caption: 'as the user sees it', view: user }
    }
    const camera = find(scene, words)?.object
    if (camera?.camera) return { caption: words, view: words }
    const cameras = []
    walk(scene, (object) => void (object.camera && cameras.push(object.name)))
    throw new Error(`There is no view ${words}: there are ${Object.keys(VIEWS).join(', ')}, user${cameras.length ? `, and the cameras ${cameras.join(', ')}` : ''}.`)
  })
}

// momentsFor are the shots of a clip at some times, from one side.
export const momentsFor = (clip, times, view) => times.map((time) => ({ caption: `${Math.round(time * 100) / 100} s`, view, clip, time }))

// timesOf are the moments that tell a movement: where its keys are, or evenly spread over it.
export function timesOf({ length, play = 'loop', tracks }, most) {
  const keys = [...new Set(Object.values(tracks).flatMap((fields) => Object.values(fields).flat().map(([time]) => time)))].sort((a, b) => a - b)
  const ends = play === 'loop' ? keys.filter((time) => time < length) : keys
  if (ends.length >= 3 && ends.length <= most) return ends
  return Array.from({ length: most }, (_, i) => (length * i) / (play === 'loop' ? most : most - 1))
}
