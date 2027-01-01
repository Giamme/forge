// parts.js: ready parts, as one buys them and screws them on: bolts, latches, hinges, handles, vents, lamps, gauges, feet. Each is
// one body of as many pieces as the real thing has, with its edges rounded, so that it holds up from near; with detail "low" it is
// the same thing of few faces.
//
// A part is fixed at its place with its back (z 0) and looks to the front (+z), its top up (+y). Its size is that of the real thing
// unless one says another: one number for its width, or [width, height], or all three. What is thin stays thin when it is stretched:
// k is how much larger than usual it is, and screws, rods and plates go by that.
//
// A piece may have a tag, such as grip or screws: the field pieces gives those another material than that of the object. wears is what
// they are made of as one buys it.
import { together, turnedOut } from './body.js'
import { RAD, SAME, clamp, determinant, matrixOf, moved, product, turnOf } from './vec.js'

const FULL = Math.PI * 2
const evenly = (n) => Array.from({ length: n }, (_, i) => i)

// ---- what the parts are put together with

// Kit gathers the pieces of a part. What it is given stands in the place that `at` has opened last.
class Kit {
  constructor({ fine, make, looks, large }) {
    Object.assign(this, { fine, make, looks, large, matrix: SAME, tag: null, pieces: [] })
  }

  // low says that it is to have few faces.
  get low() {
    return this.fine < 0.75
  }

  // round is how many sides a circle of a radius has here, and arc how many parts a bend is drawn in that has so many as usual.
  round = (radius) => (this.low ? clamp(Math.round(6.4 * this.fine * Math.sqrt((40 * radius) / this.large)), 6, 20) : clamp(Math.round(this.fine * 12.5 * Math.sqrt((40 * radius) / this.large)), 14, 160))
  arc = (usual) => Math.max(this.low ? 2 : 3, Math.round(usual * (this.low ? 0.4 : this.fine)))

  // finer has what is done within it only where the part is not of few faces.
  finer(work) {
    if (!this.low) work()
    return this
  }

  // as has the pieces made within it wear a tag.
  as(tag, work) {
    const before = this.tag
    this.tag = tag
    work()
    this.tag = before
    return this
  }

  // at has the pieces made within it stand elsewhere, turned by degrees about x, y and z.
  at(place, turn, work) {
    const before = this.matrix
    this.matrix = product(before, matrixOf(place, turnOf(turn), [1, 1, 1]))
    work()
    this.matrix = before
    return this
  }

  // mirrored has the pieces on the other side, across x or y, and both on either.
  mirrored(axis, work) {
    const before = this.matrix
    this.matrix = product(before, matrixOf([0, 0, 0], turnOf([0, 0, 0]), axis === 'x' ? [-1, 1, 1] : [1, -1, 1]))
    work()
    this.matrix = before
    return this
  }

  both(axis, work) {
    work()
    return this.mirrored(axis, work)
  }

  add(of) {
    const points = []
    for (let i = 0; i < of.points.length; i += 3) points.push(...moved(this.matrix, [of.points[i], of.points[i + 1], of.points[i + 2]]))
    const own = { points, faces: of.faces, uvs: null }
    const piece = determinant(this.matrix) < 0 ? turnedOut(own) : own
    const look = this.looks[this.tag] ?? null
    this.pieces.push({ ...piece, looks: piece.faces.map(() => look), tags: piece.faces.map(() => (this.tag ? [this.tag] : null)) })
    return this
  }

  // How a rounded edge is drawn. One that hardly shows is left sharp where there are to be few faces.
  edge = (bevel) => (this.low ? { bevel: bevel > this.large * 0.03 ? bevel : 0, bevelSteps: 1 } : { bevel, bevelSteps: this.fine > 1.5 ? 5 : 3 })

  box([w, h, d], [x, y, z], bevel = Math.min(w, h, d) * 0.18) {
    return this.at([x, y, z + d / 2], [0, 0, 0], () => this.add(this.make('box', { size: [w, h, d], ...this.edge(bevel) })))
  }

  // disc is a cylinder that lies along z, from z up; one with a wall is a ring.
  disc(radius, depth, [x, y, z], { bevel = Math.min(radius, depth) * 0.16, top = null, wall = 0 } = {}) {
    return this.at([x, y, z + depth / 2], [90, 0, 0], () => this.add(this.make('cylinder', { radius, height: depth, top, wall, detail: this.round(Math.max(radius, top ?? 0)) / 48, ...this.edge(bevel) })))
  }

  // bar is a cylinder that lies along x or y, about its middle.
  bar(radius, long, at, along = 'x', { bevel = radius * 0.2 } = {}) {
    return this.at(at, along === 'x' ? [0, 0, 90] : [0, 0, 0], () => this.add(this.make('cylinder', { radius, height: long, detail: this.round(radius) / 48, ...this.edge(bevel) })))
  }

  // lathe turns a profile about z: each of its points is [out from the middle, towards the front].
  lathe(said, [x, y, z] = [0, 0, 0], { bevel = 0 } = {}) {
    const isRing = said[0].every((n, i) => Math.abs(n - said.at(-1)[i]) < 1e-9)
    const profile = this.low && !isRing ? plainer(said, this.large * 0.03) : said
    return this.at([x, y, z], [90, 0, 0], () => this.add(this.make('lathe', { profile, bevel: this.low ? 0 : bevel, detail: this.round(Math.max(...profile.map(([out]) => out))) / 56 })))
  }

  // plate is an outline with a thickness, its back at z.
  plate(path, depth, [x, y, z] = [0, 0, 0], bevel = depth * 0.22) {
    return this.at([x, y, z + depth / 2], [0, 0, 0], () => this.add(this.make('extrude', { path, depth, detail: this.low ? 0.5 : this.fine, ...this.edge(bevel) })))
  }

  // wire is a round rod through places. bend is how far from each of its corners it begins to turn; without one it runs as a curve
  // through all of them, or straight from one to the next.
  wire(points, radius, { closed = false, smooth = true, round = true, bend = 0 } = {}) {
    const most = Math.max(...[radius].flat())
    const line = bend ? bent(points, bend, this.arc(6)) : points
    return this.add(this.make('tube', { points: line, radius, closed, smooth: smooth && !bend, round: round && !this.low, sides: this.low ? clamp(this.round(most), 5, 10) : 0, detail: clamp(this.round(most) / 20, 0.6, 3) }))
  }

  ball(radius, at, part = 1) {
    return this.at(at, [90, 0, 0], () => this.add(this.make('sphere', { radius, part, detail: this.round(radius) / 48 })))
  }

  // ring is a round rod that goes once round z.
  ring(radius, tube, [x, y, z]) {
    return this.at([x, y, z], [90, 0, 0], () => this.add(this.make('torus', { radius, tube, detail: clamp(this.round(radius) / 64, 0.3, 3) })))
  }

  // loops makes a skin over lists of as many points each, one after the other; the ends are closed.
  loops(list, { closed = true } = {}) {
    const n = list[0].length
    const points = list.flat(2)
    const faces = []
    for (let l = 0; l < list.length - 1; l++) for (let i = 0; i < n; i++) faces.push([l * n + i, l * n + ((i + 1) % n), (l + 1) * n + ((i + 1) % n), (l + 1) * n + i])
    if (closed) faces.push(evenly(n).map((i) => n - 1 - i), evenly(n).map((i) => (list.length - 1) * n + i))
    return this.add({ points, faces })
  }

  // another puts one part on another.
  another(name, size, at, turn = [0, 0, 0], more = {}) {
    const part = PARTS[name]
    const [w, h, d] = sizeOf(part, size)
    const large = this.large
    // A small thing on a large one has as many sides as shows there.
    this.large = Math.max(large * 0.35, w, h)
    this.at(at, turn, () => part.make(this, { w, h, d, k: kOf(part, [w, h]), count: null, open: 0, ...more }))
    this.large = large
    return this
  }

  // screws are left out of a body of few faces: those of a light version are in its picture.
  screws(name, size, places) {
    if (this.low) return this
    return this.as(this.tag ?? 'screws', () => places.forEach((at) => this.another(name, size, at.length > 2 ? at : [...at, 0])))
  }

  done = () => ({ ...together(this.pieces), crease: this.low ? 50 : 33 })
}

// ---- heads of bolts and screws

// A head with something sunk into it: its outside is a list of [radius, height] from the edge to the middle, and the recess the
// outline that is sunk: how far it is from the middle at an angle.
const RECESS = {
  hex: { out: (a, size) => size / 2 / Math.cos((((a / RAD) % 60) + 60) % 60 * RAD - 30 * RAD), at: () => evenly(6).map((i) => i * 60 * RAD) },
  cross: {
    out: (a, size) => {
      const [long, wide] = [size / 2, size * 0.13]
      const by = Math.abs(((((a / RAD + 45) % 90) + 90) % 90) - 45) * RAD
      return Math.tan(by) > wide / long ? wide / Math.sin(by) : long / Math.cos(by)
    },
    at: () => evenly(4).flatMap((i) => [i * 90 * RAD - Math.atan(0.26), i * 90 * RAD + Math.atan(0.26), (i * 90 + 45) * RAD]),
  },
  slot: {
    out: (a, size) => Math.min(size / 2 / Math.max(Math.abs(Math.cos(a)), 1e-6), (size * 0.085) / Math.max(Math.abs(Math.sin(a)), 1e-6)),
    at: () => [Math.atan(0.17), -Math.atan(0.17)].flatMap((a) => [a, a + Math.PI]),
  },
} // prettier-ignore

function headed(kit, outside, { kind, size, depth }) {
  const top = Math.max(...outside.map(([, z]) => z))
  const heightAt = (r) => {
    for (let i = 1; i < outside.length; i++) if (r >= outside[i][0]) return outside[i][1] + ((outside[i - 1][1] - outside[i][1]) * (r - outside[i][0])) / (outside[i - 1][0] - outside[i][0] || 1)
    return top
  }
  const n = kit.round(outside[0][0])
  if (kit.low || !kind) return kit.lathe([[0, 0], ...outside, ...(outside.at(-1)[0] > 0 ? [[0, outside.at(-1)[1]]] : [])])
  const { out, at } = RECESS[kind]
  const turns = [...new Set([...evenly(n * 2).map((i) => (i / n / 2) * FULL), ...at().map((a) => (a + FULL) % FULL)].map((a) => Number(a.toFixed(5))))].sort((a, b) => a - b)
  const circle = (r, z) => turns.map((a) => [Math.cos(a) * r, Math.sin(a) * r, z])
  const inner = Math.max(...turns.map((a) => out(a, size)))
  const sunk = (by, z) => turns.map((a) => [Math.cos(a) * out(a, size) * by, Math.sin(a) * out(a, size) * by, z ?? heightAt(out(a, size) * by)])
  return kit.loops([circle(outside[0][0], 0), ...outside.filter(([r]) => r > inner * 1.02).map(([r, z]) => circle(r, z)), sunk(1), sunk(0.96, top - depth * 0.94), sunk(0.8, top - depth)])
}

// hexed is a head or a nut with flat sides, whose corners are turned off to the front as they are on real ones.
function hexed(kit, across, height, at, { sides = 6, bore = 0, turn = 0 } = {}) {
  const flat = across / 2
  const steps = kit.low ? 1 : 6
  const turns = evenly(sides * steps).map((i) => (i / steps) * (360 / sides) * RAD)
  const out = (a) => flat / Math.cos((((a / RAD) % (360 / sides)) - 180 / sides) * RAD)
  const loop = (r, z) => turns.map((a) => [Math.cos(a) * r(a), Math.sin(a) * r(a), z(a)])
  const wide = flat * 0.95
  return kit.at(at, [0, 0, turn], () => kit.loops(kit.low ? [loop(out, () => 0), loop(out, () => height)] : [
    loop((a) => out(a) * 0.985, () => 0), loop(out, () => height * 0.05), loop(out, (a) => height - (out(a) - wide) * 0.7),
    loop(() => wide, () => height), ...(bore ? [loop(() => bore * 1.12, () => height), loop(() => bore, () => height * 0.9)] : [loop(() => flat * 0.72, () => height), loop(() => flat * 0.66, () => height * 0.95)]),
  ])) // prettier-ignore
}

// threaded is the end of a bolt, with its thread.
function threaded(kit, radius, long, [x, y, z]) {
  const pitch = radius * 0.34
  const turns = kit.low ? 0 : Math.min(24, Math.floor((long - pitch) / pitch))
  const line = [[0, 0], [radius, 0], ...evenly(turns).flatMap((i) => [[radius, i * pitch + pitch * 0.3], [radius * 0.87, i * pitch + pitch * 0.65]]), [radius, long - radius * 0.3], [radius * 0.72, long], [0, long]]
  return kit.lathe(line, [x, y, z])
}

// plainer leaves out of a line what is nearer than so much to a straight one (Douglas and Peucker).
function plainer(line, near) {
  if (line.length < 3) return line
  const [a, b] = [line[0], line.at(-1)]
  const long = Math.hypot(b[0] - a[0], b[1] - a[1])
  const off = ([x, y]) => (long > 1e-9 ? Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / long : Math.hypot(x - a[0], y - a[1]))
  let far = 1
  for (let i = 2; i < line.length - 1; i++) if (off(line[i]) > off(line[far])) far = i
  return off(line[far]) > near ? [...plainer(line.slice(0, far + 1), near).slice(0, -1), ...plainer(line.slice(far), near)] : [a, b]
}

