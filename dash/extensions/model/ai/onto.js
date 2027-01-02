// onto.js: objects set on the surface of another, each turned with it: once or many times, where somebody says or in a pattern. The tool
// attach does it to what is there, and create and add to an object that says `onto`. What comes of it is only the object's own place, and
// the places of its copies: nothing of it is reckoned again when the other one changes.
import { Cannot, need, update } from '../doc/edit.js'
import { readStrictly } from '../doc/fields.js'
import { find, walk } from '../doc/scene.js'
import { pointOf } from '../geo/body.js'
import { placed } from '../geo/build.js'
import { FACING, ONTO, boardOf, landed, offBoard, onBoard, seatOn, settled, sideOf, spotsOf } from '../geo/onto.js'
import { PARTS, sizeOf } from '../geo/parts.js'
import { Reach, surfaceOf } from '../geo/reach.js'
import { facesOf } from '../geo/select.js'
import { SAME, STILL, add, boxCentre, determinant, distance, inverse, isNothing, matrixOf, moved, mul, product, seatOf, sub, turnOf } from '../geo/vec.js'
import { metres } from '../doc/check.js'
import { Space } from './place.js'
import { count, listed } from './words.js'

const MANY = 300_000 // points of a thing, over which the boxes of its bodies say how large it is
const MOST = 500 // places for the copies of one

const STANDING = new Set(['cylinder', 'cone', 'lathe', 'capsule', 'pyramid'])

// liftOnto takes `onto` out of objects as somebody wrote them: { objects, sets }, each of sets being the path to one of them by numbers,
// and what it said.
export function liftOnto(objects) {
  const sets = []
  const go = (list, path) =>
    list.map((raw, i) => {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw
      const { onto, ...rest } = raw
      if (onto !== undefined && onto !== null) sets.push({ path: [...path, i], onto: typeof onto === 'string' ? { object: onto } : onto, name: raw.name ?? raw.part ?? raw.shape ?? 'an object' })
      return Array.isArray(rest.children) ? { ...rest, children: go(rest.children, [...path, i]) } : rest
    })
  return { objects: go(objects, []), sets }
}

// readOnto reads what `onto` says, or throws what is wrong with it.
export function readOnto(raw, name) {
  try {
    return readStrictly(ONTO, raw)
  } catch (error) {
    throw new Cannot(`onto of ${name} takes ${error.message}`)
  }
}

// setAll sets what liftOnto took out of objects, after these were taken into a scene: made is what take (doc/take.js) gave. It answers
// { scene, notes }.
export function setAll(scene, builder, made, sets) {
  let out = scene
  const notes = []
  for (const { path, onto, name } of sets) {
    const object = path.slice(1).reduce((one, i) => one.children[i], made.objects[path[0]])
    const how = readOnto(onto, name)
    const done = setOnto(out, builder, [object.name], { ...how, object: made.names.get(how.object) ?? how.object })
    out = done.scene
    notes.push(...done.notes)
  }
  return { scene: out, notes }
}

