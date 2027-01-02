// within.js: places as an AI tells them, in the scene, taken into the place of the body they are about, where its changes
// work (geo/change.js), and back. A field says what it is: a point with `place` is a place, and one without is a way with
// a length; a way is a direction; a turn is about the axes of the scene, and a size along them; a length is as long as it is
// in the scene.
import { fieldsFor } from '../doc/fields.js'
import { find, kindOf, walk, whatIs } from '../doc/scene.js'
import { localOf } from '../geo/build.js'
import { WAYS, wayOf } from '../geo/select.js'
import { STILL, aimed, anglesOf, cross, determinant, dot, inverse, matrixOf, moved, partsOf, plainAngles, product, round, turnOf, unit } from '../geo/vec.js'

const short = (list) => list.map((n) => round(n, 5))

export const hasBody = (object) => ['shape', 'join', 'file'].includes(kindOf(object))

// noBody says of an object that it has no body to work on, and which of those in it have one.
export function noBody(object, what = 'body') {
  const names = []
  walk({ objects: object.children ?? [] }, (one) => {
    if (hasBody(one)) names.push(one.name)
    return !one.join
  })
  return `${object.name} is ${whatIs(object)}, which has no ${what} of its own${names.length ? `. Name one of the bodies in it: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}` : ': name a shape, a join or a file'}`
}

// frameOf is how a body lies in the scene: { matrix, size, upright, toBody, toScene, wayToBody, wayToScene }. space is a
// Space of the scene (place.js); size is how much larger it is there than in its own place, and upright says that its sides
// lie along the scene's.
export function frameOf(space, name) {
  const { object } = find(space.scene, name)
  if (!hasBody(object)) throw new Error(noBody(object))
  const made = space.builder.of(object, space.scene)
  if (!made || made.error || !made.mesh.index.length) throw new Error(made?.error ?? `${name} has no body of its own: name a shape, a join or a file`)
  const placed = space.parts(name).find((one) => one.object.name === name)?.matrix
  if (!placed) throw new Error(`${name} cannot be seen, so it has no place in the scene`)
  const frame = framed(product(placed, matrixOf(made.shift ?? [0, 0, 0], STILL, [1, 1, 1])), name)
  return { made, ...frame, spot: (said) => frame.toBody(space.spot(said, name).at) }
}

// frameFor is that also for a body in which nothing is made yet, as a light mesh before its first face is laid.
export function frameFor(space, name) {
  const { object, path } = find(space.scene, name)
  const made = hasBody(object) ? space.builder.of(object, space.scene) : null
  if (!made || made.error || made.mesh.index.length || object.origin) return frameOf(space, name)
  return { made, ...framed(product(space.base(path), localOf(object)), name) }
}

// framed is that for a place that is known: also for a body that is not made yet.
export function framed(matrix, name) {
  const back = inverse(matrix)
  if (!back) throw new Error(`${name} is flat: it has no place of its own`)
  const size = Math.cbrt(Math.abs(determinant(matrix)))
  const columns = [0, 4, 8].map((i) => matrix.slice(i, i + 3))
  const upright = columns.every((one) => one.filter((n) => Math.abs(n) > 1e-6 * size).length === 1)
  return {
    matrix,
    back,
    size,
    upright,
    toBody: (p) => short(moved(back, p)),
    toScene: (p) => short(moved(matrix, p)),
    wayToBody: (v) => short(aimed(back, v)),
    wayToScene: (v) => short(aimed(matrix, v)),
  }
}

const isSame = ({ matrix }) => [0, 1, 2, 4, 5, 6, 8, 9, 10].every((i) => Math.abs(matrix[i] - (i % 5 ? 0 : 1)) < 1e-9)

// intoBody gives what some fields say, as it is in the body's own place. A value that is not as it should be stays as it
// is: whoever reads it says what is wrong.
export function intoBody(fields, value, frame) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const out = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, fields[key] && one !== null && one !== undefined ? taken(fields[key], one, frame) : one]))
  const lean = fields.facing?.kind === 'way' && fields.turn?.kind === 'angle' && value.facing ? leanOf(value.facing, frame) : 0
  return lean ? { ...out, turn: round(((((value.turn ?? 0) + lean + 180) % 360) + 360) % 360 - 180, 3) } : out
}

// leanOf is by how many degrees words that are seen from some way have to be turned on a body that lies in the scene, to stand upright
// there: a layer takes its up from the body (pressed in paint/laying.js).
function leanOf(way, frame) {
  const known = isPlace(way) || (typeof way === 'string' && WAYS[way.trim().toLowerCase()])
  if (!known || isSame(frame)) return 0
  const look = unit(wayOf(typeof way === 'string' ? way.trim().toLowerCase() : way))
  const up = unit(frame.wayToBody(sidesOf(look).up))
  const own = sidesOf(unit(frame.wayToBody(look)))
  return round((Math.atan2(-dot(up, own.right), dot(up, own.up)) * 180) / Math.PI, 2)
}

