// sweep.js: bodies that follow a line. A section drawn along it gives what is rolled, bent, sewn or laid: steel angle and channel, mouldings,
// straps, hoses, ropes. Sections one after the other give what changes on its way: a blade, a hull, a grip, a horn. In a section the
// first number goes outwards, away from the middle of what the line bends round, and the second goes up from what it lies on.
import { body, together } from './body.js'
import { capOf } from './flat.js'
import { crossing, drawIn, linesOf, nest, roundOff, through } from './path.js'
import { RAD, add, clamp, cross, distance, dot, mul, spin, sub, turnAbout, turnBetween, unit } from './vec.js'

const evenly = (n) => Array.from({ length: n }, (_, i) => i)
const mm = (...sizes) => sizes.map((n) => n / 1000)
const arced = (r, from, to, n, [x, y] = [0, 0]) => evenly(n + 1).map((i) => [x + Math.cos((from + ((to - from) * i) / n) * RAD) * r, y + Math.sin((from + ((to - from) * i) / n) * RAD) * r])
const circle = (r, n) => arced(r, 0, 360, n).slice(0, -1)
const board = (w, h, [x, y] = [0, 0]) => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]] // prettier-ignore

// The sections: size is how wide and how high one usually is, wall how thick, and make gives its outlines. lay is after how much of its width
// it has turned once round itself, and ribs how far one of its ribs is from the next, as a part of its width.
export const SECTIONS = {
  angle: {
    size: mm(30, 30), wall: 0.003, about: 'an L of sheet: the line is the edge that it guards, one leg lies on top of that, the other goes down its outside',
    make: ({ w, h, t }) => [[[-w, 0], [0, 0], [0, -h], [t, -h], [t, t], [-w, t]]], // prettier-ignore
  },
  channel: {
    size: mm(50, 25), wall: 0.003, about: 'a U that lies on its back, open to the top',
    make: ({ w, h, t }) => [[[-w / 2, 0], [w / 2, 0], [w / 2, h], [w / 2 - t, h], [w / 2 - t, t], [t - w / 2, t], [t - w / 2, h], [-w / 2, h]]], // prettier-ignore
  },
  'T bar': {
    size: mm(40, 40), wall: 0.004, about: 'a T upside down: a flat foot with a wall on it',
    make: ({ w, h, t }) => [[[-w / 2, 0], [w / 2, 0], [w / 2, t], [t / 2, t], [t / 2, h], [-t / 2, h], [-t / 2, t], [-w / 2, t]]], // prettier-ignore
  },
  'I beam': {
    size: mm(80, 120), wall: 0.008, about: 'a girder: the line runs through its middle',
    make({ w, h, t }) {
      const [a, b, s] = [w / 2, h / 2, t * 0.35]
      return [[[-a, -b], [a, -b], [a, t - b], [s, t - b], [s, b - t], [a, b - t], [a, b], [-a, b], [-a, b - t], [-s, b - t], [-s, t - b], [-a, t - b]]] // prettier-ignore
    },
  },
  'square tube': {
    size: mm(40, 40), wall: 0.003, soft: 1.6, about: 'a hollow bar with four sides: frames, legs, racks. The line runs through its middle',
    make: ({ w, h, t, arc }) => [roundOff(board(w, h), Math.min(t * 1.8, w * 0.3, h * 0.3), arc(4)), roundOff(board(w - 2 * t, h - 2 * t), Math.min(t * 0.9, w * 0.2), arc(3))],
  },
  pipe: {
    size: mm(34, 34), wall: 0.003, about: 'a round pipe, hollow at its ends. The line runs through its middle',
    make: ({ w, t, arc }) => [circle(w / 2, arc(32, 8)), circle(Math.max(w / 2 - t, w * 0.05), arc(32, 8))],
  },
  'square bar': { size: mm(20, 20), about: 'a solid bar with four sides, its middle on the line: iron work with twist, or what cuts a groove', make: ({ w, h }) => [board(w, h)] },
  'flat bar': { size: mm(40, 5), about: 'a flat bar that lies on the line', make: ({ w, h }) => [board(w, h, [0, h / 2])] },
  'half round': { size: mm(12, 6), about: 'a bead: flat below, round above', make: ({ w, h, arc }) => [arced(1, 0, 180, arc(14, 5)).map(([x, y]) => [(x * w) / 2, y * h])] },
  strap: {
    size: mm(38, 2.2), about: 'webbing as of bags and belts, with ribs along it',
    make({ w, h, few }) {
      if (few) return [board(w, h, [0, h / 2])]
      const ribs = clamp(Math.round(w / 0.005), 4, 14)
      const top = evenly(ribs * 4 + 1).map((i) => [w * 0.47 - (w * 0.94 * i) / (ribs * 4), h * (0.84 + 0.16 * Math.cos((i / 4) * 2 * Math.PI))])
      return [[[-w * 0.47, 0], [w * 0.47, 0], [w * 0.495, h * 0.2], [w / 2, h * 0.5], [w * 0.495, h * 0.8], ...top, [-w * 0.495, h * 0.8], [-w / 2, h * 0.5], [-w * 0.495, h * 0.2]]] // prettier-ignore
    },
  },
  moulding: {
    size: mm(45, 20), about: 'a moulded strip, high at its outer side and low at its inner one: frames, doors, table tops, plinths',
    make({ w, h, arc }) {
      const n = arc(10, 3)
      const wave = evenly(n + 1).map((i) => [w * 0.2 - w * 0.48 * (i / n), h * (0.66 + 0.3 * Math.cos((i / n) * Math.PI))])
      const bead = arced(1, 60, 180, arc(6, 2)).map(([x, y]) => [-w * 0.4 + x * w * 0.1, h * 0.16 + y * h * 0.2])
      return [[[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.82], ...arced(1, 0, 90, arc(5, 2)).map(([x, y]) => [w * 0.38 + x * w * 0.08, h * 0.82 + y * h * 0.18]), [w * 0.26, h], ...wave, [-w * 0.3, h * 0.36], ...bead]] // prettier-ignore
    },
  },
  seal: {
    size: mm(10, 9), about: 'a rubber seal, round on a flat foot: round doors, lids and windows',
    make: ({ w, h, arc }) => [[[-w / 2, 0], [w / 2, 0], [w / 2, h * 0.14], [w * 0.3, h * 0.2], ...arced(1, -40, 220, arc(16, 5)).map(([x, y]) => [x * w * 0.38, h * 0.58 + y * h * 0.42]), [-w * 0.3, h * 0.2], [-w / 2, h * 0.14]]], // prettier-ignore
  },
  rope: {
    size: mm(12, 12), lay: 3.2, turns: 3, about: 'three strands laid round one another. The line runs through its middle',
    make({ w, few, arc }) {
      if (few) return [circle(w / 2, arc(12, 6))]
      const [r, d] = [w / 4.31, (w / 4.31) * 1.155]
      const n = arc(8, 6)
      return [evenly(n * 3).map((i) => {
        const a = ((i / n) * 120 - 60) * RAD
        const off = ((((a / RAD + 60) % 120) + 120) % 120 - 60) * RAD
        const far = d * Math.cos(off) + Math.sqrt(Math.max(r * r - (d * Math.sin(off)) ** 2, 0))
        return [Math.cos(a) * far, Math.sin(a) * far]
      })] // prettier-ignore
    },
  },
  hose: { size: mm(30, 30), ribs: 0.24, about: 'a ribbed hose. The line runs through its middle', make: ({ w, arc }) => [circle(w / 2, arc(20, 8))] },
}

