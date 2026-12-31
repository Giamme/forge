// flow.js: a light mesh for a dense body, with an edge flow that somebody draws: a change that makes it of a body itself or of
// another object, which it lies over.
import { denseFrom, denseOf, flowed } from '../flow.js'
import { LARGEST } from '../limits.js'
import { determinant, moved } from '../vec.js'

const FEW = 3000 // faces of a light mesh when nothing is said

const LINE = {
  path: { kind: 'points', of: null, about: 'places on the surface that the line goes through, in a smooth curve' },
  closed: { kind: 'flag', of: false, about: 'with path: it goes on from its last place to its first, as round a mouth' },
  ring: { kind: 'point', place: true, of: null, about: 'or a place: the line goes from there all the way round, as round a neck, a wrist or an elbow' },
  way: { kind: 'way', of: null, about: 'with ring: which way that looks, as up for a level one; when left out the way in which it is shortest' },
  round: { kind: 'point', place: true, of: null, about: 'or a place that rings lie about, as an eye' },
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
  label: 'Light mesh',
  about: 'gives it a light mesh, or makes one over a dense object, all of faces with four corners, whose edges run along lines that you draw and along the form elsewhere: long loops, few points without four edges, faces that are smaller where the form is. What a sculpt becomes for a game, for bones and for a uv. A closed body stays closed, and one with walls keeps both their sides. Sharp edges that are there stay',
  group: 'remesh',
  heavy: true,
  fields: {
    over: { kind: 'object', of: null, about: 'takes its form of this object, or of a group of them, instead of itself: so the sculpt stays, and the light body is an object of its own with { "shape": "mesh" }' },
    faces: { kind: 'count', of: null, min: 8, max: LARGEST / 4, about: `about how many faces it has, each of them two triangles; ${FEW} when neither this nor edge is said` },
    edge: { kind: 'length', of: null, some: true, about: 'or how long its edges are where the form is plain' },
    mirror: { kind: 'names', from: ['x', 'y', 'z'], of: null, about: 'makes the side where x (or y, z) is above 0, and has the other be that one in a mirror, to the last bit; there is a line in the middle then. Lines need to be said on one side only' },
    dense: {
      kind: 'list', of: null, most: 100, about: 'where the faces are smaller than elsewhere, as at a face or a hand',
      item: { at: { kind: 'point', place: true, of: null, needed: true, about: 'the middle of the place' }, radius: { kind: 'length', of: null, needed: true, some: true, about: 'how far it goes' }, times: { kind: 'factor', of: 2, min: 1, max: 6, about: 'how many times as short their edges are' } },
    },
    lines: { kind: 'list', of: null, most: 200, about: 'lines on its surface that its edges run along, each one of path, ring, round, sharp', item: LINE, check: checked },
  },
  make: (of, { over, faces, edge, mirror, dense, lines }, { others = {} } = {}) => {
    const from = over ? denseIn(others[over], over) : denseOf(of)
    return flowed(from, { faces: faces ?? (edge ? null : FEW), edge, mirror: mirror ?? [], dense: dense ?? [], lines: lines ?? [] })
  },
} // prettier-ignore

// denseIn puts the bodies of an object together, in the place of the one that is made of them.
function denseIn(parts, name) {
  if (!parts?.some(({ mesh }) => mesh.index.length)) throw new Error(`over: ${name} has no body`)
  const known = new Map()
  const points = []
  const index = []
  const looks = []
  const colours = parts.some(({ mesh }) => mesh.colours) ? [] : null
  let far = 0
  for (const { mesh } of parts) for (const n of mesh.positions) far = Math.max(far, Math.abs(n))
  const step = Math.max(far, 1e-6) * 2e-7
  parts.forEach(({ mesh, matrix }, part) => {
    // Its corners are one point again where they lie in one place.
    const { positions: p } = mesh
    const to = new Uint32Array(p.length / 3)
    for (let i = 0; i < to.length; i++) {
      const key = `${part} ${Math.round(p[i * 3] / step)} ${Math.round(p[i * 3 + 1] / step)} ${Math.round(p[i * 3 + 2] / step)}`
      let at = known.get(key)
      if (at === undefined) {
        known.set(key, (at = points.length / 3))
        points.push(...moved(matrix, [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]))
        colours?.push(...(mesh.colours ? mesh.colours.subarray(i * 3, i * 3 + 3) : [1, 1, 1]))
      }
      to[i] = at
    }
    // One in a mirror has its faces the other way round.
    const flip = determinant(matrix) < 0
    for (const run of mesh.runs?.length ? mesh.runs : [{ start: 0, count: mesh.index.length, material: null }]) {
      for (let i = run.start; i < run.start + run.count; i += 3) {
        const [a, b, c] = [to[mesh.index[i]], to[mesh.index[i + (flip ? 2 : 1)]], to[mesh.index[i + (flip ? 1 : 2)]]]
        if (a === b || b === c || a === c) continue
        index.push(a, b, c)
        looks.push(run.material ?? null)
      }
    }
  })
  return denseFrom({ points: Float64Array.from(points), index: Uint32Array.from(index), of: { crease: parts[0].mesh.crease, ...(looks.some((one) => one) ? { looks } : {}), ...(colours ? { colours } : {}) } })
}

export const FLOW = { flow }
