// body.js: what a shape is made of before it is drawn, and the way from there to what a graphics card takes.
//
// A body is { points, faces, uvs, crease }: points holds three numbers a point; a face is the list of its corners,
// as point numbers, counter-clockwise seen from outside, three or more; uvs has two numbers a corner beside it, or is
// null. An edge whose two faces turn by more than `crease` degrees stays an edge; all others are smooth.
//
// What else its faces and points say goes along through everything that is done to it (carry), and is there only where
// something says it:
//   looks    a face each: the name of its material, or null for that of the object
//   tags     a face each: a list of the names that it was given (select.js finds it by them), or null
//   colours  a point each: three linear numbers
//   marks    { name: a number from 0 to 1 a point }: masks, and what a brush or a bone holds of it
//   held     edges that stay sharp when the body is rounded off: three numbers each, its two points and how strongly, 0 to 1
//   told     what each change that was done to it said of itself (told.js)
//
// A mesh is { positions, normals, uvs, index, runs, from }: flat arrays, three corners a triangle, runs of triangles
// { start, count, material } that are made of one material each, and for each corner the point of the body it came from,
// and for each triangle its face.
import earcut from '../vendor/earcut.js'
import { topOf } from './groups.js'
import { Links, Places } from './links.js'
import { RAD, boxOf, cross, distance, dot, halfway, leftOf, length, sub, unit } from './vec.js'

export const CREASE = 40

export const body = (points = [], faces = [], uvs = null, crease = CREASE) => ({ points, faces, uvs, crease })

// carry gives a body that was made of another what the other's faces and points said. Its points are those of the other,
// in their places, and more after them: made is what is another now, faceOf[f] the old face that a new one came from, or
// -1, and mixed(n) what the n-th new point lies between, as [point, part, point, part, …].
export function carry(of, made, faceOf, mixed = () => []) {
  const out = { ...of, ...made }
  for (const key of ['looks', 'tags']) if (of[key]) out[key] = faceOf.map((f) => of[key][f] ?? null)
  if (!of.colours && !of.marks && !of.held) return out
  const before = of.points.length / 3
  const more = Array.from({ length: out.points.length / 3 - before }, (_, n) => mixed(n))
  if (of.held) out.held = heldAfter(of.held, before, more)
  if (!of.colours && !of.marks) return out
  const longer = (list, wide) => {
    const next = Array.from(list)
    for (const between of more) for (let k = 0; k < wide; k++) {
      let sum = 0
      for (let i = 0; i < between.length; i += 2) sum += next[between[i] * wide + k] * between[i + 1]
      next.push(sum)
    }
    return next
  }
  if (of.colours) out.colours = longer(of.colours, 3)
  if (of.marks) out.marks = Object.fromEntries(Object.entries(of.marks).map(([name, list]) => [name, longer(list, 1)]))
  return out
}

// heldAfter are held edges after some new points came: one that lies between the two ends of an edge cuts it in two.
function heldAfter(held, before, more) {
  const on = new Map()
  const all = before + more.length
  const keyOf = (a, b) => (a < b ? a * all + b : b * all + a)
  more.forEach(([a, s, b, t, ...rest], n) => {
    if (b === undefined || rest.length || a === b || !(s > 0 && t > 0)) return
    const key = keyOf(a, b)
    if (!on.has(key)) on.set(key, [])
    on.get(key).push({ at: a < b ? t : s, i: before + n })
  })
  if (!on.size) return held
  const out = []
  const stack = []
  for (let i = 0; i < held.length; i += 3) stack.push([held[i], held[i + 1], held[i + 2]])
  stack.reverse()
  while (stack.length) {
    const [a, b, much] = stack.pop()
    const cuts = on.get(keyOf(a, b))
    if (!cuts) {
      out.push(a, b, much)
      continue
    }
    const line = [Math.min(a, b), ...cuts.sort((one, two) => one.at - two.at).map((one) => one.i), Math.max(a, b)]
    for (let k = 1; k < line.length; k++) stack.push([line[k - 1], line[k], much])
  }
  return out
}

// heldIn gives how strongly an edge is held, by its two points: 0 for one that is not. It is null where none is.
export function heldIn({ held, points }) {
  if (!held?.length) return null
  const count = points.length / 3
  const known = new Map()
  for (let i = 0; i < held.length; i += 3) known.set(Math.min(held[i], held[i + 1]) * count + Math.max(held[i], held[i + 1]), held[i + 2])
  return (a, b) => known.get(a < b ? a * count + b : b * count + a) ?? 0
}

// some keeps those faces of a body that keep(face) says, and the points that they need.
export function some(of, keep) {
  const kept = of.faces.map((_, f) => f).filter(keep)
  const to = new Int32Array(of.points.length / 3).fill(-1)
  const from = []
  const faces = kept.map((f) => of.faces[f].map((i) => (to[i] < 0 ? ((to[i] = from.length), from.push(i), to[i]) : to[i])))
  const those = (list, wide) => {
    const out = []
    for (const i of from) for (let k = 0; k < wide; k++) out.push(list[i * wide + k])
    return out
  }
  const out = { ...of, points: those(of.points, 3), faces, uvs: of.uvs && kept.map((f) => of.uvs[f]) }
  for (const key of ['looks', 'tags']) if (of[key]) out[key] = kept.map((f) => of[key][f])
  if (of.colours) out.colours = those(of.colours, 3)
  if (of.marks) out.marks = Object.fromEntries(Object.entries(of.marks).map(([name, list]) => [name, those(list, 1)]))
  if (of.held) {
    out.held = []
    for (let i = 0; i < of.held.length; i += 3) if (to[of.held[i]] >= 0 && to[of.held[i + 1]] >= 0) out.held.push(to[of.held[i]], to[of.held[i + 1]], of.held[i + 2])
  }
  return out
}

