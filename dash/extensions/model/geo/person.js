// person.js: a human being as a body to begin from: a head, a bust, a figure, a hand or a foot, young or old, wide or thin, with its
// face drawn or calm and with folds, and far from human as well: what is long may be longer than anybody has it.
//
// The body is that of vendor/people.js, a mesh of four-cornered faces whose rows go round the eyes, the mouth and the limbs. Forms move
// its points; then it is cut to the part that is wanted, made finer as Catmull and Clark did, and folded along lines that lie on it. A
// place on it is a face of that mesh and where in the face, so that a name or a fold is where it was whatever its form is.
import { PUPILS, eyesOf } from './person/eyes.js'
import { Finer, trimmed } from './person/finer.js'
import { DRAWN, folded } from './person/folds.js'
import { PLACES, regionsOf } from './person/places.js'
import { drawn, hemmed, suited } from './person/suit.js'
import { teethOf } from './person/teeth.js'
import { WARPS, warped } from './person/warps.js'

const METRE = 1e-4 // of what lengths are in, in people.js
const YOUNG = 25 // years that the young bodies have, and the old ones
const OLD = 90
export const PARTS_OF = ['head', 'bust', 'figure', 'hand', 'foot']

// What people.js has a form for, and what of it says what. Each goes from -1 to 1 but where nothing is said of less.
export const FORMS = {
  'head wide': '', 'head tall': '', 'head deep': 'from front to back', 'head fat': '', 'head old': 'hanging, with hollows',
  'head angular': 'from round to square', 'head oval': 'from 0', 'head long': 'from 0', 'head diamond': 'from 0: wide at the cheekbones',
  'head pointed': 'from wide below to wide above', 'head back': 'how far the back of the head stands out', 'forehead tall': '', 'forehead round': '',
  'forehead forward': '', 'temples full': '', 'brows forward': '', 'brows high': '', 'brows slanted': 'the inner ends lower, as in anger',
  'eyes large': '', 'eyes high': '', 'eyes apart': '', 'eyes open': '', 'eyes open inside': '', 'eyes open outside': '', 'eye inner corners high': '',
  'eye outer corners high': '', 'eyes forward': 'from deep-set to bulging', 'eye sockets full': '', 'lid folds low': '', 'lid folds full': '',
  'lid folds slanted': '', 'eye inner folds': 'over the inner corners', 'eye bags': '', 'eye bags out': '', 'eye bags tall': '', 'cheek bones': '',
  'cheeks full': '', 'cheeks inner': '', 'cheeks high': '', 'nose long': '', 'nose wide': '', 'nose out': '', 'nose high': '', 'nose forward': '',
  'nose hump': '', 'nose straight to the brow': '', 'nose hooked': 'from hollow to hooked', 'nose tip high': '', 'nose tip wide': '',
  'nose base high': '', 'nose bridge wide': '', 'nose middle wide': '', 'nose wings wide': '', 'nostrils wide': '', 'nostrils high': '',
  'nostrils flared': '', 'nose full': '', 'nose flat': '', 'nose septum low': '', 'mouth wide': '', 'mouth tall': '', 'mouth out': '',
  'mouth high': '', 'mouth forward': '', 'mouth corners high': '', 'upper lip tall': '', 'upper lip full': '', 'upper lip wide': '',
  'lower lip tall': '', 'lower lip full': '', 'lower lip wide': '', "cupid's bow": '', 'philtrum': 'the groove under the nose', 'dimples': '',
  'smile folds': '', 'chin tall': '', 'chin wide': '', 'chin out': '', 'jaw forward': '', 'jaw low': '', 'jaw bones': '', 'chin cleft': '',
  'chin pointed': 'from 0', 'ears large': '', 'ears tall': '', 'ears deep': '', 'ears pointed': 'from 0', 'ears round': 'from 0',
  'ears square': 'from 0', 'ears three-cornered': 'from 0', 'ear lobes': '', 'ear rims': '', 'ears out': '', 'ears turned back': '', 'ears high': '',
  'ears forward': '', 'neck wide': '', 'neck deep': '', 'neck long': '', 'double chin': '', 'neck back': '', 'neck forward': '', 'chest wide': '',
  'chest deep': '', 'body long': '', 'shoulders over hips': '', 'chest muscle': '', 'back muscle': '', 'hips wide': '', 'hips deep': '',
  'waist high': '', 'belly': '', 'belly firm': '', 'upper arms muscle': '', 'upper arms fat': '', 'upper arms long': '', 'shoulders muscle': '',
  'lower arms muscle': '', 'lower arms fat': '', 'lower arms long': '', 'thighs muscle': '', 'thighs fat': '', 'thighs long': '', 'calves muscle': '',
  'calves fat': '', 'calves long': '', 'knock knees': '', 'hands large': '', 'fingers long': '', 'fingers thick': '', 'fingers apart': '',
  'feet large': '', 'feet wide': '', 'feet long': '',
  ...Object.fromEntries(Object.entries(WARPS).map(([name, { about }]) => [name, `from 0: ${about}`])),
}

