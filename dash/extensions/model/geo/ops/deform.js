// deform.js: bends a body as a whole: by a lattice, along a line, onto another body.
import { LARGEST } from '../limits.js'
import { CREASE, areaOf, areaVector, closed, finish, pointOf, slice, volumeOf } from '../body.js'
import { faired } from '../brush.js'
import { drape, solidsOf } from '../cloth.js'
import { edgeOf, finer } from '../finer.js'
import { largeOf } from '../large.js'
import { through } from '../path.js'
import { PATTERNS, patternOf, repeated } from '../pattern.js'
import { EACH, PICTURE, isLost, lackOf, pictureIn, reliefOf } from '../picture.js'
import { facesOf, pointsOf, wayOf } from '../select.js'
import { Surface } from '../surface.js'
import { say } from '../told.js'
import { RAD, add, boxCentre, boxOf, boxSize, dot, length, mix, mul, spin, sub, times, turnBetween, turnOf, unit } from '../vec.js'

const AXES = ['x', 'y', 'z']
const WORDS = { left: [0, 0], right: [0, 1], bottom: [1, 0], top: [1, 1], back: [2, 0], front: [2, 1] }

const only = { kind: 'select', of: null, about: 'only these of its points, and those that soft has go along; when left out all' }
const along = (about) => ({ kind: 'choice', of: 'y', from: AXES, about })

// holding gives how strongly each point is meant, or null for all of them wholly.
function holding(of, select) {
  if (!select) return null
  const out = pointsOf(of, select)
  if (!out.some((n) => n > 0)) throw new Error(`select finds none of its ${out.length} points`)
  return out
}

// movedBy moves the points of a body: to(p, i) is where one goes, held how much of the way it goes.
export function movedBy(of, held, to) {
  const points = of.points.slice()
  for (let i = 0; i < points.length / 3; i++) {
    const much = held ? held[i] : 1
    if (!(much > 0)) continue
    const p = pointOf(points, i)
    const q = to(p, i)
    for (let k = 0; k < 3; k++) points[i * 3 + k] = p[k] + (q[k] - p[k]) * much
  }
  return { ...of, points }
}

// able has a body able to bend along an axis: cut in so many parts, unless its faces are as short there already.
export function able(of, axis, parts, form = false) {
  if (form) return of
  const box = boxOf(of.points)
  const long = box.max[axis] - box.min[axis]
  const longest = of.faces.reduce((most, face) => {
    let [low, high] = [Infinity, -Infinity]
    for (const i of face) {
      low = Math.min(low, of.points[i * 3 + axis])
      high = Math.max(high, of.points[i * 3 + axis])
    }
    return Math.max(most, high - low)
  }, 0)
  if (longest <= (long / parts) * 1.5) return of
  return slice(of, axis, Array.from({ length: parts - 1 }, (_, i) => box.min[axis] + (long * (i + 1)) / parts))
}

// fine is a body whose edges are no longer than that, where that is asked and may be. One that would have too many faces then stays as it
// is where that will do, and is an error else.
function fine(of, edge, form, { willDo = false, select = null } = {}) {
  if (form || !(edge > 0)) return of
  try {
    return finer(of, edge, aboutOf(of, select), LARGEST)
  } catch (error) {
    if (!error.crowded) throw error
    if (willDo) return of
    throw new Error(`detail: ${error.message}, or 0, which leaves the mesh as it is`, { cause: error })
  }
}

// aboutOf are the faces that a choice reaches, with those beside them: what lies elsewhere stays as coarse as it is.
function aboutOf(of, select) {
  const all = of.faces.map((_, f) => f)
  if (!select) return all
  const much = pointsOf(of, select)
  const met = new Uint8Array(much.length)
  if (!select.soft && !select.mark && !select.points) for (const f of facesOf(of, select)) for (const i of of.faces[f]) met[i] = 1
  much.forEach((n, i) => n > 0 && (met[i] = 1))
  const out = all.filter((f) => of.faces[f].some((i) => met[i]))
  return out.length ? out : all
}

// looksOf is where each point of a body looks.
function looksOf(of) {
  const out = new Float64Array(of.points.length)
  for (const face of of.faces) {
    const v = areaVector(of.points, face)
    for (const i of face) for (let k = 0; k < 3; k++) out[i * 3 + k] += v[k]
  }
  return (i) => unit([out[i * 3], out[i * 3 + 1], out[i * 3 + 2]], [0, 0, 0])
}

