// remesh.js: gives a body another mesh of the same form: even, finer, or of fewer faces.
import { cut } from '../body.js'
import { fewer } from '../fewer.js'
import { finer, quads } from '../finer.js'
import { LARGEST } from '../limits.js'
import { FINE, remeshed } from '../remesh.js'
import { facesOf } from '../select.js'

const LEAST = 5000 // faces of a remesh when nothing is said
const USUAL = 125_000 // and at the most, where nobody says how many: more than that is asked for

export const REMESH = {
  remesh: {
    label: 'Even mesh',
    about: 'gives it an even mesh, nearly all of faces with four corners, by what it fills: parts that overlap become one skin, holes are closed. What brushes work on best. Materials, tags, masks and colours stay where they were, a uv does not. The rims of thin plates come out ragged, unless its faces are far smaller than they are thick: finer keeps them',
    group: 'remesh',
    heavy: true,
    fields: {
      edge: { kind: 'length', of: null, some: true, about: 'how long its edges are, in metres: a quarter of the narrowest brush, and less than half of its thinnest part' },
      faces: { kind: 'count', of: null, min: 50, max: LARGEST, about: `or about how many faces it has; when neither is said as many as it had, but ${LEAST} at least and ${USUAL} at the most. Say it before you sculpt: with more than ${FINE} a body of few round faces comes out a little smaller` },
      sharp: { kind: 'flag', of: true, about: 'keeps its sharp edges; false rounds them off by the width of a face' },
      wall: { kind: 'length', of: 0, about: 'of a body that is not closed: makes a wall of this thickness of it. 0 closes its holes' },
    },
    make: (of, { edge, faces, sharp, wall }) => remeshed(of, { edge, faces: edge ? null : (faces ?? Math.max(LEAST, Math.min(USUAL, of.faces.length))), sharp, wall }),
  },
  fewer: {
    label: 'Fewer faces',
    about: 'takes faces away where that shows least, for a game or a web page. Open rims, sharp edges, borders of materials and tags and the seams of its uv stay',
    group: 'remesh',
    heavy: true,
    fields: {
      part: { kind: 'part', of: 0.5, min: 0.001, about: 'how many stay, as a part of its triangles' },
      to: { kind: 'count', of: null, min: 4, max: LARGEST, about: 'or how many triangles stay' },
    },
    make: (of, { part, to }) => fewer(of, to ?? Math.max(4, Math.round(of.faces.reduce((sum, face) => sum + face.length - 2, 0) * part))),
  },
  finer: {
    label: 'Finer',
    about: 'cuts faces in smaller ones, evenly, and leaves its form as it is: so that a part of it can bend, or be sculpted',
    group: 'remesh',
    heavy: true,
    fields: {
      edge: { kind: 'length', of: null, needed: true, some: true, about: 'how long an edge may be at most, in metres' },
      select: { kind: 'select', of: null, about: 'which faces; when left out all' },
    },
    make: (of, { edge, select }) => finer(of, edge, chosen(of, select), LARGEST),
  },
  quads: {
    label: 'Quads',
    about: 'puts pairs of triangles together to faces with four corners, which are cut in loops and smoothed better',
    group: 'remesh',
    heavy: true,
    fields: { angle: { kind: 'angle', of: 30, min: 0, max: 90, about: 'by how much two of them may turn at most' } },
    make: (of, { angle }) => quads(of.faces.some((face) => face.length > 4) ? cut(of) : of, angle),
  },
}

function chosen(of, select) {
  if (!select) return of.faces.map((_, f) => f)
  const out = facesOf(of, select)
  if (!out.length) throw new Error(`select finds none of its ${of.faces.length} faces`)
  return out
}
