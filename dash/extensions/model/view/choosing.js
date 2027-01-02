// choosing.js: what a hand picked of a body, as a choice that a change can say (geo/select.js), and the other way round. A
// choice by words is worth more than one by numbers: it is read by people, and stays true when what comes before it changes.
// So words are taken wherever they mean the very same faces, edges or points, which is always looked up and never thought.
import { pointOf } from '../geo/body.js'
import { partsOf } from '../geo/draft.js'
import { farFrom, loopOf, netOf, ringOf } from '../geo/net.js'
import { edgesOf, facesOf, pointsOf } from '../geo/select.js'
import { boxOf, boxSize, distance, mul } from '../geo/vec.js'
import { coverFor } from './covering.js'

const FEW = 24 // that are told one by one by their places
const HUGE = 60_000 // faces from which on only a few words are tried
const SIDES = ['up', 'down', 'front', 'back', 'left', 'right']

// idsOf are the numbers of what a choice means, as a Set.
export function idsOf(of, kind, choice) {
  if (kind === 'faces') return new Set(facesOf(of, choice))
  if (kind === 'edges') return new Set(edgesOf(of, choice))
  return new Set([...pointsOf(of, choice).entries()].flatMap(([i, n]) => (n > 0.5 ? [i] : [])))
}

export const same = (one, other) => one.size === other.size && [...one].every((n) => other.has(n))

// middleOf is where one of them lies.
export function middleOf(of, kind, id) {
  if (kind === 'points') return pointOf(of.points, id)
  const net = netOf(of)
  if (kind === 'faces') return net.middles[id]
  const { a, b } = net.edges[id]
  return mul(pointOf(of.points, a).map((n, k) => n + of.points[b * 3 + k]), 0.5)
}

// choiceFor says in words, or in numbers where there are none, what is picked. hints are choices that a person made in one
// go, such as a loop: they are tried first. With places it is told by where it lies before by its numbers (covering.js), for a mesh
// that is made anew when what it comes of changes.
export function choiceFor(of, kind, ids, hints = [], { places = false } = {}) {
  const net = netOf(of)
  const count = { faces: of.faces.length, edges: net.edges.length, points: of.points.length / 3 }[kind]
  if (!ids.size) return null
  if (ids.size === count) return { all: true }
  const digits = Math.max(1, 3 - Math.floor(Math.log10(Math.max(...boxSize(boxOf(of.points)), 1e-6))))
  // Places are told as shortly as they still mean the same.
  const tried = (make) => {
    for (const more of [0, 1, 2]) {
      const short = (p) => p.map((n) => Math.round(n * 10 ** Math.min(digits + more - 1, 5)) / 10 ** Math.min(digits + more - 1, 5) || 0)
      const choice = make(short)
      if (choice && means(choice)) return choice
    }
    return null
  }
  const means = (choice) => {
    try {
      return same(idsOf(of, kind, choice), ids)
    } catch {
      return false
    }
  }
  const [first] = ids
  const at = (id) => middleOf(of, kind, id)
  const covered = () => {
    const cover = count <= HUGE ? coverFor(of, kind, ids) : null
    return cover && means(cover) ? cover : null
  }
  // The names that all of them have stay true whatever is changed before them.
  if (kind === 'faces' && of.tags) {
    const names = [...ids].reduce((left, f) => left.filter((name) => of.tags[f]?.includes(name)), of.tags[first] ?? [])
    for (const name of names) if (means({ tag: name })) return { tag: name }
  }
  if (ids.size === 1) {
    const one = tried((short) => ({ near: short(at(first)) }))
    if (one) return one
  }
  if (kind !== 'faces') for (const mark of Object.keys(of.marks ?? {})) if (means({ mark })) return { mark }
  for (const hint of hints) {
    const one = tried(hint)
    if (one) return one
  }
  if (count <= HUGE) {
    if (kind === 'faces') {
      for (const facing of SIDES) if (means({ facing })) return { facing }
      for (const facing of SIDES) if (means({ facing, within: 5 })) return { facing, within: 5 }
      for (const word of ['side', 'part']) {
        const one = tried((short) => ({ [word]: short(at(first)) }))
        if (one) return one
      }
    }
    if (kind === 'edges') {
      if (means({ rim: true })) return { rim: true }
      for (const sharp of [30, 60]) if (means({ sharp })) return { sharp }
      const loop = tried((short) => ({ loop: short(at(first)) }))
      if (loop) return loop
      for (const facing of ['up', 'down']) if (means({ facing, outline: true })) return { facing, outline: true }
    }
    const ball = ballFor(of, kind, ids)
    if (ball && means(ball)) return ball
  }
  if (ids.size <= FEW && ids.size > 1) {
    const each = tried((short) => ({ any: [...ids].map((id) => ({ near: short(at(id)) })) }))
    if (each && ids.size <= 4) return each
    const cover = places ? covered() : null
    if (cover) return cover
    if (each && places) return each
    if (each && kind === 'edges') return each
  }
  if (ids.size > FEW && count - ids.size <= 4) {
    const rest = choiceFor(of, kind, others(of, kind, ids))
    if (rest && !rest.faces && !rest.points && means({ not: rest })) return { not: rest }
  }
  const cover = places && ids.size > FEW ? covered() : null
  if (cover) return cover
  const list = [...ids].sort((a, b) => a - b)
  if (kind === 'faces') return { faces: list }
  if (kind === 'points') return { points: list }
  const ends = [...new Set(list.flatMap((e) => [net.edges[e].a, net.edges[e].b]))].sort((a, b) => a - b)
  if (means({ points: ends })) return { points: ends }
  return { any: list.map((e) => ({ points: [net.edges[e].a, net.edges[e].b] })) }
}

