// riding.js: fine detail that rides on a form. While a brush with `keep` shapes the large form of a surface (large.js), each point of
// it stays as far from that form as it was, and turned with what lies beneath: pores keep their depth on a cheek that is pulled
// out, and letters on a sleeve turn with the arm. at, looks are the form as it was, now, turned as the brush has it by now.
//
// What is smoothed out also slides along the surface, further where the mesh is fine on one side and coarse on the other. A brush would
// find each point a little beside where it lies then, and a smooth bulge would come out ragged about each bolt. So `at` is the place of
// the form right beneath a point, and how the form turns there is told by how far those about it have gone (`turns`), and not by its
// faces: those of the wall of a bolt all lie in one place there. The form as it was smoothed, skin, is only for whoever draws it.
import { largeOf } from './large.js'

export class Riding {
  constructor(state, size, axes = []) {
    const { at, looks, base } = formOf(state, size, axes)
    Object.assign(this, { state, at, looks, base, now: at.slice(), skin: base.slice(), turned: looks.slice(), was: state.points.slice(0, at.length) })
    this.isOut = new Uint8Array(state.count) // whether a point was put anywhere
    this.list = [] // those that were
  }

  // put has all that lies on some points of the form, and beside them, stand where the form is now: it answers which.
  put(list) {
    const { state, at, base, now, skin, isOut } = this
    for (const i of list) for (let k = i * 3; k < i * 3 + 3; k++) skin[k] = base[k] + now[k] - at[k]
    const about = aboutOf(state, aboutOf(state, list))
    this.turns(about)
    for (const i of about) {
      this.ride(i)
      if (isOut[i]) continue
      isOut[i] = 1
      this.list.push(i)
    }
    return about
  }

  // turns finds where the form looks now at some points: it takes the one map from where all about a point lay to where they have gone that
  // fits best, each by how far it lies from there, and turns the look with that.
  turns(list) {
    const { state, looks, turned } = this
    const { corners, head, next } = state
    const wide = aboutOf(state, list)
    const slot = (state.slot = state.slot?.length >= state.gone.length ? state.slot : new Int32Array(state.gone.length).fill(-1))
    const sums = new Float64Array(wide.length * SUMS)
    wide.forEach((i, l) => {
      slot[i] = l
      this.goes(i, sums, l * SUMS)
    })
    for (const i of list) {
      ALL.fill(0)
      for (let c = head[i], j = i; ; c = next[c]) {
        const o = slot[j] * SUMS
        for (let k = 0; k < SUMS; k++) ALL[k] += sums[o + k]
        if (c < 0) break
        j = corners[state.after(c)]
      }
      turn(looks, turned, i * 3)
    }
    for (const i of wide) slot[i] = -1
  }

  // goes adds up what those beside a point say: how they lie to it (six numbers, as it is the same both ways), and how much further they
  // have gone than it has, by how they lie (nine).
  goes(i, sums, s) {
    const { state, at, now } = this
    const { corners, head, next } = state
    const o = i * 3
    const [dx, dy, dz] = [now[o] - at[o], now[o + 1] - at[o + 1], now[o + 2] - at[o + 2]]
    for (let c = head[i]; c >= 0; c = next[c]) {
      const j = corners[state.after(c)] * 3
      const [x, y, z] = [at[j] - at[o], at[j + 1] - at[o + 1], at[j + 2] - at[o + 2]]
      const [u, v, w] = [now[j] - at[j] - dx, now[j + 1] - at[j + 1] - dy, now[j + 2] - at[j + 2] - dz]
      sums[s] += x * x
      sums[s + 1] += x * y
      sums[s + 2] += x * z
      sums[s + 3] += y * y
      sums[s + 4] += y * z
      sums[s + 5] += z * z
      sums[s + 6] += u * x
      sums[s + 7] += u * y
      sums[s + 8] += u * z
      sums[s + 9] += v * x
      sums[s + 10] += v * y
      sums[s + 11] += v * z
      sums[s + 12] += w * x
      sums[s + 13] += w * y
      sums[s + 14] += w * z
    }
  }