// setOnto sets objects on the surface of another: { scene, notes }. One of them goes to every place of the pattern, as copies; several are
// dealt out, one to a place.
export function setOnto(scene, builder, names, said) {
  const space = new Space(scene, builder)
  const target = find(scene, said.object)?.object.name ?? need(scene, said.object).object.name
  const how = { ...said, at: said.at?.map((one) => space.spotted(one, target)) }
  const own = new Set()
  for (const name of names) {
    const { object, path } = need(scene, name)
    if (name === target || path.some((one) => one.name === target && one.join)) throw new Cannot(`${name} cannot stand on ${target}, which is made of it`)
    walk({ objects: [object] }, (one) => void own.add(one.name))
  }
  if (own.has(target)) throw new Cannot(`${target} lies in ${names.find((name) => own.has(name))}: it cannot stand on a part of itself`)
  const parts = space.parts(target).filter(({ object }) => !own.has(object.name))
  const reach = new Reach(parts)
  if (!reach.parts.length) throw new Cannot(`${target} has no surface to stand on: it is empty, hidden, or what is done to it fails, which check tells of`)

  const stands = names.map((name) => standOf(scene, builder, space, name, how))
  const boards = boardsOf(scene, space, reach, target, how)
  const spots = boards.flatMap((board) => spotsFor(board, reach, how, { names, stands }))
  if (spots.length > MOST) throw new Cannot(`${spots.length} places are more than the ${MOST} that the copies of one object have: a wider spacing, or a lower count`)
  const there = spots.filter((one) => one.at)
  const where = `${how.faces ? 'the chosen faces' : how.at && !how.side ? 'the surface' : `the ${anded(sidesOf(how))}`} of ${target}`
  if (!there.length) throw new Cannot(`nothing of ${target} is where ${names.join(', ')} would stand on ${where}: ${how.at ? 'say other places' : 'a larger inset, a ring for what is round, or faces'}`)
  const notes = []
  if (names.length > 1 && there.length !== names.length) throw new Cannot(`that is ${count(there.length, 'place')} for ${count(names.length, 'object')}: as many of the one as of the other`)
  if (there.length < spots.length) notes.push(`${count(spots.length - there.length, 'place')} on ${where} had nothing of it under them, and nothing stands there.`)

  let out = scene
  const seats = there.map((spot) => product(seatOn(spot.at, spot.looks, spot.up), matrixOf([0, 0, 0], turnOf([0, 0, spot.turn ?? 0]), [1, 1, 1])))
  const each = names.length > 1 ? names.map((name, i) => [name, stands[i], [seats[i]]]) : [[names[0], stands[0], seats]]
  for (const [name, stand, own] of each) {
    const { path } = need(out, name)
    const back = inverse(space.base(path))
    const [first, ...rest] = own.map((seat) => product(product(back, seat), stand.matrix))
    const from = inverse(first)
    const places = rest.length ? [first, ...rest].map((matrix) => placeIn(product(from, matrix), name)) : null
    const seat = seatOf(first)
    out = update(out, name, ({ position: _, rotation: __, ...object }) => {
      const next = { ...object, position: seat.position, rotation: seat.rotation }
      if (!places) return next
      delete next.mirror
      return { ...next, repeat: { places } }
    })
  }
  const hanging = there.filter((spot, i) => hangs(reach, seats[i], stands[names.length > 1 ? i : 0])).length
  const near = there.length > 1 ? Math.min(...there.map((one, i) => Math.min(...there.filter((_, k) => k !== i).map((other) => distance(one.at, other.at))))) : null
  if (names.length === 1) notes.push(`${names[0]}: ${there.length === 1 ? 'one place' : `${there.length} places`} on ${where}${near === null ? '' : `, each ${metres(near)} or more from the next`}.`)
  if (hanging) notes.push(`${names.length > 1 ? `${hanging} of ${names.join(', ')}` : names[0]}: over an edge or a step${there.length === 1 || names.length > 1 ? '' : ` at ${hanging} of them`}, so part of it has nothing under it. More inset, another place, a smaller one, or that is how you want it.`)
  if (near !== null && names.length === 1 && near < stands[0].wide * 0.98) notes.push(`${names[0]}: one is ${metres(stands[0].wide)} wide, so they run into one another. Fewer of them, or a wider spacing.`)
  return { scene: out, notes }
}

const anded = (words) => words.join(', ').replace(/, ([^,]*)$/, ' and $1')
const sidesOf = ({ side }) => (side ?? 'front').toLowerCase().split(/[\s,]+/).filter(Boolean)

// placeIn is a matrix as the copies of an object write down where one stands, [x, y, z, rx, ry, rz].
function placeIn(matrix, name) {
  const { position, rotation, scale } = seatOf(matrix)
  if (scale.some((n) => Math.abs(n - 1) > 0.002)) throw new Cannot(`${name} is wider one way than another by its scale, and so cannot stand turned in several ways: give its size in its own fields, and take scale away`)
  return rotation.some((n) => n) ? [...position, ...rotation] : position
}