const rounder = (of, least) => (of.crease === 0 ? 0 : Math.max(of.crease ?? CREASE, least))

export const DEFORM = {
  lattice: {
    label: 'Cage',
    about: 'has a cage of points round it, and what is in the cage goes along when some of them are moved, turned or set wider: the usual way to give a form another stance. A cage is x points wide, y high and z deep, evenly over its box',
    fields: {
      x: { kind: 'count', of: 3, min: 2, max: 8, about: 'points of the cage from left to right' },
      y: { kind: 'count', of: 3, min: 2, max: 8, about: 'from bottom to top' },
      z: { kind: 'count', of: 3, min: 2, max: 8, about: 'from back to front' },
      moves: {
        kind: 'list',
        of: null,
        needed: true,
        most: 100,
        about: 'what is done to the cage, one after the other',
        item: {
          part: { kind: 'text', of: 'all', most: 80, about: 'which of its points: words such as "top", "top front" or "middle", for the rows in between, or rows by their number, "y1 x0", from 0 at the left, at the bottom and at the back' },
          by: { kind: 'point', of: [0, 0, 0], about: 'how far they go' },
          size: { kind: 'scale', of: [1, 1, 1], about: 'how far they stand apart from their middle, against before: one number, or one for each axis' },
          turn: { kind: 'turn', of: [0, 0, 0], about: 'how they turn about their middle' },
        },
      },
      select: only,
    },
    make: lattice,
  },
  follow: {
    label: 'Along a path',
    about: 'lays it along a line of points, as a snake or a road: its lower end is at the first of them, and it bends with the line',
    fields: {
      path: { kind: 'points', of: null, needed: true, about: 'the places that it goes through, in a smooth curve' },
      along: along('the axis of the body that is laid along it'),
      fit: { kind: 'flag', of: true, about: 'it is as long as the path; false leaves it as long as it was, and beyond the end it goes straight on' },
      roll: { kind: 'angle', of: 0, min: -3600, max: 3600, about: 'how far it is turned about itself by its end' },
      turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'how far it is turned about itself all along' },
      sizes: { kind: 'list', of: null, most: 50, about: 'how thick it is along the path, against before', item: { at: { kind: 'part', of: 0, about: 'where: 0 is its beginning, 1 its end' }, size: { kind: 'factor', of: 1, min: 0, max: 100, about: 'how thick it is there' } } },
    },
    make: follow,
  },
  wrap: {
    label: 'Onto a body',
    about: 'presses it onto another body: a label on a bottle, a shirt on a chest, a road on a hill',
    heavy: true,
    fields: {
      onto: { kind: 'object', of: null, needed: true, about: 'the object, or a group of them' },
      offset: { kind: 'offset', of: 0.001, about: 'how far off its surface it lies' },
      how: { kind: 'choice', of: 'onto', from: ['onto', 'clear'], about: 'onto lays every point on the surface; clear only brings those out that are within it or nearer than the offset, so that clothes keep their folds. A sheet for them, which gets its thickness afterwards' },
      way: { kind: 'way', of: null, about: 'goes this way until it meets the body, as a stamp does; when left out to its nearest place' },
      select: only,
      part: { kind: 'part', of: 1, about: 'how much of the way it goes' },
      detail: { kind: 'length', of: null, about: 'makes its edges this short first, in metres, so that it can lie on what is round' },
    },
    make: wrap,
  },
  cast: {
    label: 'Toward a ball',
    about: 'brings it nearer to a ball, a cylinder or a box about its middle, or further away from it',
    fields: {
      to: { kind: 'choice', of: 'ball', from: ['ball', 'cylinder', 'box'], about: 'what it becomes' },
      part: { kind: 'factor', of: 0.5, min: -2, max: 2, about: '1 is wholly that, 0 as it is; below 0 it goes away from it' },
      radius: { kind: 'length', of: 0, about: 'the radius of the ball or the cylinder, or half the side of the box; 0 is what it has in the mean' },
      along: along('the axis of the cylinder'),
      select: only,
    },
    make: cast,
  },
  stretch: {
    label: 'Stretch',
    about: 'makes it longer and thinner by as much, or shorter and thicker, so that it fills as much as before: rubber, dough, a jump in a cartoon',
    fields: {
      by: { kind: 'factor', of: 1.5, min: 0.05, max: 20, about: 'how long it is against before' },
      along: along('the axis that it is stretched along'),
      ends: { kind: 'flag', of: false, about: 'its ends stay as wide as they are, and its middle gives way' },
      select: only,
    },
    make: stretch,
  },
  shear: {
    label: 'Lean',
    about: 'has it lean to a side with its foot in place and its layers level, as italic letters do',
    fields: { angle: { kind: 'angle', of: 15, min: -80, max: 80, about: 'how far it leans' }, along: along('the axis that leans'), to: { kind: 'choice', of: 'x', from: AXES, about: 'the axis it leans to' }, select: only },
    make: (of, { angle, along: from, to, select }) => {
      const a = AXES.indexOf(from)
      const t = to === from ? (a + 1) % 3 : AXES.indexOf(to)
      const low = boxOf(of.points).min[a]
      const tan = Math.tan(angle * RAD)
      return movedBy(of, holding(of, select), (p) => p.map((n, k) => (k === t ? n + (p[a] - low) * tan : n)))
    },
  },
  displace: {
    label: 'Pattern',
    about: 'pushes its surface in and out by a pattern: hills, stone, bricks, scales, bark, waves, or by a picture of heights',
    heavy: true,
    fields: {
      pattern: { kind: 'choice', of: 'soft', from: Object.keys(PATTERNS), about: Object.entries(PATTERNS).map(([name, { about }]) => `${name}, ${about}`).join('; ') },
      height: { kind: 'offset', of: 0.02, about: 'how far it goes out or in at most, in metres; below 0 what stood out goes in' },
      size: { kind: 'length', of: 0.2, some: true, about: 'how wide one bump, brick or scale is, in metres, or the picture' },
      file: { ...PICTURE, about: 'a picture of heights in the place of a pattern, by its path in the project (.png, .jpg, .webp): light goes out by the height; best is a .png of 16 bits' },
      lay: { kind: 'choice', of: 'sides', from: ['sides', 'places'], about: 'how the picture lies on it: sides again and again from all six sides, size wide, without seams; places by its own places for pictures (uv), once over the whole square: for a map that was made for this body' },
      ground: { kind: 'part', of: null, about: 'the grey of the picture that stays where it is: 0, 0.5 or 1; when left out what most of it is' },
      turn: { kind: 'turn', of: [0, 0, 0], single: true, about: 'how it is turned about x, y and z; a number alone turns a picture on each side where it lies' },
      seed: { kind: 'count', of: 1, min: 0, max: 99999, about: 'another number gives another one of the kind' },
      way: { kind: 'way', of: null, about: 'pushes this way; when left out the way the surface looks' },
      select: only,
      detail: { kind: 'length', of: null, about: 'how short its edges are made first, in metres; when left out a sixth of the size, or as short as the picture needs, and 0 leaves them' },
      within: { kind: 'flag', of: false, about: 'makes only those edges short that lie where select says, and not all of the body' },
    },
    fresh: ({ select, within }) => (select && within === undefined ? { within: true } : {}),
    make: displace,
  },
  smooth: {
    label: 'Smooth out bumps',
    about: 'takes small bumps out of all of a body, and leaves its form and what it holds as they are. relax evens out chosen points between those beside them; the brush smooth of sculpt does it where it goes',
    heavy: true,
    fields: {
      size: { kind: 'length', of: null, about: 'what is smaller than that goes, in metres; when left out twice as long as its edges are' },
      part: { kind: 'part', of: 1, about: 'how much of it' },
      form: { kind: 'flag', of: false, about: 'leaves only the large form, as a stroke of sculpt with keep has it: for a size many times as long as the edges are, where the usual way does not reach' },
      select: only,
    },
    make: smooth,
  },
  drape: {
    label: 'Drape',
    about: 'lets it fall as cloth until it lies on other objects or hangs where it is pinned: a tablecloth, a cape, a flag. It begins where it is: put a sheet (a plane) over what it falls on',
    heavy: true,
    fields: {
      over: { kind: 'names', refers: 'object', of: null, about: 'the objects it falls on, by name; a group stands for all in it' },
      pin: { kind: 'select', of: null, about: 'the points that are held' },
      gap: { kind: 'length', of: 0.004, some: true, about: 'how far from their surface it lies: about its thickness' },
      stiff: { kind: 'part', of: 0.2, about: '0 is silk, 1 is felt' },
      time: { kind: 'factor', of: 3, min: 0.1, max: 20, about: 'for how many seconds it falls: less is still in the air' },
      wind: { kind: 'point', of: [0, 0, 0], about: 'the wind that blows at it, in metres a second, such as [4, 0, 1] for a flag' },
      way: { kind: 'way', of: 'down', about: 'which way it falls' },
      detail: { kind: 'length', of: null, about: 'how short its edges are made first, in metres: folds need several each, and to lie around a thin rim they are no longer than that is thick; when left out a 32nd of its longest side, and 0 leaves them' },
    },
    make: (of, { over, pin, gap, stiff, time, wind, way, detail }, { others = {}, form = false } = {}) => {
      const cloth = fine(of, detail ?? Math.max(...boxSize(boxOf(of.points))) / 32, form)
      if (!over?.length && !pin) throw new Error('over or pin: what it falls on, or where it is held; else it falls for ever')
      const parts = (over ?? []).flatMap((name) => {
        if (!others[name]?.length) throw new Error(`over: ${name} has no body to fall on`)
        return others[name]
      })
      const points = drape(cloth, { solids: parts.length ? solidsOf(parts) : null, pins: pin && holding(cloth, pin), down: wayOf(way), gap, stiff, time, wind })
      return { ...cloth, points, crease: rounder(cloth, 80) }
    },
  },
}

