// anew.js: what the light version of something made of parts begins with: the same parts, built from the same fields with few faces, instead
// of the finished ones with most of theirs taken away. An edge stays straight, a bolt keeps its six sides, and no corner is crumpled.
import { CHANGES } from './change.js'
import { SHAPES } from './shapes.js'
import { boxSize, clamp } from './vec.js'
import { countsIn, kindOf } from '../doc/scene.js'

// LEVELS are how few faces there may be, the finest first: least is the width, as a part of how long all of it is, from which on a rounded
// edge is form and not only a bump, steps in how many it goes round, and detail how finely what is round is drawn.
export const LEVELS = [
  { least: 1 / 1200, steps: 4, detail: 1 },
  { least: 1 / 800, steps: 3, detail: 0.86 },
  { least: 1 / 600, steps: 2, detail: 0.74 },
  { least: 1 / 600, steps: 1, detail: 0.68 },
  { least: 1 / 320, steps: 1, detail: 0.6 },
  { least: 1 / 160, steps: 1, detail: 0.46 },
  { least: 1 / 70, steps: 1, detail: 0.34 },
]
export const TOO_MANY = 4 // times the triangles that a light version may have: what is finer than that is not built
const PLAIN = new Set(['bend', 'twist', 'taper', 'stretch', 'shear', 'lattice', 'follow', 'wrap', 'cast']) // changes of a whole body that leave its faces as they are
const DENSE = new Set(['divide', 'quads', 'drape', 'dress', 'lay', 'flow']) // and of faces, which make many or are drawn by hand
const MANY = 400 // faces of a mesh that were hardly set one by one
const STRAIGHT = new Set(['box', 'plane', 'mesh'])
const SEP = '\n' // between the name of an object and the level: no name has one

// isPlain says whether an object can be built anew: its form comes of its fields, and not of a hand or of a pattern that is pressed in, and
// no change of it goes by the numbers of faces, which are others once it has fewer.
const isPlain = (object) => {
  const { modifiers = [] } = object
  if ((object.shape === 'mesh' && (object.faces?.length ?? 0) > MANY) || object.forms || object.skin) return false
  return modifiers.every((change) => (PLAIN.has(change.kind) || (CHANGES[change.kind]?.group === 'mesh' && !DENSE.has(change.kind))) && !/"(faces|edges|points)":\[+-?\d/.test(JSON.stringify(change)))
}

// isLaid says whether all that was done to an object by hand can be taken over by its places on a picture, as those are the same with any detail:
// it was pushed and painted. What was cut, filled or added has faces that the plain one has not.
const PUSHED = new Set(['sculpt', 'move', 'slide', 'level', 'relax', 'smooth', 'displace', 'noise', 'drape', 'follow', 'circle', 'shade', 'bend', 'twist', 'taper', 'lattice', 'cast', 'stretch', 'shear', 'wrap', 'subdivide', 'finer', 'fewer', 'quads', 'tag', 'mark', 'dress', 'like'])
const isLaid = ({ shape, modifiers = [] }) => Boolean(SHAPES[shape]?.lies) && modifiers.every(({ kind }) => PUSHED.has(kind))

// anewOf is an object as it is built anew on a level: the object, with what counts for its form (countsIn), each part by a name of its own
// that says in `anew` whose it is, and in `lies` that its points belong on the finished one. sizeOf gives how long the finished body of an object is, and long is that of all of it. What cannot be
// built anew is in it as it is, and so are those whose names are in asIs.
export function anewOf(object, { level, sizeOf, long, asIs = new Set() }) {
  const { least, steps, detail } = LEVELS[level]
  const counts = countsIn(object)
  const edge = (width) => (width < long * least ? 0 : width)
  const named = (one) => ({ ...one, name: `${one.name}${SEP}${level}`, anew: one.name })
  const shaped = (one) => {
    const out = named(one)
    const { fields } = SHAPES[one.shape]
    if (one.bevel) out.bevel = edge(one.bevel)
    if (fields.bevelSteps && out.bevel) out.bevelSteps = Math.min(steps, one.bevelSteps ?? steps)
    if (fields.detail?.kind === 'count') out.detail = Math.min(one.detail ?? fields.detail.of, Math.max(0, 2 - level)) // each step has four times as many faces, in rows that go round eyes and mouth
    else if (!STRAIGHT.has(one.shape) && fields.detail) {
      // What is large and round needs more sides than what is small, for its outline to look as round.
      const much = one.shape === 'part' ? detail : detail * clamp(Math.sqrt((5 * sizeOf(one)) / long), 0.4, 1.4)
      const own = typeof one.detail === 'number' ? one.detail : { low: 0.5, high: 2 }[one.detail] ?? 1
      out.detail = Math.min(own, much)
    }
    // So few sides as somebody gives on purpose stay as they are.
    if (one.sides > 12) out.sides = Math.max(8, Math.min(one.sides, Math.round(48 * detail * clamp(Math.sqrt((5 * sizeOf(one)) / long), 0.4, 1.4))))
    return out
  }
  const go = (one, top) => {
    if (!top && !counts(one)) return null
    const kind = kindOf(one)
    if (kind === 'light' || kind === 'camera' || kind === 'bone') return null
    if (kind === 'group') return { ...named(one), children: one.children.map((child) => go(child)).filter(Boolean) }
    if (asIs.has(one.name)) return one
    if (isLaid(one)) {
      const { modifiers: _, forms: __, skin: ___, ...rest } = shaped(one)
      return { ...rest, lies: true }
    }
    if (!isPlain(one)) return one
    let out
    if (kind === 'shape') out = shaped(one)
    else if (kind === 'join' && !one.blend) {
      // A part of a join that cannot be built anew is in it as it is.
      const parts = one.children.map((child) => (child.hidden ? child : go(child, true))).filter(Boolean)
      out = { ...named(one), children: parts }
    } else return one
    // On edges that are rounded already a bevel goes no further than that roundness does: where that is left out it would eat into the form.
    const first = one.bevel && !out.bevel ? one.modifiers?.findIndex(({ kind }) => kind === 'bevel') : -1
    if (first > 0) Object.assign(out, { bevel: one.bevel, bevelSteps: 1 })
    if (one.modifiers) out.modifiers = one.modifiers.filter(({ kind, width }, i) => kind !== 'bevel' || (width >= long * least && (i || first))).map((change) => (change.kind === 'bevel' ? { ...change, steps: Math.min(steps, change.steps ?? steps) } : change))
    return out
  }
  return go(object, true)
}

// sizeIn is how long what was made of an object is.
export const sizeIn = (made) => (made?.mesh.index.length ? Math.max(...boxSize(made.box)) : 0)
