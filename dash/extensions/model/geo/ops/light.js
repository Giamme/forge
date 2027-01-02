// light.js: the light version of a high-poly body: a body that takes its form from another one, with as few faces as a game
// wants and a place on a picture for each of them, so that the bumps of the other can be baked onto it. It takes the form
// as the other has it by itself, wherever the two stand: whoever moves the light one away from its sculpt moves it.
import { CREASE, areaVector, closed, cut as cutUp, together, unpack } from '../body.js'
import { layFlat } from '../charts.js'
import { fewer } from '../fewer.js'
import { PASSING } from '../fit.js'
import { LARGEST } from '../limits.js'
import { inSight, mostOf, piecesOf, seenOf, without } from '../pieces.js'
import { remeshed, taken } from '../remesh.js'
import { crossedAlong } from '../strips.js'
import { heard, say } from '../told.js'
import { Tree } from '../tree.js'
import { aimed, boxOf, boxSize, determinant, dot, round as rounded, sub } from '../vec.js'
import { DEFORM } from './deform.js'
import { trianglesOf } from './unwrap.js'

const LEAST = 5000 // triangles when nobody says how many: a prop that is seen from near
const FINE = 100_000 // faces of the even mesh out of which a soft form is taken: fine enough for walls that are thin
const DETAIL = 0.7 // of an edge of the light body: what is smaller than that goes from its form, and comes back as bumps
const SHALLOW = 0.25 // of such an edge: how far a place may go by that. What would go further is form, as a horn or a rim
const NEARER = 2 // times as far from the sculpt the soft way may lie and be taken all the same, as it lies better on a picture
const AS_NEAR = 0.003 // of how thick the sculpt is: and no further than that beyond the plain way
const LOOKS = 20_000 // places of the sculpt that are asked how far the light body is from them
const KEPT = 4 // bodies that are kept: who tries several ways takes one of them then
const SHARPER = [60, 100] // degrees: which edges keep their lines where a body does not come down to so few triangles else
const CLEAN = 0.035 // of how thick a piece of the sculpt is: how far its form may be off while it is in the light body
const EXACT = 2e-5 // of the same: and how far where only faces go that are flat
const SMALL = 0.3 // of the longest piece: one that is longer is never left out of the form
const ALIKE = 1.02 // times as long at the most are pieces of one size
const ROOM = 0.8 // of the triangles, at the most, are for the forms of all pieces at their plainest
const ROUNDS = 3 // times that a body is made anew to come nearer to what it was asked for
const HEAVY = 120_000 // triangles from which on a sculpt of several pieces comes down in two steps
const SPARE = 0.03 // of the triangles: when so many were taken from what nobody sees, the others get them
const WORSE = 1.5 // times as far from the sculpt a body may be for its long pieces to be cut across
const NARROW = 0.002 // of its longest side: so narrow a face may be where a body does not come down to so few else
const MOSTLY = 0.5 // of its skin: where so much of a sculpt is of small loose parts, these are its form
const FULL = 0.7 // of the square: a light body that covers less of it is cut in strips
const APART = 0.0035 // of the square: how far its pieces stand from one another, seven dots of 2048
const WHOLE = 0.97 // of the skin: where so much of it cannot be built anew, all of it comes of the sculpt
const TOO_MANY = 3 // times the triangles that it may have: a level with more is not looked at
const OFF_PLACE = 1e-4 // of the square: what is further from every place of the other body is not on it
const NEAR = 0.002 // of how long the sculpt is: how far off one built anew may lie in the mean
const TOLD = 1000 // parts that are told of by their place
const MANY = 40 // pieces of a picture from which on it is asked whether the sculpt has fewer
const SHEETS = 90 // pieces that a sculpt may have on its own picture for a light body to be cut as it is
const ISLAND = 0.002 // of its skin: what is smaller and lies within another piece goes to that