// ---- a cage --------------------------------------------------------------------------------------------------

// rowsOf says which rows of a cage some words mean: a test for each axis.
function rowsOf(part, many) {
  const keep = [null, null, null]
  const add = (axis, row) => (keep[axis] ??= new Set()).add(row)
  for (const word of part.toLowerCase().replaceAll('=', '').split(/[\s,]+/).filter(Boolean)) {
    if (word === 'all') continue
    if (WORDS[word]) {
      const [axis, end] = WORDS[word]
      add(axis, end ? many[axis] - 1 : 0)
      continue
    }
    if (word === 'middle' || word === 'center' || word === 'centre') {
      // The rows between, of each axis that no other word is about.
      keep.middle = true
      continue
    }
    const [, axis, row] = /^([xyz])(\d)$/.exec(word) ?? []
    if (!axis || Number(row) >= many[AXES.indexOf(axis)]) throw new Error(`part takes ${Object.keys(WORDS).join(', ')}, middle, all, or rows such as ${AXES.map((one, k) => `${one}0 to ${one}${many[k] - 1}`).join(', ')}, not ${word}`)
    add(AXES.indexOf(axis), Number(row))
  }
  const between = (k, row) => many[k] > 2 && row > 0 && row < many[k] - 1
  return (at) => at.every((row, k) => (keep[k] ? keep[k].has(row) : !keep.middle || many[k] < 3 || between(k, row)))
}

