// flow.js: a light mesh for a dense body, with an edge flow that somebody draws: a change that makes it of a body itself or of
// another object, which it lies over.
import { denseOf, flowed } from '../flow.js'
import { denseIn } from '../lay.js'
import { LARGEST } from '../limits.js'

const FEW = 3000 // faces of a light mesh when nothing is said
const TWICE = 2 // times as short as elsewhere that edges are in a place with smaller faces, when nothing is said

const LINE = {
  path: { kind: 'points', of: null, about: 'places on the surface that the line goes through, in a smooth curve' },
  closed: { kind: 'flag', of: false, about: 'with path: it goes on from its last place to its first, as round a mouth' },
  ring: { kind: 'point', place: true, of: null, about: 'or a place: the line goes from there all the way round, as round a neck, a wrist or an elbow' },
  way: { kind: 'way', of: null, about: 'with ring: which way that looks, as up for a level one; when left out the way in which it is shortest' },
  round: { kind: 'point', place: true, of: null, about: 'or a place that rings lie about, as an eye, or the middle of a hole that they go round' },
  radius: { kind: 'length', of: null, some: true, about: 'with round: how far from the place the outermost lies' },
  rings: { kind: 'count', of: 2, min: 1, max: 12, about: 'with round: how many, evenly from the place out to there' },
  sharp: { kind: 'angle', of: null, min: 5, max: 170, about: 'or its sharp edges: all that turn by more than this' },
}
const KINDS = ['path', 'ring', 'round', 'sharp']

// checked says what of a line does not go together.
function checked(lines) {
  lines.forEach((line, n) => {
    const own = KINDS.filter((key) => line[key] !== undefined && line[key] !== null)
    if (own.length !== 1) throw new Error(`line ${n + 1} says ${own.length ? own.join(' and ') : 'none'} of ${KINDS.join(', ')}, and it is one of them`)
    if (line.round && !line.radius) throw new Error(`line ${n + 1} says round, and no radius: how far from that place its outermost ring lies`)
  })
}

export const flow = {
  label: 'Light mesh along lines',
  about: 'gives it a light mesh, or makes one over a dense object, all of faces with four corners, whose edges run along lines that you draw and along the form elsewhere: long loops, few points without four edges, faces that are smaller where the form is. What a sculpt becomes for a game, for bones and for a uv. A closed body stays closed, and one with walls keeps both their sides. Sharp edges that are there stay',
  group: 'remesh',
  heavy: true,
  fields: {
    over: { kind: 'object', of: null, own: true, about: 'takes its form of this object, or of a group of them, instead of itself, as that is by itself, wherever the two stand: so the sculpt stays, and the light body is an object of its own with { "shape": "mesh" }, best with the position, rotation and scale of the sculpt' },
    faces: { kind: 'count', of: null, min: 8, max: LARGEST / 4, about: `about how many faces it has, each of them two triangles; ${FEW} when neither this nor edge is said` },
    edge: { kind: 'length', of: null, some: true, about: 'or how long its edges are where the form is plain' },
    mirror: { kind: 'names', from: ['x', 'y', 'z'], of: null, about: 'makes the side where x (or y, z) is above 0, and has the other be that one in a mirror, to the last bit; there is a line in the middle then. Lines need to be said on one side only' },
    dense: {
      kind: 'list', of: null, most: 100, about: 'where the faces are smaller than elsewhere, as at a face or a hand',
      item: { at: { kind: 'point', place: true, of: null, needed: true, about: 'the middle of the place' }, radius: { kind: 'length', of: null, needed: true, some: true, about: 'how far it goes' }, times: { kind: 'factor', of: TWICE, min: 1, max: 6, about: 'how many times as short their edges are' } },
    },
    lines: { kind: 'list', of: null, most: 200, about: 'lines on its surface that its edges run along, each one of path, ring, round, sharp', item: LINE, check: checked },
  },
  make: (of, { over, faces, edge, mirror, dense, lines }, { others = {} } = {}) => {
    const from = over ? denseIn(others[`${over} by itself`], over) : denseOf(of)
    return flowed(from, { faces: faces ?? (edge ? null : FEW), edge, mirror: mirror ?? [], dense: (dense ?? []).map((one) => ({ ...one, times: one.times ?? TWICE })), lines: lines ?? [] })
  },
} // prettier-ignore

export const FLOW = { flow }