export const LIGHTER = {
  lighter: {
    label: 'Light version of a sculpt',
    about: 'takes its form from another object, a high-poly one, with few faces, and gives each of them a place on a picture, for bake to put the bumps of the other on it. Tags and marks of the other are there on it too, at the same places. What the shape was before does not count: { "shape": "mesh", "modifiers": [{ "kind": "lighter", "over": "Helmet high", "triangles": 5000 }] }. The tool light makes all of that',
    group: 'remesh',
    heavy: true,
    fields: {
      over: { kind: 'object', of: null, needed: true, own: true, about: 'the object whose form it takes, or a group of them: as it is by itself, wherever the two stand. What is hidden in a group stays out, but for a high-poly part: that is in it, and its own light version is not' },
      triangles: { kind: 'count', of: LEAST, min: 20, max: LARGEST, about: 'how many triangles it has at most' },
      how: { kind: 'choice', of: null, from: ['parts', 'fewer', 'soft', 'even'], about: 'parts builds it anew out of the same parts, each with few faces: for all that is made of parts. fewer takes faces of the sculpt itself away and keeps each edge: machines, weapons, what is cut. soft leaves out of the form first what is finer than its faces can show: skin, stone, cloth, and all that is rough. even is a mesh of four-cornered faces of one size, for what bends or is edited; its outline is worse. When left out the first two are tried, and the one is taken that lies nearer, or soft where both lie about as near' },
      loose: { kind: 'length', of: null, about: 'parts of the other that hang on nothing and are no longer than this stay out of its form as a whole, and are only in its bumps: bolts, rivets, stitches. When left out it is as long as one of its faces, or as much longer as it takes to come down to so few triangles; 0 has all of them in it' },
      inside: { kind: 'flag', of: false, about: 'true keeps the faces that nobody sees from outside, such as the walls of a room that one walks into' },
    },
    make: lighter,
  },
}

const kept = new Map() // what was asked for, as a text -> { body, told }

function lighter(_, { over, triangles, how, loose, inside }, { others = {} } = {}) {
  const parts = others[`${over} by itself`]
  if (!parts?.length) throw new Error(`over: ${over} has no body whose form it could take`)
  const asked = JSON.stringify([parts.map((one) => [one.key, one.matrix]), triangles, loose, inside])
  const known = kept.get(`${how} ${asked}`)
  if (known) {
    say(known.told)
    return known.body
  }
  const { tags, marks, ...sculpt } = oneOf(parts)
  const anew = Object.keys(others).filter((name) => name.startsWith(`${over} anew `)).map((name) => others[name])
  const out = lightOf(sculpt, { triangles, how, loose, inside, anew: laidOn(anew, parts), sheets: parts.length === 1 ? sheetsOf(parts[0], sculpt) : null })
  out.body = named(out.body, { ...sculpt, tags, marks })
  for (const one of new Set([how, out.told.how])) {
    kept.delete(`${one} ${asked}`)
    kept.set(`${one} ${asked}`, out)
  }
  for (const key of kept.keys()) if (kept.size > KEPT) kept.delete(key)
  say(out.told)
  return out.body
}

// laidOn has the parts that were built anew lie on those of the finished object whose places on a picture they share, each level of them. There is
// none where one of them cannot.
function laidOn(anew, parts) {
  const out = []
  for (const level of anew) {
    const own = level.map((one) => {
      if (one.on === undefined) return one
      const high = parts[one.on]
      const on = high && onPlace(unpack(one.packed), unpack(high.packed))
      return on && { ...one, on, matrix: high.matrix }
    })
    if (own.every(Boolean)) out.push(own)
  }
  return out
}

// onPlace is a light body whose points lie on another one, where that has the same places on a picture: { points, faces, looks }, looks being of
// which piece of the picture each face is, by a number. So it has all that was done by hand to the other, in rows of faces that
// were drawn for it. null says that the other has no such places any more.
function onPlace(light, high) {
  if (!light.uvs || !high.uvs) return null
  const of = cutUp(high)
  const at = new Float64Array(of.faces.length * 9)
  of.uvs.forEach((uv, f) => {
    for (let k = 0; k < 3; k++) at.set([uv[k * 2], uv[k * 2 + 1], 0], f * 9 + k * 3)
  })
  const tree = new Tree(at, Uint32Array.from({ length: of.faces.length * 3 }, (_, i) => i))
  const points = new Float64Array(light.points.length)
  const times = new Uint16Array(points.length / 3)
  const met = new Map()
  let off = 0
  light.faces.forEach((face, f) => face.forEach((i, k) => {
    const [x, y] = [light.uvs[f][k * 2], light.uvs[f][k * 2 + 1]]
    const key = `${i} ${x} ${y}`
    if (met.has(key)) return
    met.set(key, true)
    tree.nearest(x, y, 0)
    if (tree.far > OFF_PLACE) off++
    const t = tree.found
    const part = partsIn(at, t, tree.at)
    for (let c = 0; c < 3; c++) for (let n = 0; n < 3; n++) points[i * 3 + n] += part[c] * of.points[of.faces[t][c] * 3 + n]
    times[i]++
  }))
  if (off > met.size * 0.01) return null
  for (let i = 0; i < points.length; i++) points[i] /= times[Math.floor(i / 3)] || 1
  return { points, faces: light.faces, looks: sheetsIn(light) }
}

// partsIn are the shares that the three corners of a triangle have in a place on it.
function partsIn(at, t, [x, y]) {
  const [ax, ay, , bx, by, , cx, cy] = at.subarray(t * 9, t * 9 + 9)
  const all = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  if (!all) return [1, 0, 0]
  const b = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / all
  const c = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / all
  return [1 - b - c, b, c]
}