  // ride puts one point where it stands on the form: as far off as it was, by the turn that the form has made there.
  ride(i) {
    const { state, at, looks, now, turned, was } = this
    const { points, corners, head, next } = state
    const o = i * 3
    const [ax, ay, az] = [looks[o], looks[o + 1], looks[o + 2]]
    const [bx, by, bz] = [turned[o], turned[o + 1], turned[o + 2]]
    // The shortest turn from where the form looked to where it looks,
    const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
    const much = 1 / Math.max(1 + ax * bx + ay * by + az * bz, 1e-3)
    const [gx, gy, gz] = [at[o], at[o + 1], at[o + 2]]
    const [hx, hy, hz] = [now[o], now[o + 1], now[o + 2]]
    // and what it has turned about that way itself: told by how those beside it lie now.
    let [side, along] = [0, 0]
    for (let c = head[i]; c >= 0; c = next[c]) {
      const j = corners[state.after(c)] * 3
      const [p, q, r] = [at[j] - gx, at[j + 1] - gy, at[j + 2] - gz]
      const [cx, cy, cz] = [y * r - z * q, z * p - x * r, x * q - y * p]
      const [u, v, w] = [p + cx + (y * cz - z * cy) * much, q + cy + (z * cx - x * cz) * much, r + cz + (x * cy - y * cx) * much]
      const [s, t, k] = [now[j] - hx, now[j + 1] - hy, now[j + 2] - hz]
      const [high, up] = [u * bx + v * by + w * bz, s * bx + t * by + k * bz]
      along += u * s + v * t + w * k - high * up
      side += (v * k - w * t) * bx + (w * s - u * k) * by + (u * t - v * s) * bz
    }
    const long = Math.hypot(side, along)
    const [sin, cos] = long > 1e-300 ? [side / long, along / long] : [0, 1]
    const [p, q, r] = [was[o] - gx, was[o + 1] - gy, was[o + 2] - gz]
    const [cx, cy, cz] = [y * r - z * q, z * p - x * r, x * q - y * p]
    const [u, v, w] = [p + cx + (y * cz - z * cy) * much, q + cy + (z * cx - x * cz) * much, r + cz + (x * cy - y * cx) * much]
    const high = (u * bx + v * by + w * bz) * (1 - cos)
    points[o] = hx + u * cos + (by * w - bz * v) * sin + bx * high
    points[o + 1] = hy + v * cos + (bz * u - bx * w) * sin + by * high
    points[o + 2] = hz + w * cos + (bx * v - by * u) * sin + bz * high
  }
}

const SUMS = 15
const ALL = new Float64Array(SUMS)
const [ONE, TWO] = [new Float64Array(3), new Float64Array(3)]

// turn writes where something looks after the map that ALL tells of, which looked to n (at o in looks).
function turn(looks, turned, o) {
  const [nx, ny, nz] = [looks[o], looks[o + 1], looks[o + 2]]
  // Of what is flat nobody knows how it goes on out of its plane: there it stays as it is.
  const much = ALL[0] + ALL[3] + ALL[5]
  const [a, b, c] = [ALL[0] + nx * nx * much, ALL[1] + nx * ny * much, ALL[2] + nx * nz * much]
  const [d, e, f] = [ALL[3] + ny * ny * much, ALL[4] + ny * nz * much, ALL[5] + nz * nz * much]
  const [p, q, r] = [d * f - e * e, c * e - b * f, b * e - c * d]
  const all = a * p + b * q + c * r
  if (!(all > much * much * much * 1e-9)) return
  const [s, t, u] = [a * f - c * c, b * c - a * e, a * d - b * b]
  // Two ways along the surface, and where they go.
  const [x, y, z] = Math.abs(nx) < 0.6 ? [0, nz, -ny] : [-nz, 0, nx]
  gone(x, y, z)
  ONE.set(TWO)
  gone(ny * z - nz * y, nz * x - nx * z, nx * y - ny * x)
  const [i, j, k] = [ONE[1] * TWO[2] - ONE[2] * TWO[1], ONE[2] * TWO[0] - ONE[0] * TWO[2], ONE[0] * TWO[1] - ONE[1] * TWO[0]]
  const size = Math.sqrt(i * i + j * j + k * k)
  if (!(size > 0)) return
  turned[o] = i / size
  turned[o + 1] = j / size
  turned[o + 2] = k / size

  function gone(g, h, l) {
    const [m, n, w] = [(p * g + q * h + r * l) / all, (q * g + s * h + t * l) / all, (r * g + t * h + u * l) / all]
    TWO[0] = g + ALL[6] * m + ALL[7] * n + ALL[8] * w
    TWO[1] = h + ALL[9] * m + ALL[10] * n + ALL[11] * w
    TWO[2] = l + ALL[12] * m + ALL[13] * n + ALL[14] * w
  }
}

