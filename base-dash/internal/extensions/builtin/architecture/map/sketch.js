// sketch.js: a few parts on their own, wherever their folders are: what a change is about, or one part among those it
// uses and those that use it. A small picture shows these, since a whole map could not be read at its size.
import { Atlas } from './atlas.js'
import { titleOf } from './names.js'

// sketch answers an atlas that holds only these parts, with the roads that join them, whatever their levels.
export function sketch(atlas, ids) {
  const parts = [...new Set(ids)].filter((id) => id !== '' && atlas.get(id))
  const out = Object.assign(Object.create(Atlas.prototype), atlas, { parts: new Map(), things: new Map(), kept: new Map(), meets: new WeakMap(), base: atlas })
  out.parts.set('', { ...atlas.root, parts })
  for (const id of parts) {
    out.parts.set(id, { ...atlas.get(id), over: '', deep: 1, parts: [] })
    // Their folders are not there to say where they are, so their names do.
    out.kept.set(`label ${id}`, titleOf(atlas, id))
  }
  const roads = parts.flatMap((from) => parts.filter((to) => to !== from && !atlas.holds(from, to) && !atlas.holds(to, from)).map((to) => atlas.road(from, to)).filter(Boolean))
  out.inside = (id) => ({ roads: id === '' ? roads : [], streets: [] })
  return out
}

// partsOf are the parts a comparison is about, those of what says most first. A part and one inside it are not both
// there: the first of them stands for it.
export function partsOf(atlas, changes, most = 7) {
  const out = []
  for (const one of changes) {
    if (!['rule', 'cycle', 'system', 'part', 'link'].includes(one.kind)) continue
    const own = [...one.parts, ...(one.used ?? []).slice(0, 2), ...(one.uses ?? []).slice(0, 2)].filter((id) => id && atlas.get(id) && !out.includes(id))
    if (own.some((id) => out.some((other) => atlas.holds(id, other) || atlas.holds(other, id)))) continue
    if (out.length + own.length > most) continue
    out.push(...own)
  }
  return out
}

// busiest are those of many parts that have the most to do with others, in the order they had.
function busiest(atlas, ids, most) {
  if (ids.length <= most) return ids
  const weigh = (id) => ['to', 'from'].flatMap((dir) => atlas.neighbours(id, dir)).reduce((sum, one) => sum + one.weight, 0)
  const weight = new Map(ids.map((id) => [id, weigh(id)]))
  const first = new Set([...ids].sort((a, b) => weight.get(b) - weight.get(a)).slice(0, most))
  return ids.filter((id) => first.has(id))
}

// glanceOf are the parts that show a project at a glance: those at the top, and in place of a large folder what is in
// it, as long as they stay few enough to read. A project of one folder, or of none, is shown by its files.
export function glanceOf(atlas, most = 14) {
  let out = atlas.root.parts.filter((id) => atlas.get(id).kind !== 'file')
  const shut = new Set()
  for (;;) {
    const inner = (id) => atlas.get(id).parts.filter((child) => atlas.get(child).kind === 'folder')
    const [next] = out.filter((id) => !shut.has(id) && atlas.get(id).kind === 'folder' && !atlas.get(id).outside && inner(id).length > 1).sort((a, b) => atlas.get(b).lines - atlas.get(a).lines)
    if (next === undefined && out.length > 1) return out
    if (next === undefined) return busiest(atlas, atlas.root.parts.flatMap((id) => (out.includes(id) && atlas.get(id).parts.length ? atlas.get(id).parts : [id])), most)
    if (out.length - 1 + inner(next).length > most) shut.add(next)
    else out = out.flatMap((id) => (id === next ? inner(id) : [id]))
  }
}

// aroundOf are a part, those that use it and those it uses, the most used first.
export function aroundOf(atlas, id, most = 4) {
  const near = (dir) => atlas.neighbours(id, dir).filter((one) => !one.soft && one.part !== '').slice(0, most).map((one) => one.part)
  return [id, ...near('to'), ...near('from')]
}
