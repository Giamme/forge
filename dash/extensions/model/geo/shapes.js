// shapes.js: the shapes an object can have, what each is told, and the body it makes of that. Lengths are metres and
// angles degrees; y goes up and z comes towards who looks from the front. A shape stands around its own middle,
// unless its points say where it is.
import { united } from './apart.js'
import { body, closed, cut, pointOf, together, turnedOut } from './body.js'
import { capOf } from './flat.js'
import { PARTS, partOf } from './parts.js'
import { OUTLINES, SECTIONS, loft, sweep } from './sweep.js'
import { crossing, drawIn, linesOf, nest, reach, roundOff, signed, through } from './path.js'
import { FONTS, LINE, typeset } from '../paint/type.js'
import { DOES, FORMS, PARTS_OF, PUPILS, WHO, eyes, human, person, teeth } from './person.js'
import { FOLDS } from './person/folds.js'
import { RAD, add, clamp, cross, dot, mul, spin, sub, turnAbout, turnBetween, unit } from './vec.js'

const FULL = 360
const evenly = (n) => Array.from({ length: n }, (_, i) => i)

// round is how many parts a circle is drawn in: `sides` when they are given.
const parts = (p, usual) => (p.sides ? p.sides : Math.max(6, Math.round(usual * finer(p))))
export const finer = ({ detail }) => (typeof detail === 'number' ? detail : { low: 0.5, high: 2 }[detail] ?? 1)

// ---- turned about an axis ------------------------------------------------------------------------------------

// revolve turns a profile about y: points [out, up], from below to above on the outside, so counter-clockwise. One
// that is a ring (loop) has a hole in the middle; any other begins and ends on the axis. Its seam is at the back.
function revolve(profile, { segments, arc = FULL, loop = false, crease }) {
  const whole = arc >= FULL - 1e-6
  const turns = whole ? segments : Math.max(2, Math.ceil((segments * arc) / FULL))
  const rows = whole ? turns : turns + 1
  const points = []
  const ring = profile.map(([out, up]) => {
    const on = out < 1e-9
    const from = points.length / 3
    for (let j = 0; j < (on ? 1 : rows); j++) {
      const a = (90 + arc / 2 - (arc * j) / turns) * RAD
      points.push(on ? 0 : Math.cos(a) * out, up, on ? 0 : Math.sin(a) * out)
    }
    return (j) => from + (on ? 0 : j % rows)
  })
  const size = Math.max(...profile.map(([out]) => out)) * 2 || 1
  // A picture on it goes once round its side; what looks up or down has it from above.
  const level = (i, k) => Math.abs(profile[k][1] - profile[i][1]) < Math.abs(profile[k][0] - profile[i][0]) * 0.02
  const last = loop ? profile.length : profile.length - 1
  const next = (i) => (i + 1) % profile.length
  const long = evenly(last).map((i) => (level(i, next(i)) ? 0 : Math.hypot(profile[next(i)][0] - profile[i][0], profile[next(i)][1] - profile[i][1])))
  const total = long.reduce((a, b) => a + b, 0) || 1
  const faces = []
  const uvs = []
  let up = 0
  for (let i = 0; i < last; i++) {
    const k = next(i)
    const [v0, v1] = [up / total, (up + long[i]) / total]
    up += long[i]
    if (profile[i][0] < 1e-9 && profile[k][0] < 1e-9) continue
    for (let j = 0; j < turns; j++) {
      const face = [ring[i](j), ring[i](j + 1), ring[k](j + 1), ring[k](j)]
      let uv = [j / turns, v0, (j + 1) / turns, v0, (j + 1) / turns, v1, j / turns, v1]
      if (level(i, k)) uv = face.flatMap((n) => [points[n * 3] / size + 0.5, 0.5 - (points[n * 3 + 2] / size) * (profile[k][0] < profile[i][0] ? 1 : -1)])
      if (profile[i][0] < 1e-9) {
        faces.push([face[0], face[2], face[3]])
        uvs.push([(uv[0] + uv[2]) / 2, uv[1], ...uv.slice(4)])
      } else if (profile[k][0] < 1e-9) {
        faces.push([face[0], face[1], face[2]])
        uvs.push([...uv.slice(0, 4), (uv[4] + uv[6]) / 2, uv[5]])
      } else {
        faces.push(face)
        uvs.push(uv)
      }
    }
  }
  if (!whole) {
    const low = Math.min(...profile.map(([, y]) => y))
    const high = Math.max(...profile.map(([, y]) => y)) - low || 1
    const flat = profile.flatMap(([out, y]) => [out / (size / 2), (y - low) / high])
    const begin = body(points, [profile.map((_, i) => ring[i](0))], [flat])
    const end = turnedOut(body(points, [profile.map((_, i) => ring[i](turns))], [flat]))
    faces.push(...cut(begin).faces, ...cut(end).faces)
    uvs.push(...cut(begin).uvs, ...cut(end).uvs)
  }
  return body(points, faces, uvs, crease)
}

const creaseOf = (p, sides) => (sides && sides <= 12 ? 1 : undefined)

// ---- the shapes ----------------------------------------------------------------------------------------------