// sheetsIn says of each face of which piece of its picture it is, by the number of that as a text.
function sheetsIn({ faces, uvs }) {
  const whose = new Map() // an edge with its places -> the faces at it
  const join = faces.map((_, f) => f)
  const root = (f) => {
    while (join[f] !== f) f = join[f] = join[join[f]]
    return f
  }
  faces.forEach((face, f) => face.forEach((i, k) => {
    const n = (k + 1) % face.length
    const [a, b] = [`${i} ${uvs[f][k * 2]} ${uvs[f][k * 2 + 1]}`, `${face[n]} ${uvs[f][n * 2]} ${uvs[f][n * 2 + 1]}`]
    const key = a < b ? `${a},${b}` : `${b},${a}`
    if (whose.has(key)) join[root(f)] = root(whose.get(key))
    else whose.set(key, f)
  }))
  return faces.map((_, f) => String(root(f)))
}

// sheetsOf gives what says of each face of a light body which piece of the picture of its sculpt lies there: null where that has no
// picture of its own, or one of many pieces. part is the sculpt as it came, and sculpt it in the place of its object.
function sheetsOf({ packed }, { points, faces }) {
  return (light) => {
    const high = unpack(packed)
    if (!high.uvs || high.faces.length !== faces.length) return null
    const own = sheetsIn(high)
    if (new Set(own).size > SHEETS) return null
    const { tris, corners } = trianglesOf({ points, faces }, faces.map((_, f) => f))
    const tree = new Tree(points, tris)
    const looks = light.faces.map((face) => {
      const at = [0, 1, 2].map((k) => face.reduce((sum, i) => sum + light.points[i * 3 + k], 0) / face.length)
      tree.nearest(...at)
      return own[corners[tree.found * 3][0]]
    })
    return calmed(light, looks)
  }
}

// calmed has the borders between pieces run straighter, and gives a piece that is a small island to the one round it.
function calmed({ points, faces }, looks) {
  const count = points.length / 3
  const edges = new Map()
  const beside = faces.map(() => [])
  faces.forEach((face, f) => face.forEach((i, k) => {
    const j = face[(k + 1) % face.length]
    const key = Math.min(i, j) * count + Math.max(i, j)
    if (!edges.has(key)) return void edges.set(key, f)
    const g = edges.get(key)
    const long = Math.hypot(...[0, 1, 2].map((c) => points[i * 3 + c] - points[j * 3 + c]))
    beside[f].push([g, long])
    beside[g].push([f, long])
  })) // prettier-ignore
  const areas = faces.map((face) => Math.hypot(...areaVector(points, face)))
  const least = areas.reduce((sum, n) => sum + n, 0) * ISLAND
  // most is the piece that has the longest border with some faces, of those that are not theirs.
  const most = (list, but) => {
    const sums = new Map()
    for (const f of list) for (const [g, long] of beside[f]) sums.set(looks[g], (sums.get(looks[g]) ?? 0) + long)
    const own = sums.get(but) ?? 0
    sums.delete(but)
    return [...sums].reduce((best, [look, long]) => (long > best.long ? { look, long, own } : best), { look: null, long: 0, own })
  }
  for (let round = 0; round < 4; round++) {
    looks = looks.map((look, f) => {
      const other = most([f], look)
      return other.long > other.own ? other.look : look
    })
  }
  for (let round = 0; round < 3; round++) {
    const met = new Uint8Array(faces.length)
    for (let f = 0; f < faces.length; f++) {
      if (met[f]) continue
      const list = [f]
      met[f] = 1
      let sum = 0
      for (const g of list) {
        sum += areas[g]
        for (const [h] of beside[g]) if (!met[h] && looks[h] === looks[f]) (list.push(h), (met[h] = 1))
      }
      const other = sum < least && most(list, looks[f]).look
      if (other) for (const g of list) looks[g] = other
    }
  }
  return looks
}

const skinIn = (pieces) => pieces.reduce((sum, { area }) => sum + area, 0)

const trianglesIn = ({ faces }) => faces.reduce((sum, face) => sum + face.length - 2, 0)

// named gives a light body the names that its sculpt has for parts of itself, tags on faces and marks on points, by the place of the sculpt
// that is nearest to each: so what comes after finds the jaw, or the teeth, on both.
function named(light, { points, faces, tags, marks }) {
  const lasting = tags?.map((own) => own?.filter((tag) => !PASSING.includes(tag)) ?? [])
  const has = lasting?.some((own) => own.length)
  if (!has && !marks) return light
  const of = cutUp({ points, faces, uvs: null, ...(has ? { tags: lasting.map((own) => (own.length ? own : null)) } : {}), ...(marks ? { marks } : {}) })
  const its = taken(light, of, new Tree(of.points, Uint32Array.from(of.faces.flat())))
  return { ...light, ...(has ? { tags: its.tags } : {}), ...(marks ? { marks: its.marks } : {}) }
}