export const pointOf = (points, i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]

// areaVector is the direction a face looks in, as long as twice its area.
export function areaVector(points, face) {
  let [x, y, z] = [0, 0, 0]
  for (let i = 0; i < face.length; i++) {
    const a = face[i] * 3
    const b = face[(i + 1) % face.length] * 3
    x += (points[a + 1] - points[b + 1]) * (points[a + 2] + points[b + 2])
    y += (points[a + 2] - points[b + 2]) * (points[a] + points[b])
    z += (points[a] - points[b]) * (points[a + 1] + points[b + 1])
  }
  return [x, y, z]
}

// looksOf are those of all faces, three numbers each, and unitsOf the same as long as 1, or nothing where a face has no area.
function looksOf(points, faces) {
  const out = new Float64Array(faces.length * 3)
  for (let f = 0, o = 0; f < faces.length; f++, o += 3) {
    const face = faces[f]
    const n = face.length
    let x = 0
    let y = 0
    let z = 0
    for (let i = 0; i < n; i++) {
      const a = face[i] * 3
      const b = face[i + 1 === n ? 0 : i + 1] * 3
      x += (points[a + 1] - points[b + 1]) * (points[a + 2] + points[b + 2])
      y += (points[a + 2] - points[b + 2]) * (points[a] + points[b])
      z += (points[a] - points[b]) * (points[a + 1] + points[b + 1])
    }
    out[o] = x
    out[o + 1] = y
    out[o + 2] = z
  }
  return out
}

function unitsOf(looks) {
  const out = new Float64Array(looks.length)
  for (let o = 0; o < looks.length; o += 3) {
    const size = Math.hypot(looks[o], looks[o + 1], looks[o + 2])
    if (!(size > 1e-12)) continue
    out[o] = looks[o] / size
    out[o + 1] = looks[o + 1] / size
    out[o + 2] = looks[o + 2] / size
  }
  return out
}

// startsOf is where the corners of each face begin, when those of all stand in one row, and how many they are at its end.
function startsOf(faces) {
  const out = new Uint32Array(faces.length + 1)
  for (let f = 0; f < faces.length; f++) out[f + 1] = out[f] + faces[f].length
  return out
}

// ---- faces of more than three corners ------------------------------------------------------------------------

const THREE = [0, 1, 2]
const ACROSS = [0, 1, 2, 0, 2, 3]
const OVER = [1, 2, 3, 1, 3, 0]

// isAcross says whether a face of four corners is cut from its first to its third, and not from its second to its fourth.
function isAcross(points, face, taken) {
  const [a, b, c, d] = [face[0] * 3, face[1] * 3, face[2] * 3, face[3] * 3]
  let [x, y, z] = [0, 0, 0]
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? a : i === 1 ? b : i === 2 ? c : d
    const q = i === 0 ? b : i === 1 ? c : i === 2 ? d : a
    x += (points[p + 1] - points[q + 1]) * (points[p + 2] + points[q + 2])
    y += (points[p + 2] - points[q + 2]) * (points[p] + points[q])
    z += (points[p] - points[q]) * (points[p + 1] + points[q + 1])
  }
  const size = Math.hypot(x, y, z)
  if (size > 1e-12) [x, y, z] = [x / size, y / size, z / size]
  else [x, y, z] = [0, 1, 0]
  const first = Math.min(turnAt(points, a, b, c, x, y, z), turnAt(points, a, c, d, x, y, z))
  const second = Math.min(turnAt(points, b, c, d, x, y, z), turnAt(points, b, d, a, x, y, z))
  if (taken && taken(0, 2) !== taken(1, 3) && Math.min(first, second) > -Math.max(first, second)) return taken(1, 3)
  if (!(first > 0 && second > 0)) return first >= second
  return Math.hypot(points[a] - points[c], points[a + 1] - points[c + 1], points[a + 2] - points[c + 2]) <= Math.hypot(points[b] - points[d], points[b + 1] - points[d + 1], points[b + 2] - points[d + 2]) * 1.0001
}

// turnAt is twice the area of a triangle as it is seen from a direction: less than nothing where it looks away.
export function turnAt(p, a, b, c, x, y, z) {
  const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
  const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
  return (uy * vz - uz * vy) * x + (uz * vx - ux * vz) * y + (ux * vy - uy * vx) * z
}

// triangles gives the corners of a face three by three, as places in the face's own list, which nobody may change. taken(a, b)
// says of two of those places that no side of a triangle goes from one to the other, where that can be helped.
export function triangles(points, face, taken = null) {
  if (face.length === 3) return THREE
  if (face.length === 4) return isAcross(points, face, taken) ? ACROSS : OVER
  const up = unit(areaVector(points, face))
  const at = face.map((i) => pointOf(points, i))
  const form = convex(at, up)
  if (form === 'round' && !taken) return at.slice(2).flatMap((_, i) => [0, i + 1, i + 2])
  // Laid flat on the plane it is nearest to, and cut there.
  const x = unit(sub(at[1], at[0]), [1, 0, 0])
  const right = unit(sub(x, up.map((n) => n * dot(up, x))), Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])
  const upward = cross(up, right)
  const flat = at.map((p) => [dot(sub(p, at[0]), right), dot(sub(p, at[0]), upward)])
  if (at.length <= EARS) return ears(flat, taken)
  const out = earcut(flat.flat())
  if (out.length !== (at.length - 2) * 3) return ears(flat, taken)
  for (let i = 0; i < out.length; i += 3) {
    if (dot(cross(sub(at[out[i + 1]], at[out[i]]), sub(at[out[i + 2]], at[out[i]])), up) < 0) [out[i + 1], out[i + 2]] = [out[i + 2], out[i + 1]]
  }
  return out
}