function box({ size, bevel, bevelSteps }) {
  const half = size.map((n) => n / 2)
  const r = Math.min(bevel, ...half)
  // The lines of a face: the round of one edge, the flat, the round of the other.
  const lines = half.map((h) => {
    if (!(r > 1e-9)) return [-h, h]
    const step = evenly(bevelSteps + 1).map((i) => Math.tan(((i / bevelSteps) * 90 - 45) * RAD))
    const low = step.map((t) => -h + (r * (t + 1)) / 2)
    return h - r > 1e-9 ? [...low, ...low.map((n) => -n).reverse()] : [...low, ...low.slice(0, -1).map((n) => -n).reverse()]
  })
  const points = []
  const known = new Map()
  const place = (at) => {
    const key = at.map((n) => Math.round(n * 1e7)).join()
    if (!known.has(key)) {
      known.set(key, points.length / 3)
      const core = at.map((n, k) => clamp(n, -half[k] + r, half[k] - r))
      points.push(...(r > 1e-9 ? add(core, mul(unit(sub(at, core)), r)) : at))
    }
    return known.get(key)
  }
  const faces = []
  const uvs = []
  // Each side with its right and its up as one sees it from outside.
  const sides = [
    [2, 1, 0, 1], [2, -1, 0, -1], [0, 1, 2, -1], [0, -1, 2, 1],
  ] // prettier-ignore
  const side = (axis, sign, right, rightSign, up, upSign) => {
    const [us, vs] = [lines[right], lines[up]]
    for (let i = 0; i < us.length - 1; i++) {
      for (let j = 0; j < vs.length - 1; j++) {
        const corner = (a, b) => {
          const at = [0, 0, 0]
          at[axis] = half[axis] * sign
          at[right] = us[a] * rightSign
          at[up] = vs[b] * upSign
          return place(at)
        }
        const uv = (a, b) => [us[a] / size[right] + 0.5, vs[b] / size[up] + 0.5]
        faces.push([corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)])
        uvs.push([...uv(i, j), ...uv(i + 1, j), ...uv(i + 1, j + 1), ...uv(i, j + 1)])
      }
    }
  }
  for (const [axis, sign, right, rightSign] of sides) side(axis, sign, right, rightSign, 1, 1)
  side(1, 1, 0, 1, 2, -1)
  side(1, -1, 0, 1, 2, 1)
  return body(points, faces, uvs)
}

function cylinder(p) {
  const { radius, height, arc, wall, bevel, bevelSteps } = p
  const top = p.top ?? radius
  const [low, high] = [-height / 2, height / 2]
  const segments = parts(p, 48)
  const crease = creaseOf(p, p.sides)
  if (wall > 0 && wall < Math.max(radius, top)) {
    const ring = [[Math.max(radius - wall, 0), low], [radius, low], [top, high], [Math.max(top - wall, 0), high]] // prettier-ignore
    return revolve(roundOff(clean(ring), Math.min(bevel, wall / 2.001), bevelSteps), { segments, arc, loop: true, crease })
  }
  const line = [[0, low], ...(radius > 1e-9 ? [[radius, low]] : []), ...(top > 1e-9 ? [[top, high]] : []), [0, high]]
  return revolve(roundOff(line, bevel, bevelSteps, false), { segments, arc, crease })
}

const clean = (points) => points.filter((p, i) => Math.hypot(p[0] - points[(i + 1) % points.length][0], p[1] - points[(i + 1) % points.length][1]) > 1e-9)

function sphere(p) {
  const segments = parts(p, 48)
  const rows = Math.max(4, Math.round(segments / 2))
  // Its part: from the top down to where it is cut flat.
  const from = Math.acos(clamp(1 - 2 * p.part, -1, 1))
  const line = evenly(rows + 1).map((i) => {
    const a = from * (1 - i / rows)
    return [Math.sin(a) * p.radius, Math.cos(a) * p.radius]
  })
  if (p.part >= 1 - 1e-9) line[0] = [0, -p.radius]
  else line.unshift([0, line[0][1]])
  line[line.length - 1] = [0, p.radius]
  return revolve(line, { segments, arc: p.arc, crease: creaseOf(p, p.sides) })
}

function icosphere({ radius, steps }) {
  const t = (1 + Math.sqrt(5)) / 2
  let points = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => unit(v)) // prettier-ignore
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]] // prettier-ignore
  for (let i = 0; i < steps; i++) {
    const known = new Map()
    const middle = (a, b) => {
      const key = a < b ? `${a} ${b}` : `${b} ${a}`
      if (!known.has(key)) known.set(key, points.push(unit(add(points[a], points[b]))) - 1)
      return known.get(key)
    }
    faces = faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)]
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
    })
  }
  points = points.map((p) => mul(p, radius))
  const uv = (i) => [0.5 + Math.atan2(points[i][0], points[i][2]) / (Math.PI * 2), 0.5 + Math.asin(clamp(points[i][1] / radius, -1, 1)) / Math.PI]
  const uvs = faces.map((face) => {
    const at = face.map(uv)
    // A face over the seam at the back has all its corners on one side of it.
    if (Math.max(...at.map((a) => a[0])) - Math.min(...at.map((a) => a[0])) > 0.5) for (const a of at) if (a[0] < 0.5) a[0] += 1
    return at.flat()
  })
  return body(points.flat(), faces, uvs, steps ? undefined : 1)
}

function torus(p) {
  const round = Math.max(8, Math.round(24 * finer(p)))
  const ring = evenly(round).map((i) => {
    const a = (i / round) * 2 * Math.PI
    return [Math.max(p.radius + Math.cos(a) * p.tube, 0), Math.sin(a) * p.tube]
  })
  return revolve(ring, { segments: parts(p, 64), arc: p.arc, loop: true, crease: creaseOf(p, p.sides) })
}

function capsule(p) {
  const r = Math.min(p.radius, p.height / 2)
  const rows = Math.max(3, Math.round(12 * finer(p)))
  const up = p.height / 2 - r
  const line = evenly(rows + 1).map((i) => {
    const a = (i / rows) * (Math.PI / 2)
    return [Math.sin(a) * r, -up - Math.cos(a) * r]
  })
  line[0] = [0, -p.height / 2]
  const rest = line.map(([out, y]) => [out, -y]).reverse()
  return revolve(up > 1e-9 ? [...line, ...rest] : [...line, ...rest.slice(1)], { segments: parts(p, 40), crease: creaseOf(p, p.sides) })
}