// placedOf is one part of an object in the place of that object. looks are the pieces of a picture that it is cut in, where it lies on another.
function placedOf({ packed, matrix, on }) {
  const { points, faces, crease, tags, marks, looks } = { ...unpack(packed), looks: null, ...on }
  const places = new Array(points.length)
  for (let i = 0; i < points.length; i += 3) aimed(matrix, [points[i], points[i + 1], points[i + 2]]).forEach((n, k) => (places[i + k] = n + matrix[12 + k]))
  return { points: places, faces: determinant(matrix) < 0 ? faces.map((face) => face.toReversed()) : faces, uvs: null, crease, ...(tags ? { tags } : {}), ...(marks ? { marks } : {}), ...(looks ? { looks } : {}) }
}

// oneOf is all parts of an object as one body, in the place of that object, with the names that it has for parts of itself. What they are
// made of stays behind: it comes onto the light body as a picture.
function oneOf(parts) {
  const bodies = parts.map(placedOf)
  return bodies.length === 1 ? bodies[0] : { ...together(bodies), crease: Math.max(...bodies.map((one) => one.crease ?? CREASE)) }
}

// lightOf is a light body of a sculpt, with places on a picture: { body, told }. told is what was made of it: how, how far it lies
// from the sculpt in the mean and at the most, and where; of how many pieces its picture is; how many triangles the sculpt has;
// how many loose parts are not in its form and where these are; and, where it did not come down to what was asked for, to how many.
function lightOf(whole, { triangles, how, loose, inside, anew, sheets }) {
  const pieces = piecesOf(whole)
  const longest = mostOf(pieces, ({ long }) => long)
  // What is no longer than a face stays out of the form. The largest piece is in it, whatever that is. Where such pieces are most of what
  // there is, as the leaves of a tree, they are the form themselves.
  const most = loose ?? edgeFor(whole, triangles)
  const few = pieces.filter(({ long }) => long <= most && long < longest)
  const small = typeof loose === 'number' || skinIn(few) < skinIn(pieces) * MOSTLY ? few : []
  const sculpt = without(whole, small)
  const isFree = loose === null || loose === undefined // whether more may stay out, where they would keep it from being so light
  const parted = how && how !== 'parts' ? null : fromParts(anew, sculpt, { triangles, most, loose: isFree ? null : loose, inside, skin: skinIn(pieces) })
  if (how === 'parts' && !parted) throw new Error('nothing of it can be built anew with fewer faces: it comes of a hand, a file or a pattern. how fewer, or none, takes faces of the sculpt away')
  const other = () => (trianglesIn(sculpt) <= triangles ? { how: how ?? 'fewer', body: sculpt, out: [], rest: sculpt, asked: placesOf(sculpt) } : best(sculpt, triangles, how, isFree))
  const got = parted && (how || parted.off < long(sculpt) * NEAR) ? (how || parted.body.looks ? parted : nearer(sculpt, parted, other, triangles)) : other()
  const { body: free, pieces: islands, form: whose, within } = finished(got, sculpt, triangles, inside, sheets)
  const body = standing(free, sculpt)
  const form = whose === sculpt ? sculpt : standing(whose, sculpt)
  const { mean, most: far, at } = form === sculpt ? { mean: 0, most: 0, at: null } : apartFrom(sculpt, form, got.asked)
  const left = [...small, ...got.out]
  return {
    body,
    told: {
      how: got.how, ...(within ? { within } : {}), off: mean, most: far, at, islands, of: trianglesIn(whole), loose: left.length,
      ...(left.length ? { apart: left.slice(0, TOLD).map(({ box }) => [...box.min, ...box.max].map((n) => rounded(n, 6))) } : {}),
      ...(trianglesIn(body) > triangles ? { least: trianglesIn(body) } : {}),
    }, // prettier-ignore
  }
}

// standing is a light body whose feet are where those of the sculpt are. Few faces that hold as much as many do reach out a little further,
// which is right for a back and wrong for a sole: that would be in the ground.
function standing(body, { points }) {
  const lowest = (of) => {
    let low = Infinity
    for (let i = 1; i < of.length; i += 3) low = Math.min(low, of[i])
    return low
  }
  const low = lowest(points)
  return lowest(body.points) >= low ? body : { ...body, points: Array.from(body.points, (n, i) => (i % 3 === 1 ? Math.max(n, low) : n)) }
}

