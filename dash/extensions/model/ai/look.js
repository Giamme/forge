// look.js: pictures of a model for an AI: from some sides, at some moments of a clip, of some of its objects, near or cut
// open, with names, numbers and sizes on them, together on one sheet. It is the page's own painter that takes them. Each
// picture on a sheet says where it is and from where it was taken, so that a dot of it can be asked about (sight.js).
import { poseOf } from '../anim/pose.js'
import { change } from '../doc/edit.js'
import { hiding } from '../doc/pair.js'
import { find, kindOf, namesWhere, walk } from '../doc/scene.js'
import { placed } from '../geo/build.js'
import { Reach } from '../geo/reach.js'
import { Tree } from '../geo/tree.js'
import { NOTHING, RAD, boxCentre, clamp, dot, inverse, isNothing, moved, sub } from '../geo/vec.js'
import { bodiesOf } from '../paint/coats.js'
import { flatOf } from '../paint/flat.js'
import { Vector3 } from '../vendor/three.js'
import { START, VIEWS, Eye, fitting, seenBy } from '../view/eye.js'
import { cutOpen, litUp } from '../view/opened.js'
import { World } from '../view/world.js'
import { besideOf } from './beside.js'
import { named, namesFor, numbered, onto, placesSeen, rayOf, ruled, rulersFor, written } from './notes.js'
import { Space } from './place.js'
import { listed } from './words.js'

const GAP = 6 // between two pictures of a sheet
const LATEST = 6000 // ms that a card may draw one sheet: what it cannot draw as often by then is a mean of fewer

// How large one of so many is, and how many stand side by side.
const TILES = [[1, 1024, 768, 1], [2, 640, 560, 2], [3, 480, 460, 3], [4, 640, 480, 2], [6, 512, 400, 3], [9, 460, 345, 3], [12, 380, 300, 4]] // prettier-ignore
export const tileFor = (count) => TILES.find(([most]) => count <= most) ?? TILES.at(-1)

// What a picture for an AI stands on: light, or dark where the scene has little light of its own or stands in a dark studio. mark
// is what is written and lit up on it.
const ROOMS = {
  light: { back: '#dfe2dd', grid: '#8b938c', floor: '#d6dad4', pool: '#ffffff', light: 0.55, picked: '#1c4fd8', pointed: '#1c4fd8', ink: '#141a16', mark: '#c2410c' },
  dark: { back: '#191e1c', grid: '#5b665f', floor: '#7d8581', pool: '#c9d4ce', light: 0.09, picked: '#8ab4f8', pointed: '#8ab4f8', ink: '#f2f4f1', mark: '#ffb35c' },
}
const FORM = { light: 'studio', strength: 1, exposure: 1, ground: 'shadow', background: 'plain' }
const LIT = '#ff5a00' // what a choice means
const isDim = ({ light = 'studio', strength = 1 }) => light === 'night' || light === 'none' || strength < 0.35
export const roomFor = (world) => (isDim(world) || world.light === 'dark' ? ROOMS.dark : ROOMS.light)

// sheet is only the canvas of pictured.
export const sheet = (...of) => pictured(...of).canvas

