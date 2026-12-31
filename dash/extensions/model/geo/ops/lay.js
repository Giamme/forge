// lay.js: lays faces on the surface of another body by hand: a light mesh over a sculpt, piece by piece (lay.js one folder up).
import { MIRROR } from '../across.js'
import { areaVector, body } from '../body.js'
import { Draft, NEW, fail, square } from '../draft.js'
import { denseIn, groundOf, joinedTo, pieceOn, placeSay, weldOf } from '../lay.js'
import { say } from '../told.js'
import { distance, dot, sub, unit } from '../vec.js'

const KINDS = ['quad', 'strip', 'ring', 'patch']
const SMOOTH = 80 // degrees: what turns by less is smooth on a light body of a sculpt
const OVER = 0.3 // of the edge of a face: two whose middles are nearer than that lie on one another

const PIECE = {
  quad: { kind: 'points', least: 4, of: null, about: 'four places: one face with its corners there' },
  strip: { kind: 'points', of: null, about: 'or places that a row of faces goes along, in a smooth curve' },
  closed: { kind: 'flag', of: false, about: 'with strip: it goes on from its last place to its first' },
  ring: { kind: 'point', place: true, of: null, about: 'or a place: with radius a band of faces round it, as about an eye; without one a band from there all the way round what it is on, as round an arm' },
  radius: { kind: 'length', of: null, some: true, about: 'with ring: how far the middle of the band is from the place' },
  way: { kind: 'way', of: null, about: 'with ring and no radius: which way the ring looks; when left out the way in which it is shortest' },
  width: { kind: 'length', of: null, some: true, about: 'with strip and ring, needed there: how wide it is' },
  count: { kind: 'count', of: null, min: 1, max: 2000, about: 'with strip and ring: how many faces it has along it; when left out as many as make them square' },
  patch: { kind: 'paths', many: 4, of: null, about: 'or four paths, the sides of a field of faces, one after the other round it. A side along points that are there already goes from one of them to the next' },
  along: { kind: 'count', of: null, min: 1, max: 500, about: 'with patch: how many faces lie along its first side and its third' },
  across: { kind: 'count', of: null, min: 1, max: 500, about: 'with patch: how many lie along its second side and its fourth' },
  mirror: { ...MIRROR, about: 'lays the same on the other side of the middle, where x (or y, z) is 0, to the last bit. What goes over the middle is said on one side only, and what ends there meets its mirror' },
}

function checked(faces) {
  faces.forEach((piece, n) => {
    const own = KINDS.filter((key) => piece[key])
    if (own.length !== 1) throw new Error(`piece ${n + 1} says ${own.length ? own.join(' and ') : 'none'} of ${KINDS.join(', ')}, and it is one of them`)
    if (piece.quad && piece.quad.length !== 4) throw new Error(`piece ${n + 1} is a quad with ${piece.quad.length} places, and a quad has four`)
    if ((piece.strip || piece.ring) && !piece.width) throw new Error(`piece ${n + 1} says ${own[0]}, and no width: how wide it is`)
  })
}

export const lay = {
  label: 'Lay faces',
  about: 'lays faces with four corners on the surface of another object, by hand: a quad, a strip along a line, a band round a limb or an eye, a patch between four lines. Their corners lie on that surface, or become points of this mesh that are near. For a light mesh over a sculpt where flow is not to decide, and for what is missing in one. What it lays is "new"',
  group: 'mesh',
  heavy: true,
  fields: {
    over: { kind: 'object', of: null, needed: true, own: true, about: 'the object that they lie on, as the sculpt, or a group: as it is by itself, wherever the two stand' },
    faces: { kind: 'list', of: null, needed: true, most: 2000, about: 'the pieces, each one of quad, strip, ring, patch; a later one joins those before it', item: PIECE, check: checked },
    weld: { kind: 'length', of: null, about: 'how near a corner has to be to a point that is there to become that one; when left out 0.4 of how long the edges of the piece are' },
    alone: { kind: 'flag', of: false, about: 'has only these faces be there, whatever the body was before: how a light mesh by hand begins, { "shape": "mesh", "modifiers": [{ "kind": "lay", "over": "Head high", "alone": true, "faces": […] }] }; those of later changes come to them' },
  },
  make: (was, { over, faces, weld, alone }, { others = {} } = {}) => {
    const of = alone ? body([], [], null, SMOOTH) : was
    const ground = groundOf(denseIn(others[`${over} by itself`], over))
    const draft = new Draft(of)
    of.faces.forEach((_, f) => draft.keep(f))
    const edges = new Edges(draft)
    const before = draft.faces.length
    const ofPiece = [] // of each face that is laid, which piece it is of
    let welded = 0
    faces.forEach((piece, n) => {
      try {
        welded += put(draft, edges, ground, piece, weld)
        while (ofPiece.length < draft.faces.length - before) ofPiece.push(n)
      } catch (error) {
        throw new Error(faces.length > 1 ? `piece ${n + 1}, ${KINDS.find((key) => piece[key])}: ${error.message}` : error.message, { cause: error })
      }
    })
    apart(draft, before, ofPiece, faces)
    say({ laid: draft.faces.length - before, welded })
    return draft.done()
  },
} // prettier-ignore