function plane({ size }) {
  const [x, z] = [size[0] / 2, size[1] / 2]
  return body([-x, 0, z, x, 0, z, x, 0, -z, -x, 0, -z], [[0, 1, 2, 3]], [[0, 0, 1, 0, 1, 1, 0, 1]])
}

function lathe(p) {
  let line = p.profile.map(([out, up]) => [Math.max(out, 0), up])
  if (p.smooth && line.length > 2) line = flowing(line, Math.max(2, Math.round(8 * finer(p))))
  else line = roundOff(line, p.bevel, 5, false)
  if (line[0][1] > line[line.length - 1][1]) line.reverse()
  const segments = parts(p, 56)
  const crease = creaseOf(p, p.sides)
  const ringed = p.profile.length > 3 && same(p.profile[0], p.profile[p.profile.length - 1])
  if (ringed) {
    // A line that comes back to where it began is a ring's own outline.
    const loop = line.slice(0, -1)
    return revolve(signed(loop) > 0 ? loop : loop.reverse(), { segments, arc: p.arc, loop: true, crease })
  }
  if (p.wall > 0) {
    const loop = walled(line, p.wall)
    const open = line[0][0] < 1e-9
    return revolve(loop, { segments, arc: p.arc, loop: !open, crease })
  }
  if (line[0][0] > 1e-9) line.unshift([0, line[0][1]])
  if (line[line.length - 1][0] > 1e-9) line.push([0, line[line.length - 1][1]])
  return revolve(line, { segments, arc: p.arc, crease })
}

const same = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-9)

// walled is a line with its inside: the same line back, a wall's thickness further in.
export function walled(line, wall) {
  const inside = line.map((at, i) => {
    const a = line[Math.max(i - 1, 0)]
    const b = line[Math.min(i + 1, line.length - 1)]
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const wide = [-(b[1] - a[1]) / size, (b[0] - a[0]) / size]
    if (at[0] < 1e-9) return [0, at[1] + wall * Math.sign(wide[1] || 1)]
    return [Math.max(at[0] + wide[0] * wall, 0), at[1] + wide[1] * wall]
  })
  return [...line, ...inside.reverse()]
}

// flowing is a smooth line through a profile. It keeps a corner where the profile turns sharply, so that a flat foot
// stays flat, and it meets the axis level, so that a round top has no tip.
function flowing(line, count) {
  const pieces = [[line[0]]]
  line.slice(1).forEach((p, i) => {
    pieces[pieces.length - 1].push(p)
    const next = line[i + 2]
    if (!next) return
    const [a, b] = [Math.atan2(p[1] - line[i][1], p[0] - line[i][0]), Math.atan2(next[1] - p[1], next[0] - p[0])]
    const turn = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI)
    if (turn > 58 * RAD) pieces.push([p])
  })
  const out = [line[0]]
  for (const piece of pieces) {
    const [first, last] = [piece[0], piece[piece.length - 1]]
    const over = piece.length < 3 ? piece : [...(first[0] < 1e-9 ? [[-piece[1][0], piece[1][1]]] : []), ...piece, ...(last[0] < 1e-9 ? [[-piece[piece.length - 2][0], piece[piece.length - 2][1]]] : [])]
    const curve = through(over, { parts: count })
    const skip = over.length > piece.length && first[0] < 1e-9 ? count : 0
    const cut = over.length > piece.length && last[0] < 1e-9 ? count : 0
    out.push(...curve.slice(skip + 1, curve.length - cut).map(([x, y]) => [Math.max(x, 0), y]))
  }
  return out
}

// outlinesOf are the shapes of a path with their holes: an outline that lies in another is its hole, and outlines that
// cross are one.
export function outlinesOf(path, detail) {
  const loops = typeof path === 'string' ? linesOf(path, finer({ detail })).map((one) => one.points) : [path]
  return nest(crossing(loops, true) ? united(loops) : loops)
}

function extrude(p) {
  const shapes = outlinesOf(p.path, p.detail)
  if (!shapes.length) throw new Error('its path closes round nothing: it needs three points or more that are not in a line')
  return together(shapes.map((loops) => extruded(loops, p)))
}

// lettered is a text as a body, about the middle of its capitals. Each letter is a piece, and what runs into the next, as in
// handwriting, is one with it.
function lettered(p) {
  const { loops, width, rows } = typeset({ ...p, near: 0.006 / finer(p) })
  if (!loops.length) throw new Error('it has no letters')
  const [x, y] = [width / 2, (1 + (rows - 1) * LINE) / 2]
  const own = loops.map((loop) => loop.map(([a, b]) => [(a - x) * p.size, (b - y) * p.size]))
  return together(nest(crossing(own, true) ? united(own) : own).map((one) => extruded(one, { twist: 0, taper: 1, ...p })))
}

