// marks.js: names for parts of a body, so that what comes after finds them again: a tag on faces, a mark on points, and
// a material of their own.
import { fail, someFaces, somePoints } from '../draft.js'
import { AROUND, NEW } from '../select.js'

const what = { kind: 'select', of: null, needed: true, about: 'which faces' }

export const MARKS = {
  tag: {
    label: 'Name faces',
    about: 'gives faces a name, which a choice of what comes after finds them by, also when they were cut since',
    group: 'mesh',
    fields: { select: what, name: { kind: 'text', of: 'part', most: 60, about: 'the name' } },
    make: (of, { select, name }) => {
      if (name === NEW || name === AROUND) fail(`${NEW} and ${AROUND} are names that the changes themselves give, and take away again: say another`)
      const tags = of.tags?.slice() ?? of.faces.map(() => null)
      for (const f of someFaces(of, select)) if (!tags[f]?.includes(name)) tags[f] = [...(tags[f] ?? []), name]
      return { ...of, tags }
    },
  },
  mark: {
    label: 'Mask',
    about: 'marks points from 0 to 1 under a name: a mask for brushes and for what moves points',
    group: 'mesh',
    fields: {
      select: { ...what, about: 'which points; soft lets it fade out' },
      name: { kind: 'text', of: 'mask', most: 60, about: 'the name' },
      value: { kind: 'part', of: 1, about: 'how strongly' },
      how: { kind: 'choice', of: 'add', from: ['add', 'less', 'only'], about: 'add takes the stronger of what was there and this, less takes this away from it, only forgets what was there' },
    },
    make: (of, { select, name, value, how }) => {
      const was = of.marks?.[name]
      const now = Array.from(somePoints(of, select), (n, i) => ({ add: Math.max(was?.[i] ?? 0, n * value), less: Math.max(0, (was?.[i] ?? 0) - n * value), only: n * value })[how])
      return { ...of, marks: { ...of.marks, [name]: now } }
    },
  },
  dress: {
    label: 'Material on faces',
    about: 'gives some of its faces a material of their own',
    group: 'mesh',
    fields: { select: what, material: { kind: 'text', refers: 'material', of: null, most: 60, about: 'the name of a material of the scene, or nothing for that of the object' } },
    make: (of, { select, material }) => {
      const looks = of.looks?.slice() ?? of.faces.map(() => null)
      for (const f of someFaces(of, select)) looks[f] = material
      return { ...of, looks }
    },
  },
}