// pictured takes pictures of a scene, all on one canvas: { canvas, tiles, marks, beside }. tools is { painter, builder,
// pictures }, with all ready for the scene. Each shot is { caption, view, clip, time, fit, scene }: view is { turn, lift, … },
// also with { at, wide, from } for one that is near, or the name of a camera; scene is another one than the sheet's, and was
// says that it is an earlier one; alone are the only objects that it shows, and mode how: a shot has one of
// its own where one picture is to be in clay. And of all of them:
//   fit        the objects that fill a picture; only has just those shown
//   names      writes the objects' names beside them
//   clear      leaves out what is behind them
//   chosen     { name, meant }: what a choice means of an object is lit up; a shot can have one of its own, and spots, places
//              with a number each
//   marks      so many numbered places on what is seen, over all pictures
//   rulers     how large it is, beside it
//   plane      { at, way }: what lies on that side is cut away
//   reference  a picture that is set beside the first of them, and laid over it
//   map        one map of the textures alone (SINGLES in world.js); a shot can have one of its own
//   over       (paper, { w, h, room, caption, i }) draws over each picture in the place of its caption (sheet.js), with so many
//              across, such a gap between them and such a part of each left free round the model
//   samples    of how many pictures each is the mean; latest for how many ms a card may draw them all
//   bones      shows the bones, of true or of some names, over all else; weights whose a skin is: "all", or how much one bone
//              holds. A shot can have both of its own
// tiles are the pictures' places on the sheet and their views; marks are { n, x, y, hit }, hit as a Reach has it.
export function pictured({ painter, builder, pictures }, scene, shots, how = {}) {
  const { mode = 'material', fit = null, only = false, names = false, width, height, grid = false, clear = false, room = roomFor(isDim(scene.world) && (mode !== 'material' || how.map || shots.some((shot) => shot.map)) ? FORM : scene.world), chosen = null, marks = 0, rulers = false, plane = null, reference = null, bones = null, weights = null, map = null, samples: many = null, latest = LATEST, gap = GAP, across: wanted = null, margin = null, over = null } = how
  const count = reference ? 3 : shots.length
  // What was before stands beside what is now.
  const pairs = shots.some(({ was }) => was)
  const [, wide, high, wideways] = tileFor(pairs && count > 6 ? 12 : count)
  const across = wanted ?? (pairs && count <= 6 ? 2 : wideways)
  const [w, h] = [width ?? wide, height ?? high]
  const rows = Math.ceil(count / across)
  const canvas = Object.assign(document.createElement('canvas'), { width: w * Math.min(across, count) + gap * (Math.min(across, count) - 1), height: h * rows + gap * (rows - 1) })
  const paper = canvas.getContext('2d')
  if (!clear) {
    paper.fillStyle = room.between ?? room.ink
    paper.fillRect(0, 0, canvas.width, canvas.height)
  }
  const worlds = []
  // worldOf is the world of a shot: one for all shots that show the same things of the same scene.
  const worldOf = ({ scene: one = scene, alone = only ? fit : null, weights: held = weights, map: single = map, mode: way = mode }) => {
    const known = worlds.find((it) => it.one === one && it.held === held && it.single === single && it.way === way && String(it.alone) === String(alone))
    if (known) return known.world
    const world = new World(builder, { patch: painter.patch, picture: (...of) => pictures.texture(...of) })
    worlds.push({ one, alone, held, single, way, world })
    // A form is judged in good light, whatever light the scene has; a shot with a mode of its own is seen in that of its neighbours.
    world.show((mode !== 'material' || single) && isDim(one.world) ? { ...one, world: { ...one.world, ...FORM } } : one, { mode: way, map: single, seen: alone ? shownWith(one, alone.filter((name) => find(one, name))) : null, weights: held })
    return world
  }
  const worn = { ...painter.colours }
  Object.assign(painter.colours, room)
  const tiles = []
  const numbers = []
  let beside = null
  // tile has draw make what is seen at a place of the sheet, and writes over it.
  const tile = (i, caption, draw) => {
    const [x, y] = [(i % across) * (w + gap), Math.floor(i / across) * (h + gap)]
    paper.save()
    paper.beginPath()
    paper.rect(x, y, w, h)
    paper.clip()
    paper.translate(x, y)
    draw()
    if (over) over(paper, { w, h, room, caption, i })
    else if (caption) written(paper, caption, 12, 22, { room, size: 14, bold: true })
    paper.restore()
    return { x, y, w, h, caption }
  }
  try {
    const { shown } = worldOf(shots[0])
    const samples = many ?? (shown ? (painter.soft ? 4 : 8) : painter.soft ? (count > 4 ? 4 : 7) : count > 4 ? 32 : count > 2 ? 64 : 96)
    const within = painter.soft ? Infinity : latest / count
    // Moments of one movement are seen from one place, which has room for all of them, and so is what was before.
    const shared = shots.some(({ clip, scene: other }) => clip || other)
    const posed = (shot) => {
      const world = worldOf(shot)
      world.skeleton(shot.bones ?? bones)
      world.pose(poseOf(shot.scene ?? scene, shot.clip, shot.time))
      return world
    }
    const pointsOf = (shot) => {
      const world = posed(shot)
      return world.pointsOf(there(world, shot.fit ?? fit))
    }
    const points = shared ? shots.flatMap(pointsOf) : null
    shots.forEach((shot, i) => {
      const own = shot.scene ?? scene
      const world = posed(shot)
      const undo = []
      const state = stateOf(world, shot, { points: points ?? pointsOf(shot), shape: w / h, names, rulers, margin })
      const eye = new Eye(state)
      try {
        const lit = shot.chosen ?? chosen
        if (lit && !shot.was && world.nodes.has(lit.name)) undo.push(litUp(world, lit.name, lit.meant, LIT))
        if (plane) undo.push(cutOpen(world, plane))
        const picture = painter.picture(world, eye, { width: w, height: h, samples, within, grid, clear, walks: typeof shot.view !== 'string' && !shot.stays })
        const { camera } = eye
        const reach = () => new Reach(placed(own, builder, poseOf(own, shot.clip, shot.time), (one) => !one.hidden && (!world.seen || world.seen(one))), plane)
        const place = tile(reference ? 1 : i, reference ? `the model, ${shot.caption}` : shot.caption, () => {
          paper.drawImage(picture, 0, 0)
          if (names) named(paper, world, eye, namesFor(own, world, fit), { w, h, room })
          const about = rulers ? new Space(own, builder, poseOf(own, shot.clip, shot.time)).around((shot.fit ?? fit ?? own.objects.map((one) => one.name)).filter((name) => find(own, name))) : NOTHING
          if (!isNothing(about)) ruled(paper, rulersFor(camera, about, { w, h }), { w, h, room })
          if (marks) {
            const found = placesSeen(reach(), camera, { w, h }, Math.max(1, Math.round(marks / shots.length))).map((one) => ({ ...one, n: 0 }))
            for (const one of found) numbers.push(Object.assign(one, { n: numbers.length + 1, tile: tiles.length }))
            numbered(paper, found, room)
          }
          numbered(paper, (shot.spots ?? []).flatMap(({ at, n }) => [onto(camera, at, { w, h })].filter(Boolean).map((one) => ({ ...one, n }))), room)
        })
        tiles.push({ ...place, state, clip: shot.clip, time: shot.time, scene: own, was: shot.was, only: shot.alone ?? (only ? fit : null) })
        if (reference) {
          world.show(own, { mode: 'silhouette', seen: world.seen })
          const outline = painter.shoot(world, eye, { width: w, height: h, samples: 4, clear: true })
          beside = besideOf(reference, outline)
          tile(0, 'the reference', () => beside.draw(paper, { w, h, back: room.back }))
          tile(2, beside.found ? 'one over the other: blue is missing, red is too much' : 'one over the other', () => {
            paper.drawImage(picture, 0, 0)
            beside.over(paper, { w, h })
          })
          beside.place = ({ x, y }) => atDepth(camera, state, x, y, { w, h })
        }
      } finally {
        undo.reverse().forEach((one) => one())
      }
    })
    return { canvas, tiles, marks: numbers, beside }
  } finally {
    Object.assign(painter.colours, worn)
    for (const { world } of worlds) world.dispose()
  }
}