// standOf is how an object stands on a surface: { matrix, wide, high, size, kind }: what it goes through before it lies on a seat, its own size
// with it, and how much room it takes there. kind is corner, plate or edge for a ready part that belongs there.
function standOf(scene, builder, space, name, { turn, gap = 0, foot }) {
  const { object, path } = need(scene, name)
  const { position: _, rotation: __, repeat: ___, mirror: ____, ...bare } = object
  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
  for (const { matrix, made } of placed({ ...scene, objects: [bare] }, builder, null, (one) => !one.hidden || one === bare, scene)) {
    if (!made?.mesh.index.length) continue
    for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
      const p = moved(matrix, [x ? made.box.max[0] : made.box.min[0], y ? made.box.max[1] : made.box.min[1], z ? made.box.max[2] : made.box.min[2]])
      for (const k of [0, 1, 2]) [box.min[k], box.max[k]] = [Math.min(box.min[k], p[k]), Math.max(box.max[k], p[k])]
    } // prettier-ignore
  }
  const part = object.shape === 'part' ? PARTS[object.part] : null
  const size = isNothing(box) ? [0, 0, 0] : sub(box.max, box.min)
  const lies = foot ?? (part ? 'back' : STANDING.has(object.shape) || size[1] < size[2] * 0.999 ? 'bottom' : 'back')
  const middle = isNothing(box) ? [0, 0, 0] : boxCentre(box)
  // What of it comes to the middle of its place.
  const at = part && !foot ? (part.stands === 'plate' ? [...sizeOf(part, object.size).slice(0, 2).map((n) => n / 2), 0] : [0, 0, 0]) : lies === 'back' ? [middle[0], middle[1], isNothing(box) ? 0 : box.min[2]] : [middle[0], isNothing(box) ? 0 : box.min[1], middle[2]]
  const grown = Math.cbrt(Math.abs(determinant(space.base(path)))) || 1
  const own = object.scale ?? [1, 1, 1]
  const spun = [turn ?? 0].flat()
  const before = product(matrixOf([0, 0, gap], turnOf(spun.length === 1 ? [0, 0, spun[0]] : spun), [1, 1, 1]), lies === 'bottom' ? matrixOf([0, 0, 0], turnOf([90, 0, 0]), [1, 1, 1]) : SAME)
  return {
    matrix: product(before, matrixOf(mul(at, -grown), STILL, own.map((n) => n * grown))),
    wide: size[0] * grown,
    high: (lies === 'back' ? size[1] : size[2]) * grown,
    deep: (lies === 'back' ? size[2] : size[1]) * grown,
    off: lies === 'back' ? [middle[0] - at[0], middle[1] - at[1]].map((n) => n * grown) : [0, 0],
    kind: part?.stands ?? null,
  }
}

// boardsOf are the sides that somebody means, as boards (geo/onto.js); one null where only places of the scene are said.
function boardsOf(scene, space, reach, target, how) {
  if (how.faces) {
    if (reach.parts.length !== 1) throw new Cannot(`faces takes one body, and ${target} has ${reach.parts.length}: name the one of them that has these faces`)
    const [part] = reach.parts
    const { body } = surfaceOf(part.made)
    const faces = facesOf(body, how.faces)
    if (!faces.length) throw new Cannot(`no face of ${target} is what faces says`)
    const numbers = [...new Set(faces.flatMap((f) => body.faces[f]))]
    const at = new Map(numbers.map((n, i) => [n, i]))
    const points = numbers.map((n) => moved(part.matrix, pointOf(body.points, n)))
    const way = faces.reduce((sum, f) => add(sum, crossed(body.faces[f].map((n) => points[at.get(n)]))), [0, 0, 0])
    if (Math.hypot(...way) < 1e-12) throw new Cannot(`the faces of ${target} that faces says look every way: choose those of one side`)
    return [boardOf(points, part.flipped ? mul(way, -1) : way, [0, 1, 0], faces.map((f) => body.faces[f].map((n) => at.get(n))))]
  }
  if (how.at && !how.side && how.at.every((one) => one.length === 3)) return [null]
  const { object, path } = need(scene, target)
  const matrix = reach.parts.length === 1 && !object.children ? reach.parts[0].matrix : product(space.base(path), matrixOf([0, 0, 0], turnOf(object.rotation ?? [0, 0, 0]), [1, 1, 1]))
  const axes = [0, 4, 8].map((k) => [matrix[k], matrix[k + 1], matrix[k + 2]]).map((axis) => mul(axis, 1 / (Math.hypot(...axis) || 1)))
  const many = reach.parts.reduce((sum, { made }) => sum + made.mesh.positions.length / 3, 0)
  const points = reach.parts.flatMap(({ made, matrix: to }) => {
    if (many > MANY) return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => moved(to, sub([i & 1 ? made.box.max[0] : made.box.min[0], i & 2 ? made.box.max[1] : made.box.min[1], i & 4 ? made.box.max[2] : made.box.min[2]], made.shift ?? [0, 0, 0])))
    return Array.from({ length: made.mesh.positions.length / 3 }, (_, i) => moved(to, sub(made.mesh.positions.subarray(i * 3, i * 3 + 3), made.shift ?? [0, 0, 0])))
  })
  return sidesOf(how).map((side) => {
    if (!FACING[side]) throw new Cannot(`side takes ${Object.keys(FACING).join(', ')}, or several of them, not ${side}`)
    return sideOf(points, side, axes)
  })
}

