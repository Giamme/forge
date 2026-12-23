// heights.js: what the height of a part says on the map that stands up: how large it is, how much leans on it, how
// often it changes, or in a comparison how much of it did. Of the parts of one folder the first has all the height
// there is, and the others stand beside it.

// In the units of the folder a part stands in, where a file's card is 48 high: the lowest and the highest block, the
// highest function, one that stands for something outside the project, the floor of an open folder, and how far one layer
// lies under the next.
export const HEIGHT = { least: 10, most: 74, thing: 12, system: 18, floor: 8, step: 70 }
// tall is the height of a block for a share of the most. Functions are flat: it is their code one looks at, and the name of
// their file stands behind them.
export const tall = ({ kind }, share) => (kind === 'thing' ? HEIGHT.thing * (0.4 + 0.6 * share) : HEIGHT.least + (HEIGHT.most - HEIGHT.least) * share)
// lowered is a height where one unit of it is so many dots on the screen: from near by a high block would hide what stands
// behind it, so past its full height it grows ever less, to twice of that.
export const lowered = (high, unit) => (high * unit <= HEIGHT.most ? high : (HEIGHT.most * (2 - HEIGHT.most / (high * unit))) / unit)
// How far the ground reaches past the parts, and how much room the names of the layers have on it.
export const GROUND = { edge: 44, names: 236 }

export const HEIGHTS = [
  { value: 'lines', title: 'By how large they are', legend: 'the higher, the more lines' },
  { value: 'used', title: 'By how much uses them', legend: 'the higher, the more files use it' },
  { value: 'busy', title: 'By how often they change', legend: 'the higher, the more often it changes' },
  { value: 'same', title: 'All alike', legend: '' },
]

// turnsOf is how often a part changed of late: of a folder, its busiest file.
export const turnsOf = (atlas, history, id) => atlas.once(`turns ${id}`, () => (atlas.get(id).kind === 'file' ? (history.turns.get(id) ?? 0) : Math.max(0, ...atlas.get(id).parts.map((one) => turnsOf(atlas, history, one)))))

const VALUES = {
  lines: (atlas, id) => atlas.get(id).lines,
  used: (atlas, id) => new Set(atlas.linksOf(id, 'to').map((link) => link.from)).size,
  busy: (atlas, id, history) => (history ? turnsOf(atlas, history, id) : 0),
  changes: (atlas, id) => {
    const { more, less, was, lines } = atlas.get(id)
    return more + less || (was === 'new' || was === 'gone' ? lines : was ? 1 : 0)
  },
}

// heightsOfFelt has the parts stand the higher the nearer they are to a change (map/felt.js).
const NEAR = [1, 0.72, 0.5, 0.34, 0.22]
export const heightsOfFelt = (felt) => ({ name: 'felt', of: (id) => (felt.far.has(id) ? NEAR[Math.min(felt.far.get(id), NEAR.length - 1)] : 0) })

// heightsOfPast has each part stand as high as it was large at a stop of its life, against the largest there ever was
// beside it. atlas holds all that was there at some time, and lines tells how large a part was at each stop.
export const heightsOfPast = (atlas, at, lines) => ({
  name: 'past',
  of(id) {
    const { over } = atlas.get(id)
    if (over === null) return 0
    const most = atlas.once(`most ever ${over}`, () => Math.max(0, ...atlas.get(over).parts.flatMap((one) => lines(one))))
    return most ? Math.sqrt((lines(id)[at] ?? 0) / most) : 0
  },
})

// heightsOf answers {name, of(id) -> 0 to 1}.
export function heightsOf(atlas, name, { history = null } = {}) {
  const value = VALUES[name]
  const [all, most] = [new Map(), new Map()]
  const valueOf = (id) => {
    if (!all.has(id)) all.set(id, value(atlas, id, history))
    return all.get(id)
  }
  return {
    name,
    of(id) {
      if (!value) return 0.12
      const { over } = atlas.get(id)
      if (over === null) return 0
      if (!most.has(over)) most.set(over, Math.max(0, ...atlas.get(over).parts.map(valueOf)))
      return most.get(over) ? Math.sqrt(valueOf(id) / most.get(over)) : 0
    },
  }
}
