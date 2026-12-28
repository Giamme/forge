// rules.js: what a project has decided on: its layers, from the top, each of which may use only those under it, and
// single rules, such as "only the store may talk to the database". Here they are held against the links.
import { runs } from './atlas.js'
import { listOf, many, titleOf } from './names.js'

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
// Of the links only those of the code itself count: pages that call the addresses of a service, what people wrote down
// and what tests use go against nothing, but for a rule that is about tests. Types are let through a layer, since they
// leave nothing in the program that runs.
export function brokenRules(atlas, side = 'after') {
  return atlas.once(`broken ${side}`, () => {
    const { rules = [] } = atlas.book ?? {}
    const out = new Map()
    const isFree = (id, rule) => atlas.isTest(id) && !(rule?.from && atlas.isTest(atlas.at(rule.from)))
    const add = (id, more, link, uses) => {
      const one = out.get(id) ?? out.set(id, { id, ...more, links: [] }).get(id)
      one.links.push({ link, uses })
    }
    for (const link of atlas.links) {
      const uses = link[side].filter((use) => runs(use) || use.kind === 'type')
      if (!uses.length) continue
      const real = uses.filter(runs)
      const [from, to] = [layerOf(atlas, link.from), layerOf(atlas, link.to)]
      if (from && to && real.length && to.place < from.place && !isFree(link.from)) add(`layer ${from.id} ${to.id}`, { layers: [from, to] }, link, real)
      for (const rule of rules) {
        if (isFree(link.from, rule)) continue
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
      const uses = at.filter(([path, line]) => {
        const here = side === 'before' ? atlas.nowAt(path) : path
        return line > 0 && atlas.at(here) !== null && !isFree(atlas.at(here), rule) && (rule.never ? within(here, rule.from) : !within(here, rule.only))
      })
      if (uses.length) out.set(`rule ${rule.id}`, { id: `rule ${rule.id}`, rule, outside: named, links: [{ link: null, uses: uses.map(([path, line]) => ({ from: path, line, kind: '' })) }] })
    }
    return [...out.values()]
  })
}

// freshOf are the links of a broken rule that did not go against it before: those of a file that did are old.
export function freshOf(atlas, one, before) {
  const old = new Set((before?.links ?? []).flatMap(({ link, uses }) => link ?? uses.map((use) => atlas.nowAt(use.from))))
  return one.links.map(({ link, uses }) => ({ link, uses: link ? (old.has(link) ? [] : uses) : uses.filter((use) => !old.has(use.from)) })).filter(({ uses }) => uses.length)
}

const nameIn = (atlas, id) => (isOutside(id) ? { name: outsideTitle(atlas, id) } : atlas.at(id) !== null || id === '' ? { part: atlas.at(id) ?? '' } : { name: id })

// ruleWords says a rule in a sentence, as [part ids and words].
export function ruleWords(atlas, rule) {
  if (rule.never) return [nameIn(atlas, rule.from), ' never uses ', nameIn(atlas, rule.never)]
  return ['Only ', nameIn(atlas, rule.only), ' uses ', nameIn(atlas, rule.to)]
}

// breakWords says who goes against a rule or the layers: {say, parts: [from …, to …]}. The parts are the ones the rule
// or the layer names, or the very one on a shelf it names; where it names none, those on either side of where the two
// ways part. again: others did before.
export function breakWords(atlas, { rule, layers, outside }, fresh, again) {
  const named = layers ? layers.map(({ id }) => (part) => layerOf(atlas, part)?.id === id) : [rule.from, rule.never ?? rule.to].map((path) => (part) => path !== undefined && part === atlas.at(path))
  const end = (id, deep, isNamed) => {
    const chain = atlas.chain(id).slice(deep)
    return atlas.closer(chain.find(isNamed) ?? chain[0], [id])
  }
  const [from, to] = [new Set(), new Set()]
  for (const { link, uses } of fresh) {
    if (link) {
      const { deep } = atlas.meet(link)
      from.add(end(link.from, deep, named[0]))
      to.add(end(link.to, deep, named[1]))
    } else for (const use of uses) from.add(end(atlas.at(use.from), 1, named[0]))
  }
  const what = outside ? [nameIn(atlas, outside)] : listOf([...to])
  const verb = from.size > 1 ? 'use' : 'uses'
  const places = fresh.reduce((sum, { uses }) => sum + uses.length, 0)
  const isAsNamed = rule?.never && [...from].every(named[0]) && [...to].every(named[1])
  const against = layers ? [`, against the layers: ${layerWords(...layers)}`] : rule.only ? [', though only ', nameIn(atlas, rule.only), ' may'] : isAsNamed ? [', against a rule'] : [', against the rule ', ...ruleWords(atlas, rule)]
  return { say: [...listOf([...from]), again ? ` ${verb} ` : ` now ${verb} `, ...what, ...(again ? [` in ${many(places, 'new place')}`] : []), ...against], parts: [...from, ...to, ...(outside && atlas.get(outside) ? [outside] : [])] }
}
export function outsideTitle(atlas, id) {
  const inner = id.slice(id.indexOf(':') + 1)
  return (atlas.after ?? atlas.before).wires.systems.get(inner)?.title ?? inner.slice(inner.indexOf(':') + 1)
}
export const layerWords = (from, to) => `from ${from.title} up to ${to.title}`
export const plainWords = (atlas, say) => say.map((one) => (typeof one === 'string' ? one : one.part !== undefined ? titleOf(atlas, one.part) : (one.name ?? one.file ?? ''))).join('')