// What a face does, each from 0 to 1.
export const DOES = {
  'eyes shut': '', 'eyes wide': '', 'eyes narrow': '', 'brows down': '', 'brows up': '', 'brows up inside': '', 'brows up outside': '',
  'nose wrinkled': '', 'nostrils open': '', 'nose down': '', 'nostrils narrow': '', 'mouth open': '', smile: '', grin: '', 'mouth drawn back': '',
  sneer: '', 'corners down': '', 'lips down': '', 'lips apart': '', 'lips pressed': '', 'lips up': '', pout: '', kiss: '', 'lips turned out': '',
  'neck tight': '',
}

export const WHO = { african: 'Africa', asian: 'Asia', european: 'Europe' }

let ready = null
let known = null

// human gives a promise of the body and all its forms, which are read once.
export const human = () => (ready ??= import('../vendor/people.js').then(unpacked).then((one) => (known = one)))

// theHuman is it, where human() was awaited before.
export function theHuman() {
  if (!known) throw new Error('the body of a person is not read yet')
  return known
}

async function unpacked({ TABLE, BYTES }) {
  const raw = Uint8Array.from(atob(BYTES), (one) => one.charCodeAt(0))
  const bytes = new Uint8Array(await new Response(new Response(raw).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
  let at = 0
  const numbers = (many) => {
    const out = new Int32Array(many)
    for (let i = 0; i < many; i++) {
      const n = bytes[at + i] + bytes[at + many + i] * 256
      out[i] = n & 1 ? -(n + 1) / 2 : n / 2
    }
    at += many * 2
    return out
  }
  const steps = (many, wide) => {
    const out = new Int32Array(many * wide)
    for (let k = 0; k < wide; k++) {
      let sum = 0
      numbers(many).forEach((n, i) => (out[i * wide + k] = sum += n))
    }
    return out
  }
  const { middle, half, points: many, faces } = TABLE
  const form = ([count, unit]) => {
    const which = new Int32Array(count)
    for (let i = 0, n = 0; i < many; i++) if (bytes[at + (i >> 3)] & (128 >> (i & 7))) which[n++] = i
    at += Math.ceil(many / 8)
    return { which, by: steps(count, 3).map((n) => n * unit) }
  }
  const out = { middle, half, many, points: steps(many, 3), faces: steps(faces, 4), bones: TABLE.bones, more: {} }
  for (const key of ['eye', 'upper', 'lower', 'tongue']) {
    const [from, own, count] = TABLE[key]
    out.more[key] = { from, many: own, faces: steps(count, 4).map((i) => i - from) }
  }
  const all = (list, read) => Object.fromEntries(Object.entries(list).map(([name, one]) => [name, read(one)]))
  out.forms = all(TABLE.forms, (ends) => ends.map((one) => one && form(one)))
  out.does = all(TABLE['faces of it'], form)
  out.bodies = all(TABLE.bodies, form)
  return both(out)
}

// both gives the body its right side too: a point of it has the number of its left one, and so many more.
function both(one) {
  const { middle, half, faces } = one
  const over = half - middle
  const all = new Int32Array(faces.length * 2)
  all.set(faces)
  for (let f = 0; f < faces.length; f += 4) for (let k = 0; k < 4; k++) {
    const i = faces[f + 3 - k]
    all[faces.length + f + k] = i < middle ? i : i + over
  }
  return { ...one, over, all, body: half + over }
}

const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore

// chance is a number from -1 to 1 that is always the same for the same seed and the same word.
function chance(seed, word) {
  let h = 2166136261 ^ (seed * 7919)
  for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 31 - 1
}

// amounts says how much of each form is in a person: [form, left, right].
function amounts(of, { age, feminine, weight, muscle, descent, form, face, uneven, seed }) {
  const out = []
  const add = (one, n, name = null) => {
    if (!one || !n) return
    // What bears the whole head or trunk is alike on both sides: a neck that is longer on one of them lays the head over.
    const by = name && uneven && !BEARS.test(name) ? chance(seed, name) * uneven : 0
    out.push([one, n * (1 + by), n * (1 - by)])
  }
  const old = clamp((age - YOUNG) / (OLD - YOUNG), 0, 1)
  for (const [sex, n] of [['male', 1 - feminine], ['female', feminine]]) { // prettier-ignore
    const own = (name, many) => add(of.bodies[name ? `${sex} ${name}` : sex], n * many)
    own('', 1)
    own('old', old)
    own(muscle > 0 ? 'strong' : 'weak', Math.abs(muscle))
    own(weight > 0 ? 'heavy' : 'thin', Math.abs(weight))
    const sum = descent ? Object.values(descent).reduce((all, one) => all + one, 0) : 0
    for (const who of ['african', 'asian']) own(who, sum ? (descent[who] ?? 0) / sum : 1 / 3)
  }
  for (const [name, n] of Object.entries(form ?? {})) {
    const ends = of.forms[name]
    if (!ends) continue
    const [low, high] = ends
    if (n < 0) add(low ?? high, low ? -n : n, name)
    else add(high, n, name)
  }
  for (const [name, n] of Object.entries(face ?? {})) add(of.does[name], n, `does ${name}`)
  // Nobody's halves are alike: a little of some forms, more on one side than on the other.
  if (uneven) {
    for (const name of UNEVEN) {
      const n = chance(seed, `own ${name}`) * uneven * 0.35
      const [low, high] = of.forms[name]
      const [left, right] = [n, -n]
      if (high) out.push([high, Math.max(left, 0), Math.max(right, 0)])
      if (low) out.push([low, Math.max(-left, 0), Math.max(-right, 0)])
    }
  }
  return out
}
const BEARS = /^(head|neck|does neck|double chin|body|shoulders over|chest|back|hips|waist|belly|thighs long|calves long)/
const UNEVEN = ['brows high', 'eyes open', 'eyes high', 'eyes large', 'cheeks full', 'mouth corners high', 'ears high', 'ears out', 'nose wings wide', 'eye bags', 'smile folds', 'cheek bones', 'lid folds low', 'jaw bones']

// formed is the body of a person in metres, both sides of it, as coarse as it comes, and its eyes, teeth and tongue.
export function formed(fields) {
  const of = theHuman()
  const { middle, half, many, over, body } = of
  const extra = many - half // of the eye of the left, both rows of teeth and the tongue
  const points = new Float64Array((body + extra) * 3)
  const eye = of.more.eye
  const right = new Float64Array(eye.many * 3) // the eye of the right, turned to the left
  const at = (i) => (i < half ? i : i + over)
  for (let i = 0; i < many; i++) for (let k = 0; k < 3; k++) points[at(i) * 3 + k] = of.points[i * 3 + k]
  for (let i = middle; i < half; i++) for (let k = 0; k < 3; k++) points[(i + over) * 3 + k] = of.points[i * 3 + k]
  for (let i = 0; i < eye.many * 3; i++) right[i] = of.points[eye.from * 3 + i]
  const near = 300 // from the middle to where a side has all of its own form
  for (const [{ which, by }, left, other] of amounts(of, fields)) {
    for (let n = 0; n < which.length; n++) {
      const i = which[n]
      const mean = (left + other) / 2
      const part = left === other ? 0 : soft(Math.abs(of.points[i * 3]) / near)
      const [l, r] = [mean + (left - mean) * part, mean + (other - mean) * part]
      for (let k = 0; k < 3; k++) {
        const d = by[n * 3 + k]
        points[at(i) * 3 + k] += d * l
        if (i >= middle && i < half) points[(i + over) * 3 + k] += d * r
        else if (i >= eye.from && i < eye.from + eye.many) right[(i - eye.from) * 3 + k] += d * r
      }
    }
  }
  for (let i = half; i < half + over; i++) points[i * 3] *= -1
  for (let i = 0; i < points.length; i++) points[i] *= METRE
  for (let i = 0; i < right.length; i += 3) for (let k = 0; k < 3; k++) right[i + k] *= k ? METRE : -METRE
  const skin = points.subarray(0, body * 3)
  warped(of, skin, fields)
  const rest = points.subarray(body * 3)
  const own = (key) => rest.subarray((of.more[key].from - half) * 3, (of.more[key].from - half + of.more[key].many) * 3)
  return { skin, eyes: { left: ballOf(own('eye')), right: ballOf(right) }, upper: own('upper'), lower: own('lower'), tongue: own('tongue') }
}

// ballOf is where an eye is, and its radius.
function ballOf(points) {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]] // prettier-ignore
  points.forEach((n, i) => {
    low[i % 3] = Math.min(low[i % 3], n)
    high[i % 3] = Math.max(high[i % 3], n)
  })
  const radius = (high[1] - low[1] + high[0] - low[0]) / 4
  return { middle: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, high[2] - radius * 1.085], radius: radius * 1.085 }
}