// ---- the line

// The places that a line goes through, those that lie on one another once: { line, ring }.
function lineOf({ points, closed, smooth, bend }, fine) {
  const known = points.filter((p, i) => !i || distance(p, points[i - 1]) > 1e-6)
  if (closed && known.length > 2 && distance(known[0], known[known.length - 1]) < 1e-6) known.pop()
  if (known.length < 2) throw new Error('its line has no length: it needs two points or more, at different places')
  const ring = closed && known.length > 2
  if (smooth && known.length > 2) return { line: through(known, { closed: ring, parts: Math.max(3, Math.round(8 * fine)) }), ring }
  return { line: bend > 0 ? bent(known, bend, Math.max(2, Math.round(6 * fine)), ring) : known, ring }
}

// bent has a line of places go round its corners with a radius, as far as its sides leave room for that.
export function bent(points, radius, steps, ring = false) {
  const n = points.length
  return points.flatMap((p, i) => {
    if (!ring && (i === 0 || i === n - 1)) return [p]
    const to = [points[(i + n - 1) % n], points[(i + 1) % n]].map((q) => ({ way: unit(sub(q, p)), long: distance(q, p) }))
    const turn = Math.acos(clamp(-dot(to[0].way, to[1].way), -1, 1))
    if (turn < 0.5 * RAD || turn > 179 * RAD) return [p]
    const back = Math.min(radius * Math.tan(turn / 2), to[0].long * 0.495, to[1].long * 0.495)
    const r = back / Math.tan(turn / 2)
    const middle = add(p, mul(unit(add(to[0].way, to[1].way)), r / Math.cos(turn / 2)))
    const first = unit(sub(add(p, mul(to[0].way, back)), middle))
    const about = unit(cross(first, sub(add(p, mul(to[1].way, back)), middle)))
    return evenly(steps + 1).map((k) => add(middle, mul(spin(turnAbout(about, ((turn / RAD) * k) / steps), first), r)))
  })
}