// ears cuts a flat outline in triangles, ear after ear, and always the one that is least like a splinter. A point that lies on
// a straight side is a corner of some of them too, so that whatever lies beside the outline still meets it there. All points
// are met in any case: of an outline that crosses itself the triangles do as well.
const EARS = 400 // corners of an outline that it takes first: earcut is quicker with many, but may leave some out
const STRAIGHT = 1e-6 // of its size: how far from a side a point may be that lies on it. A body that was sent has its places to seven digits
function ears(flat, taken) {
  const far = ([ax, ay], [bx, by]) => (bx - ax) ** 2 + (by - ay) ** 2
  const most = Math.max(...flat.map(([x, y]) => x * x + y * y)) || 1
  const [least, near] = [most * 1e-12, most * STRAIGHT]
  const left = flat.map((_, i) => i)
  const out = []
  const three = (k) => [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]]
  const formed = (a, b, c) => leftOf(a, b, c) / (Math.max(far(a, b), far(b, c), far(c, a)) || 1)
  // How good an ear is at a place of what is left: its area against its longest side, or 0 where there is none.
  const worth = (k) => {
    const n = left.length
    const [i, j, l] = three(k)
    const [a, b, c] = [flat[i], flat[j], flat[l]]
    if (leftOf(a, b, c) <= least || taken?.(i, l)) return 0
    for (let m = 2; m < n - 1; m++) {
      const p = flat[left[(k + m) % n]]
      if (leftOf(a, b, p) >= -near && leftOf(b, c, p) >= -near && leftOf(c, a, p) >= -near && p !== a && p !== b && p !== c) return 0
    }
    return formed(a, b, c)
  }
  const known = left.map((_, k) => worth(k))
  while (left.length > 3) {
    let best = 0
    for (let k = 1; k < known.length; k++) if (known[k] > known[best] * 1.0001) best = k
    if (!(known[best] > 0)) {
      // None is clean: the best formed one goes, and those that would use a side again last of all.
      const rank = (k) => {
        const [i, j, l] = three(k)
        return formed(flat[i], flat[j], flat[l]) - (taken?.(i, l) ? 10 : 0)
      }
      best = left.reduce((top, _, k) => (rank(k) > rank(top) ? k : top), 0)
    }
    out.push(...three(best))
    left.splice(best, 1)
    known.splice(best, 1)
    // Only the ears beside it are others now; one that was none may be one.
    const n = left.length
    for (let k = 0; k < n; k++) if (!(known[k] > 0) || k === (best + n - 1) % n || k === best % n) known[k] = worth(k)
  }
  return [...out, ...left]
}

// convex says whether an outline has no dent: "round" when all its corners turn, "straight" when some lie on a straight side.
function convex(at, up) {
  const n = at.length
  let round = 0
  let straight = false
  for (let i = 0; i < n; i++) {
    const a = sub(at[(i + 1) % n], at[i])
    const b = sub(at[(i + 2) % n], at[(i + 1) % n])
    const turn = dot(cross(a, b), up)
    const least = STRAIGHT * length(a) * length(b)
    if (turn < -least) return false
    if (turn <= least) straight = true
    round += Math.atan2(turn, dot(a, b))
  }
  return round < Math.PI * 2 + 0.1 && (straight ? 'straight' : 'round')
}

// cut has every face made of three corners.
export function cut(of) {
  if (of.faces.every((face) => face.length === 3)) return of
  const parts = partsOf(of)
  const faces = []
  const uvs = of.uvs && []
  const faceOf = []
  of.faces.forEach((face, f) => {
    if (face.length === 3) {
      faces.push(face)
      faceOf.push(f)
      uvs?.push(of.uvs[f])
      return
    }
    const t = parts[f]
    for (let i = 0; i < t.length; i += 3) {
      faces.push([face[t[i]], face[t[i + 1]], face[t[i + 2]]])
      faceOf.push(f)
      uvs?.push([0, 1, 2].flatMap((k) => [of.uvs[f][t[i + k] * 2], of.uvs[f][t[i + k] * 2 + 1]]))
    }
  })
  return carry(of, { faces, uvs }, faceOf)
}

// partsOf is how each face of a body is cut in triangles: see triangles.
function partsOf({ points, faces }) {
  const parts = faces.map((face) => triangles(points, face))
  // Two faces that meet in more than an edge may be cut from one of those points to the other both: no edge has more than two
  // faces, so one of them goes another way.
  const taken = new Links(points.length / 3, faces.length * 3)
  for (const face of faces) for (let i = 0; i < face.length; i++) taken.of(face[i], face[i + 1 === face.length ? 0 : i + 1])
  // within calls has for each side of a triangle that lies within its face, until that says true.
  const within = (face, t, has) => {
    for (let i = 0; i < t.length; i++) {
      const a = t[i]
      const b = t[i % 3 === 2 ? i - 2 : i + 1]
      if (a < b && b - a !== 1 && b - a !== face.length - 1 && has(face[a], face[b])) return true
    }
    return false
  }
  const isTaken = (a, b) => taken.find(a, b) >= 0
  const take = (a, b) => void taken.of(a, b)
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f]
    if (face.length === 3) continue
    if (within(face, parts[f], isTaken)) parts[f] = triangles(points, face, (a, b) => isTaken(face[a], face[b]))
    within(face, parts[f], take)
  }
  return parts
}

// ---- to a mesh -----------------------------------------------------------------------------------------------

