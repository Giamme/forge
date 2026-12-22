// rules.js: what a project has decided on: its layers, from the top, each of which may use only those under it, and
// single rules, such as "only the store may talk to the database". Here they are held against the links.
import { runs } from './atlas.js'
import { titleOf } from './names.js'

const isOutside = (id) => /^(system|package):/.test(id)

// layerOf is the layer a part is in: its own, or that of the nearest folder over it that has one.
export function layerOf(atlas, id) {
  const { layers = [] } = atlas.book ?? {}
  if (!layers.length) return null
  return atlas.once(`layer ${id}`, () => {
    for (const one of [...atlas.chain(id)].reverse()) {
      const said = atlas.said(one).layer
      const place = said ? layers.findIndex((layer) => layer.id === said) : -1
      if (place >= 0) return { ...layers[place], place }
    }
    return null
  })
}

// within says whether a file is in what a rule names: a part, a folder, or a file.
const within = (path, named) => named === '' || path === named || path.startsWith(`${named.replace(/\/$/, '')}/`)

// brokenRules holds the links of one state against the layers and rules:
//   [{id, rule | layers: [from, to], links: [{link, uses}], outside}]
// Of the links only those of the code itself count: pages that call the addresses of a service, and what people wrote
// down, go against nothing. Types are let through a layer, since they leave nothing in the program that runs.
export function brokenRules(atlas, side = 'after') {
  return atlas.once(`broken ${side}`, () => {
    const { rules = [] } = atlas.book ?? {}
    const out = new Map()
    const add = (id, more, link, uses) => {
      const one = out.get(id) ?? out.set(id, { id, ...more, links: [] }).get(id)
      one.links.push({ link, uses })
    }
    for (const link of atlas.links) {
      const uses = link[side].filter((use) => runs(use) || use.kind === 'type')
      if (!uses.length) continue
      const real = uses.filter(runs)
      const [from, to] = [layerOf(atlas, link.from), layerOf(atlas, link.to)]
      if (from && to && real.length && to.place < from.place) add(`layer ${from.id} ${to.id}`, { layers: [from, to] }, link, real)
      for (const rule of rules) {
        if (rule.never && !isOutside(rule.never) && within(link.from, rule.from) && within(link.to, rule.never) && !within(link.from, rule.never)) add(`rule ${rule.id}`, { rule }, link, uses)
        if (rule.only && !isOutside(rule.to) && within(link.to, rule.to) && !within(link.from, rule.only) && !within(link.from, rule.to)) add(`rule ${rule.id}`, { rule }, link, uses)
      }
    }
    for (const rule of rules) {
      const named = rule.never ?? rule.to
      if (!isOutside(named)) continue
      const state = atlas[side]
      const kind = named.slice(0, named.indexOf(':'))
      const id = named.slice(named.indexOf(':') + 1)
      const at = (kind === 'system' ? state?.wires.systems.get(id)?.at : state?.outside.get(id)?.at) ?? []
      // What a compose file says of a folder has no line: a service that waits for a database does not use it by that.
      const uses = at.filter(([path, line]) => line > 0 && atlas.at(path) !== null && (rule.never ? within(path, rule.from) : !within(path, rule.only))).map(([path, line]) => ({ from: path, line, kind: '' }))
      if (uses.length) out.set(`rule ${rule.id}`, { id: `rule ${rule.id}`, rule, outside: named, links: [{ link: null, uses }] })
    }
    return [...out.values()]
  })
}

// ruleWords says a rule in a sentence, as [part ids and words].
export function ruleWords(atlas, rule) {
  const name = (id) => (isOutside(id) ? { name: outsideTitle(atlas, id) } : atlas.at(id) !== null || id === '' ? { part: atlas.at(id) ?? '' } : { name: id })
  if (rule.never) return [name(rule.from), ' never uses ', name(rule.never)]
  return ['Only ', name(rule.only), ' uses ', name(rule.to)]
}
export function outsideTitle(atlas, id) {
  const inner = id.slice(id.indexOf(':') + 1)
  return (atlas.after ?? atlas.before).wires.systems.get(inner)?.title ?? inner.slice(inner.indexOf(':') + 1)
}
export const layerWords = (from, to) => `from ${from.title} up to ${to.title}`
export const plainWords = (atlas, say) => say.map((one) => (typeof one === 'string' ? one : one.part !== undefined ? titleOf(atlas, one.part) : (one.name ?? one.file ?? ''))).join('')