// Frames says at each place of a line what is out and what is up across it. At a bend a section lies in the plane that halves it, and is as
// wide there as both sides need, so that they meet in a mitre.
class Frames {
  constructor(line, ring, up = null, parallel = false) {
    Object.assign(this, { line, ring })
    const n = line.length
    const whole = line.reduce(add, [0, 0, 0]).map((k) => k / n)
    const from = line.map((p) => sub(p, whole))
    const normal = mul(from.reduce((sum, p, i) => add(sum, cross(p, from[(i + 1) % n])), [0, 0, 0]), 0.5)
    const long = line.slice(1).reduce((sum, p, i) => sum + distance(p, line[i]), 0) || 1
    const bends = Math.hypot(...normal) > long * long * 1e-4
    const flat = bends && from.every((p) => Math.abs(dot(p, unit(normal))) < long * 0.01)
    const ahead = unit(sub(line[n - 1], line[0]), unit(sub(line[1], line[0])))
    let top = up
    // What lies flat has its top where one looks at it from: up, to the front or to the right.
    if (!top && flat && !parallel) {
      const look = unit(normal)
      const k = [1, 2, 0].reduce((best, one) => (Math.abs(look[one]) > Math.abs(look[best]) + 0.01 ? one : best), 1)
      top = look[k] < 0 ? mul(look, -1) : look
    }
    const fixed = Boolean(top) || !bends || parallel
    top ??= Math.abs((bends && !parallel ? unit(sub(line[1], line[0])) : ahead)[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]
    const count = ring ? n : n - 1
    this.ways = evenly(count).map((i) => (parallel ? ahead : unit(sub(line[(i + 1) % n], line[i]))))
    this.ups = []
    this.ways.forEach((way, i) => {
      const across = sub(top, mul(way, dot(way, top)))
      const last = this.ups[i - 1]
      if ((fixed || !i) && Math.hypot(...across) > 0.05) this.ups.push(unit(across))
      else if (last) this.ups.push(unit(spin(turnBetween(this.ways[i - 1], way), last)))
      else this.ups.push(unit(cross(way, Math.abs(way[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])))
    })
    if (ring && !fixed) {
      // What it turned by on the way round is given back bit by bit, so that the ends meet.
      const last = spin(turnBetween(this.ways[count - 1], this.ways[0]), this.ups[count - 1])
      const off = Math.atan2(dot(cross(last, this.ups[0]), this.ways[0]), dot(last, this.ups[0])) / RAD
      this.ups = this.ups.map((one, i) => spin(turnAbout(this.ways[i], (off * i) / count), one))
    }
    this.outs = this.ways.map((way, i) => cross(way, this.ups[i]))
    const out = this.outs[0]
    const k = [2, 0, 1].reduce((best, one) => (Math.abs(out[one]) > Math.abs(out[best]) + 0.01 ? one : best), 2)
    // backwards says that what is out looks inwards, so the line has to be taken from its other end.
    this.backwards = bends && !parallel ? dot(normal, this.ups[0]) < -long * long * 1e-5 : out[k] < 0
    this.lies = parallel
  }

  // at is where [out, up] of a section is at a place of the line.
  at(i, [x, y]) {
    const n = this.line.length
    const count = this.ways.length
    const [before, after] = [this.ring ? (i + count - 1) % count : i - 1, this.ring ? i % count : i]
    const sides = [before, after].filter((k) => k >= 0 && k < count)
    const middle = this.line[i % n]
    if (this.lies || sides.length < 2) return add(middle, add(mul(this.outs[sides[0]], x), mul(this.ups[sides[0]], y)))
    const plane = unit(add(this.ways[before], this.ways[after]), this.ways[after])
    let sum = [0, 0, 0]
    for (const k of sides) {
      const off = add(mul(this.outs[k], x), mul(this.ups[k], y))
      sum = add(sum, sub(off, mul(this.ways[k], dot(off, plane) / Math.max(dot(this.ways[k], plane), 0.26))))
    }
    return add(middle, mul(sum, 0.5))
  }
}

function framesOf(line, ring, up, parallel) {
  const first = new Frames(line, ring, up, parallel)
  return first.backwards ? new Frames(line.slice().reverse(), ring, up, parallel) : first
}

// ---- a section along a line

// sectionOf is how wide and how high the section of a sweep is, as far as it is said or known.
export function sectionOf({ section, size }) {
  const own = SECTIONS[section]
  if (!own) return [size ?? boxOf2(section)].flat()
  const [w, h] = [size ?? own.size].flat()
  return [w, h ?? own.size[1] * (w / own.size[0])]
}

// boxOf2 is how wide and how high an outline of one's own is.
function boxOf2(section) {
  const all = (typeof section === 'string' ? linesOf(section, 1).map((one) => one.points) : [section]).flat()
  return [0, 1].map((k) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k])))
}