// bent has a line of places turn round its corners instead of in them, from so far before each on.
function bent(points, by, steps) {
  return points.flatMap((p, i) => {
    const [a, b] = [points[i - 1], points[i + 1]]
    if (!a || !b) return [p]
    const to = (q) => {
      const way = q.map((n, k) => n - p[k])
      const long = Math.hypot(...way) || 1
      return p.map((n, k) => n + (way[k] * Math.min(by, long * 0.49)) / long)
    }
    const [from, on] = [to(a), to(b)]
    return evenly(steps + 1).map((j) => {
      const t = j / steps
      return p.map((n, k) => from[k] * (1 - t) ** 2 + n * 2 * t * (1 - t) + on[k] * t * t)
    })
  })
}

// ---- outlines

const r4 = (n) => Number(n.toFixed(6))
// rounded is the outline of a board with round corners, as SVG path data, about a place.
const rounded = (w, h, r, [x, y] = [0, 0]) => {
  const c = Math.min(r, w / 2, h / 2) * 0.999
  const [a, b] = [w / 2, h / 2]
  const to = (u, v) => `${r4(x + u)} ${r4(y + v)}`
  const arc = (u, v) => `A${r4(c)} ${r4(c)} 0 0 1 ${to(u, v)}`
  return `M${to(-a + c, -b)}L${to(a - c, -b)}${arc(a, -b + c)}L${to(a, b - c)}${arc(a - c, b)}L${to(-a + c, b)}${arc(-a, b - c)}L${to(-a, -b + c)}${arc(-a + c, -b)}Z`
}
const circled = (r, [x, y] = [0, 0]) => `M${r4(x + r)} ${r4(y)}A${r4(r)} ${r4(r)} 0 0 1 ${r4(x - r)} ${r4(y)}A${r4(r)} ${r4(r)} 0 0 1 ${r4(x + r)} ${r4(y)}Z`
const lined = (points) => `M${points.map((p) => p.map(r4).join(' ')).join('L')}Z`
const corners = (w, h) => [[-w, -h], [w, -h], [w, h], [-w, h]]
const arced = (radius, from, to, steps, at = [0, 0, 0]) => evenly(steps + 1).map((i) => {
  const a = (from + ((to - from) * i) / steps) * RAD
  return [at[0] + Math.cos(a) * radius, at[1] + Math.sin(a) * radius, at[2]]
}) // prettier-ignore

// ---- the parts

const screwed = 'steel'
const mm = (...list) => list.map((n) => n / 1000)