// standing says how what is left of a person is set down: on its foot, or on the place where it was cut, and as large as is wanted.
function standing(points, size) {
  let [low, high] = [Infinity, -Infinity]
  for (let i = 1; i < points.length; i += 3) {
    low = Math.min(low, points[i])
    high = Math.max(high, points[i])
  }
  return { down: low, scale: size ? size / (high - low) : 1 }
}

// person is the body of a person: what the shape of that name makes.
export function person(fields) {
  const { part, size, detail } = fields
  const of = theHuman()
  const { skin } = formed(fields)
  const cut = trimmed(of, part, skin)
  const stands = standing(cut.points, size)
  const set = (list) => {
    for (let i = 0; i < list.length; i++) list[i] = (list[i] - (i % 3 === 1 ? stands.down : 0)) * stands.scale
    return list
  }
  set(cut.points)
  const isWhole = part === 'figure'
  const regions = isWhole ? suited(of, cut, regionsOf(of, cut)) : regionsOf(of, cut)
  if (detail > 1) for (const name of DRAWN) if (name === 'folds' || fields.moles) regions.marks[name] = new Float64Array(cut.points.length / 3)
  const fine = new Finer(cut, regions.marks, regions.tags)
  fine.lay(of, cut.lies)
  for (let i = 0; i < detail; i++) fine.step()
  if (detail > 1) folded(of, fine, cut, fields, stands.scale)
  if (!isWhole) return fine.body()
  const inside = drawn(fine, size ? size / 1.7 : 1)
  return dressed(fields, hemmed(fine.body(), inside))
}

