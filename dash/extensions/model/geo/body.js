// body.js: what a shape is made of before it is drawn, and the way from there to what a graphics card takes.
//
// A body is { points, faces, uvs, crease }: points holds three numbers a point; a face is the list of its corners,
// as point numbers, counter-clockwise seen from outside, three or more; uvs has two numbers a corner beside it, or is
// null. An edge whose two faces turn by more than `crease` degrees stays an edge; all others are smooth.
//
// A mesh is { positions, normals, uvs, index, runs }: flat arrays, three corners a triangle, and runs of triangles
// { start, count, material } that are made of one material each.
import earcut from '../vendor/earcut.js'
import { RAD, boxOf, cross, distance, dot, length, sub, unit } from './vec.js'

export const CREASE = 40

export const body = (points = [], faces = [], uvs = null, crease = CREASE) => ({ points, faces, uvs, crease })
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

// triangles gives the corners of a face three by three, as places in the face's own list.
function triangles(points, face) {
  if (face.length === 3) return [0, 1, 2]
  const up = unit(areaVector(points, face))
  const at = face.map((i) => pointOf(points, i))
  if (face.length === 4) {
    const turns = (a, b, c) => dot(cross(sub(at[b], at[a]), sub(at[c], at[a])), up)
    const first = Math.min(turns(0, 1, 2), turns(0, 2, 3))
    const second = Math.min(turns(1, 2, 3), turns(1, 3, 0))
    const shorter = distance(at[0], at[2]) <= distance(at[1], at[3]) * 1.0001
    const across = first > 0 && second > 0 ? shorter : first >= second
    return across ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0]
  }
  if (convex(at, up)) return at.slice(2).flatMap((_, i) => [0, i + 1, i + 2])
  // Laid flat on the plane it is nearest to, and cut there.
  const x = unit(sub(at[1], at[0]), [1, 0, 0])
  const right = unit(sub(x, up.map((n) => n * dot(up, x))), Math.abs(up[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])
  const upward = cross(up, right)
  const out = earcut(at.flatMap((p) => [dot(p, right), dot(p, upward)]))
  for (let i = 0; i < out.length; i += 3) {
    if (dot(cross(sub(at[out[i + 1]], at[out[i]]), sub(at[out[i + 2]], at[out[i]])), up) < 0) [out[i + 1], out[i + 2]] = [out[i + 2], out[i + 1]]
  }
  return out
}

function convex(at, up) {
  const n = at.length
  let round = 0
  for (let i = 0; i < n; i++) {
    const a = sub(at[(i + 1) % n], at[i])
    const b = sub(at[(i + 2) % n], at[(i + 1) % n])
    const turn = dot(cross(a, b), up)
    if (turn < -1e-9 * length(a) * length(b)) return false
    round += Math.atan2(turn, dot(a, b))
  }
  return round < Math.PI * 2 + 0.1
}

// cut has every face made of three corners.
export function cut(of) {
  const faces = []
  const uvs = of.uvs && []
  of.faces.forEach((face, f) => {
    if (face.length === 3) {
      faces.push(face)
      uvs?.push(of.uvs[f])
      return
    }
    const t = triangles(of.points, face)
    for (let i = 0; i < t.length; i += 3) {
      faces.push([face[t[i]], face[t[i + 1]], face[t[i + 2]]])
      uvs?.push([0, 1, 2].flatMap((k) => [of.uvs[f][t[i + k] * 2], of.uvs[f][t[i + k] * 2 + 1]]))
    }
  })
  return { ...of, faces, uvs }
}

// ---- to a mesh -----------------------------------------------------------------------------------------------

// finish makes the mesh of a body: normals that keep its edges, each corner once.
export function finish(of, material = null) {
  const { points, faces } = of
  const count = points.length / 3
  const looks = faces.map((face) => areaVector(points, face))
  const units = looks.map((v) => unit(v, [0, 0, 0]))
  const start = new Uint32Array(faces.length + 1)
  faces.forEach((face, f) => (start[f + 1] = start[f] + face.length))
  const corners = start[faces.length]

  // Corners that meet at a point belong together when only smooth edges lie between their faces.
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
        if (!other || dot(units[f], units[other.f]) < smooth) continue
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
  const index = []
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
    known.push({ u, v, at })
    return at
  }
  faces.forEach((face, f) => {
    if (length(looks[f]) < 1e-14) return // a face with no area draws nothing
    for (const i of triangles(points, face)) index.push(vertex(f, i))
  })
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    index: new Uint32Array(index),
    runs: index.length ? [{ start: 0, count: index.length, material }] : [],
  }
}

