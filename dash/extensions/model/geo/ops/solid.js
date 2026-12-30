// solid.js: cuts a body with another object of the scene, joins the two, or leaves what they share. Manifold does the cutting, in
// triangles; what comes of it is put together again, so that a face that was cut is one face and one that was not is what it was.
import { closed, pointOf, triangles, weld } from '../body.js'
import { capped } from '../cap.js'
import { BARE, Draft, NEW, fail, lookOf, uvAt } from '../draft.js'
import { netOf } from '../net.js'
import { say } from '../told.js'
import { add, boxOf, cross, determinant, distance, dot, length, moved, sub, unit } from '../vec.js'

const DOES = { subtract: 'difference', union: 'union', intersect: 'intersection' }

export const boolean = {
  label: 'Cut or join with',
  about: 'cuts another object out of the body, joins it on, or leaves what both share. That object stays as it is, so hide it: hidden true. The faces that come of it are "new" and have its material when it has one. Both have to be closed',
  fields: {
    with: { kind: 'object', of: null, needed: true, about: 'the other object, by its name: a shape, a join, a file, or a group of them. Have it reach a little past the surface' },
    how: { kind: 'choice', of: 'subtract', from: Object.keys(DOES), about: 'subtract takes it away, union joins it on, intersect leaves what both share' },
  },
  make: (of, { with: name, how }, { kit, others }) => {
    if (!kit) fail('it is only made beside the page')
    const parts = (others?.[name] ?? []).filter(({ mesh }) => mesh.index.length)
    if (!parts.length) fail(`${name} has no body`)
    if (!closed(of)) fail(`the body is not closed, so it has no inside to ${how === 'union' ? 'join' : 'cut'}: fill closes its open rims, solidify gives it a thickness`)
    const owned = []
    const own = (one) => (owned.push(one), one)
    try {
      const first = kit.Manifold.reserveIDs(1 + parts.length)
      const body = own(solidOf(kit, of.points, of.faces.map((face, f) => ({ face, f })), first))
      const guests = parts.map((part) => guestOf(part))
      const solids = guests.map((guest, i) => {
        if (!closed(guest.body)) fail(`${name} is not closed, so it has no inside: give it a thickness, or a face where it is open`)
        return own(solidOf(kit, guest.body.points, guest.body.faces.map((face, f) => ({ face, f: guest.groups[f] })), first + 1 + i))
      })
      const other = solids.length > 1 ? own(kit.Manifold.union(solids)) : solids[0]
      const out = own(kit.Manifold[DOES[how]]([body, other]))
      if (out.isEmpty()) fail(how === 'intersect' ? `it shares nothing with ${name}` : `nothing would be left: all of it lies within ${name}`)
      return restored(of, guests, out.getMesh(), first, { how, name })
    } finally {
      for (const one of owned) one.delete()
    }
  },
}

// solidOf is a body as a Manifold. f says for each face as which it comes back.
function solidOf(kit, points, faces, id) {
  const index = []
  const from = []
  for (const { face, f } of faces) for (const [i, corner] of triangles(points, face).entries()) {
    index.push(face[corner])
    if (i % 3 === 0) from.push(f)
  }
  try {
    return new kit.Manifold(new kit.Mesh({ numProp: 3, vertProperties: Float32Array.from(points), triVerts: Uint32Array.from(index), runIndex: Uint32Array.from([0, index.length]), runOriginalID: Uint32Array.from([id]), faceID: Uint32Array.from(from) }))
  } catch {
    return fail('a surface that runs through itself, or looks inwards, cannot be cut: outward or merge may mend it')
  }
}

