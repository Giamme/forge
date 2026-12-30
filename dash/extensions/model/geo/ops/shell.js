// shell.js: what is done to a surface as a whole: a thickness, the same on the other side, which way it looks, and which of its
// edges stay sharp.
import { areaVector, pointOf, turnedOut } from '../body.js'
import { AROUND, BARE, Draft, NEW, below, fail, middleOf, outOf, partsOf, plain, someEdges, someFaces, stillThere, unrolled } from '../draft.js'
import { netOf } from '../net.js'
import { wayOf } from '../select.js'
import { say } from '../told.js'
import { add, boxOf, dot, mul, sub } from '../vec.js'
import { NEAR, parted } from './cut.js'
import { roomIn } from './pull.js'

export const solidify = {
  label: 'Thickness',
  about: 'gives a surface a thickness: an open one becomes a closed body with an edge all round, a closed one becomes hollow. The new side is "new", the edge is "around"',
  fields: {
    by: { kind: 'length', of: 0.02, some: true, about: 'how thick, in metres' },
    side: { kind: 'choice', of: 'in', from: ['in', 'out', 'both'], about: 'to which side of the surface it grows' },
    select: { kind: 'select', of: null, about: 'only some pieces that hang together with nothing else, such as a sheet that split set loose; when left out all' },
  },
  make: (of, { by, side, select }) => {
    const net = netOf(of)
    const faces = select ? someFaces(of, select) : of.faces.map((_, f) => f)
    if (!select) say({ faces: faces.length })
    const own = new Set(faces)
    if (select && faces.some((f) => net.sides(f).some((e) => net.edges[e].faces.some((g) => !own.has(g))))) fail('the faces that it meets hang together with others: split sets them loose first, or leave out select')
    const goes = new Map()
    for (const f of faces) for (const i of of.faces[f]) if (!goes.has(i)) goes.set(i, outOf(net.around(i).filter((g) => own.has(g)).map((g) => net.looks[g])))
    const [out, into] = { in: [0, -by], out: [by, 0], both: [by / 2, -by / 2] }[side]
    let most = Infinity
    for (const to of [out, into]) {
      if (to) for (const f of faces) most = Math.min(most, roomIn(of, net, f, of.faces[f].map((i) => mul(goes.get(i), Math.sign(to))), Math.abs(to)) * (side === 'both' ? 2 : 1))
    }
    if (by > most * 0.9999) fail(`by ${plain(by)} is more than there is room for: at most ${below(most * 0.999)} fits, or its faces would run through one another`)
    const draft = new Draft(of)
    const twins = new Map([...goes].map(([i, way]) => {
      const p = pointOf(of.points, i)
      if (out) draft.put(i, add(p, mul(way, out)))
      return [i, into ? draft.point(add(p, mul(way, into)), [i, 1]) : draft.point(p, [i, 1])]
    }))
    of.faces.forEach((_, f) => draft.keep(f))
    for (const f of faces) {
      const back = turnedOut({ faces: [of.faces[f].map((i) => twins.get(i))], uvs: of.uvs && [of.uvs[f]] })
      draft.face(back.faces[0], back.uvs?.[0], f, NEW)
    }
    for (const f of faces) {
      net.sides(f).forEach((e, i) => {
        if (net.edges[e].faces.length !== 1) return
        const [a, b] = [of.faces[f][i], of.faces[f][(i + 1) % of.faces[f].length]]
        const flat = unrolled(of, f, i)
        draft.face([b, a, twins.get(a), twins.get(b)], [...flat(1, 0), ...flat(0, 0), ...flat(0, by), ...flat(1, by)], f, AROUND | BARE)
      })
    }
    for (let i = 0; i < (of.held?.length ?? 0); i += 3) if (twins.has(of.held[i]) && twins.has(of.held[i + 1])) draft.hold(twins.get(of.held[i]), twins.get(of.held[i + 1]), of.held[i + 2])
    return draft.done()
  },
}