// atDepth is the place of the scene behind a dot of a picture, as far away as what the eye looks at.
function atDepth(camera, { target }, x, y, size) {
  const { from, way } = rayOf(camera, x, y, size)
  const front = camera.getWorldDirection(new Vector3()).toArray()
  return from.map((n, k) => n + (way[k] * dot(sub(target, from), front)) / dot(way, front))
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
function stateOf(world, { view }, { points, shape, names, rulers, margin }) {
  if (typeof view === 'string') return seenBy(world.matrixOf(view), world.lensOf(view), 1)
  if (view.target) return { ...START, ...view }
  const { at, wide, from, turn = START.turn, lift = START.lift, fov, blur, focus } = view
  const state = { ...START, turn, lift, ...(fov ? { fov } : {}), ...(blur ? { blur, focus } : {}) }
  const whole = fitting(state, points, shape, margin ?? (names ? 0.34 : rulers ? 0.24 : 0.12))
  if (!at && !wide && !from) return whole
  return nearer({ ...whole, target: at ?? whole.target }, { wide: wide ?? (at && !from ? widthOf(whole, shape) / 4 : null), from }, shape)
}

const tan = (degrees) => Math.tan(degrees * RAD)
// widthOf is how many metres a picture is wide where the eye looks at.
export const widthOf = ({ far, fov }, shape) => 2 * far * tan(fov / 2) * shape

// nearer is a view that shows so many metres of what it looks at, or that is seen from a place of the scene, or both: then it
// is as if with another lens.
export function nearer(state, { wide = null, from = null }, shape) {
  if (!from) return wide ? { ...state, far: wide / shape / 2 / tan(state.fov / 2) } : state
  const way = sub(from, state.target)
  const far = Math.max(Math.hypot(...way), 1e-5)
  const fov = wide ? clamp((2 * Math.atan(wide / shape / 2 / far)) / RAD, 2, 110) : state.fov
  return { ...state, far, fov, turn: Math.atan2(way[0], way[2]) / RAD, lift: Math.asin(clamp(way[1] / far, -1, 1)) / RAD }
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

const HEAVY = 600_000 // triangles of a body that is not asked whether it stands before something

// standsBetween says whether one of some bodies, as they are placed, stands between two places of the scene.
export function standsBetween(parts) {
  const trees = new Map()
  const bodies = parts.flatMap(({ made, matrix }) => {
    const back = made?.mesh.index.length && made.mesh.index.length / 3 <= HEAVY ? inverse(matrix) : null
    return back ? [{ mesh: made.mesh, back }] : []
  })
  return (from, to) => bodies.some(({ mesh, back }) => {
    if (!trees.has(mesh)) trees.set(mesh, new Tree(mesh.positions, mesh.index))
    const [a, b] = [moved(back, from), moved(back, to)]
    return trees.get(mesh).ray(...a, ...sub(b, a), 1)
  })
}

// bared is a scene in which some objects show that are hidden in it, by themselves or by what they lie in: { scene, hid }, hid being
// their names. A sculpt is hidden once it has a light version, and whoever works on it wants to see it. What lies in a join
// stays as it is: the join would be another body with it.
export function bared(scene, names) {
  const over = new Set()
  const hid = names.filter((name) => {
    const found = find(scene, name)
    if (!found) return false
    const all = [...found.path, found.object]
    const join = all.findIndex((one) => one.join)
    const own = (join < 0 ? all : all.slice(0, join + 1)).filter((one) => one.hidden)
    for (const one of own) over.add(one.name)
    return own.length > 0
  })
  return { scene: hid.length ? hiding(scene, [...over], false) : scene, hid }
}

// aloneIn has pictures of an object that is hidden show it by itself, for its light version may stand in the same place. Those of
// one that shows stay as they are.
export const aloneIn = (scene, name, shots) => (bared(scene, [name]).hid.length ? (shots ?? [{ caption: 'from a corner', view: { turn: 34, lift: 22 } }, { caption: 'front', view: { turn: 0, lift: 6 } }]).map((shot) => ({ alone: [name], fit: [name], ...shot })) : shots)

// besideRest are pictures of a body with one of its forms wholly there, and the last of them once more with it at rest.
export function besideRest(scene, name, form, shots) {
  const { forms } = find(scene, name).object
  const as = change(scene, name, { forms: { ...forms, [form]: { ...forms[form], value: 1 } } })
  return [...shots.map((shot) => ({ ...shot, caption: `${shot.caption}, with ${form}`, scene: as })), { ...shots.at(-1), caption: 'the same at rest' }]
}
export const restSay = (form) => `The pictures have the form ${form} wholly there, and the last one the body at rest.`

// isSlow says of an object, hidden or not, whether a picture would wait long for its paint (coats.js). What was done to its form is
// shown in clay then.
export function isSlow({ builder, coats }, scene, name) {
  const { scene: shows } = bared(scene, [name])
  const one = bodiesOf(shows, builder).find(({ object }) => object.name === name)
  return Boolean(one) && coats.isSlow(one.object, one.made, one.over, shows)
}
export const claySay = (name) => `The pictures are in clay, as the paint of ${name} takes long to be made anew on so many faces: look shows it painted.`

// hidSay tells that what pictures show is hidden in the model. how says beside what.
export const hidSay = (hid, how = 'by itself') => (hid.length ? [`${listed(hid)} ${hid.length === 1 ? 'is' : 'are'} hidden in the model: the pictures show ${hid.length === 1 ? 'it' : 'them'} all the same, ${how}.`] : [])

// ---- from which side

// sidesFor are the shots of the sides an AI asked for: names of views, of cameras, or "user", as the person looks.
export function sidesFor(scene, views, { user = null } = {}) {
  return views.map((said) => {
    const words = String(said).trim()
    const key = { below: 'bottom', above: 'top' }[words.toLowerCase()] ?? words.toLowerCase()
    if (VIEWS[key]) return { caption: key, view: { turn: VIEWS[key].turn, lift: VIEWS[key].lift } }
    if (key === 'user') {
      if (!user) throw new Error('The user does not have this model open: say another view.')
      return { caption: 'as the user sees it', view: user, stays: true }
    }
    const camera = find(scene, words)?.object
    if (camera?.camera) return { caption: words, view: words }
    const cameras = namesWhere(scene, (object) => object.camera)
    throw new Error(`There is no view ${words}: there are ${Object.keys(VIEWS).join(', ')}, user${cameras.length ? `, and the cameras ${cameras.join(', ')}` : ''}.`)
  })
}

// SHEET is how many pictures an AI gets on one sheet, so that each of them still shows something.
export const SHEET = 12

// sidesOf are the shots of a clip from several sides, each at all its moments: as many moments as there is room for when
// none are said.
export function sidesOf(clip, name, sides, times, most) {
  const moments = times?.length ? times : timesOf(clip, Math.max(2, Math.min(most, Math.floor(SHEET / sides.length))))
  const many = moments.length * sides.length
  if (many > SHEET) throw new Error(`${moments.length} moments from ${sides.length} sides are ${many} pictures, and a sheet has ${SHEET} at most: say fewer times or views.`)
  return sides.flatMap(({ caption, view }) => momentsFor(name, moments, view).map((shot) => (sides.length > 1 ? { ...shot, caption: `${caption}, ${shot.caption}` } : shot)))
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

// ---- textures as they lie on the square

// squares are maps of textures on one canvas, as they lie on the square, with the borders of their pieces: { canvas, tiles }.
// Each of list is { caption, name, size, data, made }, as Coats.flat gives them.
export function squares(list, { room = ROOMS.light, lines = true } = {}) {
  const across = Math.min(list.length, list.length > 4 ? 3 : 2)
  const w = list.length === 1 ? 1024 : list.length <= 4 ? 640 : 480
  const rows = Math.ceil(list.length / across)
  const canvas = Object.assign(document.createElement('canvas'), { width: w * across + GAP * (across - 1), height: (w + 26) * rows + GAP * (rows - 1) })
  const paper = canvas.getContext('2d')
  paper.fillStyle = room.back
  paper.fillRect(0, 0, canvas.width, canvas.height)
  const tiles = list.map(({ caption, name, size, data, made }, i) => {
    const [x, y] = [(i % across) * (w + GAP), Math.floor(i / across) * (w + 26 + GAP)]
    written(paper, caption, x + 6, y + 18, { room, size: 14, bold: true })
    paper.save()
    paper.translate(x, y + 26)
    paper.drawImage(pictureOf(data, size), 0, 0, w, w)
    if (lines) {
      paper.beginPath()
      const { lines: borders } = flatOf(made)
      for (let k = 0; k < borders.length; k += 4) {
        paper.moveTo(borders[k] * w, (1 - borders[k + 1]) * w)
        paper.lineTo(borders[k + 2] * w, (1 - borders[k + 3]) * w)
      }
      for (const [wide, colour] of [[2.5, 'rgba(255,255,255,0.75)'], [1, 'rgba(15,20,17,0.9)']]) {
        Object.assign(paper, { lineWidth: wide, strokeStyle: colour })
        paper.stroke()
      }
    }
    paper.restore()
    return { x, y: y + 26, w, h: w, caption, square: { name, made } }
  })
  return { canvas, tiles }
}

// pictureOf is a map as a canvas, with its first row on top and nothing clear in it.
function pictureOf(data, size) {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const paper = canvas.getContext('2d')
  const image = paper.createImageData(size, size)
  for (let y = 0; y < size; y++) image.data.set(data.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4)
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255
  paper.putImageData(image, 0, 0)
  return canvas
}