// fromParts is a light body out of the same parts built anew (anew.js), or null where most of its skin is of what cannot be: { how, body, seen,
// out, rest, asked, off }. It is the finest level that has no more triangles than it may, or the next finer one with some of its faces taken
// away, where that lies nearer to the sculpt or even the plainest has more. seen is it without what nobody sees, and off how far it lies
// from the sculpt in the mean.
function fromParts(anew, sculpt, { triangles, most, loose, inside, skin }) {
  let over = null // the plainest level that has too many triangles
  let fits = null
  const slims = new Map() // what could not be built anew is the same on every level, and so is a part that has few faces in any case
  const slimmed = (key, work) => slims.get(key) ?? slims.set(key, work()).get(key)
  for (const parts of anew) {
    const bodies = parts.map((one) => ({ body: placedOf(one), isWhole: one.whole }))
    const skins = bodies.map(({ body }) => skinIn(piecesOf(body)))
    const all = skins.reduce((sum, n) => sum + n, 0)
    if (bodies.reduce((sum, { isWhole }, i) => sum + (isWhole ? skins[i] : 0), 0) > all * WHOLE) return null
    // What could not be built anew comes down to its share, by how much skin it has.
    const slim = bodies.map(({ body, isWhole }, i) => {
      const share = Math.max(60, Math.round((triangles * skins[i]) / all))
      const key = `${parts[i].key} ${parts[i].matrix}`
      if (parts[i].on) return body
      // Of one built anew only faces go that lie flat beside others.
      if (!isWhole) return slimmed(key, () => fewer(body, 4, { clean: EXACT, thin: NARROW }))
      return trianglesIn(body) > share ? slimmed(key, () => lined(body, share, { clean: CLEAN / 2 })) : body
    })
    const whole = slim.length === 1 ? slim[0] : { ...together(slim), crease: Math.max(...slim.map((one) => one.crease ?? CREASE)) }
    const pieces = piecesOf(whole)
    const longest = mostOf(pieces, ({ long }) => long)
    const few = pieces.filter(({ long }) => long <= most && long < longest)
    const small = loose !== null || skinIn(few) < skin * MOSTLY ? few : []
    const body = without(whole, small)
    if (over && trianglesIn(body) >= trianglesIn(over.body)) continue
    if (trianglesIn(body) > triangles * TOO_MANY && parts !== anew.at(-1)) continue // what nobody sees of it is never so much
    const level = { body, seen: inside ? seenOf(body) : inSight(seenOf(body)), out: [] }
    if (trianglesIn(level.seen) <= triangles) {
      fits = level
      break
    }
    over = level
  }
  if (!fits && !over) return null
  const asked = placesOf(sculpt)
  let best = fits
  if (over && (!fits || trianglesIn(fits.seen) < triangles * (1 - SPARE))) {
    const { body: seen, out } = plainly(over.seen, triangles, loose === null)
    const fewer = { ...over, seen, out, within: trianglesIn(over.body) - trianglesIn(over.seen) }
    // Only places that are seen tell which of the two lies nearer.
    const near = apartFrom(sculpt, over.seen, asked, long(sculpt) * NEAR * 2).within
    if (!fits || (trianglesIn(seen) <= triangles && !out.length && near.length && apartFrom(sculpt, seen, near).mean < apartFrom(sculpt, fits.seen, near).mean)) best = fewer
  }
  return { how: 'parts', ...best, rest: best.body, asked, off: apartFrom(sculpt, best.body, asked).mean }
}

// nearer is what was built anew, or what the other ways make where that lies much nearer to the sculpt, as it may with few parts that are
// round. Of a heavy sculpt the others are not tried, since they take long.
function nearer(sculpt, parted, other, triangles) {
  if (trianglesIn(sculpt) > HEAVY) return parted
  // What the others say of themselves is not about this body.
  const { out: light, told } = heard(other)
  if (light.out.length || trianglesIn(light.body) > triangles) return parted
  const off = apartFrom(sculpt, light.body, light.asked).mean
  if (parted.off <= off * NEARER || parted.off - off < mostOf(piecesOf(sculpt), ({ thick }) => thick) * AS_NEAR) return parted
  say(told)
  return light
}

// edgeFor is how long the edges are about, of a body like this one with so many even triangles.
const edgeFor = ({ points, faces }, triangles) => Math.sqrt((faces.reduce((sum, face) => sum + Math.hypot(...areaVector(points, face)) / 2, 0) / triangles) * (4 / Math.sqrt(3)))