export const mirror = {
  label: 'Mirror',
  about: 'makes one side of the body the mirror of the other: it is cut in the middle, and what stays is there a second time, in one piece with it. Work on one half of a face or a creature, then mirror. The mirrored half is "new"',
  fields: {
    from: { kind: 'way', of: 'right', about: 'the side that stays; the other one goes, and becomes its mirror' },
    at: { kind: 'point', place: true, of: null, about: 'a place in the middle, where the mirror stands; when left out the middle that the body was made about' },
  },
  make: (of, { from, at }) => {
    const way = wayOf(from)
    const middle = at ?? [0, 0, 0]
    const far = (points, i) => dot(sub(pointOf(points, i), middle), way)
    const box = boxOf(of.points)
    const near = Math.max(...box.max.map((n, k) => n - box.min[k])) * NEAR
    let least = Infinity
    let most = -Infinity
    for (let i = 0; i < of.points.length / 3; i++) [least, most] = [Math.min(least, far(of.points, i)), Math.max(most, far(of.points, i))]
    if (most < near) fail(`nothing of it lies on that side of the mirror, which stands at [${middle.map(plain).join(', ')}]: say the other side in from, or at`)
    const kept = least < -near ? parted(of, middle, way, { keep: 'ahead', close: false }).body : of
    const net = netOf(kept)
    const count = kept.points.length / 3
    const on = Array.from({ length: count }, (_, i) => Math.abs(far(kept.points, i)) <= near)
    const stays = kept.faces.map((face) => !face.every((i) => on[i]))
    // The two halves are one where the first is open towards the mirror.
    const seam = new Set()
    for (const { a, b, faces } of net.edges) if (on[a] && on[b] && faces.filter((f) => stays[f]).length === 1) seam.add(a).add(b)
    const straight = way.findIndex((n) => Math.abs(n) === 1)
    const mirrored = (p) => (straight >= 0 ? p.map((n, k) => (k === straight ? 2 * middle[k] - n : n)) : sub(p, mul(way, 2 * dot(sub(p, middle), way))))
    const draft = new Draft(kept)
    for (const i of seam) {
      const p = pointOf(kept.points, i)
      draft.put(i, straight >= 0 ? p.with(straight, middle[straight]) : sub(p, mul(way, dot(sub(p, middle), way))))
    }
    const twins = Array.from({ length: count }, (_, i) => (seam.has(i) ? i : draft.point(mirrored(pointOf(kept.points, i)), [i, 1])))
    kept.faces.forEach((_, f) => stays[f] && draft.keep(f))
    kept.faces.forEach((face, f) => {
      if (!stays[f]) return
      const back = turnedOut({ faces: [face.map((i) => twins[i])], uvs: kept.uvs && [kept.uvs[f]] })
      draft.face(back.faces[0], back.uvs?.[0], f, NEW)
    })
    for (let i = 0; i < (kept.held?.length ?? 0); i += 3) draft.hold(twins[kept.held[i]], twins[kept.held[i + 1]], kept.held[i + 2])
    say({ faces: stays.filter(Boolean).length })
    return draft.done()
  },
}

// ---- which way it looks --------------------------------------------------------------------------------------

export const flip = {
  label: 'Turn over',
  about: 'has faces look the other way. outward does it for a whole body, just where it is needed',
  fields: { select: { kind: 'select', of: null, about: 'which faces; when left out all' } },
  make: (of, { select }) => {
    const own = new Set(select ? someFaces(of, select) : of.faces.keys())
    if (!select) say({ faces: own.size })
    return turnedAt(of, (f) => own.has(f))
  },
}

function turnedAt(of, which) {
  const over = turnedOut(of)
  return { ...of, faces: of.faces.map((face, f) => (which(f) ? over.faces[f] : face)), uvs: of.uvs && of.uvs.map((uv, f) => (which(f) ? over.uvs[f] : uv)) }
}