// outlinesFor are the outlines of a section, those of one shape together, each with its holes.
function outlinesFor({ section, size, wall, bevel }, fine) {
  const few = fine < 0.75
  const own = SECTIONS[section]
  const arc = (usual, least = 2) => Math.max(least, Math.round(usual * fine))
  let loops
  let width
  if (own) {
    const [w, h] = sectionOf({ section, size })
    const t = clamp(wall ?? own.wall * Math.min(1, Math.min(w / own.size[0], h / own.size[1]) * 1.6), 1e-5, Math.min(w, h) * 0.45)
    width = w
    loops = own.make({ w, h, t, arc, few })
  } else {
    loops = typeof section === 'string' ? linesOf(section, fine).map((one) => one.points) : [section]
    const box = [0, 1].map((k) => [Math.min(...loops.flat().map((p) => p[k])), Math.max(...loops.flat().map((p) => p[k]))])
    const spans = box.map(([low, high]) => high - low || 1)
    if (size) {
      const said = [size].flat()
      const by = [said[0] / spans[0], (said[1] ?? (said[0] * spans[1]) / spans[0]) / spans[1]]
      loops = loops.map((loop) => loop.map((p) => [p[0] * by[0], p[1] * by[1]]))
      width = said[0]
    } else width = spans[0]
  }
  const shapes = nest(loops)
  if (!shapes.length) throw new Error('its section closes round nothing: it needs three points or more that are not in a line')
  if (crossing(shapes.flat())) throw new Error('the outline of its section crosses itself')
  const soft = bevel > 0 && !few ? bevel : 0
  return { shapes: soft ? shapes.map((all) => all.map((loop) => roundOff(loop, soft, arc(4)))) : shapes, width, lay: few ? 0 : (own?.lay ?? 0), turns: own?.turns ?? 1, ribs: few ? 0 : (own?.ribs ?? 0), soft }
}