// guestOf is a part of the other object in the place of this body: { body, groups, looks }. Its triangles that lie in one plane
// side by side are of one group, which comes back as one face.
function guestOf({ mesh, matrix, material = null }) {
  const body = weld(mesh)
  body.points = Array.from({ length: body.points.length / 3 }, (_, i) => moved(matrix, pointOf(body.points, i))).flat()
  if (determinant(matrix) < 0) {
    body.faces = body.faces.map(([a, b, c]) => [a, c, b])
    body.uvs = body.uvs.map(([a, b, c, d, e, f]) => [a, b, e, f, c, d])
  }
  const net = netOf(body)
  const looks = body.faces.map((_, f) => body.looks?.[f] ?? material)
  const groups = new Int32Array(body.faces.length).fill(-1)
  const firsts = []
  body.faces.forEach((_, start) => {
    if (groups[start] >= 0) return
    const n = firsts.push(start) - 1
    groups[start] = n
    const stack = [start]
    while (stack.length) for (const e of net.sides(stack.pop())) for (const f of net.edges[e].faces) if (groups[f] < 0 && looks[f] === looks[start] && dot(net.looks[f], net.looks[start]) > 1 - 1e-7) (groups[f] = n), stack.push(f)
  })
  return { body, groups, firsts, looks }
}

// restored makes a body of what Manifold gives: triangles that come of one face are one again, wherever they have one outline.
function restored(of, guests, out, first, { how, name }) {
  const draft = new Draft(of)
  const size = Math.max(...((box) => box.max.map((n, k) => n - box.min[k]))(boxOf(of.points)))
  const same = new Map()
  out.mergeFromVert?.forEach((from, i) => same.set(from, out.mergeToVert[i]))
  const root = (v) => {
    while (same.has(v)) v = same.get(v)
    return v
  }
  // The faces that triangles came of, by the body and the face there.
  const groups = new Map()
  for (let run = 0; run < out.runOriginalID.length; run++) {
    const body = out.runOriginalID[run] - first
    for (let t = out.runIndex[run]; t < out.runIndex[run + 1]; t += 3) {
      const key = `${body} ${out.faceID[t / 3]}`
      if (!groups.has(key)) groups.set(key, { body, f: out.faceID[t / 3], list: [] })
      const three = [0, 1, 2].map((k) => root(out.triVerts[t + k]))
      if (new Set(three).size === 3) groups.get(key).list.push(three)
    }
  }
  const at = (v) => [0, 1, 2].map((k) => out.vertProperties[v * out.numProp + k])
  // A point that was there before is that one again, but for one corner only: where a surface touches itself Manifold has two
  // in one place, and as one point they would have more than two faces at an edge.
  const known = new Map()
  const taken = new Set()
  for (const { body, f, list } of groups.values()) {
    if (body !== 0) continue
    for (const three of list) for (const v of three) {
      if (known.has(v)) continue
      const p = at(v)
      const old = of.faces[f].find((i) => !taken.has(i) && distance(pointOf(of.points, i), p) < size * 3e-7)
      if (old === undefined) continue
      known.set(v, old)
      taken.add(old)
    }
  }
  const exact = [0, 1, 2].map((k) => new Map(Array.from({ length: of.points.length / 3 }, (_, i) => [Math.fround(of.points[i * 3 + k]), of.points[i * 3 + k]])))
  const idOf = (v, f) => {
    if (!known.has(v)) {
      const p = at(v).map((n, k) => exact[k].get(n) ?? Number(n.toPrecision(7)))
      known.set(v, draft.point(p, f === null ? [] : liesIn(of, f, p, size)))
    }
    return known.get(v)
  }
  let made = 0
  const outlines = new Set()
  for (const { body, f, list } of [...groups.values()].sort((a, b) => a.body - b.body || a.f - b.f)) {
    const guest = body ? guests[body - 1] : null
    for (const ring of ringsOf(list, at, outlines)) {
      const corners = ring.map((v) => idOf(v, guest ? null : f))
      if (!guest) {
        const was = of.faces[f]
        const turn = corners.indexOf(was[0])
        if (was.length === corners.length && turn >= 0 && was.every((i, k) => i === corners[(turn + k) % corners.length])) draft.keep(f)
        else draft.face(corners, corners.flatMap((i) => (was.includes(i) ? [0, 1].map((k) => of.uvs?.[f][was.indexOf(i) * 2 + k] ?? 0) : uvAt(of, f, 0, draft.at(i)))), f)
        continue
      }
      const from = guest.firsts[f]
      draft.face(corners, corners.flatMap((i) => uvAt(guest.body, from, 0, draft.at(i))), -1, NEW | BARE)
      const look = guest.looks[from]
      if (look) (draft.looks ??= new Map()).set(draft.faces.length - 1, look)
      made++
    }
  }
  if (how === 'subtract' && !made) fail(`${name} does not reach into it, so nothing is cut: say where it is with place, or look at both`)
  say({ made })
  if (draft.looks) {
    const { looks } = draft
    const body = draft.done()
    return { ...body, looks: body.faces.map((_, f) => looks.get(f) ?? body.looks?.[f] ?? null) }
  }
  return draft.done()
}

