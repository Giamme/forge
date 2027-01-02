// covering.js: what is picked of a mesh told by where it lies, as a few balls that hold just that. A light mesh is made anew
// whenever its sculpt or its lines change, and its faces and points have other numbers then: only a place still means what a
// hand meant.
import { farFrom, netOf } from '../geo/net.js'
import { farOf } from '../geo/select.js'
import { distance } from '../geo/vec.js'
import { groupsOf, middleOf } from './choosing.js'

const MOST = 40 // balls that are told
const TRIED = 60 // places of each patch where a ball may have its middle
const WORK = 3e6 // distances that are measured at the most

// farIn is how far one of a kind is from a place.
const farIn = (of, kind) => {
  if (kind === 'faces') return (id, p) => farOf(of, id, p)
  if (kind === 'edges') return (id, p) => farFrom(of.points, netOf(of).edges[id], p)
  return (id, p) => distance(middleOf(of, 'points', id), p)
}

// coverFor gives a choice of places that means just some faces, edges or points, or null where too many would have to be told.
export function coverFor(of, kind, ids) {
  const count = { faces: of.faces.length, edges: netOf(of).edges.length, points: of.points.length / 3 }[kind]
  const far = farIn(of, kind)
  const at = Array.from({ length: count }, (_, id) => (ids.has(id) ? null : middleOf(of, kind, id)))
  const out = []
  let work = 0
  for (const group of kind === 'points' ? patchesOf(of, ids) : groupsOf(of, kind, ids)) {
    const own = [...group].map((id) => ({ id, p: middleOf(of, kind, id) }))
    const middle = own.reduce((sum, { p }) => sum.map((n, k) => n + p[k] / own.length), [0, 0, 0])
    const wide = own.reduce((most, { p }) => Math.max(most, distance(p, middle)), 0)
    // Only what lies near it can be in the way. Far as its corners are from its middle, a face may reach that much nearer.
    const reach = kind === 'points' ? 0 : longest(of, kind, group) * 2
    const others = at.flatMap((p, id) => (p && distance(p, middle) < wide * 2.5 + reach * 2 ? [id] : []))
    const step = Math.max(1, Math.ceil(own.length / TRIED))
    const places = [middle, ...own.filter((_, i) => i % step === 0).map(({ p }) => p)]
    if ((work += places.length * (others.length + own.length)) > WORK) return null
    const balls = places.map((near) => {
      const free = others.reduce((least, id) => Math.min(least, far(id, near)), Infinity)
      return { near, free, holds: own.flatMap(({ id }) => ((d) => (d < free * 0.98 ? [{ id, d }] : []))(far(id, near))) }
    })
    const left = new Set(group)
    while (left.size) {
      const best = balls.reduce((a, b) => (many(b, left) > many(a, left) ? b : a))
      if (!many(best, left)) {
        // None of the places tried holds it: it is told by its own.
        const [id] = left
        out.push({ near: short(middleOf(of, kind, id), reach || wide || 1) })
        left.delete(id)
      } else {
        const most = best.holds.reduce((n, { d }) => Math.max(n, d), 0)
        out.push(best.holds.length === 1 ? { near: short(middleOf(of, kind, best.holds[0].id), reach || wide || 1) } : ball(best.near, most, best.free))
        for (const { id } of best.holds) left.delete(id)
      }
      if (out.length > MOST) return null
    }
  }
  return out.length === 1 ? out[0] : { any: out }
}

const many = ({ holds }, left) => holds.reduce((sum, { id }) => sum + (left.has(id) ? 1 : 0), 0)

// ball is one about a place that reaches as far as all that it holds, and half of the way to what it does not.
function ball(near, most, free) {
  const radius = (most + Math.min(free, most * 1.5 || free)) / 2
  const digits = Math.max(0, 1 - Math.floor(Math.log10(free - most)))
  return { near: near.map((n) => Number(n.toFixed(digits)) || 0), radius: Number(radius.toFixed(digits)) }
}

// short is a place told as shortly as something of this size needs it.
const short = (p, size) => p.map((n) => Number(n.toFixed(Math.max(0, 2 - Math.floor(Math.log10(size))))) || 0)

function longest(of, kind, group) {
  const net = netOf(of)
  const { edges } = net
  const all = kind === 'edges' ? [...group] : [...group].flatMap((f) => net.sides(f))
  return all.reduce((most, e) => Math.max(most, distance(middleOf(of, 'points', edges[e].a), middleOf(of, 'points', edges[e].b))), 0)
}

// patchesOf sorts points into those that hang together by edges.
function patchesOf(of, ids) {
  const net = netOf(of)
  const left = new Set(ids)
  return [...ids].flatMap((first) => {
    if (!left.delete(first)) return []
    const part = [first]
    for (const i of part) for (const e of net.at(i)) for (const next of [net.edges[e].a, net.edges[e].b]) if (left.delete(next)) part.push(next)
    return [part]
  })
}

// flippedChoice is such a choice on the other side of a middle, or null where it says something that has no other side.
export function flippedChoice(choice, axis) {
  if (Object.keys(choice).some((key) => !['near', 'radius', 'any'].includes(key))) return null
  if (choice.any) {
    const any = choice.any.map((one) => flippedChoice(one, axis))
    return any.includes(null) ? null : { any }
  }
  return { ...choice, near: choice.near.with(axis, -choice.near[axis] || 0) }
}
