// like.js: a body that moves as another one does: a light version that smiles as its sculpt smiles. Each of its points goes as far
// as the place of the other body goes that lies nearest to it, whatever makes that go, brushes, moved points or a 3D file. So it stays
// right when the form of the other is worked on later.
import { areaVector } from '../body.js'
import { somePoints } from '../draft.js'
import { mostOf, piecesOf } from '../pieces.js'
import { Tree } from '../tree.js'
import { STILL, add, aimed, cross, determinant, distance, dot, inverse, moved, spin, sub, turnUnit, turned } from '../vec.js'

const WITHIN = 1.5 // times as far as a point lies off the other body, how far inside of itself it looks for its place there
const SMALL = 0.35 // of the longest piece of the body: one that is shorter, as a tooth is, may go as one
const ON = 0.02 // of how long such a piece is: no further off the other body is what lies on it
const LEAST = 3 // places that say how a piece goes
const ASTRAY = 4 // times as far as is usual in a piece: what goes another way than the rest of it by more than that is led by it
const ROUNDS = 40 // in which the turn of a piece is found

export const LIKE = {
  like: {
    label: 'As another body',
    about: 'moves as another object does in one of its forms, each point as far as the place of that object goes that is nearest to it. It is for the forms of a light version: "forms": { "smile": { "modifiers": [{ "kind": "like", "over": "Head high", "form": "smile" }] } }. The tool light makes them',
    heavy: true,
    fields: {
      over: { kind: 'object', of: null, needed: true, own: true, about: 'the object that it goes along with, or a group: as it is by itself, wherever the two stand' },
      form: { kind: 'text', of: null, needed: true, about: 'which form of that object, all of it' },
      select: { kind: 'select', of: null, about: 'only these of its points go along, and those that soft has in part; when left out all' },
    },
    make: like,
  },
}

function like(of, { over, form, select }, { others = {} } = {}) {
  const parts = others[`${over} by itself`] ?? []
  if (!parts.some(({ rest }) => rest?.forms[form])) {
    const has = [...new Set(parts.flatMap(({ rest }) => rest?.names ?? []))]
    throw new Error(`${over} has no form called ${form}${has.length ? `: it has ${has.slice(0, 40).join(', ')}` : ''}`)
  }
  const much = select ? somePoints(of, select) : null
  const found = placesOn(of, over, parts)
  const { part, corners, shares } = found
  const by = new Float64Array(of.points.length)
  for (let i = 0; i < part.length; i++) {
    const { rest, matrix } = parts[part[i]]
    const goes = rest.forms[form]
    if (!goes) continue // it lies on a part of the group that has no such form
    const way = [0, 0, 0]
    for (let c = i * 3; c < i * 3 + 3; c++) for (let k = 0; k < 3; k++) way[k] += goes[corners[c] * 3 + k] * shares[c]
    by.set(aimed(matrix, way), i * 3)
  }
  for (const piece of found.small) ledByItself(of.points, piece, found.far, by)
  return { ...of, points: of.points.map((n, i) => n + by[i] * (much ? much[Math.floor(i / 3)] : 1)) }
}

const three = (list, i) => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]]

// ledByItself has a small piece that goes into the other body, as a tooth goes into the gum, keep its form. Nothing of the other body is where
// its root is, and what is nearest there may be a lip, which goes another way: the root goes as what of the piece lies on the other body.
function ledByItself(points, { own, long }, far, by) {
  let on = own.filter((i) => far[i] <= long * ON)
  if (on.length < LEAST) return
  let goes
  for (let round = 0; round < 2; round++) {
    goes = asOne(on.map((i) => [three(points, i), three(by, i)]))
    const off = on.map((i) => distance(goes(three(points, i)), three(by, i)))
    const most = Math.max(off.toSorted((a, b) => a - b)[on.length >> 1] * ASTRAY, long * ON)
    const left = on.filter((_, n) => off[n] <= most)
    if (left.length < LEAST || left.length === on.length) break
    on = left
  }
  const right = new Set(on)
  for (const i of own) if (!right.has(i)) by.set(goes(three(points, i)), i * 3)
}

