// cycles.js: parts that need each other in a circle: none of them can be understood, tested or moved without the
// others. Only what runs in the same program makes one: types are gone by then, and who calls an address needs no more
// than the address. What a test uses makes none either: nothing of the program needs the test.
import { runs } from './atlas.js'

// knots finds the groups of nodes that all reach each other (Tarjan): [[node]], each of two or more.
//   next: Map(node -> [node])
export function knots(nodes, next) {
  const index = new Map()
  const low = new Map()
  const stack = []
  const on = new Set()
  const out = []
  for (const start of nodes) {
    if (index.has(start)) continue
    const work = [[start, 0]]
    while (work.length) {
      const top = work[work.length - 1]
      const [node, at] = top
      if (at === 0) {
        index.set(node, index.size)
        low.set(node, index.get(node))
        stack.push(node)
        on.add(node)
      }
      const other = (next.get(node) ?? [])[at]
      if (other !== undefined) {
        top[1]++
        if (!index.has(other)) work.push([other, 0])
        else if (on.has(other)) low.set(node, Math.min(low.get(node), index.get(other)))
        continue
      }
      work.pop()
      if (work.length) {
        const [parent] = work[work.length - 1]
        low.set(parent, Math.min(low.get(parent), low.get(node)))
      }
      if (low.get(node) === index.get(node)) {
        const group = []
        let one
        do {
          one = stack.pop()
          on.delete(one)
          group.push(one)
        } while (one !== node)
        if (group.length > 1) out.push(group.reverse())
      }
    }
  }
  return out
}

// order lines nodes up so that as little weight as can be points back (Eades, Lin and Smyth): the roads that still do
// are the ones to cut. roads: [{from, to, weight}]
export function order(nodes, roads) {
  const left = new Set(nodes)
  const out = new Map(nodes.map((node) => [node, 0]))
  const into = new Map(nodes.map((node) => [node, 0]))
  const by = new Map(nodes.map((node) => [node, []]))
  for (const road of roads) {
    if (road.from === road.to || !left.has(road.from) || !left.has(road.to)) continue
    out.set(road.from, out.get(road.from) + road.weight)
    into.set(road.to, into.get(road.to) + road.weight)
    by.get(road.from).push(road)
    by.get(road.to).push(road)
  }
  const first = []
  const last = []
  const take = (node) => {
    left.delete(node)
    for (const road of by.get(node)) {
      if (road.from === node && left.has(road.to)) into.set(road.to, into.get(road.to) - road.weight)
      if (road.to === node && left.has(road.from)) out.set(road.from, out.get(road.from) - road.weight)
    }
  }
  while (left.size) {
    let moved = true
    while (moved) {
      moved = false
      for (const node of left) {
        if (out.get(node) > 0) continue
        last.unshift(node)
        take(node)
        moved = true
      }
      for (const node of left) {
        if (into.get(node) > 0) continue
        first.push(node)
        take(node)
        moved = true
      }
    }
    let best = null
    for (const node of left) if (best === null || out.get(node) - into.get(node) > out.get(best) - into.get(best)) best = node
    if (best !== null) {
      first.push(best)
      take(best)
    }
  }
  return [...first, ...last]
}

// round is a shortest way through a knot that comes back to where it began; with some roads given, one that goes over
// such a road.
export function round(group, next, over = null) {
  const inside = new Set(group)
  let best = null
  for (const [start, first] of over?.length ? over.map(({ from, to }) => [from, to]) : group.slice(0, 40).map((one) => [one, null])) {
    // before: from where each was reached
    const before = new Map(first === null ? [[start, null]] : [[start, null], [first, start]])
    const line = [first ?? start]
    for (let i = 0; i < line.length; i++) {
      const node = line[i]
      for (const other of next.get(node) ?? []) {
        if (other === start) {
          const way = []
          for (let at = node; at !== null; at = before.get(at)) way.unshift(at)
          if (!best || way.length < best.length) best = way
          line.length = 0
          break
        }
        if (inside.has(other) && !before.has(other)) {
          before.set(other, node)
          line.push(other)
        }
      }
    }
    if (best?.length === 2) break
  }
  return best ?? group
}

// cyclesIn finds the circles among the parts of one folder, by the roads between them: [{id, from, to, links, weight}].
function cyclesIn(atlas, over, roads) {
  if (roads.length < 2) return []
  const next = new Map()
  for (const { from, to } of roads) next.get(from)?.push(to) ?? next.set(from, [to])
  const { parts } = atlas.get(over)
  return knots(parts, next).map((group) => {
    const inside = new Set(group)
    const own = roads.filter((road) => inside.has(road.from) && inside.has(road.to))
    const place = new Map(order(group, own).map((part, i) => [part, i]))
    const names = [...group].sort()
    return { id: `cycle ${names.join(' ')}`, over, parts: names, way: round(group, next), roads: own, next, cut: own.filter((road) => place.get(road.from) > place.get(road.to)) }
  })
}

// cyclesOf finds the circles in every folder, in the state before or after, those nearest to the top first.
//   [{id, over, parts, way: [part], roads, cut: [road], next}]
//   way: the shortest circle · cut: the lightest roads that break all · next: Map(part -> the parts it uses)
export function cyclesOf(atlas, side = 'after') {
  return atlas.once(`cycles ${side}`, () => {
    // Folder by folder a link would be looked at once in each that holds it.
    const all = new Map()
    for (const link of atlas.links) {
      if (!link[side].some(runs) || atlas.isTest(link.from)) continue
      const { over, from, to } = atlas.meet(link)
      const roads = all.get(over) ?? all.set(over, new Map()).get(over)
      const id = `${from}\n${to}`
      const road = roads.get(id) ?? roads.set(id, { id, from, to, links: [], weight: 0 }).get(id)
      road.weight = road.links.push(link)
    }
    const out = [...atlas.parts.keys()].flatMap((over) => (all.has(over) ? cyclesIn(atlas, over, [...all.get(over).values()]) : []))
    return out.sort((a, b) => atlas.get(a.over).deep - atlas.get(b.over).deep || b.parts.length - a.parts.length)
  })
}