// finish makes the mesh of a body: normals that keep its edges, each corner once. Another form of a body has its corners in
// the same order when it is finished with `rest`, the body whose form it is: that says where the edges are.
export function finish(of, material = null, rest = of) {
  const { points, faces } = of
  const looks = looksOf(points, faces)
  const still = rest === of ? looks : looksOf(rest.points, faces)
  const units = unitsOf(still)
  const start = startsOf(faces)
  const corners = start[faces.length]
  const group = groupsOf(of, rest, units, start)

  // The larger a face and the wider its corner, the more it says about the normal: flat faces stay flat beside the
  // round of a bevel.
  const sums = new Float64Array(corners * 3)
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f]
    const n = face.length
    for (let i = 0; i < n; i++) {
      const wide = wideAt(points, face[i] * 3, face[i + 1 === n ? 0 : i + 1] * 3, face[i ? i - 1 : n - 1] * 3)
      const r = topOf(group, start[f] + i) * 3
      sums[r] += looks[f * 3] * wide
      sums[r + 1] += looks[f * 3 + 1] * wide
      sums[r + 2] += looks[f * 3 + 2] * wide
    }
  }

  const positions = []
  const normals = []
  const uvs = []
  const colours = of.colours && []
  const from = []
  // Of each group the corners of the mesh that are made of it, one after the other: they are of one point and one normal, and
  // have different places on a picture.
  const first = new Int32Array(corners).fill(-1)
  const after = []
  const vertex = (f, i) => {
    const r = topOf(group, start[f] + i)
    const u = of.uvs ? of.uvs[f][i * 2] : 0
    const v = of.uvs ? of.uvs[f][i * 2 + 1] : 0
    let last = -1
    for (let at = first[r]; at >= 0; last = at, at = after[at]) if (Math.abs(uvs[at * 2] - u) < 1e-6 && Math.abs(uvs[at * 2 + 1] - v) < 1e-6) return at
    const at = from.length
    const p = faces[f][i] * 3
    positions.push(points[p], points[p + 1], points[p + 2])
    const [x, y, z] = [sums[r * 3], sums[r * 3 + 1], sums[r * 3 + 2]]
    const size = Math.hypot(x, y, z)
    if (size > 1e-12) normals.push(x / size, y / size, z / size)
    else normals.push(units[f * 3], units[f * 3 + 1], units[f * 3 + 2])
    uvs.push(u, v)
    colours?.push(of.colours[p], of.colours[p + 1], of.colours[p + 2])
    from.push(faces[f][i])
    after.push(-1)
    if (last < 0) first[r] = at
    else after[last] = at
    return at
  }
  // Triangles of one material stand side by side.
  const byLook = new Map()
  for (let f = 0; f < faces.length; f++) {
    if (Math.hypot(still[f * 3], still[f * 3 + 1], still[f * 3 + 2]) < 1e-14) continue // a face with no area draws nothing
    const look = of.looks?.[f] ?? material
    const { list, whose } = byLook.get(look) ?? byLook.set(look, { list: [], whose: [] }).get(look)
    const t = triangles(rest.points, faces[f])
    for (let n = 0; n < t.length; n++) {
      list.push(vertex(f, t[n]))
      if (n % 3 === 0) whose.push(f)
    }
  }
  const all = [...byLook.values()].reduce((sum, { list }) => sum + list.length, 0)
  const runs = []
  const index = new Uint32Array(all)
  const own = new Uint32Array(all / 3)
  let at = 0
  for (const [look, { list, whose }] of byLook) {
    runs.push({ start: at, count: list.length, material: look })
    index.set(list, at)
    own.set(whose, at / 3)
    at += list.length
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    index,
    runs,
    from: new Uint32Array(from),
    faces: own,
    ...(colours ? { colours: new Float32Array(colours) } : {}),
  }
}

// groupsOf puts the corners that meet at a point in groups (groups.js): they belong together when only smooth edges lie between
// their faces. One that is held is not smooth.
function groupsOf({ points, faces, crease }, rest, units, start) {
  const group = new Uint32Array(start[faces.length])
  for (let i = 0; i < group.length; i++) group[i] = i
  const smooth = Math.cos(Math.min(180, crease ?? CREASE) * RAD) - 1e-9
  if (!(smooth < 1 - 1e-9)) return group
  const held = heldIn(rest)
  const links = new Links(points.length / 3, group.length / 2 + 8)
  // The corner at the lower and at the higher end of each edge, and the face, of that which came to it last.
  let lows = new Int32Array(links.ends.length / 2).fill(-1)
  let highs = new Int32Array(lows.length)
  let whose = new Int32Array(lows.length)
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f]
    for (let i = 0; i < face.length; i++) {
      const next = i + 1 === face.length ? 0 : i + 1
      const a = face[i]
      const b = face[next]
      const e = links.of(a, b)
      if (e >= lows.length) {
        const known = lows.length
        ;[lows, highs, whose] = [lows, highs, whose].map((list) => {
          const out = new Int32Array(known * 2)
          out.set(list)
          return out
        })
        lows.fill(-1, known)
      }
      const [low, high] = a < b ? [start[f] + i, start[f] + next] : [start[f] + next, start[f] + i]
      const [was, wasHigh, g] = [lows[e], highs[e], whose[e] * 3]
      lows[e] = low
      highs[e] = high
      whose[e] = f
      if (was < 0 || units[f * 3] * units[g] + units[f * 3 + 1] * units[g + 1] + units[f * 3 + 2] * units[g + 2] < smooth || (held && held(a, b) >= 0.5)) continue
      group[topOf(group, low)] = topOf(group, was)
      group[topOf(group, high)] = topOf(group, wasHigh)
    }
  }
  return group
}

// wideAt is how wide a face is at a corner p, between the corners a and b.
function wideAt(points, p, a, b) {
  let [ax, ay, az] = [points[a] - points[p], points[a + 1] - points[p + 1], points[a + 2] - points[p + 2]]
  let [bx, by, bz] = [points[b] - points[p], points[b + 1] - points[p + 1], points[b + 2] - points[p + 2]]
  const [long, wide] = [Math.hypot(ax, ay, az), Math.hypot(bx, by, bz)]
  if (long > 1e-12) [ax, ay, az] = [ax / long, ay / long, az / long]
  else [ax, ay, az] = [0, 0, 0]
  if (wide > 1e-12) [bx, by, bz] = [bx / wide, by / wide, bz / wide]
  else [bx, by, bz] = [0, 0, 0]
  return Math.acos(Math.min(1, Math.max(-1, ax * bx + ay * by + az * bz)))
}