function lattice(of, { x, y, z, moves, select }, { form = false } = {}) {
  const many = [x, y, z]
  const box = boxOf(of.points)
  const size = boxSize(box)
  const at = []
  for (let k = 0; k < z; k++) for (let j = 0; j < y; j++) for (let i = 0; i < x; i++) at.push([i, j, k])
  const cage = at.map((row) => row.map((n, k) => box.min[k] + (size[k] * n) / (many[k] - 1)))
  const now = cage.slice()
  for (const { part = 'all', by = [0, 0, 0], size: wide = [1, 1, 1], turn = [0, 0, 0] } of moves) {
    const own = at.flatMap((row, i) => (rowsOf(part, many)(row) ? [i] : []))
    if (!own.length) throw new Error(`no point of the cage is ${part}`)
    const middle = mul(own.reduce((sum, i) => add(sum, now[i]), [0, 0, 0]), 1 / own.length)
    const q = turnOf(turn)
    for (const i of own) now[i] = add(add(spin(q, times(sub(now[i], middle), wide)), middle), by)
  }
  const gone = now.map((p, i) => sub(p, cage[i]))
  // Along an axis whose rows all go alike there is nothing to bend.
  let body = of
  for (const axis of [0, 1, 2]) {
    if (size[axis] < 1e-9) continue
    const bends = at.some((row, i) => length(sub(gone[i], gone[at.findIndex((other) => other.every((n, k) => (k === axis ? n === 0 : n === row[k])))])) > 1e-9)
    if (bends) body = able(body, axis, (many[axis] - 1) * 6, form)
  }
  const parts = [0, 1, 2].map((k) => new Float64Array(many[k]))
  return movedBy({ ...body, crease: rounder(body, CREASE) }, holding(body, select), (p) => {
    for (let k = 0; k < 3; k++) shares(parts[k], size[k] > 1e-9 ? (p[k] - box.min[k]) / size[k] : 0)
    const out = p.slice()
    gone.forEach((way, i) => {
      const much = parts[0][at[i][0]] * parts[1][at[i][1]] * parts[2][at[i][2]]
      for (let k = 0; k < 3; k++) out[k] += way[k] * much
    })
    return out
  })
}