// sidesOf are what is right and up on something that is seen from a way, where y is up.
function sidesOf(look) {
  const flat = Math.hypot(look[0], look[2])
  const right = flat > 0.05 ? [look[2] / flat, 0, -look[0] / flat] : [1, 0, 0]
  return { right, up: cross(look, right) }
}

// tunedOf is what a change, or a stroke of one, is with some of its fields said anew; null has one be what it is when left
// out. frame is null where they are told in the body's own place.
export function tunedOf(fields, was, set, frame, name) {
  try {
    const said = frame ? intoBody(fields, set, frame) : set
    const strange = Object.keys(said).filter((key) => !(key in fields))
    if (strange.length) throw new Error(`it takes ${Object.keys(fields).join(', ')}, and no ${strange.join(', ')}`)
    const next = { ...was, ...said }
    for (const key of Object.keys(next)) if (next[key] === null || next[key] === undefined) delete next[key]
    return next
  } catch (error) {
    throw new Error(`${name}: ${error.message}`, { cause: error })
  }
}

const isPlace = (value) => Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((n) => typeof n === 'number' && Number.isFinite(n))
// isSaid is a place by its name, such as "left brow" of a person (place.js).
const isSaid = (value, { spot }) => typeof value === 'string' && Boolean(value.trim()) && Boolean(spot)
const placeOf = (p, frame) => (isPlace(p) ? frame.toBody(p) : isSaid(p, frame) ? frame.spot(p) : p)
const longs = (n, { size }) => (typeof n === 'number' ? round(n / size, 6) : n)
const aim = (value, frame) => (isSame(frame) ? value : typeof value === 'string' ? (WAYS[value.trim().toLowerCase()] ? frame.wayToBody(wayOf(value.trim().toLowerCase())) : value) : isPlace(value) ? frame.wayToBody(value) : value)

function taken(field, value, frame) {
  const each = (work) => (Array.isArray(value) ? value.map(work) : value)
  switch (field.kind) {
    case 'length':
    case 'offset':
      return longs(value, frame)
    case 'lengths':
      return Array.isArray(value) ? value.map((n) => longs(n, frame)) : longs(value, frame)
    case 'point':
      return field.place ? placeOf(value, frame) : isPlace(value) ? frame.wayToBody(value) : value
    case 'points':
      return each((p) => placeOf(p, frame))
    case 'paths':
      return each((path) => (Array.isArray(path) ? path.map((p) => placeOf(p, frame)) : path))
    case 'way':
      return aim(value, frame)
    case 'turn':
      return isPlace(value) && !isSame(frame) ? plainAngles(anglesOf(partsOf(product(frame.back, product(matrixOf([0, 0, 0], turnOf(value), [1, 1, 1]), frame.matrix))).turn)).map((n) => round(n, 3)) : value
    case 'scale':
      return isPlace(value) && !isSame(frame) ? sized(value, frame) : value
    case 'select':
      return choiceIntoBody(value, frame)
    case 'fields':
      return intoBody(field.fields, value, frame)
    case 'list':
      return each((one) => intoBody(field.item, one, frame))
    case 'kinds': {
      const one = (it) => (Object.hasOwn(field.table, it?.[field.by] ?? '') ? intoBody(fieldsFor(field, it[field.by]), it, frame) : it)
      return Array.isArray(value) ? value.map(one) : one(value)
    }
    default:
      return value
  }
}

// sized is a size along the axes of the scene as one along those of a body whose sides lie along them.
function sized(value, { matrix, upright }) {
  if (value.slice(0, 3).every((n) => n === value[0])) return value
  if (!upright) throw new Error('sizes along x, y and z go along the scene, and this body is turned: say one number, or say them in the body\'s own place, with places "body"')
  return [0, 4, 8].map((c) => value[[0, 1, 2].reduce((best, k) => (Math.abs(matrix[c + k]) > Math.abs(matrix[c + best]) ? k : best), 0)])
}

// choiceIntoBody is a choice (geo/select.js) told in the scene, as it is in the body's own place.
export function choiceIntoBody(choice, frame) {
  if (choice === null || typeof choice !== 'object' || Array.isArray(choice)) return choice
  const out = { ...choice }
  for (const key of ['near', 'loop', 'ring', 'rim', 'part', 'side']) out[key] = placeOf(out[key], frame)
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key]
  for (const key of ['radius', 'soft']) if (out[key] !== undefined) out[key] = longs(out[key], frame)
  if (out.facing !== undefined && out.facing !== null) out.facing = aim(out.facing, frame)
  if (Array.isArray(out.box) && out.box.every(isPlace)) {
    if (!frame.upright) throw new Error('a box lies along the sides of the scene, and this body is turned: say the box in the body\'s own place, with places "body", or choose with near and facing')
    const [a, b] = out.box.map(frame.toBody)
    out.box = [a.map((n, k) => Math.min(n, b[k])), a.map((n, k) => Math.max(n, b[k]))]
  }
  if (Array.isArray(out.any)) out.any = out.any.map((one) => choiceIntoBody(one, frame))
  if (out.not) out.not = choiceIntoBody(out.not, frame)
  return out
}
