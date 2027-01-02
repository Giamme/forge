// sheets.js: along which lines the body of a person is cut open to lie flat on a picture: its face and its scalp, the front and the back of
// its ears, its neck, its trunk, its limbs and its hands, each in one piece. A cut runs where nobody looks first: behind the ears, down the
// sides of the limbs, within the lips.
import { Piece, Shell } from '../charts.js'
import { unfolded } from '../unfold.js'
import { MIDDLE, SIDED, spotAt } from './places.js'

const DM = 1e-3
// What each piece grows from, by names of places or by where they are on the plain body (places.js): first those that go over the middle,
// then those that are there on both sides.
const SHEETS = {
  face: ['tip of the nose', 'forehead', 'between the brows', 'chin', 'upper lip', 'lower lip', 'cheek', 'cheekbone', 'brow', 'temple', 'hollow of the cheek', 'jaw', 'lower lid', 'upper lid', 'hairline', [0.45, 7.95]],
  scalp: ['crown', 'back of the head', [0, 8.2, 0], [0.5, 8.2, 0.1], [0.5, 7.6, -0.2], [0, 7, -0.35]],
  'roof of the mouth': [[0, 6.85, 0.6], [0.2, 6.8, 0.8], [0.05, 6.72, 1.38], [0.2, 6.68, 1.3]],
  'floor of the mouth': [[0, 6.35, 0.6], [0.2, 6.4, 0.8], [0.05, 6.45, 1.38], [0.2, 6.5, 1.3]],
  throat: ['throat', 'under the chin', [0.3, 5.9, 0.6], [0.3, 6.2, 0.9], [0.2, 5.6, 0.7]],
  nape: ['nape', [0.35, 5.9, -0.1], [0.3, 6.2, -0.15]],
  front: ['breastbone', 'navel', 'collarbone', [0.8, 4.2, 1], [0.8, 3, 0.9], [0.8, 1.9, 0.8], [0.6, 0.6, 0.9], [1.1, 1.2, 0.6]],
  back: ['middle of the back', 'small of the back', [0.8, 4.6, -0.6], [0.8, 3, -0.6], [0.8, 1.6, -0.5], [0.8, 0.4, -0.8], [1.2, 0.6, -0.5], [0.5, 5.3, -0.4]],
}
const PAIRS = {
  'front of the ear': ['hollow of the ear', 'lobe of the ear', [0.83, 7.3, 0.5]],
  'back of the ear': [[0.78, 7.15, 0.28], [0.8, 7.3, 0.3]],
  'inside of the nostril': [[0.1, 6.93, 1.4], [0.1, 6.98, 1.3]],
  'behind the lids': [[0.31, 7.38, 1.3], [0.31, 7.18, 1.3], [0.2, 7.28, 1.3], [0.43, 7.28, 1.27]],
  'front of the arm': ['inside of the elbow'], 'back of the arm': ['elbow'],
  'palm': ['palm', [4.35, 1.75, 2.6]], 'back of the hand': ['back of the hand', [4.75, 1.9, 2.4]],
  'front of the leg': ['knee', 'shin', [1.3, 0, 0.9]], 'back of the leg': ['back of the knee', 'calf', [2.3, -6.6, -0.5]],
  'top of the foot': ['top of the foot', [2.2, -7.9, 1.6]], 'sole': ['sole', [2.2, -8.1, 1.4], [2.2, -8.15, -0.3]],
}
// Along a limb the two sides of it grow from both sides of its bones: [front, back, the joints, how far beside them, which way].
const LIMBS = [
  ['front of the arm', 'back of the arm', ['l-shoulder', 'l-elbow', 'l-hand'], 0.35, [-0.35, -0.42, 0.84]],
  ['front of the leg', 'back of the leg', ['l-upper-leg', 'l-knee', 'l-ankle'], 0.6, [0, 0, 1]],
  ...[1, 2, 3, 4, 5].map((n) => ['palm', 'back of the hand', [1, 2, 3, 4].map((k) => `l-finger-${n}-${k}`), 0.1, n === 1 ? [-0.5, -0.5, -0.7] : [-0.9, -0.3, 0.1]]),
  ...[1, 2, 3, 4, 5].map((n) => ['sole', 'top of the foot', (n === 1 ? [1, 2, 3] : [1, 2, 3, 4]).map((k) => `l-toe-${n}-${k}`), 0.12, [0, -1, 0]]),
]
const TURN = 4 // how much longer a way is that goes round a corner