// ballFor is a ball that holds just what is picked, or null.
function ballFor(of, kind, ids) {
  const net = netOf(of)
  const count = { faces: of.faces.length, edges: net.edges.length, points: of.points.length / 3 }[kind]
  const middle = [0, 0, 0]
  for (const id of ids) middleOf(of, kind, id).forEach((n, k) => (middle[k] += n / ids.size))
  const far = (id) => (kind === 'points' ? distance(pointOf(of.points, id), middle) : kind === 'edges' ? farFrom(of.points, net.edges[id], middle) : Math.min(...of.faces[id].map((i) => distance(pointOf(of.points, i), middle))))
  let [most, least] = [0, Infinity]
  for (let id = 0; id < count; id++) {
    const d = far(id)
    if (ids.has(id)) most = Math.max(most, d)
    else least = Math.min(least, d)
  }
  if (most >= least || !(most > 0)) return null
  const step = 10 ** Math.floor(Math.log10(Math.max(most, 1e-6)) - 2)
  const near = middle.map((n) => Math.round(n / step) * step).map((n) => Number(n.toFixed(6)) || 0)
  return { near, radius: Number(((most + Math.min(least, most * 1.5)) / 2).toPrecision(2)) }
}

// STAYS are the changes that leave every face and point the number that it had.
const STAYS = ['move', 'level', 'circle', 'slide', 'relax', 'tag', 'mark', 'dress', 'hold', 'flip']
const PICKED = 'picked'
const PIECES = 2000 // that one change `lay` has at the most

// goesOn gives the changes of a body with one more. Where the one before it is about the very same faces or points, and
// tells them by their numbers, those get a name of their own first, and both go by that: so whoever reads it sees that
// they are the same, and has one place to change what is meant.
export function goesOn(changes = [], next) {
  const last = changes.at(-1)
  // What is laid on the same sculpt goes into one change, piece after piece.
  if (next.kind === 'lay' && last?.kind === 'lay' && last.over === next.over && last.weld === undefined && last.faces.length + next.faces.length <= PIECES) return changes.with(-1, { ...last, faces: [...last.faces, ...next.faces] })
  const own = (said) => said && (said.faces ?? said.points) && Object.keys(said).every((key) => ['faces', 'points', 'soft'].includes(key)) && JSON.stringify([said.faces ?? 0, said.points ?? 0])
  if (!own(next.select) || !STAYS.includes(last?.kind) || own(last.select) !== own(next.select)) return [...changes, next]
  const taken = new Set(changes.flatMap((one) => (one.kind === 'tag' || one.kind === 'mark' ? [one.name] : [])))
  let name = PICKED
  for (let n = 2; taken.has(name); n++) name = `${PICKED} ${n}`
  const { soft: _, ...numbers } = next.select
  const [naming, by] = numbers.faces ? [{ kind: 'tag', select: numbers, name }, { tag: name }] : [{ kind: 'mark', select: numbers, name }, { mark: name }]
  const named = (one) => ({ ...one, select: { ...by, ...(one.select.soft ? { soft: one.select.soft } : {}) } })
  return [...changes.slice(0, -1), naming, named(last), named(next)]
}

