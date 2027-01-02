// warps.js: forms that nobody has, for creatures: long ears that point, noses that hang, brows that stand out. They move what the forms
// of people.js have made, smoothly, and by where a point is on the plain body, so that a fold or a name stays with it.

const DM = 1e-3
const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore

export const WARPS = {
  'ears drawn out': { max: 4, about: 'draws the ears out to long points, sideways and back' },
  'ears drawn up': { max: 4, about: 'draws the ears out to long points, upwards' },
  'nose drawn out': { max: 4, about: 'draws the nose out to the front' },
  'nose drawn down': { max: 4, about: 'has the nose hang down over the mouth' },
  'chin drawn out': { max: 3, about: 'draws the chin out to a point' },
  'brow ridge': { max: 3, about: 'has the bone over the eyes stand out' },
  'skull long': { max: 3, about: 'draws the skull out to the back and up' },
} // prettier-ignore

// warped moves the points of a body by the forms above that a person has.
export function warped(of, skin, { form }) {
  const own = Object.entries(form ?? {}).filter(([name, n]) => WARPS[name] && n)
  for (const [name, n] of own) MOVES[name.startsWith('ears') ? 'ears' : name](of, skin, n, name)
}

// each goes through the points of a body: on the plain one each is at p, in tenths of a metre and as on the left, and side is 1 or -1.
function each(of, work) {
  for (let i = 0; i < of.body; i++) {
    const k = i < of.half ? i : i - of.over
    work(i, [of.points[k * 3] * DM, of.points[k * 3 + 1] * DM, of.points[k * 3 + 2] * DM], i < of.half ? 1 : -1, k)
  }
}

// turnFrom is the turn that takes one frame to another: { axis, angle }; about turns a point by one.
function turnFrom(from, to) {
  const m = [0, 1, 2].map((r) => [0, 1, 2].map((c) => from.reduce((sum, one, k) => sum + to[k][r] * one[c], 0)))
  const angle = Math.acos(clamp((m[0][0] + m[1][1] + m[2][2] - 1) / 2, -1, 1))
  return { axis: unit([m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]]), angle }
}
function about(p, axis, angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  const over = cross(axis, p)
  const along = dot(axis, p) * (1 - c)
  return p.map((n, k) => n * c + over[k] * s + axis[k] * along)
}

const unit = (v) => { const long = Math.hypot(...v); return v.map((n) => n / long) } // prettier-ignore
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// An ear has a root, a way in which it is long, and one that its hollow looks; drawn out, it has others.
const ROOT = [0.7, 7.05, 0.62]
const frame = (long, look) => { const l = unit(long); const w = unit(cross(look, l)); return [l, w, cross(l, w)] } // prettier-ignore
const EAR = frame([0.1, 0.27, -0.24], [0.86, 0, 0.5])
const DRAWN = { 'ears drawn out': frame([1, 0.5, -0.34], [0.12, 0.1, 1]), 'ears drawn up': frame([0.3, 1, -0.2], [0.75, 0, 0.65]) }

