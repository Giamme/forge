// staying.js: what a hand does to points of a light mesh, as changes: what is moved stays on the sculpt, and the same is done
// on the other side of the middle. Points in the middle stay there: they go along it only.
import { acrossOf } from '../geo/across.js'
import { netOf } from '../geo/net.js'

// otherSide is what of one kind lies on the other side of a middle where these do: a number for each, -1 where there is none.
function otherSide(of, kind, axis) {
  const across = acrossOf(of, axis)
  if (kind === 'points') return (i) => across[i]
  const net = netOf(of)
  if (kind === 'edges') return (e) => net.edge(across[net.edges[e].a], across[net.edges[e].b]) ?? -1
  return (f) => {
    const to = of.faces[f].map((i) => across[i])
    if (to.includes(-1)) return -1
    return net.around(to[0]).find((g) => of.faces[g].length === to.length && to.every((i) => of.faces[g].includes(i))) ?? -1
  }
}

// bothSides parts what is picked in what lies on its side of a middle, on the other one, and in the middle: [{ ids, side }], side
// being 1 for its own, -1 for the other and 0 for what goes along the middle only. Where both sides are picked already, the one
// above 0 is what a hand means.
export function bothSides(of, kind, picked, axis) {
  const across = otherSide(of, kind, axis)
  const pairs = [...picked].map((id) => [id, across(id)])
  if (axis === undefined || !pairs.some(([, to]) => to >= 0)) return [{ ids: picked, side: 1 }]
  const isWhole = pairs.every(([, to]) => picked.has(to))
  const net = netOf(of)
  const at = (id) => (kind === 'points' ? of.points[id * 3 + axis] : kind === 'edges' ? of.points[net.edges[id].a * 3 + axis] + of.points[net.edges[id].b * 3 + axis] : net.middles[id][axis])
  const sign = isWhole ? 1 : Math.sign(pairs.reduce((sum, [id]) => sum + at(id), 0)) || 1
  const [own, other, middle] = [new Set(), new Set(), new Set()]
  for (const [id, to] of pairs) {
    if (to === id) middle.add(id)
    else if (at(id) * sign >= 0) own.add(id), to >= 0 && other.add(to)
    else other.add(id), to >= 0 && own.add(to)
  }
  return [{ ids: own, side: 1 }, { ids: other, side: -1 }, { ids: middle, side: 0 }].filter(({ ids }) => ids.size)
}

// asSide is what a change says for one of these: as it was meant, in a mirror, or along the middle only; null where nothing is left.
export function asSide(said, side, axis) {
  if (side === 1) return said
  const flip = (list) => list.with(axis, -list[axis] || 0)
  const flat = (list) => list.with(axis, 0)
  const out = { ...said }
  if (said.by) out.by = (side ? flip : flat)(said.by)
  if (said.to) out.to = (side ? flip : flat)(said.to)
  if (said.about) out.about = (side ? flip : flat)(said.about)
  // A turn about the way across the middle is the same in the mirror, and the two others are the other way round.
  if (said.turn) out.turn = said.turn.map((n, k) => (k === axis ? n : side ? -n || 0 : 0))
  const isNothing = (list) => list.every((n) => Math.abs(n) < 1e-9)
  return (out.to && isNothing(out.to)) || (out.by && !said.turn && !said.size && isNothing(out.by)) || (out.turn && !said.by && !said.size && isNothing(out.turn)) ? null : out
}
