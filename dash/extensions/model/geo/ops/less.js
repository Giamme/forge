// less.js: what takes faces, edges and points away, makes several of them one, or sets a part of a body loose.
import { closed, pointOf } from '../body.js'
import { Draft, NEW, fail, partsOf, someEdges, someFaces, somePoints } from '../draft.js'
import { netOf } from '../net.js'
import { say } from '../told.js'
import { cross, dot, length, sub } from '../vec.js'

const uvOf = (of, f, i) => (of.uvs ? [of.uvs[f][i * 2], of.uvs[f][i * 2 + 1]] : [0, 0])

const remove = {
  label: 'Delete faces',
  about: 'takes faces away and leaves the body open there: fill, bridge or solidify go on from the rim',
  fields: { select: { kind: 'select', of: null, needed: true, about: 'which faces' } },
  make: (of, { select }) => {
    const gone = new Set(someFaces(of, select))
    if (gone.size === of.faces.length) fail('the choice meets all of its faces, and nothing would be left')
    const draft = new Draft(of)
    of.faces.forEach((_, f) => gone.has(f) || draft.keep(f))
    return draft.done()
  },
}
export { remove as delete }

// ---- one of several ------------------------------------------------------------------------------------------

export const dissolve = {
  label: 'Dissolve',
  about: 'takes edges, points or faces out and leaves the surface closed: what was beside them is one face, which is "new"',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces, edges or points' },
    what: { kind: 'choice', of: 'faces', from: ['faces', 'edges', 'points'], about: 'faces makes all that hang together one; edges makes the two faces beside each one; points makes all faces round each one' },
  },
  make: (of, { select, what }) => {
    const net = netOf(of)
    const up = of.faces.map((_, f) => f)
    const top = (f) => {
      while (up[f] !== f) f = up[f] = up[up[f]]
      return f
    }
    const join = (list) => list.slice(1).forEach((f) => (up[Math.max(top(f), top(list[0]))] = Math.min(top(f), top(list[0]))))
    const gone = new Set() // points that go in any case
    if (what === 'faces') for (const part of partsOf(of, someFaces(of, select))) join(part)
    else if (what === 'edges') {
      const chosen = someEdges(of, select).filter((e) => net.edges[e].faces.length === 2)
      if (!chosen.length) fail('the edges that it meets are open, with one face each: there is nothing beside them to be one with')
      for (const e of chosen) join(net.edges[e].faces)
    } else {
      const own = somePoints(of, select)
      own.forEach((n, i) => {
        if (n <= 0.5 || !net.around(i).length) return
        gone.add(i)
        if (net.at(i).length > 2 || net.around(i).length === 1) join(net.around(i))
      })
    }
    const groups = new Map()
    up.forEach((_, f) => groups.set(top(f), [...(groups.get(top(f)) ?? []), f]))
    // What each face that comes of several goes round.
    const rings = [...groups].map(([first, faces]) => ({ first, many: faces.length > 1, ring: faces.length > 1 ? outline(of, net, faces) : of.faces[first].map((id, i) => ({ id, uv: uvOf(of, first, i) })) }))
    // A point that is left with two edges that go straight on holds nothing any more.
    const beside = new Map()
    const near = (id, other) => (beside.get(id) ?? beside.set(id, new Set()).get(id)).add(other)
    const loose = new Set(gone)
    for (const { ring } of rings) ring.forEach(({ id }, i) => (near(id, ring[(i + 1) % ring.length].id), near(id, ring[(i + ring.length - 1) % ring.length].id)))
    for (const { many, ring } of rings) {
      if (!many) continue
      for (const { id } of ring) {
        const others = beside.get(id)
        if (others.size !== 2 || net.at(id).length === 2) continue
        const [a, b] = [...others].map((i) => sub(pointOf(of.points, i), pointOf(of.points, id)))
        if (length(cross(a, b)) < 1e-5 * length(a) * length(b) && dot(a, b) < 0) loose.add(id)
      }
    }
    const short = rings.flatMap(({ ring }) => (ring.filter(({ id }) => !loose.has(id)).length < 3 ? ring.map(({ id }) => id) : []))
    for (const id of short) loose.delete(id)
    if (short.length && [...gone].some((id) => !loose.has(id))) fail('without those points a face would have fewer than three corners: choose fewer, or take merge')
    const draft = new Draft(of)
    const there = new Set()
    for (const { first, many, ring } of rings) {
      const left = ring.filter(({ id }) => !loose.has(id))
      const key = left.map(({ id }) => id).sort((a, b) => a - b).join()
      if (there.has(key)) fail('two faces back to back would be left, with nothing between them: choose fewer')
      there.add(key)
      if (!many && left.length === ring.length) draft.keep(first)
      else draft.face(left.map(({ id }) => id), left.flatMap(({ uv }) => uv), first, NEW)
    }
    return draft.done()
  },
}