// namesOf are the names of the triangles of a mesh, which says them as { name: [[from which on, how many], …] }: a Map of lists.
function namesOf(tags) {
  const names = new Map()
  for (const [name, ranges] of Object.entries(tags)) for (const [first, count] of ranges) for (let t = first; t < first + count; t++) names.set(t, [...(names.get(t) ?? []), name])
  return names
}

// pairsOf has a 1 for each triangle that is one face of four corners with the next. A body that was frozen says which are, as
// [[from which on, how many], …]; to is the point of each corner: a face is of four that are not the same.
function pairsOf({ index, quads }, to) {
  const pairs = new Uint8Array(quads ? index.length / 3 : 0)
  for (const [first, count] of quads ?? []) {
    for (let t = first; t + 1 < Math.min(first + count, pairs.length); t += 2) {
      const [a, b, c, , , d] = index.subarray(t * 3, t * 3 + 6)
      if (index[t * 3 + 3] === a && index[t * 3 + 4] === c && new Set([to[a], to[b], to[c], to[d]]).size === 4) pairs[t] = 1
    }
  }
  return pairs
}

// weld makes a body of a mesh: corners at one place are one point again.
export function weld(mesh, crease = CREASE) {
  const box = boxOf(mesh.positions)
  const size = Math.max(...sub(box.max, box.min), 1e-6)
  const step = size * 1e-6
  const known = new Places(mesh.positions.length / 3)
  const points = []
  const colours = mesh.colours && []
  const to = new Uint32Array(mesh.positions.length / 3)
  const { positions } = mesh
  for (let i = 0, p = 0; i < to.length; i++, p += 3) {
    to[i] = known.of(Math.round(positions[p] / step), Math.round(positions[p + 1] / step), Math.round(positions[p + 2] / step))
    if (to[i] * 3 < points.length) continue
    points.push(positions[p], positions[p + 1], positions[p + 2])
    colours?.push(mesh.colours[p], mesh.colours[p + 1], mesh.colours[p + 2])
  }
  const marks = mesh.marks && Object.fromEntries(Object.entries(mesh.marks).map(([name, values]) => {
    const own = new Array(points.length / 3).fill(0)
    values.forEach((n, i) => (own[to[i]] = n))
    return [name, own]
  }))
  const names = mesh.tags && namesOf(mesh.tags)
  const tags = names && []
  const faces = []
  // One that was frozen without places on a picture has none: a list for each of a million faces would take more room than those.
  const uvs = mesh.quads && mesh.uvs?.every((n) => n === 0) ? null : []
  const uvAt = (i, k) => mesh.uvs?.[i * 2 + k] ?? 0
  const looks = mesh.runs?.some((run) => run.material) ? [] : null
  let run = 0
  const pairs = pairsOf(mesh, to)
  for (let i = 0; i < mesh.index.length; i += 3) {
    const [a, b, c] = [mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]]
    const isPair = pairs[i / 3] === 1
    const d = isPair ? mesh.index[i + 5] : -1
    if (to[a] === to[b] || to[b] === to[c] || to[a] === to[c]) continue
    faces.push(isPair ? [to[a], to[b], to[c], to[d]] : [to[a], to[b], to[c]])
    tags?.push(names.get(i / 3) ?? null)
    if (uvs) {
      const own = [uvAt(a, 0), uvAt(a, 1), uvAt(b, 0), uvAt(b, 1), uvAt(c, 0), uvAt(c, 1)]
      if (isPair) own.push(uvAt(d, 0), uvAt(d, 1))
      uvs.push(own)
    }
    if (looks) {
      while (run < mesh.runs.length - 1 && i >= mesh.runs[run].start + mesh.runs[run].count) run++
      looks.push(mesh.runs[run].material ?? null)
    }
    if (isPair) i += 3
  }
  return { ...body(points, faces, uvs, mesh.crease ?? crease), ...(looks ? { looks } : {}), ...(colours ? { colours } : {}), ...(marks ? { marks } : {}), ...(tags ? { tags } : {}) }
}

// pack is a body in few pieces, to send it from one thread to another; unpack gives it back.
export function pack({ points, faces, uvs, ...rest }) {
  const starts = startsOf(faces)
  const corners = new Uint32Array(starts[faces.length])
  const places = uvs && new Float32Array(corners.length * 2)
  faces.forEach((face, f) => {
    corners.set(face, starts[f])
    places?.set(uvs[f], starts[f] * 2)
  })
  return { ...rest, points: Float64Array.from(points), starts, corners, uvs: places }
}

export function unpack({ points, starts, corners, uvs, ...rest }) {
  const each = (list, wide) => {
    const out = []
    for (let f = 0; f + 1 < starts.length; f++) {
      const own = []
      for (let i = starts[f] * wide, end = starts[f + 1] * wide; i < end; i++) own.push(list[i])
      out.push(own)
    }
    return out
  }
  return { ...rest, points: Array.from(points), faces: each(corners, 1), uvs: uvs && each(uvs, 2) }
}