export const outward = {
  label: 'Look outwards',
  about: 'has all faces look out of the body, and those round a hollow into it: mends a file whose faces look all ways',
  fields: {},
  make: (of) => {
    const net = netOf(of)
    const over = new Array(of.faces.length).fill(false)
    const goes = (f, e) => {
      const at = net.sides(f).indexOf(e)
      return (of.faces[f][at] === net.edges[e].a) !== over[f]
    }
    const parts = partsOf(of, of.faces.map((_, f) => f)).map((faces) => {
      const own = new Set(faces.slice(1))
      const stack = [faces[0]]
      while (stack.length) {
        const f = stack.pop()
        for (const e of net.sides(f)) {
          for (const g of net.edges[e].faces) {
            if (!own.delete(g)) continue
            // Two faces beside an edge go along it opposite ways.
            if (goes(g, e) === goes(f, e)) over[g] = !over[g]
            stack.push(g)
          }
        }
      }
      const whole = faces.every((f) => net.sides(f).every((e) => net.edges[e].faces.length === 2))
      const middle = middleOf(of.points, [...new Set(faces.flatMap((f) => of.faces[f]))])
      const holds = faces.reduce((sum, f) => sum + dot(areaVector(of.points, of.faces[f]), sub(middleOf(of.points, of.faces[f]), middle)) * (over[f] ? -1 : 1), 0)
      return { faces, whole, holds }
    })
    const closed = parts.filter(({ whole }) => whole)
    for (const part of parts) {
      const p = pointOf(of.points, of.faces[part.faces[0]][0])
      const deep = part.whole && closed.length < 65 ? closed.filter((other) => other !== part && within(of, other.faces, p)).length : 0
      if (part.holds < 0 !== (deep % 2 === 1)) for (const f of part.faces) over[f] = !over[f]
    }
    say({ turned: over.filter(Boolean).length })
    return turnedAt(of, (f) => over[f])
  },
}

// within says whether a place lies in a closed surface: a line from it to far away goes through that an odd number of times.
function within(of, faces, p) {
  const way = [0.5773, 0.5211, 0.6286]
  let inside = false
  for (const f of faces) {
    const face = of.faces[f]
    for (let i = 1; i < face.length - 1; i++) {
      const [a, b, c] = [face[0], face[i], face[i + 1]].map((n) => sub(pointOf(of.points, n), p))
      const turns = (u, v) => way[0] * (u[1] * v[2] - u[2] * v[1]) + way[1] * (u[2] * v[0] - u[0] * v[2]) + way[2] * (u[0] * v[1] - u[1] * v[0])
      const [x, y, z] = [turns(b, c), turns(c, a), turns(a, b)]
      if (!((x >= 0 && y >= 0 && z >= 0) || (x < 0 && y < 0 && z < 0))) continue
      const all = x + y + z
      if (all && dot(add(add(mul(a, x), mul(b, y)), mul(c, z)), way) / all > 0) inside = !inside
    }
  }
  return inside
}

// ---- edges ----------------------------------------------------------------------------------------------------

export const hold = {
  label: 'Hold edges',
  about: 'keeps edges sharp under every subdivide that comes after it, wholly or in part, and has them drawn as edges',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which edges, such as { "sharp": 60 }' },
    part: { kind: 'part', of: 1, about: 'how strongly: 1 stays as it is, 0.5 gets a small round, 0 lets go of them again' },
  },
  make: (of, { select, part }) => {
    const net = netOf(of)
    const own = someEdges(of, select)
    const chosen = new Set(own)
    const rest = []
    for (let i = 0; i < (of.held?.length ?? 0); i += 3) if (!chosen.has(net.edge(of.held[i], of.held[i + 1]))) rest.push(of.held[i], of.held[i + 1], of.held[i + 2])
    if (part > 0) for (const e of own) rest.push(net.edges[e].a, net.edges[e].b, part)
    const { held: _, ...plainly } = of
    return rest.length ? { ...plainly, held: stillThere({ ...of, held: rest }) } : plainly
  },
}

export const shade = {
  label: 'Shade',
  about: 'says from which turn on an edge is drawn as an edge: 0 shows every face flat, 180 draws all as one smooth surface. The form stays',
  fields: { angle: { kind: 'angle', of: 40, min: 0, max: 180, about: 'how far two faces have to turn, in degrees' } },
  make: (of, { angle }) => ({ ...of, crease: angle }),
}