// inside gives what the head of a person holds, where and as large as it is in there: what has to be known of a point of the body to
// say where it is once it stands.
function inside(fields) {
  const made = formed(fields)
  const cut = trimmed(theHuman(), fields.part, made.skin)
  const { down, scale } = standing(cut.points, fields.size)
  return { made, cut, scale, set: ([x, y, z]) => [x * scale, (y - down) * scale, z * scale] }
}

// eyes are the eyes of a person, fields.person, where its matrix has them, or one alone.
export function eyes(fields) {
  if (!fields.person) return dressed(fields, eyesOf(fields, [{ middle: [0, 0, 0], radius: (fields.size ?? 0.024) / 2, side: 0 }]))
  const { made, cut, scale, set } = inside(fields.person)
  const size = fields.size ? fields.size / 2 : null
  return dressed(fields, placed(eyesOf(fields, [['left', 1], ['right', -1]].map(([name, side]) => ({ middle: set(made.eyes[name].middle), radius: size ?? made.eyes[name].radius * scale, side, ball: made.eyes[name] })), cut), fields.at)) // prettier-ignore
}

// teeth are the teeth, gums and tongue of a person. In a face with hollow cheeks the rows are as narrow as those leave them room.
export function teeth(fields) {
  const of = theHuman()
  const { made, cut, scale, set } = inside(fields.person ?? PLAIN)
  const narrow = Math.min(...[made.upper, made.lower].map((row) => roomFor(row, cut))) * fields.wide
  const all = (list) => {
    const out = new Float64Array(list.length)
    for (let i = 0; i < list.length; i += 3) out.set(set([list[i] * narrow, list[i + 1], list[i + 2]]), i)
    return out
  }
  const tongue = new Finer({ points: all(made.tongue), ...fourSided(of.more.tongue.faces), from: new Int32Array(of.more.tongue.faces.length / 4) }, {}, [null])
  for (let i = 0; i < fields.detail; i++) tongue.step()
  const out = teethOf(fields, { upper: all(made.upper), lower: all(made.lower) }, tongue.body())
  const back = outOfLips(out, cut, scale, -set([0, 0, 0])[1] / scale) * scale
  if (back) for (let i = 2; i < out.points.length; i += 3) out.points[i] -= back
  return dressed(fields, placed(out, fields.at))
}

