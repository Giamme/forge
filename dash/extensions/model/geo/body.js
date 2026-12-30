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
import { RAD, boxOf, cross, distance, dot, length, sub, unit } from './vec.js'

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
  const keyOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`)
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
  const those = (list, wide) => from.flatMap((i) => Array.from({ length: wide }, (_, k) => list[i * wide + k]))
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

// ---- faces of more than three corners ------------------------------------------------------------------------

// triangles gives the corners of a face three by three, as places in the face's own list. taken(a, b) says of two of those places
// that no side of a triangle goes from one to the other, where that can be helped.
export function triangles(points, face, taken = null) {
  if (face.length === 3) return [0, 1, 2]
  const up = unit(areaVector(points, face))
  const at = face.map((i) => pointOf(points, i))
  if (face.length === 4) {
    const turns = (a, b, c) => dot(cross(sub(at[b], at[a]), sub(at[c], at[a])), up)
    const first = Math.min(turns(0, 1, 2), turns(0, 2, 3))
    const second = Math.min(turns(1, 2, 3), turns(1, 3, 0))
    const shorter = distance(at[0], at[2]) <= distance(at[1], at[3]) * 1.0001
    const either = first > 0 && second > 0
    const across = taken && taken(0, 2) !== taken(1, 3) && Math.min(first, second) > -Math.max(first, second) ? taken(1, 3) : either ? shorter : first >= second
    return across ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0]
  }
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
function ears(flat, taken) {
  const turn = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const far = ([ax, ay], [bx, by]) => (bx - ax) ** 2 + (by - ay) ** 2
  const least = (Math.max(...flat.map(([x, y]) => x * x + y * y)) || 1) * 1e-12
  const left = flat.map((_, i) => i)
  const out = []
  const three = (k) => [left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]]
  const formed = (a, b, c) => turn(a, b, c) / (Math.max(far(a, b), far(b, c), far(c, a)) || 1)
  // How good an ear is at a place of what is left: its area against its longest side, or 0 where there is none.
  const worth = (k) => {
    const n = left.length
    const [i, j, l] = three(k)
    const [a, b, c] = [flat[i], flat[j], flat[l]]
    if (turn(a, b, c) <= least || taken?.(i, l)) return 0
    for (let m = 2; m < n - 1; m++) {
      const p = flat[left[(k + m) % n]]
      if (turn(a, b, p) >= -least && turn(b, c, p) >= -least && turn(c, a, p) >= -least && p !== a && p !== b && p !== c) return 0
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
    const least = 1e-9 * length(a) * length(b)
    if (turn < -least) return false
    if (turn <= least) straight = true
    round += Math.atan2(turn, dot(a, b))
  }
  return round < Math.PI * 2 + 0.1 && (straight ? 'straight' : 'round')
}

// cut has every face made of three corners.
export function cut(of) {
  if (of.faces.every((face) => face.length === 3)) return of
  const parts = of.faces.map((face) => triangles(of.points, face))
  // Two faces that meet in more than an edge may be cut from one of those points to the other both: no edge has more than two
  // faces, so one of them goes another way.
  const count = of.points.length / 3
  const keyOf = (a, b) => (a < b ? a * count + b : b * count + a)
  const taken = new Set()
  for (const face of of.faces) for (let i = 0; i < face.length; i++) taken.add(keyOf(face[i], face[(i + 1) % face.length]))
  const within = (face, t) => t.flatMap((a, i) => {
    const b = t[i % 3 === 2 ? i - 2 : i + 1]
    return a < b && b - a !== 1 && b - a !== face.length - 1 ? [keyOf(face[a], face[b])] : []
  })
  of.faces.forEach((face, f) => {
    if (face.length === 3) return
    let sides = within(face, parts[f])
    if (sides.some((key) => taken.has(key))) {
      parts[f] = triangles(of.points, face, (a, b) => taken.has(keyOf(face[a], face[b])))
      sides = within(face, parts[f])
    }
    for (const key of sides) taken.add(key)
  })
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

// ---- to a mesh -----------------------------------------------------------------------------------------------

// finish makes the mesh of a body: normals that keep its edges, each corner once. Another form of a body has its corners in
// the same order when it is finished with `rest`, the body whose form it is: that says where the edges are.
export function finish(of, material = null, rest = of) {
  const { points, faces } = of
  const count = points.length / 3
  const looks = faces.map((face) => areaVector(points, face))
  const still = rest === of ? looks : faces.map((face) => areaVector(rest.points, face))
  const units = still.map((v) => unit(v, [0, 0, 0]))
  const start = new Uint32Array(faces.length + 1)
  faces.forEach((face, f) => (start[f + 1] = start[f] + face.length))
  const corners = start[faces.length]

  // Corners that meet at a point belong together when only smooth edges lie between their faces. One that is held is not.
  const group = new Uint32Array(corners)
  for (let i = 0; i < corners; i++) group[i] = i
  const root = (i) => {
    while (group[i] !== i) {
      group[i] = group[group[i]]
      i = group[i]
    }
    return i
  }
  const smooth = Math.cos(Math.min(180, of.crease ?? CREASE) * RAD) - 1e-9
  if (smooth < 1 - 1e-9) {
    const held = heldIn(rest)
    const open = new Map()
    faces.forEach((face, f) => {
      for (let i = 0; i < face.length; i++) {
        const next = (i + 1) % face.length
        const a = face[i]
        const b = face[next]
        const key = a < b ? a * count + b : b * count + a
        const here = { f, low: start[f] + (a < b ? i : next), high: start[f] + (a < b ? next : i) }
        const other = open.get(key)
        open.set(key, here)
        if (!other || dot(units[f], units[other.f]) < smooth || held?.(a, b) >= 0.5) continue
        group[root(here.low)] = root(other.low)
        group[root(here.high)] = root(other.high)
      }
    })
  }

  // The larger a face and the wider its corner, the more it says about the normal: flat faces stay flat beside the
  // round of a bevel.
  const sums = new Float64Array(corners * 3)
  faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const here = pointOf(points, face[i])
      const a = unit(sub(pointOf(points, face[(i + 1) % face.length]), here), [0, 0, 0])
      const b = unit(sub(pointOf(points, face[(i + face.length - 1) % face.length]), here), [0, 0, 0])
      const wide = Math.acos(Math.min(1, Math.max(-1, dot(a, b))))
      const r = root(start[f] + i) * 3
      for (let k = 0; k < 3; k++) sums[r + k] += looks[f][k] * wide
    }
  })

  const positions = []
  const normals = []
  const uvs = []
  const colours = of.colours && []
  const from = []
  const made = new Map()
  const vertex = (f, i) => {
    const r = root(start[f] + i)
    const u = of.uvs ? of.uvs[f][i * 2] : 0
    const v = of.uvs ? of.uvs[f][i * 2 + 1] : 0
    const known = made.get(r) ?? made.set(r, []).get(r)
    for (const one of known) if (Math.abs(one.u - u) < 1e-6 && Math.abs(one.v - v) < 1e-6) return one.at
    const at = positions.length / 3
    const p = faces[f][i] * 3
    positions.push(points[p], points[p + 1], points[p + 2])
    normals.push(...unit([sums[r * 3], sums[r * 3 + 1], sums[r * 3 + 2]], units[f]))
    uvs.push(u, v)
    colours?.push(of.colours[p], of.colours[p + 1], of.colours[p + 2])
    from.push(faces[f][i])
    known.push({ u, v, at })
    return at
  }
  // Triangles of one material stand side by side.
  const byLook = new Map()
  faces.forEach((face, f) => {
    if (length(still[f]) < 1e-14) return // a face with no area draws nothing
    const look = of.looks?.[f] ?? material
    const { list, whose } = byLook.get(look) ?? byLook.set(look, { list: [], whose: [] }).get(look)
    triangles(rest.points, face).forEach((i, n) => {
      list.push(vertex(f, i))
      if (n % 3 === 0) whose.push(f)
    })
  })
  const runs = []
  const index = []
  const own = []
  for (const [look, { list, whose }] of byLook) {
    runs.push({ start: index.length, count: list.length, material: look })
    for (const i of list) index.push(i)
    for (const f of whose) own.push(f)
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    index: new Uint32Array(index),
    runs,
    from: new Uint32Array(from),
    faces: new Uint32Array(own),
    ...(colours ? { colours: new Float32Array(colours) } : {}),
  }
}

// weld makes a body of a mesh: corners at one place are one point again.
export function weld(mesh, crease = CREASE) {
  const box = boxOf(mesh.positions)
  const size = Math.max(...sub(box.max, box.min), 1e-6)
  const step = size * 1e-6
  const known = new Map()
  const points = []
  const colours = mesh.colours && []
  const to = new Uint32Array(mesh.positions.length / 3)
  for (let i = 0; i < to.length; i++) {
    const p = pointOf(mesh.positions, i)
    const key = p.map((n) => Math.round(n / step)).join()
    let at = known.get(key)
    if (at === undefined) {
      at = points.length / 3
      points.push(...p)
      colours?.push(...pointOf(mesh.colours, i))
      known.set(key, at)
    }
    to[i] = at
  }
  const marks = mesh.marks && Object.fromEntries(Object.entries(mesh.marks).map(([name, values]) => {
    const own = new Array(points.length / 3).fill(0)
    values.forEach((n, i) => (own[to[i]] = n))
    return [name, own]
  }))
  // The names of its triangles: { name: [[from which on, how many], …] }.
  const names = mesh.tags && new Map()
  for (const [name, ranges] of Object.entries(mesh.tags ?? {})) for (const [first, count] of ranges) for (let t = first; t < first + count; t++) names.set(t, [...(names.get(t) ?? []), name])
  const tags = names && []
  const faces = []
  const uvs = []
  const looks = mesh.runs?.some((run) => run.material) ? [] : null
  let run = 0
  for (let i = 0; i < mesh.index.length; i += 3) {
    const at = [mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]]
    const face = at.map((n) => to[n])
    if (face[0] === face[1] || face[1] === face[2] || face[0] === face[2]) continue
    faces.push(face)
    tags?.push(names.get(i / 3) ?? null)
    uvs.push(at.flatMap((n) => [mesh.uvs?.[n * 2] ?? 0, mesh.uvs?.[n * 2 + 1] ?? 0]))
    if (!looks) continue
    while (run < mesh.runs.length - 1 && i >= mesh.runs[run].start + mesh.runs[run].count) run++
    looks.push(mesh.runs[run].material ?? null)
  }
  return { ...body(points, faces, uvs, mesh.crease ?? crease), ...(looks ? { looks } : {}), ...(colours ? { colours } : {}), ...(marks ? { marks } : {}), ...(tags ? { tags } : {}) }
}

// pack is a body in few pieces, to send it from one thread to another; unpack gives it back.
export function pack({ points, faces, uvs, ...rest }) {
  const starts = new Uint32Array(faces.length + 1)
  faces.forEach((face, f) => (starts[f + 1] = starts[f] + face.length))
  const corners = new Uint32Array(starts[faces.length])
  const places = uvs && new Float32Array(corners.length * 2)
  faces.forEach((face, f) => {
    corners.set(face, starts[f])
    places?.set(uvs[f], starts[f] * 2)
  })
  return { ...rest, points: Float64Array.from(points), starts, corners, uvs: places }
}

export function unpack({ points, starts, corners, uvs, ...rest }) {
  const each = (list, wide) => Array.from({ length: starts.length - 1 }, (_, f) => Array.from(list.subarray(starts[f] * wide, starts[f + 1] * wide)))
  return { ...rest, points: Array.from(points), faces: each(corners, 1), uvs: uvs && each(uvs, 2) }
}

// edges are the lines where a body is not smooth, and its open rims: six numbers a line.
export function edges(of, crease = Math.max(of.crease ?? CREASE, 1)) {
  const count = of.points.length / 3
  const open = new Map()
  const sharp = Math.cos(crease * RAD)
  const units = of.faces.map((face) => unit(areaVector(of.points, face), [0, 0, 0]))
  const out = []
  const line = (a, b) => out.push(...pointOf(of.points, a), ...pointOf(of.points, b))
  of.faces.forEach((face, f) => {
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length]
      const key = a < b ? a * count + b : b * count + a
      if (!open.has(key)) return open.set(key, { f, a, b })
      const other = open.get(key)
      if (other && dot(units[f], units[other.f]) < sharp) line(a, b)
      open.set(key, null)
    })
  })
  for (const rim of open.values()) if (rim) line(rim.a, rim.b)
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
  const out = points.slice()
  const middles = faces.map((face) => {
    const at = out.length / 3
    for (let k = 0; k < 3; k++) out.push(face.reduce((sum, i) => sum + points[i * 3 + k], 0) / face.length)
    return at
  })
  const lines = new Map()
  faces.forEach((face, f) => {
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length]
      const key = a < b ? a * count + b : b * count + a
      const line = lines.get(key) ?? lines.set(key, { a, b, faces: [], at: 0 }).get(key)
      line.faces.push(f)
    })
  })
  const held = heldIn(of)
  const around = Array.from({ length: count }, () => ({ faces: 0, face: [0, 0, 0], lines: 0, line: [0, 0, 0], rims: 0, rim: [0, 0, 0], held: 0, much: 0, hold: [0, 0, 0] }))
  faces.forEach((face, f) => {
    for (const i of face) {
      around[i].faces++
      for (let k = 0; k < 3; k++) around[i].face[k] += out[middles[f] * 3 + k]
    }
  })
  for (const line of lines.values()) {
    const rim = line.faces.length !== 2
    const half = [0, 1, 2].map((k) => (points[line.a * 3 + k] + points[line.b * 3 + k]) / 2)
    const much = rim || !held ? 0 : held(line.a, line.b)
    line.at = out.length / 3
    out.push(...(rim ? half : half.map((n, k) => n * much + (n / 2 + (out[middles[line.faces[0]] * 3 + k] + out[middles[line.faces[1]] * 3 + k]) / 4) * (1 - much))))
    for (const i of [line.a, line.b]) {
      const near = around[i]
      near.lines++
      for (let k = 0; k < 3; k++) near.line[k] += half[k]
      if (much > 0) {
        near.held++
        near.much += much
        for (let k = 0; k < 3; k++) near.hold[k] += half[k]
      }
      if (!rim) continue
      near.rims++
      for (let k = 0; k < 3; k++) near.rim[k] += half[k]
    }
  }
  around.forEach((near, i) => {
    if (!near.faces) return
    const much = near.held ? near.much / near.held : 0
    for (let k = 0; k < 3; k++) {
      const was = points[i * 3 + k]
      let to
      if (near.rims) to = near.rims === 2 ? (near.rim[k] + was * 2) / 4 : was
      else to = (near.face[k] / near.faces + (2 * near.line[k]) / near.lines + (near.lines - 3) * was) / near.lines
      if (near.rims ? near.held : near.held > 2) to += (was - to) * much
      else if (near.held === 2) to += ((near.hold[k] + was * 2) / 4 - to) * much
      out[i * 3 + k] = to
    }
  })
  const next = []
  const faceOf = []
  const uvs = of.uvs && []
  faces.forEach((face, f) => {
    const n = face.length
    const uv = of.uvs?.[f]
    const mid = uv && [uv.reduce((sum, u, i) => (i % 2 ? sum : sum + u), 0) / n, uv.reduce((sum, v, i) => (i % 2 ? sum + v : sum), 0) / n]
    face.forEach((a, i) => {
      const after = (i + 1) % n
      const before = (i + n - 1) % n
      const line = (p, q) => lines.get(p < q ? p * count + q : q * count + p).at
      next.push([a, line(a, face[after]), middles[f], line(face[before], a)])
      faceOf.push(f)
      if (uv) {
        const at = (j) => [uv[j * 2], uv[j * 2 + 1]]
        const half = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
        uvs.push([...at(i), ...half(at(i), at(after)), ...mid, ...half(at(before), at(i))])
      }
    })
  })
  // After the points there were come the middles of the faces, and then those of the lines.
  const ends = [...lines.values()]
  const lies = (n) => (n < faces.length ? faces[n].flatMap((i) => [i, 1 / faces[n].length]) : [ends[n - faces.length].a, 0.5, ends[n - faces.length].b, 0.5])
  return carry(of, { points: out, faces: next, uvs }, faceOf, lies)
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
export function volumeOf({ positions, index }) {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map((n) => pointOf(positions, n))
    sum += dot(a, cross(b, c)) / 6
  }
  return sum
}

export function areaOf({ positions, index }) {
  let sum = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]].map((n) => pointOf(positions, n))
    sum += length(cross(sub(b, a), sub(c, a))) / 2
  }
  return sum
}

// closed says whether every edge of a body has one face on each side, so that it holds something.
export function closed(of) {
  const count = of.points.length / 3
  const seen = new Map()
  for (const face of of.faces) {
    for (let i = 0; i < face.length; i++) {
      const key = face[i] * count + face[(i + 1) % face.length]
      if (seen.has(key)) return false
      seen.set(key, true)
    }
  }
  for (const key of seen.keys()) if (!seen.has((key % count) * count + Math.floor(key / count))) return false
  return seen.size > 0
}