// sweep draws a section along a line.
export function sweep(p, fine) {
  const { line: places, ring } = lineOf(p, fine)
  const frames = framesOf(places, ring, p.up)
  const { shapes, width, lay, turns, ribs, soft } = outlinesFor(p, fine)
  const { line } = frames
  const count = frames.ways.length
  const longs = evenly(count).map((i) => distance(line[i], line[(i + 1) % line.length]))
  const long = longs.reduce((a, b) => a + b, 0)
  // How far it turns on its way: a rope that closes has whole strands where its ends meet.
  let turn = p.twist + (lay ? (360 * long) / (lay * width) : 0)
  if (ring && turn) turn = Math.round(turn / (360 / turns)) * (360 / turns)
  const pitch = ribs ? long / Math.max(1, Math.round(long / (ribs * width))) : 0
  const step = Math.min(turn ? (long * (lay ? 24 : 12)) / Math.abs(turn) / fine : Infinity, pitch ? pitch / Math.max(4, Math.round(5 * fine)) : Infinity)
  const ends = ring ? 0 : Math.min(soft, longs[0] * 0.45, longs[count - 1] * 0.45)
  const bevels = Math.max(2, Math.round(4 * fine))

  // The rows that it goes through: in which stretch, how far along that, and how far its rim is drawn in.
  const rows = []
  let gone = 0
  for (let i = 0; i < count; i++) {
    const parts = Math.max(1, Math.ceil(longs[i] / step - 1e-6))
    const [low, high] = [!i && ends ? ends : 0, i === count - 1 && ends ? longs[i] - ends : longs[i]]
    if (!i && ends) for (let k = 0; k < bevels; k++) rows.push({ i, far: ends * (1 - Math.cos(((k / bevels) * Math.PI) / 2)), gone, into: 1 - Math.sin(((k / bevels) * Math.PI) / 2) })
    for (let k = 0; k < parts; k++) rows.push({ i, far: low + ((high - low) * k) / parts, gone, into: 0 })
    if (i === count - 1 && !ring) {
      rows.push({ i, far: high, gone, into: 0 })
      if (ends) for (let k = 1; k <= bevels; k++) rows.push({ i, far: high + ends * Math.sin(((k / bevels) * Math.PI) / 2), gone, into: 1 - Math.cos(((k / bevels) * Math.PI) / 2) })
    }
    gone += longs[i]
  }
  const spun = (p.turn ?? 0) * RAD
  return together(
    shapes.map((loops) => {
      const moves = ends ? drawIn(loops, ends) : null
      const points = []
      const starts = rows.map(({ i, far, gone: before, into }) => {
        const first = points.length / 3
        const s = before + far
        const a = spun + (turn ? ((turn * s) / long) * RAD : 0)
        const grown = pitch ? 1 - 0.13 * (0.5 + 0.5 * Math.cos((s / pitch) * 2 * Math.PI)) ** 1.6 : 1
        const [cos, sin] = [Math.cos(a) * grown, Math.sin(a) * grown]
        const t = longs[i] ? far / longs[i] : 0
        loops.forEach((loop, l) =>
          loop.forEach((q, k) => {
            const [x, y] = into ? [q[0] + moves[l][k][0] * into, q[1] + moves[l][k][1] * into] : q
            const at = [x * cos - y * sin, x * sin + y * cos]
            const low = frames.at(i, at)
            points.push(...(t < 1e-9 ? low : add(mul(low, 1 - t), mul(frames.at(i + 1, at), t))))
          }),
        )
        return first
      })
      const faces = []
      const uvs = []
      const many = ring ? rows.length : rows.length - 1
      let from = 0
      for (const loop of loops) {
        const around = loop.map((q, k) => Math.hypot(loop[(k + 1) % loop.length][0] - q[0], loop[(k + 1) % loop.length][1] - q[1]))
        const total = around.reduce((a, b) => a + b, 0) || 1
        let u = 0
        loop.forEach((_, k) => {
          const next = (k + 1) % loop.length
          const [u0, u1] = [u / total, (u + around[k]) / total]
          u += around[k]
          for (let r = 0; r < many; r++) {
            const [a, b] = [starts[r] + from, starts[(r + 1) % rows.length] + from]
            const [v0, v1] = [(rows[r].gone + rows[r].far) / long, r + 1 === rows.length ? 1 : (rows[r + 1].gone + rows[r + 1].far) / long]
            faces.push([a + next, a + k, b + k, b + next])
            uvs.push([u1, v0, u0, v0, u0, v1, u1, v1])
          }
        })
        from += loop.length
      }
      if (!ring) closeEnds({ points, faces, uvs }, loops.map((loop, l) => loop.map((q, k) => (moves ? [q[0] + moves[l][k][0], q[1] + moves[l][k][1]] : q))), starts[0], starts[rows.length - 1])
      return body(points, faces, uvs)
    }),
  )
}

// closeEnds closes the two ends of a body with the flat shape of its section.
function closeEnds({ faces, uvs }, loops, first, last) {
  const flat = loops.flat()
  const box = [0, 1].map((k) => [Math.min(...flat.map((q) => q[k])), Math.max(...flat.map((q) => q[k]))])
  const plan = ([x, y]) => [(x - box[0][0]) / (box[0][1] - box[0][0] || 1), (y - box[1][0]) / (box[1][1] - box[1][0] || 1)]
  for (const face of capOf(loops)) {
    faces.push(face.map((i) => first + i))
    uvs.push(face.flatMap((i) => plan(flat[i])))
    const back = face.slice().reverse()
    faces.push(back.map((i) => last + i))
    uvs.push(back.flatMap((i) => [1 - plan(flat[i])[0], plan(flat[i])[1]]))
  }
}