function extruded(loops, { depth, bevel, bevelSteps, twist, taper }) {
  const half = depth / 2
  const b = Math.min(bevel, half * 0.999)
  const moves = b > 1e-9 ? drawIn(loops, b) : null
  const middle = [0, 1].map((k) => (Math.max(...loops[0].map((q) => q[k])) + Math.min(...loops[0].map((q) => q[k]))) / 2)
  const span = [0, 1].map((k) => Math.max(...loops[0].map((q) => q[k])) - Math.min(...loops[0].map((q) => q[k])) || 1)
  // The rows from the back to the front: how far the rim is drawn in, and where the row is.
  const rows = []
  const flat = Math.abs(twist) > 1e-9 || Math.abs(taper - 1) > 1e-9 ? Math.max(1, Math.ceil(Math.abs(twist) / 6), 4) : 1
  if (moves) for (let i = 0; i < bevelSteps; i++) rows.push([1 - Math.sin((i / bevelSteps) * (Math.PI / 2)), -half + b * (1 - Math.cos((i / bevelSteps) * (Math.PI / 2)))])
  for (let i = 0; i <= flat; i++) rows.push([0, -half + b * (moves ? 1 : 0) + ((depth - (moves ? 2 * b : 0)) * i) / flat])
  if (moves) for (let i = 1; i <= bevelSteps; i++) rows.push([1 - Math.cos((i / bevelSteps) * (Math.PI / 2)), half - b + b * Math.sin((i / bevelSteps) * (Math.PI / 2))])
  const points = []
  const from = loops.map((loop, l) =>
    rows.map(([into, z]) => {
      const first = points.length / 3
      const t = (z + half) / depth
      const size = 1 + (taper - 1) * t
      const [cos, sin] = [Math.cos(twist * t * RAD), Math.sin(twist * t * RAD)]
      loop.forEach((q, i) => {
        const x = (q[0] + (moves ? moves[l][i][0] * into : 0) - middle[0]) * size
        const y = (q[1] + (moves ? moves[l][i][1] * into : 0) - middle[1]) * size
        points.push(middle[0] + x * cos - y * sin, middle[1] + x * sin + y * cos, z)
      })
      return first
    }),
  )
  const faces = []
  const uvs = []
  const plan = (i) => [(points[i * 3] - middle[0]) / span[0] + 0.5, (points[i * 3 + 1] - middle[1]) / span[1] + 0.5]
  loops.forEach((loop, l) => {
    const total = reach(loop.map((q) => [...q, 0]), true)
    let gone = 0
    loop.forEach((q, i) => {
      const k = (i + 1) % loop.length
      const long = Math.hypot(loop[k][0] - q[0], loop[k][1] - q[1])
      const [u0, u1] = [gone / total, (gone + long) / total]
      gone += long
      for (let r = 0; r < rows.length - 1; r++) {
        faces.push([from[l][r] + i, from[l][r] + k, from[l][r + 1] + k, from[l][r + 1] + i])
        const [v0, v1] = [(rows[r][1] + half) / depth, (rows[r + 1][1] + half) / depth]
        uvs.push([u0, v0, u1, v0, u1, v1, u0, v1])
      }
    })
  })
  for (const [row, front] of [[0, false], [rows.length - 1, true]]) {
    const at = loops.flatMap((loop, l) => loop.map((_, i) => from[l][row] + i))
    for (const face of capOf(loops.map((loop, l) => loop.map((_, i) => pointOf(points, from[l][row] + i))))) {
      const three = (front ? face : face.slice().reverse()).map((i) => at[i])
      faces.push(three)
      uvs.push(three.flatMap((i) => (front ? plan(i) : [1 - plan(i)[0], plan(i)[1]])))
    }
  }
  return body(points, faces, uvs)
}