// outOfLips is how far the rows have to go back for the lips of a face to lie over its gums, where there are lips before them: thin ones, or
// such as a grin draws tight. The gums that an open mouth shows have none.
const OVER = 0.0012 // of a lip lies over them at the least
const DEEP = 0.011 // what is so much further back than a gum is no lip, but the back of the mouth
const MOST = 0.008 // further back they would not be seen
function outOfLips({ points: own, faces, tags }, { points, corners, starts }, scale, down) {
  const gums = [...new Set(faces.filter((_, f) => tags[f][0] === 'gums').flat())].map((i) => [own[i * 3] / scale, own[i * 3 + 1] / scale + down, own[i * 3 + 2] / scale])
  const wide = gums.reduce((most, [x]) => Math.max(most, Math.abs(x)), 0) * 0.65
  const front = gums.filter(([x]) => Math.abs(x) < wide)
  const [low, high] = [1, 1].map((_, k) => front.reduce((end, [, y]) => (k ? Math.max(end, y) : Math.min(end, y)), k ? -Infinity : Infinity))
  const first = front.reduce((most, [, , z]) => Math.max(most, z), -Infinity)
  const skin = front.map(() => -Infinity)
  const p = (c) => corners[c] * 3
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f] + 1; c + 1 < starts[f + 1]; c++) {
    const [a, b, d] = [p(starts[f]), p(c), p(c + 1)]
    const [ax, ay, bx, by, dx, dy] = [points[a], points[a + 1], points[b], points[b + 1], points[d], points[d + 1]]
    if (Math.max(ay, by, dy) < low || Math.min(ay, by, dy) > high || Math.min(ax, bx, dx) > wide || Math.max(ax, bx, dx) < -wide || Math.max(points[a + 2], points[b + 2], points[d + 2]) < first - 0.03) continue
    const twice = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax) // above 0 it looks to the front
    if (!(twice > 0)) continue
    front.forEach(([x, y], n) => {
      const u = ((x - ax) * (dy - ay) - (y - ay) * (dx - ax)) / twice
      const v = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / twice
      if (u >= 0 && v >= 0 && u + v <= 1) skin[n] = Math.max(skin[n], points[a + 2] * (1 - u - v) + points[b + 2] * u + points[d + 2] * v)
    })
  } // prettier-ignore
  const wants = front.map(([, , z], n) => (skin[n] > z - DEEP ? z + OVER - skin[n] : 0))
  return Math.min(Math.max(0, ...wants), MOST)
}

