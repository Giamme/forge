// spot.js: what the map lights: a part with all it uses and all that use it, a road, a change or a finding with its
// links; and what the rest is tinted by. It says which, the painter how.
import { layerOf } from '../map/rules.js'

// spotOf gathers what stays bright: the links, the parts they join, and all that hold those, in the atlas the scene
// shows, which may be another than the one the links were asked of (map/layered.js).
//   {uses, used: Set of links, parts: Set of ids, whole: Set of ids whose inside is bright too, dims, kept}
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
  return { parts: bright, whole: new Set(parts.flatMap((id) => shown.standing(id))), uses: new Set(uses), used: new Set(used), dims, kept: new Map() }
}

export function spotOfParts(atlas, shown, ids, { dims = true } = {}) {
  if (ids.length === 1) return spotOf(shown, { parts: ids, uses: atlas.linksOf(ids[0], 'from'), used: atlas.linksOf(ids[0], 'to'), dims })
  // Of several, what joins them.
  const between = ids.flatMap((one) => ids.filter((other) => other !== one && !atlas.holds(one, other) && !atlas.holds(other, one)).flatMap((other) => atlas.between(one, other)))
  return spotOf(shown, { parts: ids, uses: between, dims })
}

// ---- lenses: what a part's colour says

export const LENSES = [
  { value: '', title: 'No colours' },
  { value: 'language', title: 'By language' },
  { value: 'busy', title: 'By how often it changes' },
  { value: 'tests', title: 'By what tests reach' },
  { value: 'layer', title: 'By layer' },
]

// lensOf answers {tint(id) -> [colour, share] or null, legend: [{colour, title}]}, or null for none.
export function lensOf(atlas, lens, { colours, history }) {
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
    const turns = (id) => atlas.once(`turns ${id}`, () => (atlas.get(id).kind === 'file' ? (history.turns.get(id) ?? 0) : Math.max(0, ...atlas.get(id).parts.map(turns))))
    const most = Math.max(1, turns(''))
    return {
      tint: (id) => {
        const share = Math.log1p(turns(id)) / Math.log1p(most)
        return share > 0.02 ? [colours.amber, 0.05 + share ** 2 * 0.5] : null
      },
      legend: [{ colour: colours.amber, share: 0.1, title: 'seldom' }, { colour: colours.amber, share: 0.6, title: `up to ${most} of the last ${history.commits} commits` }],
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
        const one = atlas.get(id)
        if (!one.lines || one.outside) return null
        const share = part(id) / one.lines
        return share < 0.02 ? [colours.red, 0.14] : [colours.green, 0.06 + share * 0.3]
      },
      legend: [{ colour: colours.green, share: 0.4, title: 'a test imports it, or what it is used by' }, { colour: colours.red, share: 0.25, title: 'no test does' }],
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