// ---- sections one after the other

// The outlines that a section of a loft has by name: each in a square from -1 to 1, all of as many points, beginning on the right.
export const OUTLINES = {
  round: { about: 'an ellipse', make: (n) => circle(1, n) },
  box: {
    about: 'a board with round corners: round says how round, 0 to 1',
    make(n, { round = 0.3, w, h }) {
      const r = clamp(round, 0.001, 1) * Math.min(w, h)
      const each = n / 4
      const corner = (x, y, from) => evenly(each).map((i) => [x * (w - r) + Math.cos((from + (90 * i) / (each - 1)) * RAD) * r, y * (h - r) + Math.sin((from + (90 * i) / (each - 1)) * RAD) * r])
      const all = [...corner(1, 1, 0), ...corner(-1, 1, 90), ...corner(-1, -1, 180), ...corner(1, -1, 270)]
      return all.map(([x, y]) => [x / w, y / h])
    },
  },
  foil: {
    about: 'the section of a wing or a blade: thick and round where it meets the air, at its left, sharp at its right, a little hollow below',
    make(n) {
      const half = n / 2
      const line = (x) => (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4) * 10
      const bow = (x) => 0.32 * 4 * x * (1 - x)
      const up = evenly(half + 1).map((i) => 0.5 - 0.5 * Math.cos((1 - i / half) * Math.PI))
      const all = [...up.map((x) => [x * 2 - 1, bow(x) + line(x)]), ...up.slice(1, -1).reverse().map((x) => [x * 2 - 1, bow(x) - line(x)])]
      const [low, high] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
      return all.map(([x, y]) => [x, ((y - low) / (high - low)) * 2 - 1])
    },
  },
  lens: { about: 'two arcs that meet in a sharp edge on both sides: a leaf, a sword', make: (n) => circle(1, n).map(([x, y]) => [x, Math.sign(y) * (1 - x * x)]) },
}

// resampled is an outline with so many points, evenly along it from where it is furthest to the right.
function resampled(loop, n) {
  const first = loop.reduce((best, p, i) => (p[0] > loop[best][0] + 1e-9 ? i : best), 0)
  const line = evenly(loop.length + 1).map((i) => loop[(first + i) % loop.length])
  const longs = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]))
  const total = longs.reduce((a, b) => a + b, 0)
  let [i, gone] = [0, 0]
  return evenly(n).map((k) => {
    const s = (total * k) / n
    while (i < longs.length - 1 && gone + longs[i] < s) gone += longs[i++]
    const t = longs[i] ? (s - gone) / longs[i] : 0
    return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]
  })
}