// roomFor is how wide a row of teeth may be for the cheeks to lie over its gums, as a part of how wide it is.
const GUM = 0.0062 // how far the gums go out from the middle of a row, and
const CHEEK = 0.0016 // how much of a cheek is over them at the least
const TIGHT = 0.55 // no row is narrower than that
function roomFor(row, { points, corners, starts }) {
  let [low, high, front, back, wide] = [Infinity, -Infinity, -Infinity, Infinity, 0]
  for (let i = 0; i < row.length; i += 3) {
    wide = Math.max(wide, Math.abs(row[i]))
    ;[low, high] = [Math.min(low, row[i + 1]), Math.max(high, row[i + 1])]
    ;[back, front] = [Math.min(back, row[i + 2]), Math.max(front, row[i + 2])]
  }
  const deep = front - back
  // Where a ray goes out to one side from the middle of the mouth, in the back two thirds of it: [height, how far forward, how wide the row is there].
  const rays = []
  for (const t of [0.05, 0.25, 0.45, 0.6]) for (const u of [0.15, 0.5, 0.85]) {
    const a = Math.acos(Math.min(t / 0.985, 1) ** (1 / 0.72))
    rays.push([low + (high - low) * u, back + deep * t, wide * 0.93 * Math.sin(a) ** 0.95])
  } // prettier-ignore
  const met = rays.flatMap(() => [Infinity, Infinity])
  const p = (c) => corners[c] * 3
  for (let f = 0; f + 1 < starts.length; f++) for (let c = starts[f] + 1; c + 1 < starts[f + 1]; c++) {
    const [a, b, d] = [p(starts[f]), p(c), p(c + 1)]
    const [ay, az, by, bz, dy, dz] = [points[a + 1], points[a + 2], points[b + 1], points[b + 2], points[d + 1], points[d + 2]]
    const twice = (by - ay) * (dz - az) - (bz - az) * (dy - ay) // above 0 it looks to +x
    if (!twice) continue
    rays.forEach(([y, z], n) => {
      const u = ((by - ay) * (z - az) - (bz - az) * (y - ay)) / twice
      const v = ((y - ay) * (dz - az) - (z - az) * (dy - ay)) / twice
      if (u < 0 || v < 0 || u + v > 1) return
      const x = points[a] * (1 - u - v) + points[b] * v + points[d] * u
      // What looks away from the middle is the outside of a cheek, and the first of it: an ear may hang further out.
      if (twice > 0 && x > 0) met[n * 2] = Math.min(met[n * 2], x)
      if (twice < 0 && x < 0) met[n * 2 + 1] = Math.min(met[n * 2 + 1], -x)
    })
  } // prettier-ignore
  const parts = met.map((x, i) => (Number.isFinite(x) ? (x - GUM - CHEEK) / rays[i >> 1][2] : 1))
  return Math.min(Math.max(Math.min(...parts), TIGHT), 1)
}

const PLAIN = { part: 'head', size: null, age: 30, feminine: 0.5, weight: 0, muscle: 0, descent: null, form: null, face: null, uneven: 0, seed: 1 }
const fourSided = (faces) => ({ corners: Uint32Array.from(faces), starts: Uint32Array.from({ length: faces.length / 4 + 1 }, (_, f) => f * 4) })

// dressed has each face be of what its piece is made of.
const dressed = ({ pieces }, of) => (pieces ? { ...of, looks: of.tags.map((tags) => pieces[tags?.[0]] ?? null) } : of)

// placed has a body stand where a matrix has it: that of the person, in the place of the object that the eyes are.
function placed(of, m) {
  if (!m) return of
  const p = of.points
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i], p[i + 1], p[i + 2]]
    for (let k = 0; k < 3; k++) p[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]
  }
  return of
}

// placesOf says where the named places of a person are: { name: { at, out } }, out being where the skin looks.
export function placesOf(fields) {
  const of = theHuman()
  const { skin, eyes } = formed(fields)
  const cut = trimmed(of, fields.part, skin)
  const stands = standing(cut.points, fields.size)
  // As it was cut, and turned for a hand.
  for (const [i, at] of cut.index) for (let k = 0; k < 3; k++) skin[i * 3 + k] = cut.points[at * 3 + k]
  const out = {}
  for (const [name, spot] of Object.entries(PLACES(of))) {
    const face = cut.was.get(spot.face)
    if (face === undefined) continue
    const { at, out: way } = onFace(skin, of.all, spot)
    out[name] = { at: at.map((n, k) => (n - (k === 1 ? stands.down : 0)) * stands.scale), out: way }
  }
  // An eye is no skin: its place is the front of its ball.
  if (out['left upper lid']) for (const [side, { middle, radius }] of Object.entries(eyes)) out[`${side} eye`] = { at: [middle[0], middle[1] - stands.down, middle[2] + radius].map((n) => n * stands.scale), out: [0, 0, 1] }
  return out
}

// onFace is a place of a face of the body: { at, out }.
export function onFace(points, faces, { face, u, v }) {
  const c = [0, 1, 2, 3].map((k) => [0, 1, 2].map((j) => points[faces[face * 4 + k] * 3 + j]))
  const mix = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v]
  const at = [0, 1, 2].map((j) => mix.reduce((sum, n, k) => sum + n * c[k][j], 0))
  const [a, b] = [[2, 0], [3, 1]].map(([p, q]) => [0, 1, 2].map((j) => c[p][j] - c[q][j])) // prettier-ignore
  const way = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const long = Math.hypot(...way) || 1
  return { at, out: way.map((n) => n / long) }
}

export { PUPILS }