// shares are how much each of some points in a row has to say at t, as Bernstein has it: the ends are held, and what moves
// is smooth.
function shares(out, t) {
  const n = out.length - 1
  let over = 1
  for (let i = 0; i <= n; i++) {
    out[i] = over * t ** i * (1 - t) ** (n - i)
    over = (over * (n - i)) / (i + 1)
  }
}

// ---- along a path --------------------------------------------------------------------------------------------

function follow(of, { path, along: from, fit, roll, turn, sizes }, { form = false } = {}) {
  const a = AXES.indexOf(from)
  const box = boxOf(of.points)
  const [low, middle] = [box.min[a], boxCentre(box)]
  const long = box.max[a] - low
  if (long < 1e-9) throw new Error(`it has no length along ${from}`)
  const line = path.length > 2 ? through(path, { parts: 16 }) : path
  const at = [0]
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + length(sub(line[i], line[i - 1])))
  const whole = at.at(-1)
  if (whole < 1e-9) throw new Error('path: its points are all in one place')
  // What stands square to the line is carried on along it with as little turning as can be.
  const ways = line.map((p, i) => unit(sub(line[Math.min(i + 1, line.length - 1)], line[Math.max(i - 1, 0)])))
  const own = [0, 1, 2].map((k) => (k === a ? 1 : 0))
  const sides = [(a + 1) % 3, (a + 2) % 3].map((k) => [0, 1, 2].map((n) => (n === k ? 1 : 0)))
  let [u, v] = sides.map((side) => spin(turnBetween(own, ways[0]), side))
  const stands = ways.map((way, i) => {
    if (i) {
      const q = turnBetween(ways[i - 1], way)
      u = spin(q, u)
      v = spin(q, v)
    }
    return [u, v]
  })
  let bends = Math.abs(roll)
  for (let i = 1; i < ways.length; i++) bends += Math.acos(Math.min(1, Math.max(-1, dot(ways[i], ways[i - 1])))) / RAD
  const body = able(of, a, Math.min(128, Math.max(sizes ? 12 : 4, Math.ceil(bends / 6))), form)
  const thick = (sizes ?? []).map(({ at: where = 0, size = 1 }) => ({ at: where, size })).sort((x, y) => x.at - y.at)
  const sizeAt = (t) => {
    if (!thick.length) return 1
    const next = thick.findIndex((one) => one.at >= t)
    if (next < 0) return thick.at(-1).size
    if (!next) return thick[0].size
    const [p, q] = [thick[next - 1], thick[next]]
    const part = (t - p.at) / (q.at - p.at || 1)
    return p.size + (q.size - p.size) * part * part * (3 - 2 * part)
  }
  const [us, vs] = [(a + 1) % 3, (a + 2) % 3]
  return movedBy({ ...body, crease: rounder(body, CREASE) }, null, (p) => {
    const t = (p[a] - low) / long
    const far = t * (fit ? whole : long)
    let i = 1
    while (i < line.length - 1 && at[i] < far) i++
    const part = (far - at[i - 1]) / (at[i] - at[i - 1] || 1)
    const place = mix(line[i - 1], line[i], part)
    const k = Math.min(1, Math.max(0, part))
    const [one, two] = [0, 1].map((n) => unit(mix(stands[i - 1][n], stands[i][n], k)))
    const angle = (turn + roll * t) * RAD
    const wide = sizeAt(t)
    const [x, y] = [(p[us] - middle[us]) * wide, (p[vs] - middle[vs]) * wide]
    const [cu, cv] = [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]
    return place.map((n, m) => n + one[m] * cu + two[m] * cv)
  })
}

// ---- onto another ---------------------------------------------------------------------------------------------