const crossed = (points) => {
  let way = [0, 0, 0]
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b] = [sub(points[i], points[0]), sub(points[i + 1], points[0])]
    way = add(way, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]])
  }
  return way
}

// spotsFor are the places on one board: each { at, looks, up, turn } in the scene, at being null where there is nothing.
function spotsFor(board, reach, how, { names, stands }) {
  const on = (at, turn = 0, i = 0) => settled(reach, { ...(landed(reach, board, at) ?? { at: null }), up: board.up, turn }, stands[names.length > 1 ? i : 0] ?? stands[0])
  if (how.at) {
    return how.at.map((one, i) => {
      if (one.length === 2) return on(one, 0, i)
      if (board) return on(onBoard(board, one).slice(0, 2), 0, i)
      const found = reach.nearest(one)
      return settled(reach, { at: found.at, looks: found.looks, up: [0, 1, 0], turn: 0 }, stands[names.length > 1 ? i : 0] ?? stands[0])
    })
  }
  if (!how.pattern) return [on([0, 0])]
  const { kind } = stands[0]
  const many = how.count ?? (names.length > 1 && !how.spacing ? [names.length] : kind === 'edge' && !how.spacing ? [1] : undefined)
  let spots
  try {
    // Half of what stands there and a little more, where nobody says how far it stays from the edges.
    const room = Math.max(...stands.map(({ wide, high }) => Math.max(wide, high))) * 0.55
    const inset = how.inset ?? (kind === null || !['corners', 'edges'].includes(how.pattern) ? Math.min(room, board.wide / 2, board.high / 2) : 0)
    spots = spotsOf(board, { ...how, inset, align: how.align ?? '', count: many, spacing: how.spacing ?? undefined, radius: how.radius ?? undefined })
  } catch (error) {
    throw new Cannot(error.message)
  }
  // What caps a corner or an edge of the body itself stands at that, and not on the side.
  const caps = (kind === 'corner' && how.pattern === 'corners') || (kind === 'edge' && how.pattern === 'edges')
  const turns = how.outward ?? kind !== null
  return spots.map(({ at, turn }, i) => (caps ? { at: offBoard(board, [...at, board.deep / 2]), looks: board.way, up: board.up, turn } : on(at, turns ? turn : 0, i)))
}

// hangs says whether something that stands on a seat reaches over an edge of what is under it, or over a step.
function hangs(reach, seat, { wide, high, deep, off, kind }) {
  if (kind || !(wide > 0) || !(high > 0)) return false
  const far = Math.max(wide, high, deep)
  const least = Math.max(Math.min(wide, high) * 0.25, 0.0008)
  const out = [seat[8], seat[9], seat[10]]
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const from = moved(seat, [off[0] + (x * wide) * 0.34, off[1] + (y * high) * 0.34, far])
    const met = reach.meet(from, mul(out, -1))
    if (!met || Math.abs(met.far - far) > least) return true
  } // prettier-ignore
  return false
}

// ontoTools are the tools that set things on one another.
export function ontoTools({ desk, tell, known, nothing, called }) {
  return {
    attach({ model, objects, onto, look = true, ...how }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const names = known(doc.scene, objects)
        const [target] = known(doc.scene, [onto])
        const said = readOnto({ ...how, object: target }, listed(names, 3))
        let notes = []
        const done = await bench.change(doc, `Set ${called(names)} on ${target}`, async (scene) => {
          await bench.made(scene)
          const made = setOnto(scene, bench.builder, names, said)
          notes = made.notes
          return made.scene
        }, { names: () => names }) // prettier-ignore
        return done ? tell(bench, doc, done, { head: notes, look }) : nothing
      })
    },
  }
}