const MOVES = {
  ears(of, skin, n, name) {
    // How much of an ear a point is, is how far it goes when ears are made to stand out.
    const { which, by } = of.forms['ears out'][1]
    const far = (i) => Math.hypot(by[i * 3], by[i * 3 + 1], by[i * 3 + 2])
    let most = 0
    for (let i = 0; i < which.length; i++) most = Math.max(most, far(i))
    const to = DRAWN[name]
    const turned = turnFrom(EAR, to)
    const own = []
    const root = [0, 0, 0]
    let many = 0
    let long = 0
    which.forEach((k, i) => {
      if (k >= of.half || k < of.middle) return
      const p = [0, 1, 2].map((j) => of.points[k * 3 + j] * DM)
      const part = soft((far(i) / most) / 0.5)
      if (part < 0.5 && Math.hypot(p[0] - ROOT[0], p[1] - ROOT[1], p[2] - ROOT[2]) < 0.2) {
        many++
        for (let j = 0; j < 3; j++) root[j] += skin[k * 3 + j]
      }
      own.push([k, part])
    })
    for (let j = 0; j < 3; j++) root[j] /= Math.max(many, 1)
    const local = (i, side) => [skin[i * 3] * side - root[0], skin[i * 3 + 1] - root[1], skin[i * 3 + 2] - root[2]]
    for (const [k] of own) long = Math.max(long, dot(local(k, 1), EAR[0]))
    for (const [k, part] of own) for (const side of [1, -1]) {
      const i = side > 0 ? k : k + of.over
      const p = local(i, side)
      const t = clamp(dot(p, EAR[0]) / long, 0, 1)
      // It gets longer towards its tip, and narrower, and turns to where it points.
      const more = part * long * n * 1.35 * t ** 1.3
      const wide = (1 + 0.35 * Math.min(n, 1.5) * part * t * (1 - t) * 4) * (1 - part * Math.min(n, 1) * 0.94 * t ** 2.2)
      const [a, b, c] = [dot(p, EAR[0]) + more, dot(p, EAR[1]) * wide, dot(p, EAR[2]) * (0.4 + 0.6 * wide)]
      const q = about([0, 1, 2].map((j) => a * EAR[0][j] + b * EAR[1][j] + c * EAR[2][j]), turned.axis, turned.angle * part * Math.min(n * 1.4, 1))
      q[1] += more * t * 0.12
      skin[i * 3] = (root[0] + q[0]) * side
      skin[i * 3 + 1] = root[1] + q[1]
      skin[i * 3 + 2] = root[2] + q[2]
    }
  },
  'nose drawn out': (of, skin, n) => nose(of, skin, n, 0.034, -0.006, 0.5),
  'nose drawn down': (of, skin, n) => nose(of, skin, n, 0.014, -0.022, 0.34),
  'chin drawn out': (of, skin, n) => each(of, (i, p) => {
    const part = ball(p, [0, 6.28, 1.5], 0.06, 0.5)
    skin[i * 3] *= 1 - 0.14 * Math.min(n, 2) * part
    skin[i * 3 + 1] -= n * 0.012 * part
    skin[i * 3 + 2] += n * 0.02 * part * part
  }),
  'brow ridge': (of, skin, n) => each(of, (i, p) => {
    const part = Math.max(ball(p, [0.3, 7.47, 1.44], 0.05, 0.2), ball(p, [0.12, 7.44, 1.5], 0.04, 0.17), ball(p, [0.46, 7.44, 1.32], 0.03, 0.17))
    skin[i * 3 + 1] -= n * 0.0016 * part
    skin[i * 3 + 2] += n * 0.0075 * part
  }),
  'skull long': (of, skin, n) => each(of, (i, p) => {
    const part = soft((p[1] - 7.5) / 1.1) * soft((1.35 - p[2]) / 1.5)
    skin[i * 3 + 1] += n * 0.03 * part
    skin[i * 3 + 2] -= n * 0.045 * part
  }),
} // prettier-ignore

const ball = (p, [x, y, z], whole, ends) => 1 - soft((Math.hypot(p[0] - x, p[1] - y, p[2] - z) - whole) / (ends - whole))

// nose moves the nose by how much of it a point is: its tip wholly, its wings and nostrils by the part `wings` of that and as they are, and
// its bridge the less the nearer it is to the brow. Where it stands on the face nothing moves.
function nose(of, skin, n, out, down, wings) {
  each(of, (i, p) => {
    if (p[1] > 7.45 || p[1] < 6.72 || p[2] < 1.34 || p[0] > 0.3) return
    const own = soft((p[2] - 1.35) / 0.13) * soft((p[1] - 6.73) / 0.1) * (1 - soft((p[0] - 0.15) / 0.13))
    if (!own) return
    const tip = soft((p[2] - 1.52) / 0.15)
    const t = clamp((7.42 - p[1]) / 0.44, 0, 1) // from the brow to the tip
    const bridge = out > 0.02 ? Math.sin((t * Math.PI) / 2) ** 1.5 : t * t * (1.6 - 0.6 * t)
    const far = own * bridge * (wings + (1 - wings) * tip) * n
    skin[i * 3 + 1] += far * down
    skin[i * 3 + 2] += far * out
    skin[i * 3] *= 1 + Math.min(n, 2) * 0.14 * own * bridge
  })
}