let known = null
let sided = 0 // how many pieces there are, those of the right side left out
const METRE = 1e-4 // of what lengths are in, in people.js
// sheetsOf gives each face of a body (all of both()) the number of the piece that it is of.
export function sheetsOf(of) {
  if (known) return known
  const many = of.faces.length / 4
  const at = (i) => [of.points[i * 3] * DM, of.points[i * 3 + 1] * DM, of.points[i * 3 + 2] * DM]
  const middles = []
  const looks = []
  const beside = Array.from({ length: many }, () => [])
  const edges = new Map()
  for (let f = 0; f < many; f++) {
    const own = [0, 1, 2, 3].map((k) => of.faces[f * 4 + k])
    const p = own.map(at)
    middles.push([0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k] + p[3][k]) / 4))
    const [u, v] = [p[2].map((n, k) => n - p[0][k]), p[3].map((n, k) => n - p[1][k])]
    const look = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const long = Math.hypot(...look) || 1
    looks.push(look.map((n) => n / long))
    own.forEach((a, k) => {
      const b = own[(k + 1) & 3]
      const key = a < b ? a * of.half + b : b * of.half + a
      if (!edges.has(key)) return void edges.set(key, f)
      const g = edges.get(key)
      const far = Math.hypot(...middles[f].map((n, j) => n - middles[g][j])) * (1 + TURN * (1 - looks[f].reduce((sum, n, j) => sum + n * looks[g][j], 0)))
      beside[f].push([g, far])
      beside[g].push([f, far])
    })
  }
  const all = { ...SHEETS, ...Object.fromEntries(Object.entries(PAIRS).map(([name, list]) => [name, list.slice()])) }
  for (const [front, back, joints, wide, way] of LIMBS) {
    for (let j = 1; j < joints.length; j++) for (const t of [0.15, 0.5, 0.85]) {
      const [a, b] = [of.bones[joints[j - 1]], of.bones[joints[j]]]
      const on = a.map((n, k) => n + (b[k] - n) * t)
      all[front].push(on.map((n, k) => n + way[k] * wide))
      all[back].push(on.map((n, k) => n - way[k] * wide))
    }
  }
  const names = Object.keys(all)
  sided = names.length
  const seeds = Object.values(all)
  const away = new Float64Array(many).fill(Infinity)
  const sheet = new Int16Array(many).fill(-1)
  // Whoever is nearest to a face has it: all grow at once, the nearest step first.
  const steps = Array.from({ length: 4096 }, () => [])
  const WIDE = 0.01
  const put = (f, n, far) => {
    if (far >= away[f]) return
    away[f] = far
    sheet[f] = n
    steps[Math.min(steps.length - 1, Math.floor(far / WIDE))].push(f)
  }
  seeds.forEach((list, n) => list.forEach((one) => put(spotAt(of, typeof one === 'string' ? MIDDLE[one] ?? SIDED[one] : one).face, n, 0)))
  for (let s = 0; s < steps.length; s++) for (const f of steps[s]) if (Math.floor(away[f] / WIDE) === s) for (const [g, far] of beside[f]) put(g, sheet[f], away[f] + far)
  known = new Int16Array(many * 2)
  const middle = Object.keys(SHEETS).length
  for (let f = 0; f < many; f++) {
    known[f] = sheet[f]
    known[f + many] = sheet[f] < middle ? sheet[f] : sheet[f] + names.length
  }
  return known
}

const laid = new Map()
// flatOf is how a piece of the plain body lies: a point of it -> two numbers, in metres, or null where it does not lie in one.
export function flatOf(of, sheet) {
  if (laid.has(sheet)) return laid.get(sheet)
  const sheets = sheetsOf(of)
  let out = null
  if (sheet >= sided) {
    // One of the right side is that of the left in a mirror.
    const left = flatOf(of, sheet - sided)
    out = left && new Map([...left].map(([i, [x, y]]) => [i < of.middle ? i : i + of.over, [-x, y]]))
  } else {
    const at = (i) => [0, 1, 2].map((k) => of.points[(i < of.half ? i : i - of.over) * 3 + k] * METRE * (k || i < of.half ? 1 : -1))
    const points = new Float64Array(of.body * 3)
    for (let i = 0; i < of.body; i++) points.set(at(i), i * 3)
    const tris = []
    for (let f = 0; f < sheets.length; f++) {
      if (sheets[f] !== sheet) continue
      const [a, b, c, d] = of.all.subarray(f * 4, f * 4 + 4)
      tris.push(a, b, c, a, c, d)
    }
    const shell = new Shell(points, Int32Array.from(tris))
    const piece = new Piece(shell, Array.from({ length: tris.length / 3 }, (_, t) => t))
    if (unfolded(piece)) out = new Map(piece.from.map((i, n) => [i, [piece.uv[n * 2], piece.uv[n * 2 + 1]]]))
  }
  laid.set(sheet, out)
  return out
}