export const PARTS = {
  // ---- what holds things on

  'hex bolt': {
    group: 'Bolts and screws', usual: mm(16, 16, 9), tags: ['washer'], about: 'the head of a bolt with six sides, on its washer; as wide as from flat to flat',
    make(kit, { w, d }) {
      kit.as('washer', () => kit.disc(w * 0.66, d * 0.2, [0, 0, 0], { bevel: d * 0.05 }))
      hexed(kit, w, d * 0.8, [0, 0, d * 0.2], { turn: 12 })
    },
  },
  nut: {
    group: 'Bolts and screws', usual: mm(16, 16, 20), tags: ['washer', 'stud'], about: 'a nut on a washer, with the end of its bolt and the thread standing out',
    make(kit, { w, d }) {
      kit.as('washer', () => kit.disc(w * 0.66, d * 0.09, [0, 0, 0], { bevel: d * 0.02 }))
      hexed(kit, w, d * 0.5, [0, 0, d * 0.09], { bore: w * 0.29, turn: 20 })
      kit.as('stud', () => threaded(kit, w * 0.28, d * 0.55, [0, 0, d * 0.45]))
    },
  },
  'cap screw': {
    group: 'Bolts and screws', usual: mm(13, 13, 8), about: 'a high round head with a socket of six sides: machines, weapons, tools',
    make: (kit, { w, d }) => headed(kit, [[w * 0.48, 0], [w * 0.5, d * 0.05], [w * 0.5, d * 0.88], [w * 0.47, d * 0.97], [w * 0.43, d], [w * 0.3, d]], { kind: 'hex', size: w * 0.46, depth: d * 0.55 }),
  },
  'button screw': {
    group: 'Bolts and screws', usual: mm(14, 14, 4.5), about: 'a low round head with a socket of six sides',
    make: (kit, { w, d }) => headed(kit, [[w * 0.48, 0], [w * 0.5, d * 0.14], ...evenly(7).map((i) => [w * 0.5 * Math.cos((i + 1) * 9.5 * RAD) ** 0.9, d * (0.14 + 0.86 * Math.sin((i + 1) * 9.5 * RAD) ** 0.95)]), [w * 0.2, d]], { kind: 'hex', size: w * 0.36, depth: d * 0.7 }),
  },
  'pan screw': {
    group: 'Bolts and screws', usual: mm(8, 8, 3), about: 'a small screw with a round head and a cross in it: housings, plates, electronics',
    make: (kit, { w, d }) => headed(kit, [[w * 0.48, 0], [w * 0.5, d * 0.25], [w * 0.49, d * 0.5], [w * 0.45, d * 0.75], [w * 0.38, d * 0.92], [w * 0.31, d]], { kind: 'cross', size: w * 0.56, depth: d * 0.62 }),
  },
  'flat screw': {
    group: 'Bolts and screws', usual: mm(8, 8, 0.6), about: 'a screw that is sunk in, so that hardly more than its face shows, with a cross',
    make: (kit, { w, d }) => headed(kit, [[w * 0.5, 0], [w * 0.49, d * 0.7], [w * 0.46, d], [w * 0.34, d * 0.92]], { kind: 'cross', size: w * 0.56, depth: w * 0.2 }),
  },
  'slot screw': {
    group: 'Bolts and screws', usual: mm(8, 8, 3.2), about: 'a screw with one slot: old things, wood, brass, instruments',
    make: (kit, { w, d }) => headed(kit, [[w * 0.48, 0], [w * 0.5, d * 0.12], [w * 0.5, d * 0.66], [w * 0.485, d * 0.84], [w * 0.455, d]], { kind: 'slot', size: w * 0.88, depth: d * 0.55 }),
  },
  rivet: {
    group: 'Bolts and screws', usual: mm(10, 10, 4), about: 'a rivet with a round head: plates, aircraft, leather',
    make: (kit, { w, d }) => kit.lathe([[0, 0], ...[[0.5, 0], [0.5, 0.1], [0.46, 0.17], [0.44, 0.34], [0.38, 0.62], [0.28, 0.84], [0.15, 0.96], [0, 1]].map(([r, z]) => [r * w, z * d])]),
  },
  'blind rivet': {
    group: 'Bolts and screws', usual: mm(8, 8, 1.8), about: 'a flat rivet with a hole in its middle: sheet metal',
    make: (kit, { w, d }) => kit.lathe([[0, 0], ...[[0.5, 0], [0.5, 0.25], [0.44, 0.7], [0.3, 1], [0.2, 0.95], [0.185, 0.35], [0, 0.3]].map(([r, z]) => [r * w, z * d])]),
  },
  nail: {
    group: 'Bolts and screws', usual: mm(9, 9, 1.6), about: 'the head of a nail, hammered and not quite round: planks, boxes, old doors',
    make(kit, { w, d }) {
      const out = (a) => 1 + 0.06 * Math.sin(a * 2 + 0.6) + 0.045 * Math.sin(a * 3 + 2) + 0.03 * Math.sin(a * 5 + 1)
      const turns = evenly(kit.round(w / 2)).map((i) => (i / kit.round(w / 2)) * FULL)
      const loop = (r, z, lean = 0) => turns.map((a) => [Math.cos(a) * r * w * out(a), Math.sin(a) * r * w * out(a), d * (z + lean * Math.cos(a + 0.8))])
      kit.loops([loop(0.47, 0), loop(0.5, 0.35), loop(0.46, 0.72, 0.1), loop(0.3, 0.93, 0.07), loop(0.12, 0.98, 0.02)])
    },
  },
  eyebolt: {
    group: 'Bolts and screws', usual: mm(30, 44, 12), about: 'a ring on a collar, to lift or to tie something by; it stands out to the front',
    make(kit, { w, k }) {
      kit.disc(w * 0.34, 0.005 * k, [0, 0, 0]).disc(w * 0.22, 0.006 * k, [0, 0, 0.005 * k], { top: w * 0.16 })
      kit.at([0, 0, 0.008 * k + w * 0.46], [90, 0, 0], () => kit.ring(w * 0.37, w * 0.12, [0, 0, 0]))
    },
  },
  weld: {
    group: 'Bolts and screws', usual: mm(80, 7, 3), long: true, about: 'a seam of weld, as long as it is wide said: where two pieces of steel meet. count is how many ripples it has',
    make(kit, { w, h, d, count }) {
      const many = count ?? clamp(Math.round(w / (h * 0.42)), 3, 120)
      const steps = kit.low ? 1 : 5
      const round = kit.low ? 4 : 10
      const off = (i, n) => Math.sin(i * 12.9898 + n * 78.233) * 0.5
      const list = evenly(many * steps + 1).map((i) => {
        const t = i / steps
        const end = Math.min(1, Math.min(t, many - t) * 0.9 + 0.25)
        const wide = (h / 2) * (0.9 + 0.1 * Math.sin(t * 1.7 + 1) + 0.07 * off(Math.floor(t), 1)) * Math.sqrt(end)
        return evenly(round + 1).map((j) => {
          const a = (j / round) * Math.PI
          const into = (((t - 0.55 * Math.sin(a)) % 1) + 1) % 1
          return [-w / 2 + (w * t) / many, -Math.cos(a) * wide, Math.sin(a) ** 0.8 * d * Math.sqrt(end) * (0.72 + 0.28 * Math.sqrt(into))]
        })
      }) // prettier-ignore
      kit.loops(list.map((loop) => loop.slice().reverse()))
    },
  },

  // ---- what opens and shuts

  'toggle latch': {
    group: 'Latches and hinges', usual: mm(44, 96, 22), tags: ['bail', 'screws'], wears: { screws: screwed, bail: screwed }, about: 'the latch of a case: a lever with a bail that is hooked over a plate above the gap. The gap lies at two thirds of its height. open lifts the lever, 0 to 150',
    make(kit, { w, h, d, k, open }) {
      const thick = 0.0025 * k
      const pin = [0, -h * 0.02, d * 0.52]
      // below: a plate with two cheeks, and the lever between them
      kit.plate(rounded(w, h * 0.6, w * 0.1, [0, -h * 0.2]), thick)
      kit.both('x', () => kit.at([w * 0.41, 0, 0], [0, 90, 0], () => kit.plate(lined([[-thick * 0.5, -h * 0.34], [-d * 0.5, -h * 0.3], [-d * 0.74, -h * 0.06], [-d * 0.74, h * 0.02], [-d * 0.5, h * 0.06], [-thick * 0.5, h * 0.07]]), w * 0.05, [0, 0, -w * 0.025], w * 0.012)))
      kit.bar(d * 0.11, w * 0.94, pin)
      kit.at(pin, [-open, 0, 0], () => {
        kit.at([0, 0, -pin[2]], [0, 0, 0], () => {
          kit.at([0, 0, 0], [0, 90, 0], () => kit.plate(lined([[-d * 0.42, h * 0.07], [-d * 0.66, h * 0.065], [-d * 0.8, -h * 0.06], [-d * 0.8, -h * 0.28], [-d * 0.98, -h * 0.4], [-d * 0.92, -h * 0.43], [-d * 0.66, -h * 0.33], [-d * 0.6, -h * 0.1], [-d * 0.42, -h * 0.05]]), w * 0.7, [0, 0, -w * 0.35], w * 0.02))
          kit.finer(() => evenly(4).forEach((i) => kit.box([w * 0.5, h * 0.014, d * 0.06], [0, -h * (0.12 + i * 0.038), d * 0.79], h * 0.005)))
        })
      })
      // the bail, from the lever over the hook
      const [out, low, high] = [w * 0.29, -h * 0.02, h * 0.36]
      kit.as('bail', () => kit.at(pin, [-open * 0.16, 0, 0], () => kit.at([0, -pin[1], -pin[2]], [0, 0, 0], () => kit.wire([[-out, low, d * 0.66], [-out, high, d * 0.64], [out, high, d * 0.64], [out, low, d * 0.66]], 0.0018 * k, { bend: w * 0.13 }))))
      // above: the plate with its hook
      kit.plate(rounded(w * 0.86, h * 0.26, w * 0.1, [0, h * 0.365]), thick)
      kit.at([0, 0, 0], [0, 90, 0], () => kit.plate(lined([[-thick, h * 0.27], [-d * 0.4, h * 0.31], [-d * 0.52, h * 0.35], [-d * 0.52, h * 0.395], [-d * 0.78, h * 0.395], [-d * 0.78, h * 0.335], [-d * 0.56, h * 0.265], [-d * 0.2, h * 0.24], [-thick, h * 0.24]]), w * 0.42, [0, 0, -w * 0.21], w * 0.012))
      kit.screws('pan screw', 0.0055 * k, [[-w * 0.3, h * 0.44, thick], [w * 0.3, h * 0.44, thick], [-w * 0.3, -h * 0.44, thick], [w * 0.3, -h * 0.44, thick]])
    },
  },
  hasp: {
    group: 'Latches and hinges', usual: mm(100, 32, 24), tags: ['screws'], wears: { screws: screwed }, about: 'a hinged strap over a staple, for a padlock: doors, chests, sheds. The gap is left of its middle',
    make(kit, { w, h, d, k }) {
      const thick = 0.0025 * k
      kit.plate(rounded(w * 0.3, h, h * 0.12, [-w * 0.35, 0]), thick)
      kit.bar(d * 0.14, h * 0.96, [-w * 0.19, 0, d * 0.12], 'y')
      const slot = [w * 0.13, 0]
      kit.plate(`${rounded(w * 0.62, h * 0.72, h * 0.3, [w * 0.13, 0])}${rounded(w * 0.16, h * 0.3, h * 0.1, slot)}`, thick, [0, 0, d * 0.16])
      kit.plate(rounded(w * 0.34, h, h * 0.12, [slot[0], 0]), thick)
      kit.wire([[slot[0], -h * 0.14, 0], ...arced(h * 0.14, 180, 0, kit.arc(10)).map(([y, z]) => [slot[0], y, d * 0.75 + z]), [slot[0], h * 0.14, 0]], 0.0024 * k, { smooth: false })
      kit.screws('pan screw', 0.006 * k, [[-w * 0.43, h * 0.3, thick], [-w * 0.43, -h * 0.3, thick], [-w * 0.28, 0, thick]])
    },
  },
  padlock: {
    group: 'Latches and hinges', usual: mm(40, 62, 18), tags: ['shackle'], wears: { shackle: 'chrome' }, about: 'a padlock that hangs, its shackle above; its middle is that of the body',
    make(kit, { w, h, d, k }) {
      const body = h * 0.56
      kit.box([w, body, d], [0, -h * 0.22, 0], d * 0.22)
      kit.finer(() => kit.box([w * 1.015, body * 0.05, d * 1.02], [0, -h * 0.05, -d * 0.01], body * 0.015).box([w * 1.015, body * 0.05, d * 1.02], [0, -h * 0.39, -d * 0.01], body * 0.015))
      kit.disc(w * 0.16, d * 0.05, [0, -h * 0.22, d * 0.98]).as('shackle', () => kit.box([w * 0.05, w * 0.18, d * 0.02], [0, -h * 0.22, d * 1.03], 0))
      const [out, r] = [w * 0.31, 0.0036 * k]
      kit.as('shackle', () => kit.wire([[-out, -h * 0.02, d / 2], [-out, h * 0.2, d / 2], ...arced(out, 180, 0, kit.arc(16), [0, h * 0.5 - out - r, d / 2]), [out, h * 0.2, d / 2], [out, -h * 0.02, d / 2]], r, { smooth: false }))
    },
  },
  hinge: {
    group: 'Latches and hinges', usual: mm(64, 50, 10), long: true, tags: ['pin', 'screws'], wears: { pin: screwed, screws: screwed }, about: 'a butt hinge: as wide as its pin is long, which lies across, and as high as both leaves. count is how many knuckles it has; open turns the upper leaf',
    make(kit, { w, h, d, k, count, open }) {
      const thick = 0.002 * k
      const r = Math.min(d * 0.45, h * 0.13)
      const many = count ?? clamp(Math.round(w / (r * 2.6)) | 1, 3, 41)
      const leaf = (side) => {
        kit.plate(rounded(w, h / 2 - r * 0.6, h * 0.05, [0, side * (h / 4 + r * 0.3)]), thick)
        const row = clamp(Math.round(w / (0.02 * k)), 2, 30)
        kit.screws('flat screw', 0.006 * k, evenly(row).map((i) => [-w * 0.5 + (w * (i + 0.5)) / row, side * (h * 0.27 + r * 0.3) + (row > 2 && i % 2 ? side * h * 0.07 : -side * h * 0.02), thick]))
      }
      leaf(-1)
      kit.at([0, 0, r], [-open, 0, 0], () => kit.at([0, 0, -r], [0, 0, 0], () => leaf(1)))
      evenly(many).forEach((i) => kit.bar(r, (w / many) * 0.96, [-w / 2 + (w * (i + 0.5)) / many, 0, r], 'x', { bevel: r * 0.12 }))
      kit.as('pin', () => kit.bar(r * 0.55, w * 0.99, [0, 0, r]).both('x', () => kit.at([w / 2, 0, r], [0, 90, 0], () => kit.ball(r * 0.85, [0, 0, 0]))))
    },
  },
  'strap hinge': {
    group: 'Latches and hinges', usual: mm(260, 60, 14), tags: ['screws'], about: 'a long hinge for gates, barns and chests: its knuckle at the left, the strap to the right, with a spear at its end',
    make(kit, { w, h, d, k }) {
      const thick = 0.004 * k
      const at = (x) => -w / 2 + w * x
      kit.plate(`M${at(0.1)} ${r4(-h * 0.34)}L${at(0.72)} ${r4(-h * 0.17)}C${at(0.76)} ${r4(-h * 0.17)} ${at(0.77)} ${r4(-h * 0.42)} ${at(0.86)} ${r4(-h * 0.3)}C${at(0.93)} ${r4(-h * 0.2)} ${at(0.96)} ${r4(-h * 0.08)} ${at(1)} 0C${at(0.96)} ${r4(h * 0.08)} ${at(0.93)} ${r4(h * 0.2)} ${at(0.86)} ${r4(h * 0.3)}C${at(0.77)} ${r4(h * 0.42)} ${at(0.76)} ${r4(h * 0.17)} ${at(0.72)} ${r4(h * 0.17)}L${at(0.1)} ${r4(h * 0.34)}Z`, thick)
      kit.plate(rounded(w * 0.1, h, h * 0.08, [at(0.05) - w * 0.02, 0]), thick)
      evenly(3).forEach((i) => kit.bar(d * 0.48, h * 0.325, [at(0.1), h * (i - 1) * 0.335, d * 0.44], 'y', { bevel: d * 0.06 }))
      kit.screws('rivet', 0.011 * k, [[at(0.24), 0, thick], [at(0.44), 0, thick], [at(0.64), 0, thick], [at(0.86), 0, thick], [at(0.035), h * 0.34, thick], [at(0.035), -h * 0.34, thick]])
    },
  },

  'keyhole plate': {
    group: 'Latches and hinges', usual: mm(26, 52, 2.2), flat: true, tags: ['hole', 'nails'], wears: { hole: 'black plastic' }, about: 'an old plate with a keyhole, pinned on: chests, drawers, doors',
    make(kit, { w, h, d, k }) {
      kit.plate(`M0 ${r4(-h / 2)}C${r4(w * 0.16)} ${r4(-h * 0.42)} ${r4(w * 0.42)} ${r4(-h * 0.38)} ${r4(w * 0.36)} ${r4(-h * 0.2)}C${r4(w * 0.32)} ${r4(-h * 0.06)} ${r4(w * 0.56)} ${r4(h * 0.02)} ${r4(w * 0.5)} ${r4(h * 0.18)}C${r4(w * 0.45)} ${r4(h * 0.34)} ${r4(w * 0.16)} ${r4(h * 0.36)} 0 ${r4(h / 2)}C${r4(-w * 0.16)} ${r4(h * 0.36)} ${r4(-w * 0.45)} ${r4(h * 0.34)} ${r4(-w * 0.5)} ${r4(h * 0.18)}C${r4(-w * 0.56)} ${r4(h * 0.02)} ${r4(-w * 0.32)} ${r4(-h * 0.06)} ${r4(-w * 0.36)} ${r4(-h * 0.2)}C${r4(-w * 0.42)} ${r4(-h * 0.38)} ${r4(-w * 0.16)} ${r4(-h * 0.42)} 0 ${r4(-h / 2)}Z`, d * 0.8, [0, 0, 0], d * 0.3)
      kit.as('hole', () => kit.plate(`M${r4(-w * 0.06)} ${r4(h * 0.02)}L${r4(-w * 0.1)} ${r4(-h * 0.14)}L${r4(w * 0.1)} ${r4(-h * 0.14)}L${r4(w * 0.06)} ${r4(h * 0.02)}A${r4(w * 0.13)} ${r4(w * 0.13)} 0 1 1 ${r4(-w * 0.06)} ${r4(h * 0.02)}Z`, d * 0.12, [0, 0, d * 0.72], 0))
      kit.as('nails', () => kit.screws('nail', 0.004 * k, [[0, h * 0.36, d * 0.78], [0, -h * 0.38, d * 0.78]]))
    },
  },
  'pipe clamp': {
    group: 'Latches and hinges', usual: mm(54, 18, 27), tags: ['screws'], wears: { screws: screwed }, about: 'a saddle that holds a pipe or a cable to a wall, with a screw at each side; the pipe runs up and down through it, as thick as its depth is less 1.5 mm each way',
    make(kit, { w, h, d, k }) {
      const t = 0.0015 * k
      const r = Math.min(d / 2, w * 0.3)
      const line = (by, turn) => arced(r + by, 180, 0, kit.arc(16), [0, d - r - t, 0]).map(([x, y]) => [x, y]).slice()[turn ? 'reverse' : 'slice']()
      const side = [[-w / 2, 0], [-w / 2, t], [-r - t, t], ...line(t), [r + t, t], [w / 2, t], [w / 2, 0], [r, 0], ...line(0, true), [-r, 0]]
      kit.at([0, h / 2, 0], [90, 0, 0], () => kit.plate(lined(side.map(([x, z]) => [x, z])), h, [0, 0, 0], t * 0.3))
      kit.screws('pan screw', 0.006 * k, [[-(w / 2 + r + t) / 2, 0, t], [(w / 2 + r + t) / 2, 0, t]])
    },
  },

  // ---- what a hand takes hold of

  'bail handle': {
    group: 'Handles and knobs', usual: mm(140, 66, 20), tags: ['grip', 'screws'], wears: { grip: 'rubber', screws: screwed }, about: 'a handle that hangs from two pivots and swings out: cases, chests, tool boxes. open swings it, 0 to 90',
    make(kit, { w, h, d, k, open }) {
      const thick = 0.0025 * k
      const [r, out, top] = [0.0042 * k, w * 0.5 - 0.016 * k, h * 0.5 - 0.016 * k]
      kit.both('x', () => {
        kit.plate(rounded(0.032 * k, 0.032 * k, 0.005 * k, [out, top]), thick)
        kit.at([out, top, 0], [0, 90, 0], () => kit.plate(`M0 ${r4(-0.008 * k)}L${r4(-d * 0.45)} ${r4(-0.008 * k)}A${r4(0.008 * k)} ${r4(0.008 * k)} 0 0 0 ${r4(-d * 0.45)} ${r4(0.008 * k)}L0 ${r4(0.008 * k)}Z`, 0.009 * k, [0, 0, -0.0045 * k], 0.0015 * k))
        kit.screws('pan screw', 0.006 * k, [[out - 0.01 * k, top + 0.01 * k, thick], [out + 0.01 * k, top - 0.01 * k, thick], [out - 0.01 * k, top - 0.01 * k, thick], [out + 0.01 * k, top + 0.01 * k, thick]])
      })
      kit.at([0, top, d * 0.45], [-open, 0, 0], () => {
        const low = -(top + h * 0.5) + r * 2.2
        const ins = out - 0.011 * k
        kit.wire([[-out, 0, 0], [-ins, 0, 0], [-ins, low * 0.66, 0.001 * k], [-ins + w * 0.1, low, 0.003 * k], [ins - w * 0.1, low, 0.003 * k], [ins, low * 0.66, 0.001 * k], [ins, 0, 0], [out, 0, 0]], r, { bend: r * 3.2 })
        kit.as('grip', () => {
          kit.bar(r * 2, w * 0.46, [0, low, 0.003 * k])
          kit.finer(() => evenly(9).forEach((i) => kit.at([w * 0.05 * (i - 4), low, 0.003 * k], [0, 90, 0], () => kit.ring(r * 1.95, r * 0.34, [0, 0, 0]))))
        })
      })
    },
  },
  'bow handle': {
    group: 'Handles and knobs', usual: mm(130, 18, 40), tags: ['screws'], wears: { screws: screwed }, about: 'a fixed handle of round rod that stands out between two feet: doors, drawers, racks',
    make(kit, { w, h, d, k }) {
      const r = h * 0.32
      const out = w / 2 - h / 2
      kit.both('x', () => kit.disc(h * 0.5, 0.004 * k, [out, 0, 0]).disc(h * 0.38, 0.005 * k, [out, 0, 0.004 * k], { top: r * 1.05 }))
      kit.wire([[-out, 0, 0.004 * k], [-out, 0, d - r], [out, 0, d - r], [out, 0, 0.004 * k]], r, { bend: d * 0.42, round: false })
    },
  },
  'lever handle': {
    group: 'Handles and knobs', usual: mm(120, 50, 55), tags: ['screws'], wears: { screws: screwed }, about: 'the handle of a door, on a round rose, its lever to the right. open turns it down',
    make(kit, { w, h, d, k, open }) {
      const at = [-w / 2 + h / 2, 0]
      kit.disc(h / 2, 0.008 * k, [...at, 0], { bevel: 0.003 * k }).disc(h * 0.22, d * 0.72, [...at, 0.006 * k])
      kit.at([...at, 0], [0, 0, -open], () => kit.wire([[0, 0, d * 0.7], [h * 0.12, 0, d * 0.82], [w * 0.3, 0, d * 0.86], [w * 0.6, -h * 0.01, d * 0.85], [w - h * 0.62, -h * 0.03, d * 0.8]], [h * 0.19, h * 0.185, h * 0.16, h * 0.15, h * 0.14]))
      kit.screws('flat screw', 0.005 * k, [[at[0] - h * 0.34, 0, 0.0078 * k], [at[0] + h * 0.34, 0, 0.0078 * k]])
    },
  },
  'T handle': {
    group: 'Handles and knobs', usual: mm(70, 60, 42), about: 'a bar on a stem that one turns or pulls, on a round plate with a keyhole. open turns it',
    make(kit, { w, h, d, k, open }) {
      kit.disc(h * 0.5, 0.005 * k, [0, 0, 0]).disc(h * 0.3, 0.006 * k, [0, 0, 0.005 * k], { top: h * 0.24 })
      kit.at([0, 0, 0], [0, 0, -open], () => {
        kit.disc(h * 0.13, d * 0.7, [0, 0, 0.008 * k])
        kit.wire([[-w / 2 + h * 0.13, -h * 0.03, d * 0.84], [-w * 0.2, 0, d * 0.86], [0, 0, d * 0.87], [w * 0.2, 0, d * 0.86], [w / 2 - h * 0.13, -h * 0.03, d * 0.84]], [h * 0.12, h * 0.13, h * 0.16, h * 0.13, h * 0.12])
      })
    },
  },
  'hand wheel': {
    group: 'Handles and knobs', usual: mm(160, 160, 46), tags: ['nut'], wears: { nut: screwed }, about: 'the wheel of a valve or a hatch, on its stem. count is how many spokes it has',
    make(kit, { w, d, k, count }) {
      const many = count ?? 5
      const [r, rim] = [w * 0.055, w / 2 - w * 0.055]
      kit.disc(w * 0.07, d * 0.6, [0, 0, 0]).disc(w * 0.12, d * 0.42, [0, 0, d * 0.42], { bevel: w * 0.015 })
      kit.ring(rim, r, [0, 0, d - r])
      evenly(many).forEach((i) => kit.at([0, 0, 0], [0, 0, (i * 360) / many], () => {
        kit.wire([[w * 0.08, 0, d * 0.6], [w * 0.2, w * 0.012, d * 0.62], [w * 0.34, w * 0.012, d * 0.7], [rim, 0, d - r]], [w * 0.04, w * 0.03, w * 0.028, w * 0.034])
        kit.finer(() => kit.at([0, 0, 0], [0, 0, 180 / many], () => kit.ball(r * 1.12, [rim + r * 0.06, 0, d - r])))
      })) // prettier-ignore
      kit.as('nut', () => hexed(kit, w * 0.12, 0.007 * k, [0, 0, d * 0.84], { bore: w * 0.035 })).as('nut', () => threaded(kit, w * 0.034, d * 0.2, [0, 0, d * 0.84]))
    },
  },
  knob: {
    group: 'Handles and knobs', usual: mm(22, 22, 17), tags: ['line'], wears: { line: 'white plastic' }, about: 'a knob that one turns, with grooves for the fingers and a line that points. open turns it',
    make(kit, { w, d, count, open }) {
      const many = count ?? 18
      const n = many * (kit.low ? 1 : 6)
      const out = (a, by) => 1 - by * (0.5 + 0.5 * Math.cos(a * many)) ** 1.6
      const loop = (r, z, by = 0) => evenly(n).map((i) => [Math.cos((i / n) * FULL) * r * out((i / n) * FULL, by), Math.sin((i / n) * FULL) * r * out((i / n) * FULL, by), z])
      kit.disc(w * 0.5, d * 0.14, [0, 0, 0], { bevel: d * 0.04 })
      kit.at([0, 0, 0], [0, 0, -open], () => {
        const side = kit.low ? 0 : 0.07
        kit.loops([loop(w * 0.44, d * 0.12, side), loop(w * 0.43, d * 0.84, side), loop(w * 0.4, d * 0.95, side * 0.5), loop(w * 0.36, d), loop(w * 0.31, d), loop(w * 0.29, d * 0.965)])
        kit.as('line', () => kit.box([w * 0.045, w * 0.26, d * 0.03], [0, w * 0.24, d * 0.975], 0))
      })
    },
  },
  'star knob': {
    group: 'Handles and knobs', usual: mm(40, 40, 26), about: 'a knob with lobes, to clamp something by hand: jigs, tripods, covers. count is how many lobes',
    make(kit, { w, d, count }) {
      const many = count ?? 5
      const n = many * (kit.low ? 4 : 16)
      const loop = (r, z, by) => evenly(n).map((i) => {
        const a = (i / n) * FULL
        const out = r * (1 - by * (0.5 - 0.5 * Math.cos(a * many)) ** 0.8)
        return [Math.cos(a) * out, Math.sin(a) * out, z]
      }) // prettier-ignore
      kit.disc(w * 0.2, d * 0.5, [0, 0, 0])
      kit.loops([loop(w * 0.4, d * 0.42, 0.2), loop(w * 0.48, d * 0.47, 0.26), loop(w * 0.5, d * 0.56, 0.27), loop(w * 0.5, d * 0.86, 0.27), loop(w * 0.48, d * 0.94, 0.26), loop(w * 0.43, d * 0.98, 0.22), loop(w * 0.24, d, 0.02)])
    },
  },

  'ring handle': {
    group: 'Handles and knobs', usual: mm(56, 74, 16), tags: ['nails'], about: 'a ring that hangs from a boss on a round plate: old chests, gates, drawers. open lifts it, 0 to 90',
    make(kit, { w, h, d, k, open }) {
      const top = h / 2 - w * 0.3
      kit.lathe([[0, 0], [w * 0.3, 0], [w * 0.3, d * 0.08], [w * 0.26, d * 0.16], [w * 0.2, d * 0.18], [w * 0.14, d * 0.3], [0, d * 0.34]], [0, top, 0])
      kit.ball(w * 0.1, [0, top, d * 0.5])
      const [r, tube] = [w * 0.42, w * 0.05]
      kit.at([0, top, d * 0.5], [-open, 0, 0], () => kit.ring(r, tube, [0, -r + w * 0.02, 0]))
      kit.as('nails', () => kit.screws('nail', 0.006 * k, evenly(4).map((i) => [Math.cos((45 + i * 90) * RAD) * w * 0.235, top + Math.sin((45 + i * 90) * RAD) * w * 0.235, d * 0.15])))
    },
  },
  'door knob': {
    group: 'Handles and knobs', usual: mm(54, 54, 62), about: 'a round knob on a rose, for doors and cupboards; a small one is for a drawer',
    make: (kit, { w, d }) => kit.lathe([[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.05], [w * 0.45, d * 0.09], [w * 0.3, d * 0.11], [w * 0.2, d * 0.15], [w * 0.17, d * 0.24], [w * 0.17, d * 0.36], [w * 0.22, d * 0.43], [w * 0.36, d * 0.5], [w * 0.45, d * 0.6], [w * 0.47, d * 0.7], [w * 0.44, d * 0.82], [w * 0.34, d * 0.93], [w * 0.18, d * 0.985], [0, d]]),
  },
  hook: {
    group: 'Handles and knobs', usual: mm(22, 70, 46), tags: ['screws'], wears: { screws: screwed }, about: 'a hook on a plate, open to the top: coats, tools, straps',
    make(kit, { w, h, d, k }) {
      const r = w * 0.16
      kit.plate(rounded(w, h * 0.8, w * 0.48, [0, h * 0.1]), 0.003 * k)
      kit.wire([[0, h * 0.02, 0.001 * k], [0, -h * 0.16, d * 0.24], [0, -h * 0.42, d * 0.5], [0, -h * 0.3, d * 0.86], [0, -h * 0.02, d * 0.92]], [r, r * 1.05, r * 1.1, r, r * 0.9]).ball(r * 1.5, [0, h * 0.02, d * 0.92])
      kit.screws('flat screw', 0.0065 * k, [[0, h * 0.38, 0.0029 * k], [0, h * 0.17, 0.0029 * k]])
    },
  },
  'lashing ring': {
    group: 'Handles and knobs', usual: mm(58, 62, 14), tags: ['ring', 'screws'], wears: { screws: screwed }, about: 'a ring under a bridge on a plate, to tie a load to: crates, trucks, boats. open lifts the ring, 0 to 120',
    make(kit, { w, h, k, open }) {
      const t = 0.003 * k
      const r = Math.min(w, h) * 0.068
      kit.plate(rounded(w * 0.92, h * 0.46, w * 0.08, [0, h * 0.27]), t)
      const at = [0, h * 0.2, t + r * 1.05]
      kit.at([0, at[1] + h * 0.09, 0], [90, 0, 0], () => kit.plate(lined([[-w * 0.24, t * 0.5], [-w * 0.24, t * 1.2], [-w * 0.15, t * 2 + r * 2], [w * 0.15, t * 2 + r * 2], [w * 0.24, t * 1.2], [w * 0.24, t * 0.5]]), h * 0.18, [0, 0, 0], t * 0.5))
      kit.as('ring', () => kit.at(at, [-open, 0, 0], () => {
        const [a, low] = [w / 2 - r, -h * 0.7 + r]
        kit.wire([[-a * 0.9, 0, 0], ...arced(a, 180, 360, kit.arc(20), [0, low + a, 0]), [a * 0.9, 0, 0]], r, { closed: true, smooth: false })
      })) // prettier-ignore
      kit.screws('hex bolt', 0.009 * k, [[-w * 0.35, h * 0.38, t], [w * 0.35, h * 0.38, t]])
    },
  },

  // ---- what lets air, water and current through

  vent: {
    group: 'Vents and pipes', usual: mm(160, 90, 12), flat: true, tags: ['slats', 'dark', 'screws'], wears: { dark: 'black metal', screws: screwed }, about: 'a frame with slats that lean, dark behind them. count is how many slats',
    make(kit, { w, h, d, k, count }) {
      const rim = Math.min(0.012 * k, w * 0.16, h * 0.16)
      const [a, b] = [w - rim * 2, h - rim * 2]
      const many = count ?? clamp(Math.round(b / (0.0115 * k)), 2, 40)
      kit.plate(`${rounded(w, h, rim * 0.6)}${rounded(a, b, rim * 0.3)}`, d * 0.7)
      kit.as('dark', () => kit.box([a * 1.01, b * 1.01, d * 0.04], [0, 0, d * 0.02], 0))
      const wide = Math.min((b / many) * 1.15, d * 0.95)
      kit.as('slats', () => evenly(many).forEach((i) => kit.at([0, -b / 2 + (b * (i + 0.5)) / many, d * 0.42], [-48, 0, 0], () => kit.box([a * 1.005, wide * 0.16, wide], [0, 0, -wide / 2], wide * 0.06))))
      kit.screws('pan screw', Math.min(0.0055 * k, rim * 0.72), corners(w / 2 - rim / 2, h / 2 - rim / 2).map((at) => [...at, d * 0.69]))
    },
  },
  grille: {
    group: 'Vents and pipes', usual: mm(90, 90, 4), flat: true, tags: ['dark', 'screws'], wears: { dark: 'black metal', screws: screwed }, about: 'a plate with rows of round holes, dark behind: loudspeakers, cooling. count is how many holes stand side by side',
    make(kit, { w, h, d, k, count }) {
      const rim = Math.min(0.011 * k, w * 0.15, h * 0.15)
      const many = clamp(count ?? Math.round((w - rim * 2) / (0.0085 * k)), 2, 24)
      const step = (w - rim * 2) / many
      const rows = clamp(Math.floor((h - rim * 2 - step) / (step * 0.866)) + 1, 1, 40)
      const holes = evenly(rows).flatMap((j) => evenly(many - (j % 2)).map((i) => circled(step * 0.34, [(i - (many - 1 - (j % 2)) / 2) * step, (j - (rows - 1) / 2) * step * 0.866])))
      kit.plate(`${rounded(w, h, rim * 0.7)}${kit.low ? '' : holes.join('')}`, d * 0.8, [0, 0, 0], d * 0.14)
      kit.as('dark', () => kit.box([w - rim, h - rim, d * 0.1], [0, 0, 0.0002 * k], 0))
      kit.screws('pan screw', Math.min(0.0055 * k, rim * 0.7), corners(w / 2 - rim / 2, h / 2 - rim / 2).map((at) => [...at, d * 0.79]))
    },
  },
  fan: {
    group: 'Vents and pipes', usual: mm(120, 120, 26), tags: ['blades', 'dark', 'guard', 'screws'], wears: { blades: 'black plastic', dark: 'black metal', guard: 'chrome', screws: screwed }, about: 'a fan in a square frame, behind a guard of rings',
    make(kit, { w, h, d, k, count }) {
      const s = Math.min(w, h)
      const hole = s * 0.455
      kit.plate(`${rounded(s, s, s * 0.06)}${circled(hole)}`, d * 0.84, [0, 0, 0], d * 0.05)
      kit.as('dark', () => kit.disc(hole * 1.01, d * 0.06, [0, 0, d * 0.02], { bevel: 0 }))
      kit.as('blades', () => {
        kit.disc(s * 0.17, d * 0.5, [0, 0, d * 0.12])
        evenly(count ?? 7).forEach((i) => kit.at([0, 0, d * 0.36], [0, 0, (i * 360) / (count ?? 7)], () => {
          const list = evenly(kit.low ? 2 : 6).map((n, _, all) => {
            const t = n / (all.length - 1)
            const [r, wide, lean] = [s * (0.15 + 0.285 * t), s * (0.07 + 0.055 * t), (38 - 16 * t) * RAD]
            const mid = s * 0.05 * t * t
            return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [r, mid + a * wide * Math.cos(lean) - b * s * 0.004 * Math.sin(lean), a * wide * Math.sin(lean) * 0.8 + b * s * 0.004])
          })
          kit.loops(list)
        }))
      }) // prettier-ignore
      kit.as('guard', () => {
        evenly(5).forEach((i) => kit.ring(s * (0.1 + 0.085 * i), s * 0.0085, [0, 0, d * 0.93]))
        evenly(4).forEach((i) => kit.at([0, 0, d * 0.885], [0, 0, 45 + i * 90], () => kit.wire([[s * 0.09, 0, 0], [s * 0.5, 0, 0], [s * 0.565, 0, -d * 0.03]], s * 0.0085, { bend: s * 0.03 })))
      })
      kit.screws('pan screw', 0.008 * k, corners(s * 0.43, s * 0.43).map((at) => [...at, d * 0.84]))
    },
  },
  louvre: {
    group: 'Vents and pipes', usual: mm(70, 11, 6), long: true, tags: ['dark'], wears: { dark: 'black metal' }, about: 'a slot pressed out of sheet metal, open below; repeat has a row of them: hoods, housings, lockers. As long as its width says',
    make(kit, { w, h, d }) {
      const n = kit.arc(12)
      const rows = kit.arc(8)
      // It rises out of the sheet at its top and both ends, and stands open at its foot.
      const at = (u, v) => {
        const end = Math.min(1, (1 - Math.abs(u)) * (w / h) * 0.9)
        const up = Math.sin((1 - v) * 90 * RAD) ** 0.75
        return [(u * w) / 2, -h / 2 + h * v * (0.35 + 0.65 * Math.sqrt(end)), d * up * Math.sin(end * 90 * RAD) ** 0.8]
      }
      const ends = [...evenly(n).map((i) => -1 + (i / n) ** 1.6 * (h / w) * 1.6), ...evenly(3).map((i) => -1 + (h / w) * 1.6 + ((i + 0.5) / 3) * (2 - (h / w) * 3.2)), ...evenly(n).map((i) => 1 - ((n - 1 - i) / n) ** 1.6 * (h / w) * 1.6)]
      const t = Math.min(h, d) * 0.1
      kit.loops(ends.map((u) => {
        const up = evenly(rows + 1).map((j) => at(u, j / rows))
        return [...up.map(([x, y, z]) => [x, y - t * 0.4, Math.max(z - t, -0.0002)]).reverse(), ...up].reverse()
      }))
      kit.as('dark', () => kit.box([w - h * 1.1, h * 0.5, d * 0.02], [0, -h * 0.2, 0], 0))
    },
  },
  connector: {
    group: 'Vents and pipes', usual: mm(36, 36, 22), tags: ['insert', 'pins', 'screws'], wears: { insert: 'black plastic', pins: 'brass', screws: screwed }, about: 'a round socket with pins on a square flange: machines, military gear, stages. count is how many pins',
    make(kit, { w, d, k, count }) {
      const many = count ?? 7
      kit.plate(rounded(w, w, w * 0.1), d * 0.14)
      const [out, inn] = [w * 0.37, w * 0.31]
      const ribs = kit.low ? [] : evenly(6).flatMap((i) => [[out, d * (0.3 + i * 0.1)], [out * 0.955, d * (0.35 + i * 0.1)]])
      kit.lathe([[inn, d * 0.15], [out * 1.06, d * 0.13], [out * 1.06, d * 0.24], [out, d * 0.26], ...ribs, [out, d * 0.94], [out * 0.97, d], [inn * 1.03, d], [inn, d * 0.96], [inn, d * 0.15]])
      kit.as('insert', () => kit.disc(inn * 1.005, d * 0.42, [0, 0, d * 0.12], { bevel: w * 0.01 }).box([w * 0.07, w * 0.06, d * 0.3], [0, inn * 0.88, d * 0.5], 0))
      kit.as('pins', () => [...(many % 2 ? [[0, 0]] : []), ...evenly(many - (many % 2)).map((i) => [Math.cos((i / (many - (many % 2))) * FULL) * inn * 0.6, Math.sin((i / (many - (many % 2))) * FULL) * inn * 0.6])].forEach(([x, y]) => kit.disc(w * 0.032, d * 0.3, [x, y, d * 0.5], { bevel: w * 0.012 })))
      kit.screws('pan screw', 0.0045 * k, corners(w * 0.405, w * 0.405).map((at) => [...at, d * 0.14]))
    },
  },
  'cable gland': {
    group: 'Vents and pipes', usual: mm(24, 24, 60), tags: ['cable'], wears: { cable: 'rubber' }, about: 'where a cable comes out of a housing: a nut, a dome nut, and a stub of the cable that goes on to the front',
    make(kit, { w, d }) {
      hexed(kit, w, w * 0.22, [0, 0, 0])
      hexed(kit, w * 0.92, w * 0.42, [0, 0, w * 0.22], { turn: 9 })
      kit.lathe([[0, 0], [w * 0.44, 0], [w * 0.43, w * 0.12], [w * 0.36, w * 0.3], [w * 0.29, w * 0.36], [0, w * 0.36]], [0, 0, w * 0.62])
      kit.as('cable', () => kit.disc(w * 0.22, Math.max(d - w * 0.9, w * 0.1), [0, 0, w * 0.9], { bevel: 0 }))
    },
  },
  flange: {
    group: 'Vents and pipes', usual: mm(120, 120, 40), tags: ['bolts'], wears: { bolts: screwed }, about: 'the end of a pipe with a ring of bolts; the pipe goes on to the front. count is how many bolts',
    make(kit, { w, d, k, count }) {
      const many = count ?? 8
      const pipe = w * 0.29
      kit.disc(w * 0.5, 0.01 * k, [0, 0, 0], { bevel: 0.0015 * k }).disc(w * 0.495, 0.0018 * k, [0, 0, 0.0099 * k], { bevel: 0 }).disc(w * 0.5, 0.01 * k, [0, 0, 0.0116 * k], { bevel: 0.0015 * k })
      kit.disc(pipe * 1.14, 0.006 * k, [0, 0, 0.021 * k], { top: pipe }).disc(pipe, Math.max(d - 0.021 * k, 0.004 * k), [0, 0, 0.021 * k], { bevel: 0 })
      kit.as('bolts', () => evenly(many).forEach((i) => kit.another('nut', w * 0.1, [Math.cos(((i + 0.5) / many) * FULL) * w * 0.4, Math.sin(((i + 0.5) / many) * FULL) * w * 0.4, 0.0216 * k], [0, 0, i * 31])))
    },
  },
  'filler cap': {
    group: 'Vents and pipes', usual: mm(80, 80, 28), about: 'the cap of a tank, with grips round its edge and a bar to turn it by',
    make(kit, { w, d, count }) {
      const many = count ?? 24
      const n = many * (kit.low ? 1 : 6)
      const loop = (r, z, by = 0) => evenly(n).map((i) => {
        const a = (i / n) * FULL
        const out = r * (1 - by * clamp(0.5 - 0.75 * Math.cos(a * many), 0, 1))
        return [Math.cos(a) * out, Math.sin(a) * out, z]
      }) // prettier-ignore
      const by = kit.low ? 0 : 0.045
      kit.disc(w * 0.44, d * 0.3, [0, 0, 0], { bevel: d * 0.05 })
      kit.loops([loop(w * 0.48, d * 0.28, by), loop(w * 0.5, d * 0.34, by), loop(w * 0.5, d * 0.66, by), loop(w * 0.48, d * 0.73, by), loop(w * 0.43, d * 0.76), loop(w * 0.36, d * 0.76), loop(w * 0.34, d * 0.7)])
      kit.box([w * 0.62, w * 0.13, d * 0.3], [0, 0, d * 0.7], w * 0.03)
    },
  },

  speaker: {
    group: 'Vents and pipes', usual: mm(90, 90, 14), tags: ['cone', 'cap', 'screws'], wears: { cone: 'black plastic', cap: 'black metal', screws: screwed }, about: 'a loudspeaker: a ring, its surround, a cone that goes in and a cap in the middle',
    make(kit, { w, d, k }) {
      kit.lathe([[w * 0.4, 0], [w * 0.5, 0], [w * 0.5, d * 0.25], [w * 0.485, d * 0.34], [w * 0.415, d * 0.34], [w * 0.4, d * 0.22], [w * 0.4, 0]])
      kit.as('cone', () => kit.lathe([[0, 0], [w * 0.405, 0], [w * 0.405, d * 0.2], [w * 0.385, d * 0.42], [w * 0.36, d * 0.46], [w * 0.335, d * 0.4], [w * 0.32, d * 0.24], [w * 0.13, d * 0.06], [0, d * 0.06]]))
      kit.as('cap', () => kit.lathe([[0, 0], ...evenly(6).map((i) => [w * 0.135 * Math.cos(i * 16 * RAD), d * (0.05 + 0.3 * Math.sin(i * 16 * RAD))]), [0, d * 0.36]]))
      kit.screws('pan screw', 0.005 * k, evenly(8).map((i) => [Math.cos((i + 0.5) * 45 * RAD) * w * 0.45, Math.sin((i + 0.5) * 45 * RAD) * w * 0.45, d * 0.335]))
    },
  },

  // ---- what shines, shows and switches

  lamp: {
    group: 'Lamps and controls', usual: mm(22, 22, 16), tags: ['lens'], wears: { lens: 'warm light' }, about: 'a signal lamp in a ring of metal; its lens glows when its material does',
    make(kit, { w, d }) {
      kit.lathe([[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.22], [w * 0.46, d * 0.34], [w * 0.4, d * 0.36], [w * 0.385, d * 0.28], [0, d * 0.28]], [0, 0, 0], { bevel: w * 0.01 })
      kit.as('lens', () => kit.lathe([[0, 0], ...[[1, 0], [1, 0.3], [0.94, 0.55], [0.8, 0.78], [0.55, 0.94], [0.28, 0.99], [0, 1]].map(([r, z]) => [r * w * 0.375, z * d * 0.72])], [0, 0, d * 0.28]))
    },
  },
  'cage lamp': {
    group: 'Lamps and controls', usual: mm(170, 105, 80), tags: ['glass', 'cage', 'screws'], wears: { glass: 'warm light', screws: screwed }, about: 'an oval lamp behind bars, for a wall: ships, tunnels, workshops',
    make(kit, { w, h, d, k }) {
      const oval = (a, b) => rounded(a, b, Math.min(a, b) / 2)
      kit.plate(oval(w, h), d * 0.16, [0, 0, 0], d * 0.03).plate(oval(w * 0.9, h * 0.84), d * 0.14, [0, 0, d * 0.15], d * 0.03)
      const n = kit.low ? 16 : 48
      const [flat, r] = [(w - h) * 0.4, h * 0.34]
      const loop = (by, z) => evenly(n).map((i) => {
        const a = (i / n) * FULL
        return [Math.sign(Math.cos(a)) * (Math.abs(Math.cos(a)) < 1e-9 ? 0 : flat) + Math.cos(a) * r * by, Math.sin(a) * r * by, z]
      }) // prettier-ignore
      kit.as('glass', () => kit.loops([[1, 0.28], [1, 0.5], [0.95, 0.68], [0.82, 0.82], [0.6, 0.9], [0.3, 0.935], [0.05, 0.94]].map(([by, z]) => loop(by, z * d))))
      kit.as('cage', () => {
        const wire = 0.0028 * k
        for (const x of [-0.27, 0, 0.27]) kit.wire([[x * w, -h * 0.42, d * 0.2], [x * w, -h * 0.4, d * 0.97], [x * w, h * 0.4, d * 0.97], [x * w, h * 0.42, d * 0.2]], wire, { bend: h * 0.3 })
        kit.wire([[-w * 0.44, 0, d * 0.2], [-w * 0.42, 0, d], [w * 0.42, 0, d], [w * 0.44, 0, d * 0.2]], wire, { bend: h * 0.3 })
      })
      kit.screws('cap screw', 0.009 * k, [[-w * 0.462, 0, d * 0.155], [w * 0.462, 0, d * 0.155]])
    },
  },
  'light bar': {
    group: 'Lamps and controls', usual: mm(200, 22, 14), long: true, tags: ['lens'], wears: { lens: 'cold light' }, about: 'a narrow lamp in a housing with end caps, as long as its width says: machines, vehicles, ships',
    make(kit, { w, h, d }) {
      kit.plate(rounded(w, h, h * 0.18), d * 0.55, [0, 0, 0], d * 0.1)
      kit.as('lens', () => kit.at([0, 0, 0], [0, 90, 0], () => kit.plate(lined(arced(1, -90, 90, kit.arc(12)).map(([x, y]) => [-d * 0.5 - x * d * 0.46, y * h * 0.34])), w - h * 1.3, [0, 0, -(w - h * 1.3) / 2], h * 0.02)))
      kit.both('x', () => kit.box([h * 0.36, h * 0.84, d * 0.95], [w / 2 - h * 0.48, 0, 0], h * 0.07))
    },
  },
  headlight: {
    group: 'Lamps and controls', usual: mm(150, 150, 60), tags: ['bowl', 'bulb', 'glass'], wears: { bowl: 'chrome', bulb: 'warm light', glass: 'glass' }, about: 'a round lamp with a mirror behind a ribbed glass: cars, bikes, trains, robots',
    make(kit, { w, d }) {
      kit.lathe([[w * 0.44, 0], [w * 0.5, 0], [w * 0.5, d * 0.42], [w * 0.485, d * 0.56], [w * 0.455, d * 0.6], [w * 0.435, d * 0.52], [w * 0.44, 0]], [0, 0, 0], { bevel: w * 0.006 })
      kit.as('bowl', () => kit.lathe([[0, 0], ...evenly(9).map((i) => [w * 0.44 * ((i + 1) / 9), d * 0.48 * ((i + 1) / 9) ** 2]).reverse().slice(0, 0), [w * 0.44, 0], ...evenly(9).map((i) => [w * 0.44 * (1 - i / 9), d * (0.04 + 0.44 * (1 - i / 9) ** 2)]), [0, d * 0.04]]))
      kit.as('bulb', () => kit.ball(w * 0.07, [0, 0, d * 0.2]))
      kit.as('glass', () => {
        kit.lathe([[0, 0], [w * 0.438, 0], ...evenly(7).map((i) => [w * 0.438 * Math.cos(i * 14 * RAD), d * 0.3 * Math.sin(i * 14 * RAD)]), [0, d * 0.3]], [0, 0, d * 0.56])
      })
    },
  },
  lens: {
    group: 'Lamps and controls', usual: mm(46, 46, 30), tags: ['glass', 'grip'], wears: { glass: 'screen', grip: 'rubber' }, about: 'the lens of a camera with a ribbed ring: cameras, drones, the eyes of robots',
    make(kit, { w, d }) {
      kit.lathe([[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.16], [w * 0.47, d * 0.2], [w * 0.47, d * 0.72], [w * 0.5, d * 0.76], [w * 0.5, d * 0.97], [w * 0.485, d], [w * 0.44, d], [w * 0.4, d * 0.86], [w * 0.36, d * 0.84], [w * 0.33, d * 0.72], [w * 0.28, d * 0.7], [0, d * 0.7]])
      const [many, n] = [48, kit.low ? 1 : 4]
      if (!kit.low) kit.as('grip', () => kit.loops([0.26, 0.28, 0.64, 0.66].map((z, i) => evenly(many * n).map((j) => {
        const a = (j / many / n) * FULL
        const r = w * (i % 3 ? 0.487 + 0.012 * (j % n < 2 ? 1 : -1) : 0.472)
        return [Math.cos(a) * r, Math.sin(a) * r, z * d]
      })))) // prettier-ignore
      kit.as('glass', () => kit.lathe([[0, 0], ...evenly(7).map((i) => [w * 0.335 * Math.cos(i * 14 * RAD), d * 0.14 * Math.sin(i * 14 * RAD)]), [0, d * 0.14]], [0, 0, d * 0.71]))
    },
  },
  screen: {
    group: 'Lamps and controls', usual: mm(120, 76, 12), flat: true, tags: ['glass', 'screws'], wears: { glass: 'screen', screws: screwed }, about: 'a screen in a frame: what it shows is painted on its glass',
    make(kit, { w, h, d, k }) {
      const rim = Math.min(0.009 * k, w * 0.14, h * 0.14)
      kit.plate(`${rounded(w, h, rim * 0.9)}${rounded(w - rim * 2, h - rim * 2, rim * 0.4)}`, d, [0, 0, 0], rim * 0.28)
      kit.as('glass', () => kit.box([w - rim * 1.9, h - rim * 1.9, d * 0.62], [0, 0, 0], 0))
      kit.screws('pan screw', Math.min(0.0045 * k, rim * 0.62), corners(w / 2 - rim / 2, h / 2 - rim / 2).map((at) => [...at, d * 0.99]))
    },
  },
  gauge: {
    group: 'Lamps and controls', usual: mm(63, 63, 30), tags: ['face', 'marks', 'needle', 'glass'], wears: { face: 'white plastic', marks: 'black plastic', needle: 'red plastic' }, about: 'a dial with a needle: pressure, speed, volts. open is where the needle stands, 0 to 270. A glass is before it where pieces gives one',
    make(kit, { w, d, k, open }) {
      const face = d * 0.66
      kit.lathe([[0, 0], [w * 0.45, 0], [w * 0.47, d * 0.04], [w * 0.47, d * 0.6], [w * 0.5, d * 0.64], [w * 0.5, d * 0.94], [w * 0.485, d], [w * 0.45, d], [w * 0.43, d * 0.9], [w * 0.425, face], [0, face]])
      kit.as('face', () => kit.disc(w * 0.426, d * 0.02, [0, 0, face], { bevel: 0 }))
      const up = face + d * 0.02
      kit.as('marks', () => kit.finer(() => evenly(28).forEach((i) => kit.at([0, 0, up], [0, 0, 225 - i * 10], () => kit.box([i % 3 ? w * 0.03 : w * 0.06, i % 3 ? w * 0.007 : w * 0.013, d * 0.008], [w * (i % 3 ? 0.385 : 0.37), 0, 0], 0)))))
      kit.as('needle', () => kit.at([0, 0, up + d * 0.05], [0, 0, 225 - clamp(open, 0, 270)], () => kit.plate(lined([[-w * 0.1, -w * 0.016], [0, -w * 0.014], [w * 0.36, -w * 0.003], [w * 0.36, w * 0.003], [0, w * 0.014], [-w * 0.1, w * 0.016]]), d * 0.025, [0, 0, 0], 0).disc(w * 0.04, d * 0.06, [0, 0, -d * 0.01])))
      if (kit.looks.glass) kit.as('glass', () => kit.disc(w * 0.44, 0.0012 * k, [0, 0, d * 0.91], { bevel: 0 }))
    },
  },
  button: {
    group: 'Lamps and controls', usual: mm(30, 30, 24), tags: ['cap'], wears: { cap: 'red plastic' }, about: 'a push button with a wide round cap, as for an emergency; a flat one is said by a smaller depth',
    make(kit, { w, d }) {
      kit.disc(w * 0.42, d * 0.28, [0, 0, 0], { bevel: d * 0.05 }).disc(w * 0.3, d * 0.4, [0, 0, d * 0.2])
      kit.as('cap', () => kit.lathe([[0, 0], ...[[0.34, 0], [0.46, 0.04], [0.5, 0.14], [0.49, 0.26], [0.44, 0.38], [0.3, 0.46], [0.15, 0.49], [0, 0.5]].map(([r, z]) => [r * w, z * d])], [0, 0, d * 0.5]))
    },
  },
  'toggle switch': {
    group: 'Lamps and controls', usual: mm(14, 22, 26), tags: ['plate'], about: 'a small lever in a nut, that is flicked up or down. open 1 has it down',
    make(kit, { w, h, d, open }) {
      kit.as('plate', () => kit.plate(rounded(w, h, w * 0.16), d * 0.05))
      hexed(kit, w * 0.72, d * 0.13, [0, 0, d * 0.05], { bore: w * 0.24 })
      threaded(kit, w * 0.24, d * 0.3, [0, 0, d * 0.05])
      kit.at([0, 0, d * 0.32], [open > 0 ? 17 : -17, 0, 0], () => kit.wire([[0, 0, 0], [0, 0, d * 0.3], [0, 0, d * 0.62]], [w * 0.1, w * 0.12, w * 0.18]))
    },
  },
  'rocker switch': {
    group: 'Lamps and controls', usual: mm(22, 30, 11), tags: ['rocker', 'marks'], wears: { rocker: 'black plastic', marks: 'white plastic' }, about: 'a switch that tips over its middle, in a frame. open 1 has its lower half pressed',
    make(kit, { w, h, d, open }) {
      const rim = w * 0.11
      kit.plate(`${rounded(w, h, rim)}${rounded(w - rim * 2, h - rim * 2, rim * 0.4)}`, d * 0.5)
      const [a, b] = [w / 2 - rim * 1.15, h / 2 - rim * 1.15]
      kit.as('rocker', () => kit.at([0, 0, d * 0.4], [open > 0 ? 9 : -9, 0, 0], () => {
        kit.at([0, 0, 0], [0, 90, 0], () => kit.plate(lined([[d * 0.3, -b], [-d * 0.16, -b], [-d * 0.3, 0], [-d * 0.16, b], [d * 0.3, b]]), a * 2, [0, 0, -a], w * 0.02))
      })) // prettier-ignore
      kit.as('marks', () => kit.at([0, 0, d * 0.4], [open > 0 ? 9 : -9, 0, 0], () => {
        kit.at([0, b * 0.55, d * 0.225], [-7, 0, 0], () => kit.box([w * 0.035, h * 0.13, d * 0.03], [0, 0, 0], 0))
        kit.at([0, -b * 0.55, d * 0.225], [7, 0, 0], () => kit.ring(h * 0.06, w * 0.016, [0, 0, d * 0.012]))
      })) // prettier-ignore
    },
  },
  lock: {
    group: 'Lamps and controls', usual: mm(20, 20, 7), tags: ['key'], about: 'the face of a cylinder lock with its keyhole',
    make(kit, { w, d }) {
      kit.lathe([[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.35], [w * 0.44, d * 0.62], [w * 0.33, d * 0.7], [w * 0.31, d * 0.55], [0, d * 0.55]])
      headed(kit, [[w * 0.3, 0], [w * 0.3, d * 0.95], [w * 0.27, d]], { kind: 'slot', size: w * 0.38, depth: d * 0.6 })
    },
  },
  keypad: {
    group: 'Lamps and controls', usual: mm(62, 82, 9), flat: true, tags: ['keys', 'screen'], wears: { keys: 'black plastic', screen: 'screen' }, about: 'a plate with keys in rows of three under a small screen. count is how many rows',
    make(kit, { w, h, d, k, count }) {
      const rows = count ?? 4
      kit.plate(rounded(w, h, w * 0.06), d * 0.55, [0, 0, 0], d * 0.14)
      const [a, top] = [w * 0.82, h * 0.44]
      kit.plate(`${rounded(a, h * 0.2, w * 0.03, [0, top - h * 0.1])}${rounded(a * 0.92, h * 0.155, w * 0.02, [0, top - h * 0.1])}`, d * 0.16, [0, 0, d * 0.53])
      kit.as('screen', () => kit.box([a * 0.93, h * 0.157, d * 0.05], [0, top - h * 0.1, d * 0.53], 0))
      const [low, high] = [-h * 0.44, top - h * 0.24]
      const [x, y] = [a / 3, (high - low) / rows]
      kit.as('keys', () => evenly(rows * 3).forEach((i) => kit.box([x * 0.82, y * 0.8, d * 0.4], [(i % 3) * x - x, low + y * (Math.floor(i / 3) + 0.5), d * 0.5], 0.0012 * k)))
    },
  },

  // ---- corners, plates and feet

  'corner guard': {
    group: 'Plates and feet', usual: mm(60, 60, 60), stands: 'corner', tags: ['rivets'], wears: { rivets: screwed }, about: 'a cap of sheet over the corner of a box: it stands with its position at the corner itself, and covers the one to the right, above, in front. mirror ["x", "y", "z"] on it, or on its group, has all eight',
    make(kit, { w, h, d, k }) {
      const t = 0.003 * k
      // side is one of its three: what goes to the left on it goes there, or to the back.
      const side = (a, b) => {
        kit.plate(lined([[0, 0], [-a, 0], [-a, -b * 0.36], [-a * 0.93, -b * 0.46], [-a * 0.46, -b * 0.93], [-a * 0.36, -b], [0, -b]]), t, [0, 0, 0], t * 0.35)
        kit.as('rivets', () => [[-a * 0.2, -b * 0.2], [-a * 0.8, -b * 0.18], [-a * 0.18, -b * 0.8]].forEach((at) => kit.another('rivet', 0.0085 * k, [...at, t])))
      } // prettier-ignore
      side(w, h)
      kit.at([0, 0, 0], [0, 90, 0], () => kit.mirrored('x', () => side(d, h)))
      kit.at([0, 0, 0], [-90, 0, 0], () => kit.mirrored('y', () => side(w, d)))
      const long = { smooth: false }
      kit.wire([[0, 0, 0], [-w, 0, 0]], t, long).wire([[0, 0, 0], [0, -h, 0]], t, long).wire([[0, 0, 0], [0, 0, -d]], t, long)
      kit.ball(t, [0, 0, 0])
    },
  },
  'corner block': {
    group: 'Plates and feet', usual: mm(110, 110, 110), stands: 'corner', tags: ['bolts'], wears: { bolts: screwed }, about: 'a thick cast corner for a heavy case, with one large bolt on each side and small ones round it. It stands at the corner as the corner guard does; mirror has it on the others',
    make(kit, { w, h, d, k }) {
      const t = 0.0075 * k
      const side = (a, b) => {
        const [r, c] = [0.2, 0.07]
        kit.plate(lined([[0, 0], [-a * (1 - c), 0], [-a, -b * c], [-a, -b * (1 - r)], [-a * (1 - r * 0.3), -b * (1 - r * 0.3)], [-a * (1 - r), -b], [-a * c, -b], [0, -b * (1 - c)]]), t, [0, 0, 0], t * 0.42)
        kit.disc(Math.min(a, b) * 0.2, t * 0.3, [-a * 0.5, -b * 0.5, t * 0.98])
        kit.as('bolts', () => {
          kit.another('hex bolt', Math.min(a, b) * 0.2, [-a * 0.5, -b * 0.5, t * 1.27], [0, 0, 12])
          for (const at of [[0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.79, 0.79]]) kit.another('rivet', 0.0095 * k, [-a * at[0], -b * at[1], t])
        })
      } // prettier-ignore
      side(w, h)
      kit.at([0, 0, 0], [0, 90, 0], () => kit.mirrored('x', () => side(d, h)))
      kit.at([0, 0, 0], [-90, 0, 0], () => kit.mirrored('y', () => side(w, d)))
      const long = { smooth: false }
      kit.wire([[0, 0, 0], [-w * 0.95, 0, 0]], t, long).wire([[0, 0, 0], [0, -h * 0.95, 0]], t, long).wire([[0, 0, 0], [0, 0, -d * 0.95]], t, long)
      kit.ball(t, [0, 0, 0])
    },
  },
  'ball corner': {
    group: 'Plates and feet', usual: mm(56, 56, 56), stands: 'corner', tags: ['rivets'], wears: { rivets: screwed }, about: 'the round corner of a flight case. It stands at the corner as the corner guard does',
    make(kit, { w, k }) {
      const t = 0.0025 * k
      const face = `M0 0L${r4(-w)} 0L${r4(-w)} ${r4(-w * 0.3)}A${r4(w * 0.72)} ${r4(w * 0.72)} 0 0 0 ${r4(-w * 0.3)} ${r4(-w)}L0 ${r4(-w)}Z`
      const side = () => kit.plate(face, t, [0, 0, 0], t * 0.35).as('rivets', () => [[-w * 0.78, -w * 0.15], [-w * 0.15, -w * 0.78]].forEach((at) => kit.another('rivet', 0.008 * k, [...at, t])))
      side()
      kit.at([0, 0, 0], [0, 90, 0], () => kit.mirrored('x', side))
      kit.at([0, 0, 0], [-90, 0, 0], () => kit.mirrored('y', side))
      kit.ball(w * 0.25, [-w * 0.12, -w * 0.12, -w * 0.12])
      for (const to of [[-w, 0, 0], [0, -w, 0], [0, 0, -w]]) kit.wire([[0, 0, 0], to], t, { smooth: false })
    },
  },
  'edge guard': {
    group: 'Plates and feet', usual: mm(400, 26, 26), long: true, stands: 'edge', tags: ['rivets'], wears: { rivets: screwed }, about: 'an angle along the edge of a box, as long as its width says: its position is on the edge itself, the box below and behind it. count is how many rivets each side has',
    make(kit, { w, h, d, k, count }) {
      const t = 0.0022 * k
      const many = count ?? clamp(Math.round(w / (0.08 * k)), 2, 60)
      kit.plate(lined([[-w / 2, 0], [-w / 2, -h], [w / 2, -h], [w / 2, 0]]), t, [0, 0, 0], t * 0.3)
      kit.at([0, 0, 0], [-90, 0, 0], () => kit.plate(lined([[-w / 2, 0], [w / 2, 0], [w / 2, d], [-w / 2, d]]), t, [0, 0, 0], t * 0.3))
      kit.wire([[-w / 2, 0, 0], [w / 2, 0, 0]], t, { smooth: false, round: false })
      const row = evenly(many).map((i) => -w / 2 + (w * (i + 0.5)) / many)
      kit.as('rivets', () => {
        row.forEach((x) => kit.another('rivet', Math.min(0.0075 * k, h * 0.4), [x, -h * 0.55, t]))
        kit.at([0, 0, 0], [-90, 0, 0], () => row.forEach((x) => kit.another('rivet', Math.min(0.0075 * k, d * 0.4), [x, d * 0.55, t])))
      })
    },
  },
  'corner plate': {
    group: 'Plates and feet', usual: mm(70, 70, 3), flat: true, stands: 'plate', tags: ['rivets'], wears: { rivets: screwed }, about: 'a flat plate in the corner of a panel, its outer corner above to the right; mirror has it in the others',
    make(kit, { w, h, d, k }) {
      kit.plate(lined([[w / 2, h / 2], [-w / 2, h / 2], [-w / 2, h * 0.12], [-w * 0.4, 0], [0, -h * 0.4], [w * 0.12, -h / 2], [w / 2, -h / 2]]), d)
      kit.as('rivets', () => [[w * 0.34, h * 0.34], [-w * 0.34, h * 0.32], [w * 0.32, -h * 0.34]].forEach((at) => kit.another('rivet', 0.009 * k, [...at, d])))
    },
  },
  bracket: {
    group: 'Plates and feet', usual: mm(50, 50, 50), tags: ['bolts'], wears: { bolts: screwed }, about: 'an angle that holds a shelf or a beam to a wall, with a rib: one side on the wall, the other goes to the front at its foot',
    make(kit, { w, h, d, k }) {
      const t = 0.004 * k
      kit.box([w, h, t], [0, h / 2, 0]).box([w, t, d], [0, t / 2, 0])
      kit.at([0, 0, 0], [0, -90, 0], () => kit.plate(lined([[t * 0.5, t * 0.5], [d * 0.72, t * 0.5], [d * 0.7, t * 2], [t * 2, h * 0.7], [t * 0.5, h * 0.72]]), t, [0, 0, -t / 2]))
      kit.as('bolts', () => {
        for (const x of [-w * 0.28, w * 0.28]) kit.another('hex bolt', 0.01 * k, [x, h * 0.72, t])
        kit.at([0, t, 0], [-90, 0, 0], () => [-w * 0.28, w * 0.28].forEach((x) => kit.another('hex bolt', 0.01 * k, [x, -d * 0.72, 0])))
      })
    },
  },
  gusset: {
    group: 'Plates and feet', usual: mm(8, 90, 90), about: 'a rib of plate between a wall and what stands out at its foot: it makes a frame look strong. As wide as the plate is thick',
    make: (kit, { w, h, d }) => kit.at([0, 0, 0], [0, -90, 0], () => kit.plate(lined([[0, 0], [d, 0], [d, h * 0.12], [h * 0.16, h], [0, h]]), w, [0, 0, -w / 2])),
  },
  panel: {
    group: 'Plates and feet', usual: mm(320, 200, 14), flat: true, tags: ['sheet', 'screws'], wears: { screws: screwed }, about: 'a raised frame with a sheet that lies deep in it, screwed down all round: it breaks up a large plain side. What stands on the sheet begins at a sixth of its depth. count is how many screws along its width',
    make(kit, { w, h, d, k, count }) {
      const rim = Math.min(0.024 * k, Math.min(w, h) * 0.15)
      const [a, b] = [w - rim * 2, h - rim * 2]
      const r = rim * 0.7
      kit.plate(`${rounded(w, h, r)}${rounded(a, b, r * 0.6)}`, d, [0, 0, 0], Math.min(d * 0.4, rim * 0.28))
      kit.finer(() => kit.plate(`${rounded(a + rim * 0.2, b + rim * 0.2, r * 0.6)}${rounded(a - rim * 0.5, b - rim * 0.5, r * 0.5)}`, d * 0.42, [0, 0, 0], d * 0.14))
      kit.as('sheet', () => kit.box([a * 1.01, b * 1.01, d * 0.16], [0, 0, 0], 0))
      const size = Math.min(0.0085 * k, rim * 0.5)
      const along = (long, n) => evenly(n).map((i) => (i / (n - 1) - 0.5) * (long - rim))
      const many = count ?? clamp(Math.round(w / (0.1 * k)) + 1, 2, 24)
      const up = clamp(Math.round((h * many) / w), 2, 24)
      kit.screws('button screw', size, [...along(w, many).flatMap((x) => [[x, (h - rim) / 2, d * 0.98], [x, -(h - rim) / 2, d * 0.98]]), ...along(h, up).slice(1, -1).flatMap((y) => [[(w - rim) / 2, y, d * 0.98], [-(w - rim) / 2, y, d * 0.98]])])
    },
  },
  rib: {
    group: 'Plates and feet', usual: mm(240, 24, 7), long: true, flat: true, about: 'a long swelling with round ends, as it is pressed into sheet to make it stiff: two or three side by side on a lid, a door or a tank. As long as its width says',
    make: (kit, { w, h, d }) => kit.plate(rounded(w, h, h * 0.49), d * 0.55, [0, 0, 0], d * 0.25).plate(rounded(w - h * 0.3, h * 0.7, h * 0.34), d * 0.5, [0, 0, d * 0.5], d * 0.45),
  },
  'name plate': {
    group: 'Plates and feet', usual: mm(90, 45, 1.4), flat: true, tags: ['rivets'], wears: { rivets: screwed }, about: 'a thin plate with a raised rim and a rivet at each corner: write on it with paint',
    make(kit, { w, h, d, k }) {
      const rim = Math.min(w, h) * 0.05
      kit.plate(rounded(w, h, rim * 1.4), d * 0.65, [0, 0, 0], d * 0.16).finer(() => kit.plate(`${rounded(w - rim, h - rim, rim)}${rounded(w - rim * 2.2, h - rim * 2.2, rim * 0.7)}`, d * 0.35, [0, 0, d * 0.64], d * 0.12))
      kit.as('rivets', () => corners(w / 2 - rim * 2.6, h / 2 - rim * 2.6).forEach((at) => kit.another('rivet', Math.min(0.0045 * k, h * 0.12), [...at, d * 0.6])))
    },
  },
  rail: {
    group: 'Plates and feet', usual: mm(160, 21, 11), long: true, tags: ['screws'], about: 'a rail with slots across it that other things are clamped to: weapons, cameras, machines. As long as its width says; count is how many slots',
    make(kit, { w, h, d, k, count }) {
      const step = 0.01 * k
      const many = count ?? clamp(Math.floor(w / step) - 1, 1, 200)
      const edge = [[-h * 0.37, 0], [-h * 0.37, d * 0.36], [-h * 0.5, d * 0.56], [-h * 0.5, d * 0.68], [-h * 0.37, d * 0.95]]
      const line = (high) => [...edge, ...edge.map(([y, z]) => [-y, z]).reverse()].map(([y, z]) => [y, Math.min(z, high)])
      const piece = (x, long, high) => kit.loops(kit.low ? [0, 1].map((t) => line(high).map(([y, z]) => [x + long * t, y, z]).reverse()) : [0, 0.04, 0.96, 1].map((t, i) => line(high).map(([y, z]) => [x + long * t, y * (i % 3 ? 1 : 0.975), z > high * 0.9 ? z - (i % 3 ? 0 : d * 0.03) : z]).reverse()))
      const [gap, from] = [step * 0.52, (w - many * step) / 2]
      piece(-w / 2, w, d * 0.66)
      evenly(many + 1).forEach((i) => {
        const a = i ? -w / 2 + from + (i - 1) * step + step * 0.5 + gap / 2 : -w / 2
        const b = i < many ? -w / 2 + from + i * step + step * 0.5 - gap / 2 : w / 2
        if (b - a > step * 0.1) piece(a, b - a, d)
      })
      kit.screws('cap screw', 0.0055 * k, [[-w * 0.38, 0, d * 0.56], [w * 0.38, 0, d * 0.56]].filter(() => w > 0.05 * k))
    },
  },
  foot: {
    group: 'Plates and feet', usual: mm(32, 32, 16), tags: ['pad', 'screws'], wears: { pad: 'rubber', screws: screwed }, about: 'a round foot of rubber with its screw. Under a thing it is turned by rotation [90, 0, 0]',
    make(kit, { w, d, k }) {
      kit.as('pad', () => kit.lathe([[0, 0], [w * 0.5, 0], [w * 0.5, d * 0.12], [w * 0.42, d * 0.92], [w * 0.39, d], [w * 0.17, d], [w * 0.16, d * 0.62], [0, d * 0.62]], [0, 0, 0], { bevel: d * 0.05 }))
      kit.screws('pan screw', Math.min(0.0085 * k, w * 0.28), [[0, 0, d * 0.62]])
    },
  },
  'levelling foot': {
    group: 'Plates and feet', usual: mm(40, 40, 50), tags: ['pad', 'stud'], wears: { pad: 'black plastic', stud: screwed }, about: 'a foot on a threaded rod, to stand level: machines, cupboards. Under a thing it is turned by rotation [90, 0, 0]',
    make(kit, { w, d }) {
      kit.as('stud', () => threaded(kit, w * 0.11, d * 0.72, [0, 0, 0])).as('stud', () => hexed(kit, w * 0.4, w * 0.16, [0, 0, d * 0.32]))
      kit.as('pad', () => kit.lathe([[0, 0], [w * 0.17, 0], [w * 0.2, d * 0.06], [w * 0.42, d * 0.18], [w * 0.5, d * 0.24], [w * 0.5, d * 0.34], [w * 0.46, d * 0.36], [0, d * 0.36]], [0, 0, d * 0.64], { bevel: w * 0.01 }))
    },
  },
  castor: {
    group: 'Plates and feet', usual: mm(75, 75, 105), tags: ['tyre', 'bolts'], wears: { tyre: 'rubber', bolts: screwed }, about: 'a wheel that swivels, under its plate: trolleys, cases, chairs. Under a thing it is turned by rotation [90, 0, 0]',
    make(kit, { w, d, k }) {
      const t = 0.003 * k
      kit.plate(rounded(w, w * 0.86, w * 0.08), t).disc(w * 0.3, d * 0.06, [0, 0, t], { bevel: w * 0.02 }).disc(w * 0.34, d * 0.05, [0, 0, t + d * 0.06], { bevel: w * 0.02 })
      const [r, at] = [d * 0.36, [0, -w * 0.2, d * 0.64]]
      kit.both('x', () => kit.at([w * 0.2, 0, 0], [0, -90, 0], () => kit.plate(lined([[d * 0.12, w * 0.28], [d * 0.12, -w * 0.3], [d * 0.6, at[1] - w * 0.13], [d * 0.7, at[1] - w * 0.06], [d * 0.7, at[1] + w * 0.07]]), t, [0, 0, -t / 2])))
      kit.at(at, [0, 90, 0], () => {
        kit.at([0, 0, -w * 0.13], [0, 0, 0], () => kit.disc(r * 0.72, w * 0.26, [0, 0, 0], { bevel: w * 0.015 }).as('tyre', () => kit.lathe([[r * 0.7, 0], [r * 0.93, 0], [r, w * 0.05], [r, w * 0.21], [r * 0.93, w * 0.26], [r * 0.7, w * 0.26], [r * 0.7, 0]])))
      })
      kit.as('bolts', () => kit.both('x', () => kit.at([w * 0.2 + t / 2, at[1], at[2]], [0, 90, 0], () => kit.another('hex bolt', 0.012 * k, [0, 0, 0]))))
      kit.as('bolts', () => corners(w * 0.4, w * 0.33).forEach((place) => kit.another('hex bolt', 0.0085 * k, [...place, t])))
    },
  },

  // ---- leather, cloth and cord

  buckle: {
    group: 'Straps and cords', usual: mm(38, 42, 7), tags: ['prong'], about: 'the buckle of a strap that runs up and down through it, with its prong: belts, satchels, harness. The strap is a part of one’s own',
    make(kit, { w, h, k }) {
      const r = 0.0019 * k
      const [a, b, c] = [w / 2 - r, h / 2 - r, w * 0.14]
      kit.wire([[-a, -b + c, r], [-a, b - c, r], ...arced(c, 180, 90, kit.arc(7), [-a + c, b - c, r]).slice(1), ...arced(c, 90, 0, kit.arc(7), [a - c, b - c, r]), [a, -b + c, r], ...arced(c, 0, -90, kit.arc(7), [a - c, -b + c, r]).slice(1), ...arced(c, 270, 180, kit.arc(7), [-a + c, -b + c, r]).slice(0, -1)], r, { closed: true, smooth: false })
      kit.bar(r * 0.85, w * 0.92, [0, -h * 0.06, r])
      kit.as('prong', () => kit.ring(r * 1.4, r * 0.62, [0, -h * 0.06, r]).wire([[0, -h * 0.03, r * 2.3], [0, h * 0.16, r * 2.9], [0, h * 0.38, r * 2.6], [0, h * 0.5, r * 2]], [r * 0.85, r * 0.8, r * 0.75, r * 0.6]))
    },
  },
  'D ring': {
    group: 'Straps and cords', usual: mm(34, 44, 7), tags: ['tab', 'rivets'], wears: { tab: 'leather', rivets: 'brass' }, about: 'a ring like a D that hangs on a folded tab, to clip a strap to',
    make(kit, { w, h, k }) {
      const r = 0.0017 * k
      const top = h * 0.1
      kit.as('tab', () => kit.plate(rounded(w * 0.6, h * 0.44, w * 0.05, [0, h * 0.28]), 0.0018 * k).box([w * 0.6, h * 0.24, r * 4.4], [0, top + h * 0.04, 0], r))
      kit.wire([[-w * 0.5 + r * 2.5, top, r * 2.2], [-w * 0.5 + r, top - r * 1.5, r * 2.2], ...arced(w * 0.5 - r, 180, 360, kit.arc(20), [0, top - h * 0.1, r * 2.2]), [w * 0.5 - r, top - r * 1.5, r * 2.2], [w * 0.5 - r * 2.5, top, r * 2.2]], r, { closed: true, smooth: false })
      kit.as('rivets', () => kit.another('rivet', 0.0065 * k, [0, h * 0.4, 0.0017 * k]))
    },
  },
  snap: {
    group: 'Straps and cords', usual: mm(13, 13, 4), about: 'a press stud: bags, jackets, pouches',
    make: (kit, { w, d }) => kit.lathe([[0, 0], ...[[0.5, 0], [0.5, 0.3], [0.47, 0.55], [0.42, 0.62], [0.39, 0.55], [0.36, 0.62], [0.3, 0.86], [0.18, 0.97], [0, 1]].map(([r, z]) => [r * w, z * d])]),
  },
  eyelet: {
    group: 'Straps and cords', usual: mm(12, 12, 2), tags: ['dark'], wears: { dark: 'black plastic' }, about: 'a ring of metal round a hole, for a lace or a rope: shoes, tarpaulins, flags',
    make(kit, { w, d }) {
      kit.lathe([[w * 0.27, 0], [w * 0.5, 0], [w * 0.5, d * 0.3], [w * 0.44, d * 0.8], [w * 0.37, d], [w * 0.3, d * 0.84], [w * 0.27, d * 0.4], [w * 0.27, 0]])
      kit.as('dark', () => kit.disc(w * 0.275, d * 0.1, [0, 0, 0], { bevel: 0 }))
    },
  },
  stitches: {
    group: 'Straps and cords', usual: mm(100, 1.1, 0.8), long: true, about: 'a row of stitches of thick thread, as long as its width says. count is how many',
    make(kit, { w, h, d, count }) {
      const many = count ?? clamp(Math.round(w / (h * 3.6)), 2, 400)
      const step = w / many
      const [n, rows] = kit.low ? [4, 3] : [8, 7]
      evenly(many).forEach((i) => {
        const x = -w / 2 + step * (i + 0.5)
        const long = step * 0.4
        kit.loops(evenly(rows).map((j) => {
          const t = (j / (rows - 1)) * 2 - 1
          const r = (h / 2) * Math.max(0.12, Math.sqrt(1 - t ** 4))
          return evenly(n).map((m) => {
            const a = (m / n) * FULL
            return [x + t * long, t * h * 0.28 + Math.cos(a) * r, d * 0.3 + Math.sin(a) * r * 0.9 - t * t * d * 0.55]
          })
        }))
      }) // prettier-ignore
    },
  },
  zip: {
    group: 'Straps and cords', usual: mm(160, 7, 2.4), long: true, tags: ['tape', 'slider'], wears: { tape: 'cloth' }, about: 'a zip that is shut, its slider at the right end, on its tape. count is how many teeth',
    make(kit, { w, h, d, k, count }) {
      const many = count ?? clamp(Math.round(w / (0.0022 * k)), 4, 400)
      kit.as('tape', () => kit.both('y', () => kit.box([w, h * 1.1, d * 0.2], [0, h * 0.66, 0], d * 0.06)))
      const step = (w * 0.94) / many
      evenly(many).forEach((i) => kit.box([step * 0.62, h * 0.62, d * 0.5], [-w / 2 + step * (i + 0.5), (i % 2 ? 1 : -1) * h * 0.16, d * 0.12], step * 0.14))
      kit.as('slider', () => {
        const x = w / 2 - h * 0.7
        kit.box([h * 1.5, h * 1.15, d * 0.55], [x, 0, d * 0.5], d * 0.18).box([h * 0.8, h * 0.35, d * 0.5], [x, 0, d * 0.95], d * 0.15)
        kit.plate(`${rounded(h * 2.4, h * 0.8, h * 0.3, [x - h * 1.1, 0])}${rounded(h * 0.5, h * 0.4, h * 0.15, [x - h * 0.15, 0])}`, d * 0.25, [0, 0, d * 1.1])
      })
    },
  },
  chain: {
    group: 'Straps and cords', usual: mm(200, 14, 14), long: true, about: 'a chain that hangs straight, as long as its width says: turn it by rotation [0, 0, -90] to hang down. count is how many links',
    make(kit, { w, h, count }) {
      const r = h * 0.16
      const many = count ?? clamp(Math.round(w / (h * 1.1)), 2, 200)
      const step = w / many
      const [a, b] = [step / 2 + r * 0.95, h / 2 - r]
      evenly(many).forEach((i) => kit.at([-w / 2 + step * (i + 0.5), 0, h / 2], [i % 2 ? 90 : 0, 0, 0], () => kit.wire([...arced(b, 90, 270, kit.arc(8), [-a + b, 0, 0]), ...arced(b, -90, 90, kit.arc(8), [a - b, 0, 0])], r, { closed: true, smooth: false })))
    },
  },

  // ---- what moves in machines

  spring: {
    group: 'Gears and springs', usual: mm(20, 20, 50), about: 'a coil that stands out to the front. count is how many turns it has',
    make(kit, { w, d, count }) {
      const turns = count ?? 7
      const r = Math.min(w * 0.07, (d / (turns + 1)) * 0.36)
      const each = kit.arc(28)
      const long = d - r * 2
      kit.wire(evenly(turns * each + 1).map((i) => {
        const a = (i / each) * FULL
        // Its first and its last turn lie flat, so that it can stand.
        const t = clamp((i / each - 0.75) / (turns - 1.5), 0, 1)
        return [Math.cos(a) * (w / 2 - r), Math.sin(a) * (w / 2 - r), r + t * long]
      }), r, { smooth: false }) // prettier-ignore
    },
  },
  gear: {
    group: 'Gears and springs', usual: mm(60, 60, 10), about: 'a wheel with teeth, a hub and holes, flat on the wall. count is how many teeth',
    make(kit, { w, d, count }) {
      const many = count ?? 20
      const [out, root] = [w / 2, w / 2 - (w * 1.1) / many]
      const points = evenly(many).flatMap((i) => [[root, 0], [root, 0.28], [(root + out) / 2, 0.37], [out, 0.5], [out, 0.72], [(root + out) / 2, 0.85]].map(([r, t]) => [Math.cos(((i + t) / many) * FULL) * r, Math.sin(((i + t) / many) * FULL) * r]))
      const holes = kit.low ? '' : evenly(6).map((i) => circled(w * 0.07, [Math.cos((i / 6) * FULL) * w * 0.26, Math.sin((i / 6) * FULL) * w * 0.26])).join('')
      kit.plate(`${lined(points)}${holes}${circled(w * 0.07)}`, d * 0.7, [0, 0, 0], d * 0.06)
      kit.plate(`${circled(w * 0.15)}${circled(w * 0.07)}`, d, [0, 0, 0], d * 0.08)
    },
  },
  bearing: {
    group: 'Gears and springs', usual: mm(32, 32, 9), tags: ['balls'], wears: { balls: 'chrome' }, about: 'a ring in a ring with balls between: wheels, axles, arms of robots',
    make(kit, { w, d, count }) {
      const ring = (a, b) => [[a, 0], [b, 0], [b, d], [a, d], [a, 0]].map(([r, z]) => [r * w, z])
      kit.lathe(ring(0.38, 0.5), [0, 0, 0], { bevel: d * 0.07 }).lathe(ring(0.17, 0.28), [0, 0, 0], { bevel: d * 0.07 })
      kit.as('balls', () => evenly(count ?? 9).forEach((i) => kit.ball(w * 0.066, [Math.cos((i / (count ?? 9)) * FULL) * w * 0.33, Math.sin((i / (count ?? 9)) * FULL) * w * 0.33, d / 2])))
    },
  },
  piston: {
    group: 'Gears and springs', usual: mm(30, 220, 34), tags: ['rod'], wears: { rod: 'chrome' }, about: 'a cylinder with its rod, an eye at each end, standing up: diggers, doors, robots. open is how far the rod is out, 0 to 100',
    make(kit, { w, h, d, open }) {
      const out = (h * 0.42 * clamp(open || 40, 0, 100)) / 100
      const z = d / 2
      const eye = (y) => kit.at([0, y, z], [0, 90, 0], () => kit.at([0, 0, -w * 0.3], [0, 0, 0], () => kit.lathe([[w * 0.18, 0], [w * 0.4, 0], [w * 0.4, w * 0.6], [w * 0.18, w * 0.6], [w * 0.18, 0]], [0, 0, 0], { bevel: w * 0.03 })))
      const low = -h / 2
      const top = h / 2 - h * 0.42 + out
      const body = [low + w * 0.7, h * 0.02]
      eye(low + w * 0.4)
      eye(top - w * 0.4)
      kit.bar(w * 0.42, body[1] - body[0], [0, (body[0] + body[1]) / 2, z], 'y')
      kit.bar(w * 0.5, w * 0.34, [0, body[1] - w * 0.1, z], 'y').bar(w * 0.5, w * 0.24, [0, body[0] + w * 0.12, z], 'y')
      kit.as('rod', () => kit.bar(w * 0.2, top - w * 0.7 - body[1], [0, (top - w * 0.7 + body[1]) / 2, z], 'y', { bevel: 0 }))
    },
  },
}

// ---- making one

// sizeOf is how wide, high and deep a part is: what nobody says goes along with what somebody does. One that is made by the metre
// (long) is as wide as said, and no thicker for it; one that is flat gets thicker by less than it gets larger.
export function sizeOf({ usual, long, flat }, size) {
  if (size === null || size === undefined) return usual
  const [w, h, d] = [size].flat()
  const high = h ?? (long ? usual[1] : (usual[1] * w) / usual[0])
  const grown = long ? high / usual[1] : Math.sqrt((w * high) / (usual[0] * usual[1]))
  return [w, high, d ?? usual[2] * (flat ? Math.sqrt(grown) : grown)]
}

const kOf = ({ usual, long }, [w, h]) => (long ? h / usual[1] : Math.min(w / usual[0], h / usual[1]))

// partOf is the body of a part. make(kind, fields) gives that of a shape (shapes.js), fine is how finely it is drawn.
export function partOf({ part, size, count, open, pieces }, fine, make) {
  const own = PARTS[part]
  const [w, h, d] = sizeOf(own, size)
  const kit = new Kit({ fine, make, looks: pieces ?? {}, large: Math.max(w, h) })
  own.make(kit, { w, h, d, k: kOf(own, [w, h]), count, open })
  return kit.done()
}