// liesIn says what of its corners a place in a face has: [point, part, …].
function liesIn(of, f, p, size) {
  const face = of.faces[f]
  let best = [face[0], 1]
  let least = Infinity
  const three = triangles(of.points, face)
  for (let i = 0; i < three.length; i += 3) {
    const ids = [face[three[i]], face[three[i + 1]], face[three[i + 2]]]
    const [a, b, c] = ids.map((n) => pointOf(of.points, n))
    const look = cross(sub(b, a), sub(c, a))
    const all = dot(look, look)
    if (!(all > 0)) continue
    const parts = [[b, c], [c, a], [a, b]].map(([q, r]) => dot(cross(sub(q, p), sub(r, p)), look) / all)
    const off = -Math.min(0, ...parts)
    if (off >= least) continue
    least = off
    // One that lies on an edge lies between its two ends.
    best = ids.flatMap((id, k) => (parts[k] * length(sub(b, a)) > size * 1e-6 ? [id, parts[k]] : []))
  }
  const all = best.reduce((sum, n, i) => (i % 2 ? sum + n : sum), 0)
  return best.map((n, i) => (i % 2 ? n / all : n))
}

// ringsOf are the outlines of triangles that lie side by side. Round a hole they are four-cornered faces where its outline has as
// many corners as the one outside, and else they stay triangles. So do those with the outline of a face that is there already,
// as two bent ones may have that hold a splinter between them; outlines has all that there are.
function ringsOf(list, place, outlines) {
  const at = new Map()
  list.forEach((three, t) => three.forEach((v, i) => at.set(`${v} ${three[(i + 1) % 3]}`, t)))
  const seen = new Set()
  const out = []
  list.forEach((_, start) => {
    if (seen.has(start)) return
    seen.add(start)
    const part = [start]
    const next = new Map()
    let simple = true
    for (const t of part) {
      const three = list[t]
      three.forEach((v, i) => {
        const w = three[(i + 1) % 3]
        const beside = at.get(`${w} ${v}`)
        if (beside === undefined) {
          if (next.has(v)) simple = false
          next.set(v, w)
        } else if (!seen.has(beside)) {
          seen.add(beside)
          part.push(beside)
        }
      })
    }
    const [first] = next.keys()
    const ring = [first]
    if (simple) for (let v = next.get(first); v !== first && ring.length <= next.size; v = next.get(v)) ring.push(v)
    const three = part.map((t) => list[t])
    if (simple && ring.length === next.size) {
      const key = ring.slice().sort((a, b) => a - b).join()
      if (outlines.has(key)) return out.push(...three)
      outlines.add(key)
      return out.push(ring)
    }
    if (!simple || ring.length * 2 !== next.size || new Set(three.flat()).size !== next.size) return out.push(...three)
    const rest = [[...next.keys()].find((v) => !ring.includes(v))]
    for (let v = next.get(rest[0]); v !== rest[0]; v = next.get(v)) rest.push(v)
    const ids = [...next.keys()]
    const look = unit(three.map((t) => lookOf(t.map(place))).reduce(add))
    const faces = rest.length === ring.length ? capped(ids.flatMap(place), [ring, rest].map((line) => line.map((v) => ids.indexOf(v))), look) : []
    out.push(...(faces.length === ring.length ? faces.map(({ corners }) => corners.map((i) => ids[i])) : three))
  })
  return out
}