// Edges are those of a draft while faces come to it: which face goes along one from a to b.
class Edges {
  constructor(draft) {
    this.draft = draft
    this.faces = new Map()
    this.open = new Map() // a point -> how many of its edges have a face on one side only
    this.done = 0
    this.follow()
  }

  follow() {
    const { faces } = this.draft
    for (; this.done < faces.length; this.done++) {
      const face = faces[this.done]
      face.forEach((a, i) => {
        const b = face[(i + 1) % face.length]
        this.faces.set(`${a} ${b}`, this.done)
        const by = this.faces.has(`${b} ${a}`) ? -1 : 1
        for (const p of [a, b]) this.open.set(p, (this.open.get(p) ?? 0) + by)
      })
    }
  }

  at = (a, b) => this.faces.get(`${a} ${b}`)
}

// put lays one piece, and says how many of its corners became points that were there.
function put(draft, edges, ground, piece, weld) {
  const near = weld ?? null
  const ids = [...edges.open.keys()]
  const at = (i) => draft.at(i)
  const made = pieceOn(ground, piece, { there: piece.patch ? ids.map(at) : [], near })
  const reach = weld ?? weldOf(made)
  const to = joinedTo(made, ids, at, reach)
  const joined = to.filter((i) => i >= 0)
  const inside = joined.find((i) => !edges.open.get(i))
  if (inside !== undefined) fail(`there are faces all round the point at ${placeSay(at(inside))} already, so nothing can join there: say other places, or a smaller weld`)
  const numbers = to.map((i, n) => (i >= 0 ? i : draft.point(made.points[n], [])))
  for (const own of made.faces) {
    const face = own.map((n) => numbers[n])
    face.forEach((a, i) => {
      const b = face[(i + 1) % 4]
      if (edges.at(a, b) === undefined) return
      const where = placeSay(at(a).map((n, k) => (n + at(b)[k]) / 2))
      fail(`the edge at ${where} has a face on that side already${edges.at(b, a) === undefined ? ': the faces there may look the other way, and outward turns them' : ''}`)
    })
    // The neighbour that it joins says what it is of.
    const beside = face.map((a, i) => edges.at(face[(i + 1) % 4], a)).find((f) => f !== undefined)
    draft.face(face, draft.uvs && flatUv(face.map(at)), beside === undefined ? -1 : draft.from[beside], NEW)
  }
  edges.follow()
  return joined.length
}

// flatUv is a face laid flat, in metres: a picture lies on it as large as elsewhere until unwrap makes one of all of it.
function flatUv(places) {
  const [x, y] = square(unit(areaVector(places.flat(), [0, 1, 2, 3]), [0, 1, 0]))
  return places.flatMap((p) => [dot(sub(p, places[0]), x), dot(sub(p, places[0]), y)])
}

// apart sees to it that no face that was laid lies on another one. ofPiece says which of the pieces each of them is of.
function apart(draft, first, ofPiece, pieces) {
  const many = draft.faces.length
  const middles = draft.faces.map((face) => face.reduce((sum, i) => sum.map((n, k) => n + draft.points[i * 3 + k] / face.length), [0, 0, 0]))
  const longs = draft.faces.map((face) => face.reduce((sum, i, k) => sum + distance(draft.at(i), draft.at(face[(k + 1) % face.length])), 0) / face.length)
  let size = 1e-9
  for (let f = first; f < many; f++) size = Math.max(size, longs[f] * OVER)
  const cells = new Map()
  const cellOf = (p) => p.map((n) => Math.floor(n / size))
  middles.forEach((p, f) => {
    const key = cellOf(p).join()
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push(f)
  })
  for (let f = first; f < many; f++) {
    const [x, y, z] = cellOf(middles[f])
    for (let k = 0; k < 27; k++) {
      for (const g of cells.get([x + (k % 3) - 1, y + (Math.floor(k / 3) % 3) - 1, z + Math.floor(k / 9) - 1].join()) ?? []) {
        if (g === f || distance(middles[f], middles[g]) > Math.min(longs[f], longs[g]) * OVER) continue
        if (dot(areaVector(draft.points, draft.faces[f]), areaVector(draft.points, draft.faces[g])) <= 0) continue
        const [one, two] = [ofPiece[f - first], ofPiece[g - first]]
        fail(`two faces would lie on one another at ${placeSay(middles[f])}: ${two === undefined ? 'one is there already' : one === two && pieces[one].mirror ? `piece ${one + 1} comes over the middle and lies on what the mirror lays on the other side: make it smaller, or keep it further away from the middle` : one === two ? `the line of piece ${one + 1} turns more tightly there than it is wide, or comes back over itself` : `the pieces ${Math.min(one, two) + 1} and ${Math.max(one, two) + 1} cover the same place`}`)
      }
    }
  }
}

export const LAY = { lay }