// ---- more of it, less of it

// spread are those beside what is picked too, and shrunk those that lie wholly within it.
export function spread(of, kind, ids) {
  const net = netOf(of)
  const out = new Set(ids)
  for (const id of ids) for (const next of beside(of, net, kind, id)) out.add(next)
  return out
}
export function shrunk(of, kind, ids) {
  const net = netOf(of)
  return new Set([...ids].filter((id) => beside(of, net, kind, id).every((next) => ids.has(next))))
}

function beside(of, net, kind, id) {
  if (kind === 'faces') return of.faces[id].flatMap((i) => net.around(i))
  if (kind === 'points') return net.at(id).map((e) => (net.edges[e].a === id ? net.edges[e].b : net.edges[e].a))
  const { a, b } = net.edges[id]
  return [...net.at(a), ...net.at(b)]
}

export function others(of, kind, ids) {
  const count = { faces: of.faces.length, edges: netOf(of).edges.length, points: of.points.length / 3 }[kind]
  return new Set(Array.from({ length: count }, (_, i) => i).filter((i) => !ids.has(i)))
}

// turnedInto has what is picked of one kind be what lies in it, or what it is in, of another.
export function turnedInto(of, from, to, ids) {
  if (from === to) return new Set(ids)
  const net = netOf(of)
  const points = new Set(from === 'points' ? ids : from === 'edges' ? [...ids].flatMap((e) => [net.edges[e].a, net.edges[e].b]) : [...ids].flatMap((f) => of.faces[f]))
  if (to === 'points') return points
  if (to === 'edges') return new Set(from === 'faces' ? [...ids].flatMap((f) => net.sides(f)) : net.edges.flatMap(({ a, b }, e) => (points.has(a) && points.has(b) ? [e] : [])))
  return new Set(of.faces.flatMap((face, f) => (face.every((i) => points.has(i)) ? [f] : [])))
}

// pointsIn are the points of what is picked.
export const pointsIn = (of, kind, ids) => [...turnedInto(of, kind, 'points', ids)]

// hanging is all that hangs together with one of them, and the choice that says so.
export function hanging(of, kind, id) {
  const net = netOf(of)
  const first = kind === 'faces' ? id : kind === 'edges' ? net.edges[id].faces[0] : net.around(id)[0]
  if (first === undefined) return { ids: new Set([id]), hint: null }
  const own = partsOf(of, of.faces.map((_, f) => f)).find((part) => part.includes(first)) ?? [first]
  return { ids: kind === 'faces' ? new Set(own) : kind === 'points' ? new Set(own.flatMap((f) => of.faces[f])) : new Set(own.flatMap((f) => net.sides(f))), hint: (short) => ({ part: short(net.middles[first]) }) }
}

// looped is the loop that goes through an edge, as edges or points, or the band of faces across it.
export function looped(of, kind, edge) {
  const net = netOf(of)
  const middle = middleOf(of, 'edges', edge)
  if (kind === 'faces') return { ids: new Set(ringOf(of, edge).faces), hint: (short) => ({ ring: short(middle) }) }
  const line = loopOf(of, edge)
  return { ids: new Set(kind === 'edges' ? line : line.flatMap((e) => [net.edges[e].a, net.edges[e].b])), hint: (short) => ({ loop: short(middle) }) }
}

// groupsOf sorts picked faces, or edges, into those that hang together.
export function groupsOf(of, kind, ids) {
  if (kind === 'faces') return partsOf(of, [...ids]).map((part) => new Set(part))
  const net = netOf(of)
  const left = new Set(ids)
  const out = []
  for (const first of ids) {
    if (!left.delete(first)) continue
    const part = [first]
    for (const e of part) for (const i of [net.edges[e].a, net.edges[e].b]) for (const next of net.at(i)) if (left.delete(next)) part.push(next)
    out.push(new Set(part))
  }
  return out
}
