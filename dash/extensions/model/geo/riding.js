// riding.js: fine detail that rides on a form. While a brush with `keep` shapes the large form of a surface (large.js), each point of
// it stays as far from that form as it was, and turned with what lies beneath: pores keep their depth on a cheek that is pulled
// out, and letters on a sleeve turn with the arm. at, looks are the form as it was, now, turned as the brush has it by now.
import { largeOf } from './large.js'

export class Riding {
  constructor(state, size, axes = []) {
    const { at, looks } = formOf(state, size, axes)
    Object.assign(this, { state, at, looks, now: at.slice(), turned: looks.slice(), was: state.points.slice(0, at.length) })
    this.isOut = new Uint8Array(state.count) // whether a point was put anywhere
    this.list = [] // those that were
  }

  // put has all that lies on some points of the form, and right beside them, stand where the form is now: it answers which.
  put(list) {
    const { state, now, turned, isOut } = this
    const about = aboutOf(state, list)
    for (const i of about) state.turnAt(i, now, turned)
    for (const i of about) {
      this.ride(i)
      if (isOut[i]) continue
      isOut[i] = 1
      this.list.push(i)
    }
    return about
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
  if (state.form?.size !== size || state.form.print !== print) state.form = { size, print, ...largeOf(state, size), sides: new Map() }
  const { form } = state
  if (!axes.length) return form
  const key = axes.join()
  if (!form.sides.has(key)) form.sides.set(key, evenly(state, form, axes))
  return form.sides.get(key)
}

// evenly has the form of a body that is the same on both sides be so too, to the last bit: which points are put together to find it
// is chance, and another one on either side.
function evenly(state, form, axes) {
  const [at, looks] = [form.at.slice(), form.looks.slice()]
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
        at[i * 3 + axis] = 0
        looks[i * 3 + axis] = 0
      } else if (ground[i * 3 + axis] > ground[j * 3 + axis]) {
        for (let k = 0; k < 3; k++) {
          const sign = k === axis ? -1 : 1
          at[j * 3 + k] = at[i * 3 + k] * sign
          looks[j * 3 + k] = looks[i * 3 + k] * sign
        }
      }
    }
  }
  return { at, looks }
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