// edges are the lines where a body is not smooth, and its open rims: six numbers a line.
export function edges(of, crease = Math.max(of.crease ?? CREASE, 1)) {
  const { points, faces } = of
  const sharp = Math.cos(crease * RAD)
  const units = unitsOf(looksOf(points, faces))
  const links = new Links(points.length / 3, faces.length * 2)
  const open = [] // of each edge the face that came to it first, or -1 once there was another
  const ends = [] // and that one's corners there, in its own order
  const out = []
  const line = (a, b) => out.push(points[a * 3], points[a * 3 + 1], points[a * 3 + 2], points[b * 3], points[b * 3 + 1], points[b * 3 + 2])
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f]
    for (let i = 0; i < face.length; i++) {
      const [a, b] = [face[i], face[i + 1 === face.length ? 0 : i + 1]]
      const e = links.of(a, b)
      if (e === open.length) {
        open.push(f)
        ends.push(a, b)
        continue
      }
      const g = open[e] * 3
      if (g >= 0 && units[f * 3] * units[g] + units[f * 3 + 1] * units[g + 1] + units[f * 3 + 2] * units[g + 2] < sharp) line(a, b)
      open[e] = -1
    }
  }
  for (let e = 0; e < open.length; e++) if (open[e] >= 0) line(ends[e * 2], ends[e * 2 + 1])
  return new Float32Array(out)
}

// ---- finer bodies --------------------------------------------------------------------------------------------

// slice cuts the faces of a body where they cross each of these places along an axis (0, 1 or 2), so that it can bend
// there. The body keeps its form.
export function slice(of, axis, places) {
  let out = flat(of)
  for (const place of places) out = cutAt(out, axis, place)
  return out
}

// flat has no face with a dent in it: those are cut in three-cornered ones.
function flat(of) {
  if (of.faces.every((face) => face.length < 5)) return of
  const bent = (face) => face.length > 4 && !convex(face.map((i) => pointOf(of.points, i)), unit(areaVector(of.points, face)))
  const keep = of.faces.map((face) => !bent(face))
  if (keep.every(Boolean)) return of
  const part = (which) => {
    const own = of.faces.map((_, f) => f).filter(which)
    return { ...of, faces: own.map((f) => of.faces[f]), uvs: of.uvs && own.map((f) => of.uvs[f]), ...Object.fromEntries(['looks', 'tags'].filter((key) => of[key]).map((key) => [key, own.map((f) => of[key][f])])) }
  }
  const [whole, rest] = [part((f) => keep[f]), cut(part((f) => !keep[f]))]
  return { ...of, ...Object.fromEntries(['faces', 'uvs', 'looks', 'tags'].filter((key) => of[key]).map((key) => [key, [...whole[key], ...rest[key]]])) }
}

function cutAt(of, axis, place) {
  const points = of.points.slice()
  const count = points.length / 3
  const near = 1e-9
  const side = (i) => {
    const d = points[i * 3 + axis] - place
    return Math.abs(d) < near ? 0 : d
  }
  const middle = new Map()
  const lies = []
  const between = (a, b) => {
    const key = a < b ? a * count + b : b * count + a
    if (!middle.has(key)) {
      const t = side(a) / (side(a) - side(b))
      middle.set(key, points.length / 3)
      lies.push([a, 1 - t, b, t])
      for (let k = 0; k < 3; k++) points.push(points[a * 3 + k] + (points[b * 3 + k] - points[a * 3 + k]) * t)
    }
    return middle.get(key)
  }
  const faces = []
  const uvs = of.uvs && []
  const faceOf = []
  of.faces.forEach((face, f) => {
    const sides = face.map(side)
    if (!sides.some((d) => d > 0) || !sides.some((d) => d < 0)) {
      faces.push(face)
      faceOf.push(f)
      uvs?.push(of.uvs[f])
      return
    }
    const halves = [
      { sign: 1, face: [], uv: [] },
      { sign: -1, face: [], uv: [] },
    ]
    face.forEach((a, i) => {
      const next = (i + 1) % face.length
      const uv = of.uvs ? [of.uvs[f][i * 2], of.uvs[f][i * 2 + 1]] : [0, 0]
      for (const half of halves) {
        if (sides[i] * half.sign >= 0) {
          half.face.push(a)
          half.uv.push(...uv)
        }
      }
      if (sides[i] * sides[next] >= 0) return
      const t = sides[i] / (sides[i] - sides[next])
      const at = between(a, face[next])
      const to = of.uvs ? [of.uvs[f][next * 2], of.uvs[f][next * 2 + 1]] : [0, 0]
      for (const half of halves) {
        half.face.push(at)
        half.uv.push(uv[0] + (to[0] - uv[0]) * t, uv[1] + (to[1] - uv[1]) * t)
      }
    })
    for (const half of halves) {
      if (half.face.length < 3) continue
      faces.push(half.face)
      faceOf.push(f)
      uvs?.push(half.uv)
    }
  })
  return carry(of, { points, faces, uvs }, faceOf, (n) => lies[n])
}

