// spot.js: what the map lights: a part with all it uses and all that use it, a road, a change or a finding with its
// links; and what the rest is tinted by. It says which, the painter how.
import { percent, shareOf } from '../map/covered.js'
import { brokenRules, layerOf } from '../map/rules.js'
import { fileOf } from '../map/things.js'
import { turnsOf } from './heights.js'

// spotOf gathers what stays bright: the links, the parts they join, and all that hold those, in the atlas the scene
// shows, which may be another than the one the links were asked of (map/layered.js).
//   {uses, used: Set of links, far, parts: Set of ids, whole: Set of ids whose inside is bright too, dims, kept}
// far are the links between two files that those of their functions are a part of (map/things.js), each with whether it
// uses or is used.
export function spotOf(shown, { parts = [], uses = [], used = [], dims = true }) {
  const bright = new Set()
  const take = (id) => {
    for (const one of shown.standing(id)) for (const over of shown.chain(one)) bright.add(over)
  }
  parts.forEach(take)
  for (const link of [...uses, ...used]) {
    take(link.from)
    take(link.to)
  }
  const far = new Map([...used.map((link) => [link.base, 'used']), ...uses.map((link) => [link.base, 'uses'])].filter(([base]) => base))
  return { parts: bright, whole: new Set(parts.flatMap((id) => shown.standing(id))), uses: new Set(uses), used: new Set(used), far, dims, kept: new Map() }
}

export function spotOfParts(atlas, shown, ids, { dims = true } = {}) {
  if (ids.length === 1) return spotOf(shown, { parts: ids, uses: atlas.linksOf(ids[0], 'from'), used: atlas.linksOf(ids[0], 'to'), dims })
  // Of several, what joins them.
  const between = ids.flatMap((one) => ids.filter((other) => other !== one && !atlas.holds(one, other) && !atlas.holds(other, one)).flatMap((other) => atlas.between(one, other)))
  return spotOf(shown, { parts: ids, uses: between, dims })
}

// spotFor lights what one looks at, the first of these there is: a road, parts, a change or a finding (one), a step of
// a flow; null when it is nothing.
export function spotFor(atlas, shown, { road, parts = [], one, step, flow }) {
  const known = (id) => id !== null && id !== undefined && atlas.get(id)
  if (road) return spotOf(shown, { parts: [road.from, road.to], uses: atlas.between(road.from, road.to) })
  if (parts.length && !(parts.length === 1 && parts[0] === '')) return spotOfParts(atlas, shown, parts)
  if (one) return spotOf(shown, { parts: one.parts.filter(known), uses: one.links ?? [] })
  // A step of a flow has its own line on the map, so the roads stay as they are.
  const steps = step ? [step] : (flow?.steps ?? [])
  if (steps.length) return spotOf(shown, { parts: steps.flatMap(({ from, to, systems = [] }) => [from, to, ...systems]).map((path) => (path ? atlas.at(path) : null)).filter(known) })
  return null
}

// spotOfFelt lights how far a change is felt (map/felt.js): all it comes to, and the links it goes over.
export function spotOfFelt(atlas, shown, { far, links }) {
  const spot = spotOf(shown, { uses: [...new Set([...links].flatMap((pair) => wayOver(atlas, ...pair.split('\n'))))] })
  for (const id of far.keys()) if (atlas.get(id)) for (const one of shown.standing(id)) for (const over of shown.chain(one)) spot.parts.add(over)
  return Object.assign(spot, { tone: 'felt' })
}

// wayOver are the links from a file to one whose function it calls: the link between the two, or those over the files that
// only pass it on ('index.ts'), or over what both of them use, as an interface is by the one that asks and by the one
// that answers.
const PASSES = 3
function wayOver(atlas, from, to) {
  const straight = atlas.between(from, to)
  if (straight.length) return straight
  const came = new Map([[from, null]])
  let line = [from]
  for (let far = 0; far < PASSES && !came.has(to); far++) {
    const ahead = []
    for (const link of line.flatMap((id) => atlas.linksOf(id, 'from'))) {
      if (came.has(link.to)) continue
      came.set(link.to, link)
      ahead.push(link.to)
    }
    line = ahead
  }
  const way = []
  for (let link = came.get(to); link; link = came.get(link.from)) way.push(link)
  if (way.length) return way
  const shared = new Map(atlas.linksOf(to, 'from').map((link) => [link.to, link]))
  return atlas.linksOf(from, 'from').flatMap((link) => (shared.has(link.to) ? [link, shared.get(link.to)] : []))
}

// ---- what is found, on the parts and roads

const LEVEL = { low: 1, mid: 2, high: 3 }

// faultOf is a set of links as the painter asks for it: every road and street that one of them goes on is marked.
const faultOf = (links) => ({ links: new Set(links), kept: new Map() })

// marksOf says on which parts something is found, and how grave: on the part itself, and what is grave also on all
// that hold it; and which links are at fault.
export function marksOf(shown, findings) {
  const marks = new Map()
  const bad = []
  const put = (id, level) => LEVEL[level] > (LEVEL[marks.get(id)] ?? 0) && marks.set(id, level)
  for (const one of findings) {
    for (const id of one.parts.flatMap((part) => shown.standing(part))) {
      put(id, one.level)
      if (one.level === 'high') for (const over of shown.chain(id).slice(1)) put(over, one.level)
    }
    bad.push(...(one.cut ?? []).flatMap((road) => road.links), ...(one.kind === 'rule' ? one.links : []))
  }
  return { marks, bad: faultOf(bad) }
}
// againstOf are the links that lead from a layer up to one over it.
export const againstOf = (atlas) => faultOf(brokenRules(atlas).filter((one) => one.layers).flatMap((one) => one.links.map(({ link }) => link)))

