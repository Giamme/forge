// lids.js: the opening between the lids of a person, as its eye has it: how far that reaches to each side. By it an eye lies in the
// shadow of its lids, and has a wet rim where they touch it.
const AROUND = 72 // ways in which it is measured
const STEP = 0.035 // of a radian, from the middle outward
const WIDEST = 1.45
const NEAR = [0.55, 1.9] // radii from the middle of an eye in which a lid lies, and no brow or nose

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((n) => n / l) } // prettier-ignore
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// skinNear gives the triangles of a body near a ball, in radii from its middle.
function skinNear({ points, corners, starts }, { middle, radius }) {
  const out = []
  const at = (c) => [0, 1, 2].map((k) => (points[corners[c] * 3 + k] - middle[k]) / radius)
  for (let f = 0; f + 1 < starts.length; f++) {
    const a = at(starts[f])
    if (Math.hypot(...a) > NEAR[1] + 0.8 || a[2] < -0.6) continue
    for (let c = starts[f] + 1; c + 1 < starts[f + 1]; c++) {
      const [e, g] = [at(c), at(c + 1)].map((p) => p.map((n, k) => n - a[k]))
      out.push([a, e, g])
    }
  }
  return out
}

// openingOf says how far somebody sees past the lids out of the middle of an eye: { far(way) } gives for a way out of there, [x, y, z], how
// many radians it lies within the opening, below nothing where a lid covers it, and how much it lies { above } and { inward }, of 1. Null is
// said of an eye that is closed. side is 1 for the left eye.
export function openingOf(body, eye, side) {
  const skin = skinNear(body, eye)
  const isFree = (d) => {
    for (const [a, e, g] of skin) {
      const p = cross(d, g)
      const det = dot(e, p)
      if (Math.abs(det) < 1e-9) continue
      const s = [-a[0], -a[1], -a[2]]
      const u = dot(s, p) / det
      if (u < -1e-6 || u > 1 + 1e-6) continue
      const q = cross(s, e)
      const v = dot(d, q) / det
      if (v < -1e-6 || u + v > 1 + 1e-6) continue
      const t = dot(g, q) / det
      if (t > NEAR[0] && t < NEAR[1]) return false
    }
    return true
  }
  // Its middle: of all ways to the front that no lid covers.
  const sum = [0, 0, 0]
  for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) {
    const d = unit([Math.tan(i * 0.1), Math.tan(j * 0.1), 1])
    if (Math.abs(i * 0.1) < 1.2 && isFree(d)) d.forEach((n, k) => (sum[k] += n))
  } // prettier-ignore
  if (!sum[2]) return null
  const out = unit(sum)
  if (!isFree(out)) return null
  const right = unit(cross([0, 1, 0], out))
  const up = cross(out, right)
  const way = (round, far) => [0, 1, 2].map((k) => out[k] * Math.cos(far) + (right[k] * Math.cos(round) + up[k] * Math.sin(round)) * Math.sin(far))
  const ends = Array.from({ length: AROUND }, (_, i) => {
    const round = (i / AROUND) * Math.PI * 2
    let low = 0
    while (low < WIDEST && isFree(way(round, low + STEP))) low += STEP
    let high = low + STEP
    for (let n = 0; n < 6; n++) {
      const half = (low + high) / 2
      if (isFree(way(round, half))) low = half
      else high = half
    }
    return low
  })
  const endAt = (round) => {
    const t = ((round / (Math.PI * 2) + 1) % 1) * AROUND
    const i = Math.floor(t) % AROUND
    return ends[i] + (ends[(i + 1) % AROUND] - ends[i]) * (t - Math.floor(t))
  }
  return {
    way,
    end: endAt,
    inward: (round) => -Math.cos(round) * side,
    of(d) {
      const [x, y, z] = [dot(d, right), dot(d, up), dot(d, out)]
      const round = Math.atan2(y, x)
      return { within: endAt(round) - Math.acos(Math.min(Math.max(z, -1), 1)), above: Math.sin(round), inward: -Math.cos(round) * side }
    },
  }
}