// refine cuts a body until no edge is longer than `most`, or it has as many faces as is sensible.
export function refine(of, most, limit = 60_000) {
  let out = cut(of)
  for (let pass = 0; pass < 10; pass++) {
    const points = out.points.slice()
    const count = points.length / 3
    const long = (a, b) => distance(pointOf(points, a), pointOf(points, b)) > most * 1.0001
    const middle = new Map()
    const lies = []
    const between = (a, b) => {
      const key = a < b ? a * count + b : b * count + a
      if (!middle.has(key)) {
        middle.set(key, points.length / 3)
        lies.push([a, 0.5, b, 0.5])
        for (let k = 0; k < 3; k++) points.push((points[a * 3 + k] + points[b * 3 + k]) / 2)
      }
      return middle.get(key)
    }
    const faces = []
    const uvs = out.uvs && []
    const faceOf = []
    let finer = false
    out.faces.forEach((face, f) => {
      const cuts = [0, 1, 2].filter((i) => long(face[i], face[(i + 1) % 3]))
      const uv = out.uvs?.[f]
      if (!cuts.length) {
        faces.push(face)
        faceOf.push(f)
        uvs?.push(uv)
        return
      }
      finer = true
      // Its corners and the middles of its long edges, going round; an ear at each corner between two middles.
      const ring = []
      for (let i = 0; i < 3; i++) {
        const next = (i + 1) % 3
        ring.push({ at: face[i], uv: uv ? [uv[i * 2], uv[i * 2 + 1]] : null })
        if (cuts.includes(i)) ring.push({ at: between(face[i], face[next]), mid: true, uv: uv ? [(uv[i * 2] + uv[next * 2]) / 2, (uv[i * 2 + 1] + uv[next * 2 + 1]) / 2] : null })
      }
      const push = (...three) => {
        faces.push(three.map((one) => one.at))
        faceOf.push(f)
        uvs?.push(three.flatMap((one) => one.uv))
      }
      if (cuts.length === 3) {
        push(ring[0], ring[1], ring[5])
        push(ring[1], ring[2], ring[3])
        push(ring[3], ring[4], ring[5])
        push(ring[1], ring[3], ring[5])
      } else if (cuts.length === 2) {
        const tip = ring.findIndex((one, i) => !one.mid && ring[(i + 1) % 5].mid && ring[(i + 4) % 5].mid)
        const r = (i) => ring[(tip + i) % 5]
        push(r(0), r(1), r(4))
        const [a, b, c, d] = [r(1), r(2), r(3), r(4)]
        if (distance(pointOf(points, a.at), pointOf(points, c.at)) <= distance(pointOf(points, b.at), pointOf(points, d.at))) {
          push(a, b, c)
          push(a, c, d)
        } else {
          push(a, b, d)
          push(b, c, d)
        }
      } else {
        const mid = ring.findIndex((one) => one.mid)
        const r = (i) => ring[(mid + i) % 4]
        push(r(0), r(1), r(2))
        push(r(0), r(2), r(3))
      }
    })
    out = carry(out, { points, faces, uvs }, faceOf, (n) => lies[n])
    if (!finer || faces.length > limit) break
  }
  return out
}

// subdivide rounds a body off as Catmull and Clark did: each face becomes as many as it has corners, and the points
// move to where a smooth surface would have them. An open rim keeps its line, and so does an edge that is held: as far as
// that says. A point where three or more of them meet stays where it is.
export function subdivide(of) {
  const { points, faces } = of
  const count = points.length / 3
  const held = heldIn(of)
  const links = new Links(count, faces.length * 2)
  const edge = new Uint32Array(faces.reduce((sum, face) => sum + face.length, 0)) // from each corner to the next
  for (let f = 0, c = 0; f < faces.length; f++) {
    const face = faces[f]
    for (let i = 0; i < face.length; i++) edge[c++] = links.of(face[i], face[i + 1 === face.length ? 0 : i + 1])
  }
  // What each point has around it: how many faces, edges, open edges and held ones, and the sums of their middles.
  const around = { sides: new Uint32Array(count * 4), sums: new Float64Array(count * 12), much: held && new Float64Array(count) }
  const out = points.slice()
  const beside = middlesOfFaces(of, { edge, links }, around, out)
  middlesOfEdges(points, { links, beside, held }, around, out)
  movedBetween(points, around, out)
  // What each of the new points lies between: the middle of a face its corners, that of an edge its ends.
  const lies = (n) => (n < faces.length ? faces[n].flatMap((i) => [i, 1 / faces[n].length]) : [links.ends[(n - faces.length) * 2], 0.5, links.ends[(n - faces.length) * 2 + 1], 0.5])
  const made = quartersOf(of, edge)
  return carry(of, { points: out, faces: made.faces, uvs: made.uvs }, made.faceOf, lies)
}

// middlesOfFaces puts a point in the middle of each face, and gives the first two faces at each edge with how many it has.
function middlesOfFaces({ points, faces }, { edge, links }, { sides, sums }, out) {
  const [first, many] = [new Uint32Array(links.many * 2), new Uint32Array(links.many)]
  for (let f = 0, c = 0; f < faces.length; f++) {
    const face = faces[f]
    const n = face.length
    for (let k = 0; k < 3; k++) {
      let sum = 0
      for (let i = 0; i < n; i++) sum += points[face[i] * 3 + k]
      out.push(sum / n)
    }
    const middle = out.length - 3
    for (let i = 0; i < n; i++) {
      sides[face[i] * 4]++
      for (let k = 0; k < 3; k++) sums[face[i] * 12 + k] += out[middle + k]
      const e = edge[c++]
      if (many[e] < 2) first[e * 2 + many[e]] = f
      many[e]++
    }
  }
  return { first, many }
}

// middlesOfEdges puts one on each edge, behind those: between its ends and the middles of its two faces.
function middlesOfEdges(points, { links, beside: { first, many }, held }, { sides, sums, much }, out) {
  const count = points.length / 3
  const half = [0, 0, 0]
  for (let e = 0; e < links.many; e++) {
    const [a, b] = [links.ends[e * 2], links.ends[e * 2 + 1]]
    const rim = many[e] !== 2
    const holds = rim || !held ? 0 : held(a, b)
    const [p, q] = [(count + first[e * 2]) * 3, (count + first[e * 2 + 1]) * 3]
    for (let k = 0; k < 3; k++) {
      half[k] = (points[a * 3 + k] + points[b * 3 + k]) / 2
      out.push(rim ? half[k] : half[k] * holds + (half[k] / 2 + (out[p + k] + out[q + k]) / 4) * (1 - holds))
    }
    for (let end = 0; end < 2; end++) {
      const i = end ? b : a
      sides[i * 4 + 1]++
      if (rim) sides[i * 4 + 2]++
      if (holds > 0) {
        sides[i * 4 + 3]++
        much[i] += holds
      }
      for (let k = 0; k < 3; k++) {
        sums[i * 12 + 3 + k] += half[k]
        if (rim) sums[i * 12 + 6 + k] += half[k]
        if (holds > 0) sums[i * 12 + 9 + k] += half[k]
      }
    }
  }
}

