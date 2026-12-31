// follow.js: a body that moves as another one does: a light version that smiles as its sculpt smiles. Each of its points goes as far
// as the place of the other body goes that lies nearest to it, whatever makes that go, brushes, moved points or a 3D file. So it stays
// right when the form of the other is worked on later.
import { areaVector } from '../body.js'
import { Tree } from '../tree.js'
import { aimed, determinant, inverse, moved } from '../vec.js'

const WITHIN = 1.5 // times as far as a point lies off the other body, how far inside of itself it looks for its place there

export const FOLLOW = {
  follow: {
    label: 'As another body goes',
    about: 'moves as another object does in one of its forms, each point as far as the place of that object goes that is nearest to it. It is for the forms of a light version: "forms": { "smile": { "modifiers": [{ "kind": "follow", "over": "Head high", "form": "smile" }] } }. The tool light makes them',
    heavy: true,
    fields: {
      over: { kind: 'object', of: null, needed: true, own: true, about: 'the object that it goes along with, or a group: as it is by itself, wherever the two stand' },
      form: { kind: 'text', of: null, needed: true, about: 'which form of that object, all of it' },
    },
    make: follow,
  },
}

function follow(of, { over, form }, { others = {} } = {}) {
  const parts = others[`${over} by itself`] ?? []
  if (!parts.some(({ rest }) => rest?.forms[form])) {
    const has = [...new Set(parts.flatMap(({ rest }) => rest?.names ?? []))]
    throw new Error(`${over} has no form called ${form}${has.length ? `: it has ${has.slice(0, 40).join(', ')}` : ''}`)
  }
  const { part, corners, shares } = placesOn(of, over, parts)
  const points = of.points.slice()
  for (let i = 0; i < part.length; i++) {
    const { rest, matrix } = parts[part[i]]
    const goes = rest.forms[form]
    if (!goes) continue // it lies on a part of the group that has no such form
    const by = [0, 0, 0]
    for (let c = i * 3; c < i * 3 + 3; c++) for (let k = 0; k < 3; k++) by[k] += goes[corners[c] * 3 + k] * shares[c]
    aimed(matrix, by).forEach((n, k) => (points[i * 3 + k] += n))
  }
  return { ...of, points }
}

const trees = new WeakMap() // the places of a mesh -> its tree
const known = new WeakMap() // a body -> { over, first, found }: where its points lie on another one, for all of its forms

// placesOn is where on some bodies each point of another one lies: which of them it is, the corners of a triangle there, and how much
// of each. Where two sides of the other lie on one another, as lips do, it is the one that looks the same way.
function placesOn(of, over, parts) {
  const last = known.get(of)
  if (last?.over === over && last.first === parts[0].rest.positions) return last.found
  const count = of.points.length / 3
  const found = { part: new Uint16Array(count), corners: new Uint32Array(count * 3), shares: new Float64Array(count * 3) }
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
    if (far > 1e-9) nearest(i, place.map((n, k) => n - looks[i * 3 + k] * far * WITHIN))
  }
  known.set(of, { over, first: parts[0].rest.positions, found })
  return found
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