// loft goes from section to section.
export function loft(p, fine) {
  const n = Math.max(8, Math.round((32 * fine) / 4) * 4)
  const drawn = p.sections.map((one, s) => {
    const said = one.outline ?? p.outline
    const [w, h] = one.size.map((k) => Math.max(k, 1e-5) / 2)
    const named = OUTLINES[said]
    if (named) return { one, w, h, named, points: named.make(n, { round: one.round ?? undefined, w, h }) }
    const loops = typeof said === 'string' ? linesOf(said, fine).map((line) => line.points) : [said]
    const [shape] = nest(loops)
    if (!shape) throw new Error(`the outline of its ${s + 1}. section closes round nothing: it needs three points or more that are not in a line`)
    const box = [0, 1].map((k) => [Math.min(...shape[0].map((q) => q[k])), Math.max(...shape[0].map((q) => q[k]))])
    return { one, w, h, points: shape[0].map((q) => q.map((v, k) => ((v - box[k][0]) / (box[k][1] - box[k][0] || 1)) * 2 - 1)) }
  })
  // All have as many points, so that each goes to one of the next.
  const same = drawn.every(({ points }) => points.length === drawn[0].points.length)
  const most = same ? drawn[0].points.length : Math.max(n * 2, ...drawn.map(({ points }) => points.length))
  const known = drawn.map(({ one, w, h, points }) => [...one.at, w, h, one.turn ?? 0, ...(same ? points : resampled(points, most)).flat()])
  if (known.slice(1).some((q, i) => distance(q, known[i]) < 1e-7)) throw new Error('two of its sections are at the same place')
  const smooth = p.smooth && known.length > 2
  const turns = Math.max(0, ...known.slice(1).map((q, i) => Math.abs(q[5] - known[i][5])))
  const each = smooth ? Math.max(3, Math.round(8 * fine)) : Math.max(1, Math.ceil(turns / (8 / fine)))
  const rows = smooth ? through(known, { parts: each, places: 3 }) : known.slice(0, -1).flatMap((a, i) => evenly(each).map((k) => a.map((v, j) => v + ((known[i + 1][j] - v) * k) / each))).concat([known[known.length - 1]])
  // Between two sections it is never wider or thinner than at both.
  rows.forEach((row, i) => {
    const k = Math.min(Math.floor(i / each), known.length - 2)
    for (const j of [3, 4]) row[j] = clamp(row[j], Math.min(known[k][j], known[k + 1][j]), Math.max(known[k][j], known[k + 1][j]))
  })
  const line = rows.map((row) => row.slice(0, 3))
  let frames = new Frames(line, false, p.up, p.parallel)
  if (frames.backwards) {
    rows.reverse()
    frames = new Frames(line.reverse(), false, p.up, p.parallel)
  }
  const points = []
  const lines = []
  const put = (i, off, by) => {
    const [, , , w, h, turn, ...flat] = rows[i]
    const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
    lines.push({ from: points.length / 3, tip: by * Math.max(w, h) < 2e-5 })
    const way = mul(frames.ways[Math.min(i, frames.ways.length - 1)], off)
    if (by * Math.max(w, h) < 2e-5) return void points.push(...add(line[i], way))
    for (let k = 0; k < most; k++) {
      const [x, y] = [flat[k * 2] * w * by, flat[k * 2 + 1] * h * by]
      points.push(...add(frames.at(i, [x * cos - y * sin, x * sin + y * cos]), way))
    }
  }
  const domes = p.ends === 'round' ? Math.max(2, Math.round(5 * fine)) : 0
  const last = rows.length - 1
  const high = (i) => Math.min(rows[i][3], rows[i][4])
  if (domes) for (let k = domes; k > 0; k--) put(0, -Math.sin(((k / domes) * Math.PI) / 2) * high(0), k === domes ? 0 : Math.cos(((k / domes) * Math.PI) / 2))
  rows.forEach((_, i) => put(i, 0, 1))
  if (domes) for (let k = 1; k <= domes; k++) put(last, Math.sin(((k / domes) * Math.PI) / 2) * high(last), k === domes ? 0 : Math.cos(((k / domes) * Math.PI) / 2))

  const faces = []
  const uvs = []
  for (let r = 0; r < lines.length - 1; r++) {
    const [a, b] = [lines[r], lines[r + 1]]
    const [v0, v1] = [r / (lines.length - 1), (r + 1) / (lines.length - 1)]
    if (a.tip && b.tip) continue
    for (let k = 0; k < most; k++) {
      const next = (k + 1) % most
      const [u0, u1] = [k / most, (k + 1) / most]
      if (a.tip) {
        faces.push([a.from, b.from + k, b.from + next])
        uvs.push([(u0 + u1) / 2, v0, u0, v1, u1, v1])
      } else if (b.tip) {
        faces.push([a.from + next, a.from + k, b.from])
        uvs.push([u1, v0, u0, v0, (u0 + u1) / 2, v1])
      } else {
        faces.push([a.from + next, a.from + k, b.from + k, b.from + next])
        uvs.push([u1, v0, u0, v0, u0, v1, u1, v1])
      }
    }
  }
  const flatOf = ({ from }, i) => {
    const turn = rows[i][5] * RAD
    return evenly(most).map((k) => {
      const [x, y] = [rows[i][6 + k * 2] * rows[i][3], rows[i][7 + k * 2] * rows[i][4]]
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), from + k]
    })
  }
  const lid = (row, i, front) => {
    if (row.tip) return
    const flat = flatOf(row, i)
    for (const face of capOf([flat])) {
      const three = front ? face : face.slice().reverse()
      faces.push(three.map((k) => flat[k][2]))
      uvs.push(three.flatMap((k) => [0.5 + flat[k][0] / (4 * rows[i][3]), 0.5 + flat[k][1] / (4 * rows[i][4])]))
    }
  }
  lid(lines[0], 0, true)
  lid(lines[lines.length - 1], last, false)
  return body(points, faces, uvs)
}