// best is the light body, made in the way that is asked for, or in the one that lies nearer to the sculpt: { how, body, out, rest,
// asked }: out are the parts that stayed out of its form for it to be so light, rest the sculpt without them, and asked the places
// by which it was compared.
function best(sculpt, triangles, how, isFree) {
  const made = (way, { body, out = [], rest = sculpt }, asked = placesOf(sculpt)) => ({ how: way, body, out, rest, asked })
  if (how === 'even') return made('even', evenly(sculpt, triangles))
  const plain = how !== 'soft' && plainly(sculpt, triangles, isFree)
  if (how === 'fewer') return made('fewer', plain)
  let even
  let soft
  try {
    // Out of a mesh that is much finer some bodies do not come down to so few faces: then out of a coarser one.
    for (const times of [Infinity, 24, 6]) {
      const next = evenOf(sculpt, triangles, times)
      if (next === null) continue
      even = next
      soft = lined(softened(even, edgeFor(sculpt, triangles)), triangles)
      if (trianglesIn(soft) <= triangles) break
    }
  } catch (error) {
    if (how) throw error
    return made('fewer', plain) // what is thinner than the mesh that it is taken from has no such form
  }
  const asked = outside(sculpt, even)
  const light = made('soft', { body: soft }, asked)
  if (how) return light
  const near = made('fewer', plain, asked)
  // One that could not be made as light as it was asked for is none.
  const heavy = ({ body }) => trianglesIn(body) > triangles
  if (heavy(near) !== heavy(light)) return heavy(near) ? light : near
  const [one, two] = [light, near].map(({ body }) => apartFrom(sculpt, body, asked).mean)
  return one <= two || (one <= two * NEARER && one - two < mostOf(piecesOf(sculpt), ({ thick }) => thick) * AS_NEAR) ? light : near
}

// lined takes faces away until so many triangles are left. Where a body does not come down so far, its faces may be narrower, as long
// ones beside a bevel are, and then only those edges keep their lines that are sharper: a bevel goes before the edge that it is
// on. Each try begins with what was there, since one that does not get there has spoiled the form for the last faces that it found.
function lined(body, triangles, how = {}) {
  const own = body.crease ?? CREASE
  let made = fewer(body, triangles, how)
  if (trianglesIn(made) > triangles) {
    const near = halfway(triangles)
    const from = trianglesIn(body) > near ? fewer(body, near, how) : body
    for (const [crease, thin] of [[own, NARROW], ...SHARPER.map((one) => [Math.max(own, one), NARROW]), [SHARPER.at(-1), 0]]) {
      const next = fewer({ ...from, crease }, triangles, { ...how, thin })
      if (trianglesIn(next) < trianglesIn(made)) made = next
      if (trianglesIn(made) <= triangles) break
    }
    // What none of them brings there goes on from where the best one ended, however it looks then.
    for (let was = Infinity; trianglesIn(made) > triangles && trianglesIn(made) < was; ) {
      was = trianglesIn(made)
      made = fewer({ ...made, crease: SHARPER.at(-1) }, triangles, { ...how, thin: 0 })
    }
  }
  return { ...made, crease: body.crease }
}

// halfway is how many triangles a heavy sculpt comes down to first, where the rest of the way is gone more than once.
const halfway = (triangles) => Math.max(triangles * 8, HEAVY / 2)

// plainly takes faces of the sculpt itself away: { body, out, rest }. Each of its pieces keeps a clean form, a bolt its six sides.
// Where that makes too many triangles, and isFree lets it, the smallest pieces stay out of the form as a whole: those are in
// out, and rest is the sculpt without them.
function plainly(sculpt, triangles, isFree) {
  const out = []
  let rest = sculpt
  if (trianglesIn(sculpt) > Math.max(halfway(triangles), HEAVY) && piecesOf(sculpt).length > 1) rest = fewer(sculpt, halfway(triangles), { clean: CLEAN / 4 })
  for (;;) {
    const pieces = piecesOf(rest)
    if (pieces.length < 2) return { body: lined(rest, triangles), out, rest }
    const looks = new Array(rest.faces.length)
    pieces.forEach(({ faces }, n) => faces.forEach((f) => (looks[f] = `${n} ${rest.looks?.[f] ?? ''}`)))
    const { looks: both, ...made } = lined({ ...rest, looks }, triangles, { clean: CLEAN })
    const of = both.map((one) => parseInt(one, 10))
    const body = rest.looks ? { ...made, looks: both.map((one) => one.slice(one.indexOf(' ') + 1) || null) } : made
    if (trianglesIn(body) <= triangles) return { body, out, rest }
    const left = isFree ? leaving(pieces, body, of, triangles) : []
    if (!left.length) return { body: lined(body, triangles), out, rest }
    out.push(...left)
    rest = without(rest, left)
  }
}