function tube(p) {
  const radii = Array.isArray(p.radius) ? p.radius : p.points.map(() => p.radius)
  const known = p.points.map((at, i) => [...at, radii[Math.min(i, radii.length - 1)]])
  const each = Math.max(3, Math.round(8 * finer(p)))
  const line = p.smooth && known.length > 2 ? through(known, { closed: p.closed, parts: each, places: 3 }) : known.map((q) => q.slice())
  // Between two points it is never wider or thinner than at both, and only an end can be a tip.
  line.forEach((q, i) => {
    const [a, b] = p.smooth && known.length > 2 ? [known[Math.floor(i / each) % known.length], known[Math.min(Math.floor(i / each) + 1, p.closed ? Infinity : known.length - 1) % known.length]] : [q, q]
    const end = !p.closed && (i === 0 || i === line.length - 1)
    q[3] = Math.max(clamp(q[3], Math.min(a[3], b[3]), Math.max(a[3], b[3])), end ? 0 : 1e-5)
  })
  const round = p.sides || Math.max(8, Math.round(20 * finer(p)))
  const n = line.length
  const at = (i) => line[((i % n) + n) % n]
  const way = line.map((_, i) => {
    const before = p.closed || i > 0 ? unit(sub(at(i), at(i - 1)), [0, 0, 0]) : [0, 0, 0]
    const after = p.closed || i < n - 1 ? unit(sub(at(i + 1), at(i)), [0, 0, 0]) : [0, 0, 0]
    return unit(add(before, after), before)
  })
  // A frame goes along the line and turns no more than the line does.
  let side = unit(cross(way[0], Math.abs(way[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const frames = way.map((w, i) => {
    if (i) side = spin(turnBetween(way[i - 1], w), side)
    side = unit(sub(side, mul(w, dot(side, w))))
    return side
  })
  if (p.closed) {
    // What it turned by on the way round is given back bit by bit, so that the ends meet.
    const last = spin(turnBetween(way[n - 1], way[0]), frames[n - 1])
    const off = Math.atan2(dot(cross(last, frames[0]), way[0]), dot(last, frames[0])) / RAD
    frames.forEach((f, i) => (frames[i] = spin(turnAbout(way[i], (off * i) / n), f)))
  }
  const points = []
  const rows = []
  const row = (centre, w, f, r, v) => {
    const from = points.length / 3
    const other = cross(w, f)
    if (r < 1e-9) points.push(centre[0], centre[1], centre[2])
    else for (let j = 0; j < round; j++) points.push(...add(centre, add(mul(f, Math.cos((j / round) * 2 * Math.PI) * r), mul(other, Math.sin((j / round) * 2 * Math.PI) * r))))
    rows.push({ from, tip: r < 1e-9, v })
  }
  const total = reach(line, p.closed) || 1
  const domes = p.round && !p.closed ? Math.max(2, Math.round(5 * finer(p))) : 0
  const dome = (i, sign) => {
    const steps = evenly(domes).map((k) => (k + 1) / domes)
    for (const s of sign < 0 ? steps.reverse() : steps) {
      const a = (s * Math.PI) / 2
      row(add(line[i], mul(way[i], Math.sin(a) * line[i][3] * sign)), way[i], frames[i], s === 1 ? 0 : Math.cos(a) * line[i][3], sign < 0 ? 0 : 1)
    }
  }
  if (domes && line[0][3] > 1e-9) dome(0, -1)
  let gone = 0
  line.forEach((q, i) => {
    if (i) gone += Math.hypot(...sub(q, line[i - 1]))
    // The sides of a bend come together: its row leans, and is as wide as the bend is sharp.
    const before = i || p.closed ? unit(sub(at(i), at(i - 1)), way[i]) : way[i]
    row(q, way[i], frames[i], q[3] / (p.smooth ? 1 : clamp(dot(before, way[i]), 0.5, 1)), gone / total)
  })
  if (domes && line[n - 1][3] > 1e-9) dome(n - 1, 1)
  if (p.closed) rows.push({ ...rows[0], v: 1 })
  const faces = []
  const uvs = []
  for (let i = 0; i < rows.length - 1; i++) {
    const [a, b] = [rows[i], rows[i + 1]]
    if (a.tip && b.tip) continue
    for (let j = 0; j < round; j++) {
      const k = (j + 1) % round
      const [u, w] = [j / round, (j + 1) / round]
      if (a.tip) faces.push([a.from, b.from + k, b.from + j])
      else if (b.tip) faces.push([a.from + j, a.from + k, b.from])
      else faces.push([a.from + j, a.from + k, b.from + k, b.from + j])
      uvs.push(a.tip ? [(u + w) / 2, a.v, w, b.v, u, b.v] : b.tip ? [u, a.v, w, a.v, (u + w) / 2, b.v] : [u, a.v, w, a.v, w, b.v, u, b.v])
    }
  }
  const disc = evenly(round).flatMap((j) => [0.5 + Math.cos((j / round) * 2 * Math.PI) / 2, 0.5 + Math.sin((j / round) * 2 * Math.PI) / 2])
  if (!p.closed && !rows[0].tip) {
    faces.push(evenly(round).map((j) => rows[0].from + round - 1 - j))
    uvs.push(disc)
  }
  if (!p.closed && !rows[rows.length - 1].tip) {
    faces.push(evenly(round).map((j) => rows[rows.length - 1].from + j))
    uvs.push(disc)
  }
  return body(points, faces, uvs, creaseOf(p, p.sides))
}

function mesh({ points, faces, smooth }) {
  const count = points.length
  if (count && !faces.length) throw new Error(`it has ${count} points and no face: say which of them a face goes round, or no points either`)
  for (const face of faces) {
    const wrong = face.find((i) => i < 0 || i >= count)
    if (wrong !== undefined) throw new Error(`one of its faces names point ${wrong}, and it has points 0 to ${count - 1}`)
  }
  let out = body(points.flat(), faces.map((face) => face.slice()), null, smooth ? 180 : 1)
  // A closed one whose faces all look inwards was wound the other way round: it is turned out.
  if (closed(out) && volume(out) < 0) out = turnedOut(out)
  return out
}

function volume(of) {
  return cut(of).faces.reduce((sum, [a, b, c]) => sum + dot(pointOf(of.points, a), cross(pointOf(of.points, b), pointOf(of.points, c))) / 6, 0)
}

// ---- what each is told ---------------------------------------------------------------------------------------

// Each shape with its fields: what a field takes (see doc/fields.js), what it is when nothing is said, and what it
// is for, in the words of the page and of the tools.
const detail = { kind: 'detail', of: 'normal', about: 'how finely its curves are drawn: low, normal, high, or a number such as 0.5' }
const flat = { kind: 'flag', of: false, about: 'draws every face flat, for a low-poly look' }
const sides = { kind: 'count', of: 0, min: 3, max: 256, none: 0, about: 'how many sides its circle has; few make a prism, and none given makes it round' }
const arc = { kind: 'angle', of: FULL, min: 1, max: FULL, about: 'how far round it goes, 360 for all the way; the open part is at the back' }
const bevel = (of = 0) => ({ kind: 'length', of, about: 'how far its edges are rounded' })
const bevelSteps = { kind: 'count', of: 4, min: 1, max: 12, about: 'how finely a rounded edge is drawn; 1 cuts it straight' }

export const SHAPES = {
  box: {
    label: 'Box',
    about: 'a box, with round edges when it has a bevel',
    fields: { size: { kind: 'size', of: [1, 1, 1], about: 'its width, height and depth' }, bevel: bevel(), bevelSteps },
    make: box,
  },
  cylinder: {
    label: 'Cylinder',
    about: 'a cylinder; with another top it is a cone, with few sides a prism, with a wall a pipe',
    fields: {
      radius: { kind: 'length', of: 0.5, about: 'the radius of its foot' },
      height: { kind: 'length', of: 1, some: true, about: 'its height' },
      top: { kind: 'length', of: null, about: 'the radius of its top, when it is another; 0 makes a point' },
      sides,
      arc,
      wall: { kind: 'length', of: 0, about: 'the thickness of its wall, which makes it a pipe, open at both ends' },
      bevel: bevel(),
      bevelSteps,
    },
    make: cylinder,
  },
  sphere: {
    label: 'Sphere',
    about: 'a ball; with a part of 0.5 it is a dome',
    fields: { radius: { kind: 'length', of: 0.5, some: true, about: 'its radius' }, part: { kind: 'part', of: 1, min: 0.02, about: 'how much of it there is, from the top down: 0.5 is a dome, flat below' }, sides, arc },
    make: sphere,
  },
  icosphere: {
    label: 'Icosphere',
    about: 'a ball of even triangles, for rocks, gems and low-poly things',
    fields: { radius: { kind: 'length', of: 0.5, some: true, about: 'its radius' }, steps: { kind: 'count', of: 2, min: 0, max: 5, about: 'how often its 20 faces are cut in four' } },
    make: icosphere,
  },
  capsule: {
    label: 'Capsule',
    about: 'a cylinder with round ends',
    fields: { radius: { kind: 'length', of: 0.25, some: true, about: 'its radius' }, height: { kind: 'length', of: 1, some: true, about: 'its height with both ends' }, sides },
    make: capsule,
  },
  torus: {
    label: 'Ring',
    about: 'a ring lying flat',
    fields: { radius: { kind: 'length', of: 0.4, some: true, about: 'from its middle to the middle of its tube' }, tube: { kind: 'length', of: 0.12, some: true, about: 'the radius of its tube' }, sides, arc },
    make: torus,
  },
  plane: {
    label: 'Plane',
    about: 'a flat sheet lying on the ground, seen from both sides',
    fields: { size: { kind: 'sheet', of: [1, 1], about: 'its width and its depth' } },
    make: plane,
  },
  lathe: {
    label: 'Lathe',
    about: 'a profile turned about its middle: vases, bottles, bowls, chess pieces, wheels',
    fields: {
      profile: { kind: 'profile', of: [[0.3, 0], [0.4, 0.3], [0.2, 0.7], [0.25, 0.8]], about: 'its outline from below to above, each point [out from the middle, up]; it is closed to the middle at both ends, and one that ends where it began is a ring' }, // prettier-ignore
      smooth: { kind: 'flag', of: false, about: 'draws a smooth curve through the points' },
      wall: { kind: 'length', of: 0, about: 'the thickness of its wall, which leaves it open at the top like a glass; it has a floor where its profile begins in the middle, at [0, …], and none where it begins further out, like a lampshade' },
      sides,
      arc,
      bevel: bevel(),
    },
    make: lathe,
  },
  extrude: {
    label: 'Outline',
    about: 'an outline with a thickness: signs, letters, gears, brackets, stars',
    fields: {
      path: { kind: 'path', of: 'M-0.5 -0.5H0.5V0.5H-0.5Z', about: 'its outline as SVG path data in metres, with y going up, holes as outlines within and outlines that cross as one body, or a list of points [x, y]' },
      depth: { kind: 'length', of: 0.2, some: true, about: 'its thickness, front to back' },
      bevel: { ...bevel(), about: 'how far the rims of its front and its back are rounded; the corners of the outline are as round as the outline has them' },
      bevelSteps,
      twist: { kind: 'angle', of: 0, min: -3600, max: 3600, about: 'how far its front is turned against its back' },
      taper: { kind: 'factor', of: 1, max: 100, about: 'how large its front is against its back' },
    },
    make: extrude,
  },
  text: {
    label: 'Text',
    about: 'words as a body, which read from the front: cast letters, a name in chrome, a shop sign, a number on a door. Words that only lie on a surface are paint (guide marks)',
    fields: {
      text: { kind: 'text', of: 'Text', most: 120, about: 'the words; \\n begins a new line' },
      font: { kind: 'choice', of: 'block', from: Object.keys(FONTS).filter((one) => one !== 'round'), about: 'its letters' },
      size: { kind: 'length', of: 0.1, some: true, about: 'how tall a capital is' },
      depth: { kind: 'length', of: 0.02, some: true, about: 'its thickness, front to back' },
      bevel: bevel(),
      bevelSteps,
      weight: { kind: 'part', of: 0.4, about: 'how bold it is; .4 is as the face was drawn' },
      spacing: { kind: 'factor', of: 0, min: -0.2, max: 3, about: 'how much further apart its letters stand, in capitals' },
      align: { kind: 'choice', of: 'center', from: ['left', 'center', 'right'], about: 'how its lines stand to one another' },
    },
    make: lettered,
  },
  tube: {
    label: 'Tube',
    about: 'a round line through points: cables, handles, branches, tails, limbs',
    fields: {
      points: { kind: 'points', of: [[-0.5, 0, 0], [0, 0.3, 0], [0.5, 0, 0]], least: 2, about: 'where it goes, each point [x, y, z]' }, // prettier-ignore
      radius: { kind: 'lengths', of: 0.05, about: 'its radius, or a list with one for each point; 0 at an end makes a tip' },
      smooth: { kind: 'flag', of: true, about: 'curves through its points instead of going straight from one to the next' },
      closed: { kind: 'flag', of: false, about: 'joins its end to its beginning' },
      round: { kind: 'flag', of: true, about: 'rounds its ends' },
      sides,
    },
    make: tube,
  },
  sweep: {
    label: 'Section along a line',
    about: 'a section drawn along a line: steel angle and channel, square tube, mouldings, straps, seals, ribbed hoses, ropes, with mitred or round corners. In a section the first number goes outwards, away from the middle of what the line bends round, and the second up from what it lies on',
    fields: {
      points: { kind: 'points', of: [[-0.5, 0, 0], [0.5, 0, 0]], least: 2, about: 'where it goes, each point [x, y, z]' }, // prettier-ignore
      section: { kind: 'section', from: Object.keys(SECTIONS), of: 'angle', about: `what is drawn along it: ${Object.entries(SECTIONS).map(([name, { about }]) => `${name} (${about})`).join('; ')}; or an outline of your own` },
      size: { kind: 'span', of: null, most: 2, about: 'how wide and how high its section is, or the width alone; none has it as large as it usually is' },
      wall: { kind: 'length', some: true, of: null, about: 'how thick what is made of sheet or hollow is' },
      closed: { kind: 'flag', of: false, about: 'joins its end to its beginning, as of a frame' },
      smooth: { kind: 'flag', of: false, about: 'curves through its points, instead of a mitre at each' },
      bend: { kind: 'length', of: 0, about: 'the radius that it goes round its corners with, as what is bent does' },
      turn: { kind: 'angle', of: 0, about: 'how far its section is turned about the line' },
      twist: { kind: 'angle', of: 0, min: -36_000, max: 36_000, about: 'how far it turns about the line on its way, as twisted iron does' },
      bevel: bevel(),
      up: { kind: 'way', of: null, about: 'where the top of its section looks; none looks out of the plane that the line lies in, or up' },
    },
    make: (p) => sweep(p, finer(p)),
  },
  loft: {
    label: 'Sections',
    about: 'a body that goes from section to section: blades, wings, hulls, grips, horns, claws, leaves, shoes, seats',
    fields: {
      sections: {
        kind: 'list', least: 2, most: 200, of: [{ at: [0, -0.5, 0], size: [0.4, 0.4] }, { at: [0, 0, 0], size: [0.7, 0.5] }, { at: [0, 0.5, 0], size: [0.3, 0.3] }], about: 'its sections from one end to the other', // prettier-ignore
        item: {
          at: { kind: 'point', needed: true, about: 'where its middle is, [x, y, z]' },
          size: { kind: 'pair', needed: true, min: 0, max: 10_000, about: 'how wide it is across, and how high towards up; 0 makes a tip' },
          turn: { kind: 'angle', of: 0, about: 'how far it is turned about the way on' },
          outline: { kind: 'section', from: Object.keys(OUTLINES), of: null, about: 'its own outline' },
          round: { kind: 'part', of: null, about: 'of a box: how round its corners are' },
        },
      },
      outline: { kind: 'section', from: Object.keys(OUTLINES), of: 'round', about: `the outline of those that say none: ${Object.entries(OUTLINES).map(([name, { about }]) => `${name} (${about})`).join(', ')}, or one of your own` },
      smooth: { kind: 'flag', of: true, about: 'curves through its sections instead of going straight from one to the next' },
      parallel: { kind: 'flag', of: false, about: 'all its sections lie one way, across the line from the first to the last, as in a blade or a hull; otherwise each lies across the line where it is, as in a horn' },
      ends: { kind: 'choice', from: ['flat', 'round'], of: 'flat', about: 'how it ends' },
      up: { kind: 'way', of: null, about: 'where the top of its sections looks' },
    },
    make: (p) => loft(p, finer(p)),
  },
  mesh: {
    label: 'Mesh',
    about: 'any form, from points and faces; the subdivide modifier makes a smooth one of a rough cage',
    fields: {
      points: { kind: 'points', of: [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], [0, 0.8, 0]], least: 3, none: true, about: 'its points, each [x, y, z]; [] together with faces [] is a mesh with nothing in it yet, for faces that lay puts down one by one' }, // prettier-ignore
      faces: { kind: 'faces', of: [[3, 2, 1, 0], [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]], none: true, about: 'its faces, each the numbers of three or more points, counter-clockwise seen from outside; the first point is 0' }, // prettier-ignore
      smooth: { kind: 'flag', of: false, about: 'shades it as one smooth surface' },
    },
    make: mesh,
  },
  part: {
    label: 'Ready part',
    about: 'a part as one buys it, such as a bolt, a latch, a hinge, a handle, a vent, a lamp or a foot: its back is at its place, its front looks to +z, its top is up',
    fields: {
      part: { kind: 'choice', of: 'hex bolt', from: Object.keys(PARTS), about: 'which one it is' },
      size: { kind: 'span', of: null, about: 'its width, or [width, height], or [width, height, depth]; none has it as large as they usually are' },
      count: { kind: 'count', of: null, min: 1, max: 400, about: 'how many slats, knuckles, spokes, holes, teeth, links or stitches it has; none has as many as fit' },
      open: { kind: 'angle', of: 0, min: 0, max: 360, about: 'how far that of it is turned or opened which turns or opens' },
      pieces: { kind: 'pieces', of: null, about: 'which of its pieces are of another material than it is, such as { "grip": "rubber", "screws": "steel" }; guide parts says what the pieces of each are called' },
    },
    make: (p) => partOf(p, finer(p), piece),
  },
  person: {
    label: 'Person',
    about: 'a head, a bust, a figure, a hand or a foot of a human being, or of a creature that was one: something living to begin from, with its front to +z. It stands on its foot or its cut. Guide people has its forms, its faces, its folds and the names of its places',
    heavy: true,
    needs: human,
    lies: true, // on a picture as it does with any detail
    lives: true,
    tags: ['suit'],
    wears: { suit: 'cloth' },
    fields: {
      part: { kind: 'choice', of: 'head', from: PARTS_OF, about: 'how much of it; a figure stands with its arms a little away from it, in a plain suit from its neck to its thighs' },
      size: { kind: 'length', of: null, some: true, about: 'how high it is; none has it as large as people are, a head about .28' },
      pieces: { kind: 'pieces', of: null, about: 'another material for the suit of a figure: suit' },
      age: { kind: 'factor', of: 30, min: 18, max: 110, about: 'its years: folds, hanging skin and a bent nose come by themselves' },
      feminine: { kind: 'part', of: 0.5, about: 'from the build of a man, 0, to that of a woman, 1' },
      weight: { kind: 'factor', of: 0, min: -1.5, max: 1.5, about: 'from gaunt, -1, to heavy, 1' },
      muscle: { kind: 'factor', of: 0, min: -1.5, max: 1.5, about: 'from slack, -1, to strong, 1' },
      descent: { kind: 'mix', of: null, from: WHO, min: 0, max: 1, about: 'where its forebears are from, in parts; none is a mix of all' },
      form: { kind: 'mix', of: null, from: FORMS, min: -4, max: 4, about: 'its features, each from -1 to 1 within what people have, and further for a creature' },
      face: { kind: 'mix', of: null, from: DOES, min: 0, max: 1.5, about: 'what its face does' },
      folds: { kind: 'mix', of: null, from: Object.fromEntries(Object.entries(FOLDS).map(([name, { about }]) => [name, about])), min: 0, max: 2.5, about: 'how deep its folds are; those that are not named are as its age and its face have them' },
      moles: { kind: 'count', of: 0, min: 0, max: 60, about: 'how many moles it has' },
      uneven: { kind: 'part', of: 0.4, about: 'how unlike its left and its right are, as nobody is the same on both' },
      detail: { kind: 'count', of: 2, min: 0, max: 4, about: 'how fine it is, each step four times as many faces: a head has 9,000 triangles at 0, 140,000 at 2 and 570,000 at 3, which its folds need from near' },
      seed: { kind: 'count', of: 1, min: 0, max: 9999, about: 'another number has other folds, moles and sides' },
    },
    make: person,
  },
  eyes: {
    label: 'Eyes',
    about: 'the eyes of a person, in their place behind its lids wherever that person stands, or one alone that looks to +z: a white with veins, a real iris, a pupil, and a clear wet skin over them. Their colours are their own',
    heavy: true,
    needs: human,
    inside: 'person',
    lives: true,
    tags: ['white', 'iris', 'pupil', 'clear', 'rims'],
    wears: { white: 'wet eye', iris: 'iris', pupil: 'pupil', clear: 'clear eye', rims: 'wet rim' },
    fields: {
      of: { kind: 'object', of: null, about: 'the person whose they are; none makes one eye alone, for a creature of your own' },
      size: { kind: 'length', of: null, some: true, about: 'how wide an eye is; none has them as they fit, or .024' },
      iris: { kind: 'colour', of: '#6b4a2b', about: 'the colour of the iris' },
      wide: { kind: 'factor', of: 0.5, min: 0.3, max: 0.8, about: 'how wide the iris is, of the eye: .5 is human, .7 an animal or a creature that shows little white' },
      white: { kind: 'colour', of: '#e9e0d4', about: 'the colour of the white' },
      pupil: { kind: 'choice', of: 'round', from: PUPILS, about: 'its form: slit is that of a cat, level slit that of a goat' },
      open: { kind: 'part', of: 0.36, about: 'how wide the pupil is, of the iris' },
      gaze: { kind: 'pair', of: [0, 0], min: -60, max: 60, about: 'where they look, in degrees: [to its left, up]' },
      veins: { kind: 'part', of: 0.4, about: 'how red the white is with veins' },
      clear: { kind: 'flag', of: true, about: 'has the clear skin over them, which makes them wet' },
      rims: { kind: 'colour', of: '#a06a5a', about: 'the colour of the wet rims of the lids, where those of a person touch its eyes' },
      pieces: { kind: 'pieces', of: null, about: 'another material for some of its pieces: white, iris, pupil, clear, rims' },
      detail: { kind: 'count', of: 2, min: 0, max: 3, about: 'how fine they are' },
      seed: { kind: 'count', of: 1, min: 0, max: 9999, about: 'another number has other veins and fibres' },
    },
    make: eyes,
  },
  teeth: {
    label: 'Teeth',
    about: 'the teeth, gums and tongue of a person, in their place behind its lips: seen where its mouth is open. They open and shut with its face',
    heavy: true,
    needs: human,
    inside: 'person',
    lives: true,
    tags: ['teeth', 'gums', 'tongue'],
    wears: { teeth: 'teeth', gums: 'gums', tongue: 'gums' },
    fields: {
      of: { kind: 'object', of: null, about: 'the person whose they are' },
      pointed: { kind: 'part', of: 0, about: 'how pointed they are, up to those of a beast' },
      gaps: { kind: 'part', of: 0.05, about: 'how far apart they stand' },
      uneven: { kind: 'part', of: 0.15, about: 'how crooked they are' },
      missing: { kind: 'part', of: 0, about: 'how many of them are gone, in parts of all' },
      wide: { kind: 'factor', of: 1, min: 0.5, max: 1.4, about: 'how wide the rows are, against what the cheeks leave them room for' },
      tongue: { kind: 'flag', of: true, about: 'has a tongue' },
      pieces: { kind: 'pieces', of: null, about: 'another material for some of its pieces: teeth, gums, tongue' },
      detail: { kind: 'count', of: 2, min: 0, max: 3, about: 'how fine they are' },
      seed: { kind: 'count', of: 1, min: 0, max: 9999, about: 'another number has other ones crooked or gone' },
    },
    make: teeth,
  },
}

// piece is the body of a shape of which only some fields are said: what a ready part is put together of.
const piece = (kind, said) => SHAPES[kind].make({ ...Object.fromEntries(Object.entries(SHAPES[kind].fields).map(([key, { of }]) => [key, of])), ...said })

for (const [kind, shape] of Object.entries(SHAPES)) {
  shape.kind = kind
  const plain = kind === 'plane' || kind === 'mesh' || kind === 'icosphere'
  if (shape.heavy) continue // what is so has its own fields for that
  Object.assign(shape.fields, kind === 'box' || plain ? { flat } : { detail, flat })
}

// piecesOf says of an object which pieces it has that may be of another material, and of what they are when nobody says: { tags, wears }.
export const piecesOf = ({ shape, part }) => (shape === 'person' && part !== 'figure' ? {} : shape === 'part' ? PARTS[part ?? SHAPES.part.fields.part.of] : SHAPES[shape]) ?? {}

// shaped is the body of a shape with all its fields filled in.
export function shaped(kind, fields) {
  const out = SHAPES[kind].make(fields)
  return fields.flat ? { ...out, crease: 0 } : out
}