// weld makes a body of a mesh: corners at one place are one point again.
export function weld(mesh, crease = CREASE) {
  const box = boxOf(mesh.positions)
  const size = Math.max(...sub(box.max, box.min), 1e-6)
  const step = size * 1e-6
  const known = new Map()
  const points = []
  const to = new Uint32Array(mesh.positions.length / 3)
  for (let i = 0; i < to.length; i++) {
    const p = pointOf(mesh.positions, i)
    const key = p.map((n) => Math.round(n / step)).join()
    let at = known.get(key)
    if (at === undefined) {
      at = points.length / 3
      points.push(...p)
      known.set(key, at)
    }
    to[i] = at
  }
  const faces = []
  const uvs = []
  for (let i = 0; i < mesh.index.length; i += 3) {
    const at = [mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]]
    const face = at.map((n) => to[n])
    if (face[0] === face[1] || face[1] === face[2] || face[0] === face[2]) continue
    faces.push(face)
    uvs.push(at.flatMap((n) => [mesh.uvs?.[n * 2] ?? 0, mesh.uvs?.[n * 2 + 1] ?? 0]))
  }
  return body(points, faces, uvs, crease)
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
  const rest = cut({ ...of, faces: of.faces.filter((_, f) => !keep[f]), uvs: of.uvs?.filter((_, f) => !keep[f]) ?? null })
  return { ...of, faces: [...of.faces.filter((_, f) => keep[f]), ...rest.faces], uvs: of.uvs && [...of.uvs.filter((_, f) => keep[f]), ...rest.uvs] }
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
  const between = (a, b) => {
    const key = a < b ? a * count + b : b * count + a
    if (!middle.has(key)) {
      const t = side(a) / (side(a) - side(b))
      middle.set(key, points.length / 3)
      for (let k = 0; k < 3; k++) points.push(points[a * 3 + k] + (points[b * 3 + k] - points[a * 3 + k]) * t)
    }
    return middle.get(key)
  }
  const faces = []
  const uvs = of.uvs && []
  of.faces.forEach((face, f) => {
    const sides = face.map(side)
    if (!sides.some((d) => d > 0) || !sides.some((d) => d < 0)) {
      faces.push(face)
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
      uvs?.push(half.uv)
    }
  })
  return { ...of, points, faces, uvs }
}

// refine cuts a body until no edge is longer than `most`, or it has as many faces as is sensible.
export function refine(of, most, limit = 60_000) {
  let out = cut(of)
  for (let pass = 0; pass < 10; pass++) {
    const points = out.points.slice()
    const count = points.length / 3
    const long = (a, b) => distance(pointOf(points, a), pointOf(points, b)) > most * 1.0001
    const middle = new Map()
    const between = (a, b) => {
      const key = a < b ? a * count + b : b * count + a
      if (!middle.has(key)) {
        middle.set(key, points.length / 3)
        for (let k = 0; k < 3; k++) points.push((points[a * 3 + k] + points[b * 3 + k]) / 2)
      }
      return middle.get(key)
    }
    const faces = []
    const uvs = out.uvs && []
    let some = false
    out.faces.forEach((face, f) => {
      const cuts = [0, 1, 2].filter((i) => long(face[i], face[(i + 1) % 3]))
      const uv = out.uvs?.[f]
      if (!cuts.length) {
        faces.push(face)
        uvs?.push(uv)
        return
      }
      some = true
      // Its corners and the middles of its long edges, going round; an ear at each corner between two middles.
      const ring = []
      for (let i = 0; i < 3; i++) {
        const next = (i + 1) % 3
        ring.push({ at: face[i], uv: uv ? [uv[i * 2], uv[i * 2 + 1]] : null })
        if (cuts.includes(i)) ring.push({ at: between(face[i], face[next]), mid: true, uv: uv ? [(uv[i * 2] + uv[next * 2]) / 2, (uv[i * 2 + 1] + uv[next * 2 + 1]) / 2] : null })
      }
      const push = (...three) => {
        faces.push(three.map((one) => one.at))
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
    out = { ...out, points, faces, uvs }
    if (!some || faces.length > limit) break
  }
  return out
}

// subdivide rounds a body off as Catmull and Clark did: each face becomes as many as it has corners, and the points
// move to where a smooth surface would have them. An open rim keeps its line.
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
  const around = Array.from({ length: count }, () => ({ faces: 0, face: [0, 0, 0], lines: 0, line: [0, 0, 0], rims: 0, rim: [0, 0, 0] }))
  faces.forEach((face, f) => {
    for (const i of face) {
      around[i].faces++
      for (let k = 0; k < 3; k++) around[i].face[k] += out[middles[f] * 3 + k]
    }
  })
  for (const line of lines.values()) {
    const rim = line.faces.length !== 2
    const half = [0, 1, 2].map((k) => (points[line.a * 3 + k] + points[line.b * 3 + k]) / 2)
    line.at = out.length / 3
    out.push(...(rim ? half : half.map((n, k) => n / 2 + (out[middles[line.faces[0]] * 3 + k] + out[middles[line.faces[1]] * 3 + k]) / 4)))
    for (const i of [line.a, line.b]) {
      const near = around[i]
      near.lines++
      for (let k = 0; k < 3; k++) near.line[k] += half[k]
      if (!rim) continue
      near.rims++
      for (let k = 0; k < 3; k++) near.rim[k] += half[k]
    }
  }
  around.forEach((near, i) => {
    if (!near.faces) return
    for (let k = 0; k < 3; k++) {
      const was = points[i * 3 + k]
      if (near.rims) out[i * 3 + k] = near.rims === 2 ? (near.rim[k] + was * 2) / 4 : was
      else out[i * 3 + k] = (near.face[k] / near.faces + (2 * near.line[k]) / near.lines + (near.lines - 3) * was) / near.lines
    }
  })
  const next = []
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
      if (uv) {
        const at = (j) => [uv[j * 2], uv[j * 2 + 1]]
        const half = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
        uvs.push([...at(i), ...half(at(i), at(after)), ...mid, ...half(at(before), at(i))])
      }
    })
  })
  return { ...of, points: out, faces: next, uvs }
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
    if (uvs) uvs.push(...one.uvs)
  }
  return body(points, faces, uvs, bodies[0]?.crease)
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
