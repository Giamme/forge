// trunks.js: where nearly all parts of a folder use each other, so many roads run between them that none can be followed.
// There the map draws the main ones, and the others when one looks at a part. A road is a main one when it is much of
// what one of its two ends uses, or of what uses it: more than there would be if all of its roads were alike.
const MANY = 24 // roads one can tell apart, however few parts they join
const EACH = 1.6 // and so many for each part
const ALIKE = 0.24 // the chance that one of several roads is as strong as this one where they share by lot
const SOFT = 0.2 // what a road counts that no import makes

// loadOf is how much a road says of who stands over whom: types, addresses and what people wrote down only help.
export const loadOf = ({ weight, soft, kind }) => weight * (soft || kind === 'call' || kind === 'sent' || kind === 'said' ? SOFT : 1)

// trunksOf are the ids of a folder's main roads, or null where all of them can be drawn. The same roads always give the
// same main ones.
export function trunksOf(atlas, id) {
  return atlas.once(`trunks ${id}`, () => {
    const { roads } = atlas.inside(id)
    if (roads.length <= Math.max(MANY, atlas.get(id).parts.length * EACH)) return null
    const out = new Set()
    // What is used all over says so by its name.
    const some = roads.filter(({ from, to }) => atlas.get(to).title !== 'all' && atlas.get(from).title !== 'all')
    for (const end of ['from', 'to']) {
      for (const own of Map.groupBy(some, (road) => road[end]).values()) {
        const all = own.reduce((sum, road) => sum + loadOf(road), 0)
        const line = [...own].sort((a, b) => loadOf(b) - loadOf(a) || (a.id < b.id ? -1 : 1))
        line.forEach((road, i) => {
          if (!i || (1 - loadOf(road) / all) ** (own.length - 1) < ALIKE) out.add(road.id)
        })
      }
    }
    return out.size < roads.length ? out : null
  })
}