// outline is what some faces that become one go round, or an Error where that would have a hole in it.
function outline(of, net, faces) {
  const own = new Set(faces)
  const next = new Map()
  for (const f of faces) of.faces[f].forEach((id, i) => {
    const e = net.sides(f)[i]
    if (net.edges[e].faces.filter((g) => own.has(g)).length > 1) return
    if (next.has(id)) fail('the face that would come of it touches itself in a point: choose a patch in one piece')
    next.set(id, { to: of.faces[f][(i + 1) % of.faces[f].length], uv: uvOf(of, f, i) })
  })
  if (!next.size) fail('that is all of a closed body: nothing would be left of it')
  const [first] = next.keys()
  const out = []
  let id = first
  do {
    out.push({ id, uv: next.get(id).uv })
    id = next.get(id).to
  } while (id !== first)
  if (out.length !== next.size) fail('one face would come of it that goes round a hole, and a face cannot: choose a patch without one')
  return out
}

// ---- points ---------------------------------------------------------------------------------------------------

export const merge = {
  label: 'Merge points',
  about: 'makes points one: those that lie very near to one another, which welds seams and doubles, or all that are chosen',
  fields: {
    select: { kind: 'select', of: null, about: 'which points; when left out all' },
    how: { kind: 'choice', of: 'near', from: ['near', 'one', 'parts'], about: 'near makes those one that lie closer together than within says, one makes all of them one in their middle, parts makes each patch that hangs together one point' },
    within: { kind: 'length', of: 0.001, some: true, about: 'with near: how close, in metres' },
  },
  make: (of, { select, how, within }) => {
    if (!select && how !== 'near') fail(`say select: with how ${how} all of it would become a point`)
    const own = somePoints(of, select ?? { all: true })
    const ids = [...own.keys()].filter((i) => own[i] > 0.5)
    const count = of.points.length / 3
    const up = Array.from({ length: count }, (_, i) => i)
    const top = (i) => {
      while (up[i] !== i) i = up[i] = up[up[i]]
      return i
    }
    const join = (a, b) => (up[Math.max(top(a), top(b))] = Math.min(top(a), top(b)))
    if (how === 'one') for (const i of ids) join(ids[0], i)
    else if (how === 'parts') {
      for (const { a, b } of netOf(of).edges) if (own[a] > 0.5 && own[b] > 0.5) join(a, b)
    } else {
      const cells = new Map()
      const cell = (i) => pointOf(of.points, i).map((n) => Math.floor(n / within))
      for (const i of ids) {
        const [x, y, z] = cell(i)
        const p = pointOf(of.points, i)
        for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of cells.get(`${x + a} ${y + b} ${z + c}`) ?? []) if (length(sub(p, pointOf(of.points, j))) <= within) join(i, j)
        const key = `${x} ${y} ${z}`
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(i)
      }
    }
    const groups = new Map()
    for (const i of ids) if (top(i) !== i || groups.has(i)) groups.set(top(i), [...(groups.get(top(i)) ?? [top(i)]), ...(top(i) === i ? [] : [i])])
    const less = [...groups.values()].reduce((sum, list) => sum + list.length - 1, 0)
    if (!less) fail(how === 'near' ? `no two of the ${ids.length} points are within ${within} m of one another` : 'only one point is chosen: there is nothing to make one with it')
    say({ gone: less })
    const out = welded(of, top, groups)
    const crowded = (body) => netOf(body).edges.reduce((sum, { faces }) => sum + (faces.length > 2 ? 1 : 0), 0)
    const more = crowded(out) - crowded(of)
    const next = how === 'near' ? 'Say less in within, or choose fewer points' : 'Choose other points'
    if (more > 0) fail(`its walls would run into one another: ${more} ${more === 1 ? 'edge' : 'edges'} would have more than two faces. ${next}`)
    if (closed(of) && !closed(out)) fail(`it would come open where its walls run into one another. ${next}`)
    return out
  },
}