// leaving are the smallest pieces of a body without which the others have room among so many triangles, all of one size
// together. made is that body with as few faces as leave each piece its form, and of says of each of its faces which piece it is of.
function leaving(pieces, made, of, triangles) {
  const counts = pieces.map(() => 0)
  made.faces.forEach((face, f) => (counts[of[f]] += face.length - 2))
  const longest = mostOf(pieces, ({ long }) => long)
  const order = pieces.map((_, n) => n).filter((n) => pieces[n].long < longest * SMALL).sort((a, b) => pieces[a].long - pieces[b].long || a - b)
  let left = counts.reduce((sum, n) => sum + n, 0)
  let end = 0
  while (end < order.length && (left > triangles * ROOM || pieces[order[end]].long < pieces[order[end - 1]].long * ALIKE)) left -= counts[order[end++]]
  return order.slice(0, end).map((n) => pieces[n])
}

// evenly is an even mesh of four-cornered faces with no more triangles than that: { body }. The number of faces that remesh is told is
// met only about, and with few of them hardly so: it is told others until one fits, between one that was too few and one that was too many.
function evenly(sculpt, triangles) {
  let best = null
  let [low, high] = [0, Infinity]
  let faces = Math.round(triangles / 2)
  for (let round = 0; round < (trianglesIn(sculpt) > HEAVY ? ROUNDS : ROUNDS * 2); round++) {
    let body
    try {
      body = remeshed(sculpt, { faces })
    } catch (error) {
      if (high === Infinity) throw new Error(`an even mesh of ${triangles} triangles is too coarse for it: more triangles, or how fewer`, { cause: error })
      low = faces // so few that nothing holds it together
    }
    const count = body ? trianglesIn(body) : 0
    const was = best && trianglesIn(best)
    if (body && (!best || (count <= triangles ? was > triangles || count > was : count < was))) best = body
    if (count <= triangles && count > triangles * 0.85) break
    if (count > triangles) high = Math.min(high, faces)
    else low = Math.max(low, faces)
    const next = count ? Math.round(faces * (triangles / count) * 0.96) : Infinity
    faces = next > low && next < high ? next : Math.round((low + Math.min(high, low * 3)) / 2)
    if (faces === low || faces === high) break
  }
  return { body: best }
}

// finished is a light body as it is given away: { body, pieces, form }: without the faces that nobody can see, whose triangles go to
// the others, and with places on a picture. form is it with those faces.
function finished({ how, body, rest, asked, seen: known, within: left }, sculpt, triangles, inside, sheets) {
  const wide = how === 'soft' ? edgeFor(sculpt, triangles) : 0
  const shown = (one) => (inside ? seenOf(one) : inSight(seenOf(one)))
  let form = body
  let seen = known ?? shown(form)
  const spare = triangles - trianglesIn(seen)
  if (how === 'fewer' && seen !== form && spare > triangles * SPARE && trianglesIn(sculpt) > triangles) {
    const more = plainly(rest, triangles + spare, false).body
    const its = shown(more)
    if (trianglesIn(its) <= triangles) [form, seen] = [more, its]
  }
  const within = inside ? 0 : left ?? trianglesIn(form) - trianglesIn(seen)
  const done = (laid) => {
    const { looks: _, ...own } = laid.tightened()
    return { ...laid, body: own, form: laid.form ?? form, within }
  }
  const laid = laidFlat(seen, wide)
  // A head by itself falls into hundreds of pieces, as each of its folds looks another way. Its sculpt may know better where to cut.
  const looks = laid.pieces > MANY && !seen.looks && sheets?.(seen)
  const alike = looks && laidFlat({ ...seen, looks }, 0)
  if (alike && alike.pieces < laid.pieces / 2 && alike.full > laid.full * 0.7) return done(alike)
  if (!laid.crossed.length || how === 'even' || seen.looks) return done(laid)
  // What is long and thin is cut across, so that its pieces lie side by side: the cuts take part in what it may have of triangles.
  const { looks: _, ...cut } = lined(crossedAlong(cutUp(seen), laid.crossed), triangles, { clean: piecesOf(seen).length > 1 ? CLEAN : 0, thin: NARROW })
  const parted = laidFlat(cut, wide)
  const [was, now] = [seen, cut].map((one) => apartFrom(sculpt, one, asked).mean)
  const isGood = parted.full > laid.full * 1.2 && trianglesIn(cut) <= triangles && now < Math.max(was * WORSE, long(sculpt) * 5e-4)
  return done(isGood ? { ...parted, form: seen === form ? cut : form } : laid)
}

const long = ({ points }) => Math.max(...boxSize(boxOf(points)))

// evenOf is an even mesh of a sculpt, which a soft form is taken out of: brushes and cuts leave slivers, and smoothing those
// tears them. An open body has no inside to be meshed anew by, so it is taken as it is. It is as fine as the sculpt, but has so
// many times the triangles of the light body at most; null says that this is no coarser than without that.
function evenOf(sculpt, triangles, times) {
  const fine = Math.min(Math.round(LARGEST * 0.6), Math.max(triangles * 6, Math.min(FINE, sculpt.faces.length)))
  const faces = Math.min(fine, Math.round(triangles * times))
  if (times < Infinity && (faces === fine || !closed(sculpt))) return null
  return closed(sculpt) ? remeshed(sculpt, { faces, sharp: false }) : sculpt
}