function wrap(of, { onto, offset, how, way, select, part, detail }, { others = {}, form = false } = {}) {
  const parts = others[onto]
  if (!parts?.length) throw new Error(`onto: ${onto} has no body`)
  const { tree, lookAt } = solidsOf(parts)
  const body = fine(of, detail, form)
  const held = holding(body, select)
  let met = 0
  const out = movedBy(body, held, (p) => {
    let to
    if (way) {
      const go = wayOf(way)
      if (!tree.ray(...p, ...go)) return p
      if (how === 'clear' && tree.far > offset) return p
      to = [0, 1, 2].map((k) => tree.at[k] - go[k] * offset)
    } else {
      tree.nearest(...p)
      const [at, n] = [Array.from(tree.at), lookAt()]
      const off = dot(sub(p, at), n)
      if (how === 'clear' && off >= offset) return p
      to = [0, 1, 2].map((k) => at[k] + n[k] * offset)
    }
    met++
    return mix(p, to, part)
  })
  if (!met && way) throw new Error(`going ${typeof way === 'string' ? way : `[${way.join(', ')}]`} nothing of it meets ${onto}`)
  return { ...out, crease: rounder(out, 60) }
}

// ---- the rest ------------------------------------------------------------------------------------------------

function cast(of, { to, part, radius, along: from, select }) {
  const middle = boxCentre(boxOf(of.points))
  const a = AXES.indexOf(from)
  const count = of.points.length / 3
  const outOf = (off) => (to === 'cylinder' ? off.map((n, k) => (k === a ? 0 : n)) : off)
  const farOf = (off) => (to === 'box' ? Math.max(...off.map(Math.abs)) : length(outOf(off)))
  let mean = 0
  for (let i = 0; i < count; i++) mean += farOf(sub(pointOf(of.points, i), middle)) / count
  const wide = radius || mean
  return movedBy({ ...of, crease: rounder(of, CREASE) }, holding(of, select), (p) => {
    const off = sub(p, middle)
    const far = farOf(off)
    if (far < 1e-12) return p
    const grown = 1 + (wide / far - 1) * part
    return p.map((_, k) => middle[k] + off[k] * (to === 'cylinder' && k === a ? 1 : grown))
  })
}

function stretch(of, { by, along: from, ends, select }, { form = false } = {}) {
  const a = AXES.indexOf(from)
  const box = boxOf(of.points)
  const middle = boxCentre(box)
  const [low, long] = [box.min[a], box.max[a] - box.min[a]]
  if (long < 1e-9) throw new Error(`it has no length along ${from}`)
  // With its ends as they are its middle is 1 + c wide, with c such that it fills as much as it did.
  if (ends && 1 / by < 0.17) throw new Error('with ends true it can become 5.8 times as long at most: by that its middle is as thin as nothing')
  const c = ends ? (-4 / 3 + Math.sqrt((16 / 9) - (32 / 15) * (1 - 1 / by))) / (16 / 15) : 0
  const body = ends ? able(of, a, 16, form) : of
  return movedBy(body, holding(body, select), (p) => {
    const t = (p[a] - low) / long
    const wide = ends ? 1 + c * 4 * t * (1 - t) : 1 / Math.sqrt(by)
    return p.map((n, k) => (k === a ? middle[a] + (n - middle[a]) * by : middle[k] + (n - middle[k]) * wide))
  })
}

function displace(of, change, { form = false, pictures } = {}) {
  const { pattern, height, size, turn, seed, way, select, detail, within, file } = change
  if (isLost(pictures, change)) return of
  const { body, at, lacks } = file ? pictured(of, change, pictureIn(pictures, file), form) : { body: fine(of, detail ?? size / 6, form, { select: within ? select : null }), at: patternOf(pattern, size, seed, [turn].flat().some((n) => n) ? turnOf(typeof turn === 'number' ? [0, 0, turn] : turn) : null) }
  if (lacks) say({ lacks })
  const looks = looksOf(body)
  const go = way && wayOf(way)
  const out = movedBy(body, holding(body, select), (p, i) => {
    const n = looks(i)
    return add(p, mul(go ?? n, at(...p, n, i) * height))
  })
  return { ...out, crease: rounder(out, 60) }
}

const ONCE = 60_000 // triangles that one time of a picture over a body is worth at the most