// welded is a body with points made one: top(i) is the one that a point becomes, groups has for each such one all that do.
function welded(of, top, groups) {
  const draft = new Draft(of)
  for (const [i, list] of groups) draft.put(i, [0, 1, 2].map((k) => list.reduce((sum, j) => sum + of.points[j * 3 + k], 0) / list.length))
  // Faces that have come to lie on one another: two that are back to back are none, and one that is there twice is one.
  const known = new Map() // the corners of a face, whatever its first one and its way round -> { one, other, more }
  of.faces.forEach((face, f) => {
    let ring = face.map((i, at) => ({ id: top(i), uv: uvOf(of, f, at) }))
    ring = ring.filter(({ id }, i) => id !== ring[(i + ring.length - 1) % ring.length].id)
    for (const part of apart(ring)) {
      if (part.length < 3) continue
      const key = part.map(({ id }) => id).sort((a, b) => a - b).join()
      const twin = known.get(key)
      if (!twin) known.set(key, { one: { part, f }, other: null, more: 1 })
      else {
        const line = twin.one.part.map(({ id }) => id)
        const same = line[(line.indexOf(part[0].id) + 1) % line.length] === part[1].id
        twin.more += same ? 1 : -1
        if (!same) twin.other ??= { part, f }
      }
    }
  })
  for (const { one, other, more } of known.values()) {
    const stays = more > 0 ? one : more < 0 ? other : null
    if (stays) draft.face(stays.part.map(({ id }) => id), stays.part.flatMap(({ uv }) => uv), stays.f)
  }
  if (of.held) {
    for (let i = 0; i < of.held.length; i += 3) if (top(of.held[i]) !== top(of.held[i + 1])) draft.hold(top(of.held[i]), top(of.held[i + 1]), of.held[i + 2])
  }
  return draft.done()
}

// apart parts an outline that comes to a point twice into those that do not.
function apart(ring) {
  const at = new Map()
  for (let i = 0; i < ring.length; i++) {
    const { id } = ring[i]
    if (at.has(id)) return [...apart(ring.slice(at.get(id), i)), ...apart([...ring.slice(0, at.get(id)), ...ring.slice(i)])]
    at.set(id, i)
  }
  return [ring]
}

// ---- loose ----------------------------------------------------------------------------------------------------

export const split = {
  label: 'Split off',
  about: 'sets faces loose from the rest, as a sheet of their own in the same place; it is "new". With copy the body stays whole and the sheet lies on it: solidify makes a plate or a cover of it',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces' },
    copy: { kind: 'flag', of: false, about: 'leaves those faces where they are as well' },
  },
  make: (of, { select, copy }) => {
    const chosen = someFaces(of, select)
    const own = new Set(chosen)
    if (!copy && own.size === of.faces.length) fail('all of its faces are chosen: there is nothing to set them loose from')
    const draft = new Draft(of)
    const net = netOf(of)
    of.faces.forEach((_, f) => (copy || !own.has(f)) && draft.keep(f))
    const twins = new Map()
    const twin = (i) => {
      if (!copy && net.around(i).every((f) => own.has(f))) return i
      if (!twins.has(i)) twins.set(i, draft.point(pointOf(of.points, i), [i, 1]))
      return twins.get(i)
    }
    for (const f of chosen) draft.face(of.faces[f].map(twin), of.uvs?.[f], f, NEW)
    if (!twins.size) fail('they hang together with nothing else: they are loose already')
    for (let i = 0; i < (of.held?.length ?? 0); i += 3) if (twins.has(of.held[i]) || twins.has(of.held[i + 1])) draft.hold(twins.get(of.held[i]) ?? of.held[i], twins.get(of.held[i + 1]) ?? of.held[i + 1], of.held[i + 2])
    return draft.done()
  },
}