// wrongOf are the links a comparison finds fault with: those that close a circle, or go against a rule or the layers.
export const wrongOf = (changes) => faultOf(changes.filter((one) => one.tone === 'bad').flatMap((one) => one.links))

// ---- lenses: what a part's colour says

export const LENSES = [
  { value: '', title: 'No colours' },
  { value: 'language', title: 'By language' },
  { value: 'busy', title: 'By how often it changes' },
  { value: 'tests', title: 'By what tests reach' },
  { value: 'coverage', title: 'By what the tests ran' },
  { value: 'layer', title: 'By layer' },
]

// lensOf answers {tint(id) -> [colour, share] or null, legend: [{colour, title}]}, or null for none.
export function lensOf(atlas, lens, { colours, history, covered }) {
  const charts = [colours.chart1, colours.chart2, colours.chart3, colours.chart4, colours.chart5, colours.chart6]
  if (lens === 'language') {
    const all = Object.entries(atlas.root.languages).sort((a, b) => b[1] - a[1]).map(([id]) => id)
    const colour = new Map(all.slice(0, 5).map((id, i) => [id, charts[i]]))
    const most = (part) => Object.entries(part.languages).sort((a, b) => b[1] - a[1])[0]?.[0]
    return {
      tint: (id) => {
        const own = most(atlas.get(id))
        return own ? [colour.get(own) ?? charts[5], 0.24] : null
      },
      legend: [...all.slice(0, 5).map((id, i) => ({ colour: charts[i], language: id })), ...(all.length > 5 ? [{ colour: charts[5], title: 'Others' }] : [])],
    }
  }
  if (lens === 'busy') {
    if (!history) return { tint: () => null, legend: [{ title: 'Reading the history' }] }
    const most = Math.max(1, turnsOf(atlas, history, ''))
    return {
      tint: (id) => {
        const share = Math.log1p(turnsOf(atlas, history, id)) / Math.log1p(most)
        return share > 0.02 ? [colours.amber, 0.04 + share ** 2 * 0.22] : null
      },
      legend: [{ colour: colours.amber, share: 0.08, title: 'seldom' }, { colour: colours.amber, share: 0.26, title: `up to ${most} of the last ${history.commits} commits` }],
    }
  }
  if (lens === 'tests') {
    const reached = atlas.once('reached', () => reach(atlas.after))
    const part = (id) => atlas.once(`reached ${id}`, () => {
      const one = atlas.get(id)
      if (one.kind === 'file') return reached.has(id) ? one.lines : 0
      return one.parts.reduce((sum, child) => sum + part(child), 0)
    })
    return {
      tint: (id) => {
        // A test reaches a file, not one function of it.
        const at = fileOf(id)
        const one = atlas.get(at)
        if (!one.lines || one.outside) return null
        const share = part(at) / one.lines
        return share < 0.02 ? [colours.red, 0.14] : [colours.green, 0.06 + share * 0.3]
      },
      legend: [{ colour: colours.green, share: 0.4, title: 'a test imports it, or what it is used by' }, { colour: colours.red, share: 0.25, title: 'no test does' }],
    }
  }
  if (lens === 'coverage') {
    if (!covered) return { tint: () => null, legend: [{ title: covered === undefined ? 'Looking for coverage reports' : 'No coverage report here: run the tests with coverage' }] }
    const all = shareOf(atlas, covered, '')
    return {
      tint: (id) => {
        const own = shareOf(atlas, covered, id)
        if (!own?.total) return null
        const share = own.covered / own.total
        // From red over amber to green: half of it is not half as good.
        return share >= 0.8 ? [colours.green, 0.12 + (share - 0.8) * 1.4] : share >= 0.5 ? [colours.amber, 0.1 + (0.8 - share) * 0.5] : [colours.red, 0.14 + (0.5 - share) * 0.4]
      },
      legend: [{ colour: colours.green, share: 0.4, title: 'at least 80% of its lines ran' }, { colour: colours.amber, share: 0.25, title: 'at least half' }, { colour: colours.red, share: 0.34, title: 'less than half' }, { title: `${percent(all)}% in all${all.stale ? `; ${all.stale} changed since` : ''}` }],
    }
  }
  if (lens === 'layer') {
    const layers = atlas.book?.layers ?? []
    if (!layers.length) return { tint: () => null, legend: [{ title: 'This project has no layers yet' }] }
    return {
      tint: (id) => {
        const layer = layerOf(atlas, id)
        return layer ? [charts[layer.place % 6], 0.26] : null
      },
      legend: layers.map((layer, i) => ({ colour: charts[i % 6], title: layer.title })),
    }
  }
  return null
}

// lensOfFelt tints by how near a part is to a change: what changed itself the most, then what calls it, and so on.
const NEAR = [0.36, 0.24, 0.16, 0.1, 0.06]
export const lensOfFelt = ({ of, far }, { colours }) => ({
  tint: (id) => (far.has(id) ? [colours.amber, NEAR[Math.min(far.get(id), NEAR.length - 1)]] : null),
  glows: (id) => far.get(id) === 0,
  legend: [{ colour: colours.amber, ramp: NEAR.slice(0, 4).map((share) => share + 0.06), title: of ? 'this one, then its callers' : 'changed, then its callers' }],
})

// reach is every file a test comes to by the links, from the tests down.
function reach({ links, files }) {
  const next = new Map()
  for (const { from, to } of links) next.get(from)?.push(to) ?? next.set(from, [to])
  const line = [...files.values()].filter((file) => file.test).map((file) => file.path)
  const out = new Set()
  for (let i = 0; i < line.length; i++) {
    for (const to of next.get(line[i]) ?? []) {
      if (out.has(to) || files.get(to)?.test) continue
      out.add(to)
      line.push(to)
    }
  }
  return out
}