// asOne is how a piece goes that keeps its form: a place -> how far, by what some of its places say, each [place, how far it goes]. Its turn is
// found bit by bit, each time by what is still missing of it.
function asOne(said) {
  const middle = (n) => said.reduce((sum, one) => add(sum, one[n]), [0, 0, 0]).map((n) => n / said.length)
  const [from, goes] = [middle(0), middle(1)]
  const pairs = said.map(([at, way]) => [sub(at, from), sub(add(at, way), add(from, goes))])
  let turn = STILL
  for (let round = 0; round < ROUNDS; round++) {
    let about = [0, 0, 0]
    let along = 0
    for (const [was, now] of pairs) {
      const it = spin(turn, was)
      about = add(about, cross(it, now))
      along += dot(it, now)
    }
    const missing = about.map((n) => n / (Math.abs(along) || 1) / 2)
    turn = turnUnit(turned([...missing, 1], turn))
    if (Math.max(...missing.map(Math.abs)) < 1e-10) break
  }
  return (at) => {
    const was = sub(at, from)
    return add(sub(spin(turn, was), was), goes)
  }
}

const trees = new WeakMap() // the places of a mesh -> its tree
const known = new WeakMap() // a body -> { over, first, found }: where its points lie on another one, for all of its forms

// placesOn is where on some bodies each point of another one lies: which of them it is, the corners of a triangle there, how much
// of each, and how far off it lies; and which pieces of it are small, by the numbers of their points. Where two sides of the other lie on one another, as lips do, it is the one that looks the same way.
function placesOn(of, over, parts) {
  const last = known.get(of)
  if (last?.over === over && last.first === parts[0].rest.positions) return last.found
  const count = of.points.length / 3
  const found = { part: new Uint16Array(count), corners: new Uint32Array(count * 3), shares: new Float64Array(count * 3), far: new Float64Array(count), small: smallIn(of) }
  const looks = looksOf(of)
  const asked = parts.map(({ rest, matrix }) => {
    if (!trees.has(rest.positions)) trees.set(rest.positions, new Tree(rest.positions, rest.index))
    return { tree: trees.get(rest.positions), back: inverse(matrix), size: Math.cbrt(Math.abs(determinant(matrix))), shift: rest.shift }
  })
  // nearest writes the place that is nearest to one down as that of a point, and answers how far it is.
  const nearest = (i, place) => {
    let far = Infinity
    asked.forEach(({ tree, back, size, shift }, n) => {
      const own = moved(back, place)
      if (!tree.many || !tree.nearest(own[0] + shift[0], own[1] + shift[1], own[2] + shift[2], far / size) || !(tree.far * size < far)) return
      far = tree.far * size
      found.part[i] = n
      for (let k = 0; k < 3; k++) {
        found.corners[i * 3 + k] = tree.index[tree.found * 3 + k]
        found.shares[i * 3 + k] = tree.parts[k]
      }
    })
    return far
  }
  for (let i = 0; i < count; i++) {
    const place = of.points.slice(i * 3, i * 3 + 3)
    const far = nearest(i, place)
    found.far[i] = far
    if (far > 1e-9) nearest(i, place.map((n, k) => n - looks[i * 3 + k] * far * WITHIN))
  }
  known.set(of, { over, first: parts[0].rest.positions, found })
  return found
}

// smallIn are the small pieces of a body: each { own, long }, the numbers of its points and how long it is.
function smallIn(of) {
  const pieces = piecesOf(of)
  const longest = mostOf(pieces, ({ long }) => long)
  return pieces.filter(({ long }) => long < longest * SMALL).map(({ faces, long }) => ({ own: [...new Set(faces.flatMap((f) => of.faces[f]))], long }))
}

// looksOf is where the surface of a body looks at each of its points.
function looksOf({ points, faces }) {
  const out = new Float64Array(points.length)
  for (const face of faces) {
    const way = areaVector(points, face)
    for (const i of face) for (let k = 0; k < 3; k++) out[i * 3 + k] += way[k]
  }
  for (let i = 0; i < out.length; i += 3) {
    const size = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1
    for (let k = 0; k < 3; k++) out[i + k] /= size
  }
  return out
}