// pictured is a body that is fine enough for a picture, and how far that goes out at each of its points: { body, at, lacks }. lacks is what
// of the picture does not come through where the mesh stays too coarse for it (lackOf).
function pictured(of, { file, size, turn, ground, lay, detail, select, within }, picture, form) {
  if (lay === 'places') return byPlaces(of, { file, ground, detail, select, within }, picture, form)
  const relief = reliefOf(picture, { ground, again: true })
  const area = areaOf(finish(of))
  const body = fine(of, detail ?? Math.max(relief.leastFor(ONCE) * size, leastOn(area)), form, { willDo: detail === null, select: within ? select : null })
  const show = repeated(relief, size, turn)
  const apart = edgeOf(body)
  return { body, at: (x, y, z, n) => show(x, y, z, n, apart), lacks: lackOf(relief, { file, lost: relief.lost(apart / size), edge: apart, wide: size, area }) }
}

// leastOn is the shortest edge for which so much surface still has fewer faces than a body may have.
const leastOn = (area) => Math.sqrt((area * EACH) / (LARGEST * 0.6))

// byPlaces has a picture lie as the uv of the body says. A point where pieces of it meet has several places on the picture: it goes as
// far as they say in the mean, so that the body stays closed.
function byPlaces(of, { file, ground, detail, select, within }, picture, form) {
  if (!of.uvs) throw new Error('lay places: the body has no places for a picture. unwrap gives it some, or lay sides needs none')
  const relief = reliefOf(picture, { ground, again: true, blends: false })
  const area = areaOf(finish(of))
  const flat = of.uvs.reduce((sum, uv) => sum + Math.abs(uv.reduce((all, _, i) => (i % 2 ? all : all + uv[i] * uv[(i + 3) % uv.length] - uv[(i + 2) % uv.length] * uv[i + 1]), 0)) / 2, 0)
  if (!(flat > 1e-9)) throw new Error('lay places: all of the body lies on one place of the picture. unwrap lays it out')
  const wide = Math.sqrt(area / flat) // metres that the whole square is wide on it
  const body = fine(of, detail ?? Math.max(relief.leastFor(ONCE * 2) * wide, leastOn(area)), form, { willDo: detail === null, select: within ? select : null })
  const apart = edgeOf(body) / wide
  const [sum, many] = [new Float64Array(body.points.length / 3), new Float64Array(body.points.length / 3)]
  body.faces.forEach((face, f) => face.forEach((i, c) => {
    sum[i] += relief.at(body.uvs[f][c * 2], body.uvs[f][c * 2 + 1], apart)
    many[i]++
  }))
  // How wide it lies is not said by a size there.
  const lacks = lackOf(relief, { file, lost: relief.lost(apart), edge: apart * wide, wide, area })
  return { body, at: (_x, _y, _z, _n, i) => (many[i] ? sum[i] / many[i] : 0), lacks: lacks && { ...lacks, size: null } }
}

function smooth(of, { size, part, form, select }) {
  const held = holding(of, select)
  const on = new Surface(of)
  if (form) {
    const { at } = largeOf(on, size || on.edge * 2)
    return movedBy(of, held, (p, i) => p.map((n, k) => n + (at[i * 3 + k] - n) * part))
  }
  const list = Array.from({ length: on.count }, (_, i) => i).filter((i) => !held || held[i] > 0)
  const wide = size || on.edge * 2
  const go = () => {
    const out = faired(on, list, wide)
    list.forEach((i, l) => on.points.set(out.subarray(l * 3, l * 3 + 3), i * 3))
    return out
  }
  // What a second smoothing takes away again is what the first one shrank: that is given back.
  const [once, twice] = [go().slice(), go()]
  const at = new Int32Array(on.count).fill(-1)
  list.forEach((i, l) => (at[i] = l))
  const out = movedBy(of, held, (p, i) => (at[i] < 0 ? p : [0, 1, 2].map((k) => p[k] + (once[at[i] * 3 + k] * 2 - twice[at[i] * 3 + k] - p[k]) * part)))
  return held || !closed(of) ? out : asFull(out, of)
}

// asFull has a closed body hold as much as another one: all of its points go out, or in, by the little that is missing.
function asFull(out, of) {
  const [now, mesh] = [finish(out), finish(of)]
  const by = (volumeOf(mesh) - volumeOf(now)) / Math.max(areaOf(now), 1e-30)
  const looks = looksOf(out)
  return movedBy(out, null, (p, i) => add(p, mul(looks(i), by)))
}