// movedBetween moves the points that there were to where what is around them has them be.
function movedBetween(points, { sides, sums, much }, out) {
  for (let i = 0; i * 3 < points.length; i++) {
    const [face, line, rims, holds] = [sides[i * 4], sides[i * 4 + 1], sides[i * 4 + 2], sides[i * 4 + 3]]
    if (!face) continue
    const strong = holds ? much[i] / holds : 0
    for (let k = 0; k < 3; k++) {
      const was = points[i * 3 + k]
      const o = i * 12 + k
      let to
      if (rims) to = rims === 2 ? (sums[o + 6] + was * 2) / 4 : was
      else to = (sums[o] / face + (2 * sums[o + 3]) / line + (line - 3) * was) / line
      if (rims ? holds : holds > 2) to += (was - to) * strong
      else if (holds === 2) to += ((sums[o + 9] + was * 2) / 4 - to) * strong
      out[i * 3 + k] = to
    }
  }
}

// quartersOf are the faces that each face becomes, one for each of its corners: { faces, faceOf, uvs }.
function quartersOf(of, edge) {
  const { faces } = of
  const count = of.points.length / 3
  const first = count + faces.length // the points of the edges come after those of the faces
  const out = []
  const faceOf = []
  const uvs = of.uvs && []
  for (let f = 0, c = 0; f < faces.length; f++) {
    const face = faces[f]
    const n = face.length
    for (let i = 0; i < n; i++) {
      out.push([face[i], first + edge[c + i], count + f, first + edge[c + (i ? i - 1 : n - 1)]])
      faceOf.push(f)
    }
    c += n
    const uv = uvs && of.uvs[f]
    if (!uv) continue
    const mid = [uv.reduce((sum, u, i) => (i % 2 ? sum : sum + u), 0) / n, uv.reduce((sum, v, i) => (i % 2 ? sum + v : sum), 0) / n]
    const at = (i) => [uv[i * 2], uv[i * 2 + 1]]
    for (let i = 0; i < n; i++) uvs.push([...at(i), ...halfway(at(i), at((i + 1) % n)), ...mid, ...halfway(at((i + n - 1) % n), at(i))])
  }
  return { faces: out, faceOf, uvs }
}

// ---- about bodies --------------------------------------------------------------------------------------------

export const together = (bodies) => {
  const points = []
  const faces = []
  const uvs = bodies.every((one) => one.uvs) ? [] : null
  for (const one of bodies) {
    const from = points.length / 3
    for (const n of one.points) points.push(n)
    for (const face of one.faces) faces.push(face.map((i) => i + from))
    if (uvs) for (const uv of one.uvs) uvs.push(uv)
  }
  const out = body(points, faces, uvs, bodies[0]?.crease)
  const all = (key, many, none) => bodies.flatMap((one) => (one[key] ? Array.from(one[key]) : Array.from({ length: many(one) }, () => none)))
  for (const key of ['looks', 'tags']) if (bodies.some((one) => one[key])) out[key] = all(key, (one) => one.faces.length, null)
  if (bodies.some((one) => one.colours)) out.colours = all('colours', (one) => one.points.length, 1)
  const marks = new Set(bodies.flatMap((one) => Object.keys(one.marks ?? {})))
  if (marks.size) out.marks = Object.fromEntries([...marks].map((name) => [name, bodies.flatMap((one) => (one.marks?.[name] ? Array.from(one.marks[name]) : Array.from({ length: one.points.length / 3 }, () => 0)))]))
  if (bodies.some((one) => one.held)) {
    out.held = []
    let from = 0
    for (const one of bodies) {
      one.held?.forEach((n, i) => out.held.push(i % 3 === 2 ? n : n + from))
      from += one.points.length / 3
    }
  }
  return out
}

// inside out: faces look the other way.
export const turnedOut = (of) => ({
  ...of,
  faces: of.faces.map((face) => face.slice().reverse()),
  uvs: of.uvs?.map((uv) => Array.from({ length: uv.length / 2 }, (_, i) => uv.slice(uv.length - 2 - i * 2, uv.length - i * 2)).flat()) ?? null,
})

// volumeOf is what a closed mesh holds, in cubic metres; one with its faces inside out has less than nothing.
export function volumeOf({ positions: p, index }) {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
    sum += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6
  }
  return sum
}

export function areaOf({ positions: p, index }) {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return sum
}

// closed says whether every edge of a body has one face on each side, so that it holds something.
export function closed({ points, faces }) {
  const count = points.length / 3
  // The points that a face goes on to from each point, and those that it comes from, side by side.
  const starts = startsAt(count, faces)
  const all = starts[count]
  const [to, from] = [new Uint32Array(all), new Uint32Array(all)]
  const [next, last] = [starts.slice(), starts.slice()]
  for (const face of faces) {
    for (let i = 0; i < face.length; i++) {
      const [a, b] = [face[i], face[i + 1 === face.length ? 0 : i + 1]]
      to[next[a]++] = b
      from[last[b]++] = a
    }
  }
  const seen = new Uint32Array(count)
  for (let a = 0; a < count; a++) {
    for (let n = starts[a]; n < starts[a + 1]; n++) {
      if (seen[to[n]] === a + 1) return false // two faces go along it the same way
      seen[to[n]] = a + 1
    }
    for (let n = starts[a]; n < starts[a + 1]; n++) if (seen[from[n]] !== a + 1) return false
  }
  return all > 0
}

// startsAt is where the corners at each point begin, when all stand in one row by their points, and how many they are at its end.
function startsAt(count, faces) {
  const out = new Uint32Array(count + 1)
  for (const face of faces) for (let i = 0; i < face.length; i++) out[face[i] + 1]++
  for (let i = 0; i < count; i++) out[i + 1] += out[i]
  return out
}