// aboutOf are some points with all that share a face with one of them.
function aboutOf(state, list) {
  const { head, next, owner, first, sides, corners, stamp } = state
  const mark = ++state.now
  const out = []
  for (const i of list) {
    for (let c = head[i]; c >= 0; c = next[c]) {
      for (let d = first[owner[c]], end = d + sides[owner[c]]; d < end; d++) {
        if (stamp[corners[d]] === mark) continue
        stamp[corners[d]] = mark
        out.push(corners[d])
      }
    }
  }
  return out
}

// formOf is the large form of a surface as it is now. What it was the last time is at hand for as long as the surface is the same,
// so that somebody can have it found before a brush comes down. axes are those that a stroke is mirrored over.
export function formOf(state, size, axes = []) {
  const print = printOf(state)
  if (state.form?.size !== size || state.form.print !== print) state.form = { size, print, ...beneath(state, largeOf(state, size)), sides: new Map() }
  const { form } = state
  if (!axes.length) return form
  const key = axes.join()
  if (!form.sides.has(key)) form.sides.set(key, evenly(state, form, axes))
  return form.sides.get(key)
}

// beneath is a form with the place of it right below each point (at), and that where the point itself has come to lie on it (base).
function beneath({ ground, count }, { at: base, looks }) {
  const at = new Float64Array(count * 3)
  for (let i = 0; i < count * 3; i += 3) {
    const deep = (base[i] - ground[i]) * looks[i] + (base[i + 1] - ground[i + 1]) * looks[i + 1] + (base[i + 2] - ground[i + 2]) * looks[i + 2]
    for (let k = 0; k < 3; k++) at[i + k] = ground[i + k] + looks[i + k] * deep
  }
  return { at, looks, base }
}

// evenly has the form of a body that is the same on both sides be so too, to the last bit: which points are put together to find it
// is chance, and another one on either side.
function evenly(state, form, axes) {
  const [at, looks, base] = [form.at, form.looks, form.base].map((list) => list.slice())
  const { count, ground } = state
  state.pair(axes)
  for (const axis of axes) {
    // One that is another body on either side has no two halves to make alike.
    let whole = true
    for (let i = 0; i < count && whole; i++) whole = state.twin(axis, i) >= 0
    if (!whole) continue
    for (let i = 0; i < count; i++) {
      const j = state.twin(axis, i)
      if (j === i) {
        for (const list of [at, looks, base]) list[i * 3 + axis] = 0
      } else if (ground[i * 3 + axis] > ground[j * 3 + axis]) {
        for (let k = 0; k < 3; k++) {
          const sign = k === axis ? -1 : 1
          for (const list of [at, looks, base]) list[j * 3 + k] = list[i * 3 + k] * sign
        }
      }
    }
  }
  return { at, looks, base }
}

// isReady says whether that is at hand.
export const isReady = (state, size) => state.form?.size === size && state.form.print === printOf(state)

// printOf is a number that another place of any point makes another one.
function printOf({ points, count }) {
  const words = new Int32Array(points.buffer, points.byteOffset, count * 6)
  let [a, b] = [count, 0x41c6ce57]
  for (let i = 0; i < words.length; i++) {
    a = Math.imul(a ^ words[i], 2654435761)
    b = (Math.imul(b, 31) + words[i]) | 0
  }
  return `${a}.${b}`
}