// softened is the form of an even mesh without what is finer than edges so long can show.
function softened(even, wide) {
  const smooth = DEFORM.smooth.make(even, { size: wide * DETAIL, part: 1, select: null })
  const points = Array.from(even.points)
  for (let i = 0; i < points.length; i += 3) {
    const by = [0, 1, 2].map((k) => smooth.points[i + k] - points[i + k])
    const over = Math.min(1, Math.max(0, Math.hypot(...by) / (wide * SHALLOW) - 1))
    const much = 1 - over * over * (3 - 2 * over)
    for (let k = 0; k < 3; k++) points[i + k] += by[k] * much
  }
  return { points, faces: even.faces, uvs: null, crease: 180 }
}

const treeOf = (body) => {
  const { points, faces } = cutUp(body)
  const index = Uint32Array.from(faces.flat())
  return { tree: new Tree(points, index), points, index }
}

// placesOf are some of the points of a sculpt, evenly taken, by their numbers.
function placesOf({ points }) {
  const count = points.length / 3
  const step = Math.max(1, Math.floor(count / LOOKS))
  return Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step)
}

// outside are those of them that somebody sees: where bodies run into one another, as an eye in its socket, there are points
// inside, which no light body needs to come near. even is the skin of all of it.
function outside(sculpt, even) {
  if (even === sculpt) return placesOf(sculpt)
  const { tree, points, index } = treeOf(even)
  const deep = edgeFor(even, trianglesIn(even)) * 1.5
  return placesOf(sculpt).filter((i) => {
    const p = [0, 1, 2].map((k) => sculpt.points[i * 3 + k])
    tree.nearest(...p)
    if (tree.far <= deep) return true
    const face = [0, 1, 2].map((k) => index[tree.found * 3 + k])
    return dot(sub(p, tree.at), areaVector(points, face)) > 0
  })
}

// apartFrom is how far a light body lies from those points of a sculpt, in the mean and where it is furthest: { mean, most,
// at, within }: within are those that are no further from it than `reach`.
function apartFrom(sculpt, light, asked, reach = 0) {
  const { tree } = treeOf(light)
  let [sum, most, at] = [0, 0, asked[0]]
  const within = []
  for (const i of asked) {
    tree.nearest(sculpt.points[i * 3], sculpt.points[i * 3 + 1], sculpt.points[i * 3 + 2])
    sum += tree.far
    if (tree.far > most) [most, at] = [tree.far, i]
    if (tree.far <= reach) within.push(i)
  }
  return { mean: sum / asked.length, most, at: [0, 1, 2].map((k) => sculpt.points[at * 3 + k]), within }
}

// seamsIn are the edges between the pieces that a body is cut in, as layFlat takes them.
function seamsIn({ points, faces, looks }) {
  const count = points.length / 3
  const first = new Map()
  const seams = new Set()
  faces.forEach((face, f) => face.forEach((i, k) => {
    const j = face[(k + 1) % face.length]
    const key = Math.min(i, j) * count + Math.max(i, j)
    if (!first.has(key)) first.set(key, looks[f])
    else if (first.get(key) !== looks[f]) seams.add(key)
  }))
  return seams
}

// laidFlat gives each face its place on the square: { tightened, pieces, full, crossed }, as layFlat has them, tightened() being the body. A body of soft forms is
// cut where it is so by and large, `wide` being about how long its edges are: each bump would make a piece else.
function laidFlat(body, wide) {
  const { tris, corners, group } = trianglesOf(body, body.faces.map((_, f) => f))
  // One that says of which piece each face is, is cut between those and nowhere else.
  const seams = body.looks && seamsIn(body)
  const flat = (points) => layFlat(points, tris, { group: body.faces.length * 3 < tris.length ? group : null, margin: APART, ...(seams ? { seams, wholly: true } : { strips: FULL, several: true }) })
  let laid = flat(body.points)
  if (wide) {
    const calm = flat(DEFORM.smooth.make(body, { size: wide, part: 1, select: null }).points)
    if (calm.pieces < laid.pieces) laid = calm
  }
  const tightened = () => {
    const places = laid.closer()
    const uvs = body.faces.map((face) => new Array(face.length * 2).fill(0))
    corners.forEach(([f, k], i) => {
      uvs[f][k * 2] = places[i * 2]
      uvs[f][k * 2 + 1] = places[i * 2 + 1]
    })
    return { ...body, uvs }
  }
  return { ...laid, tightened }
}
