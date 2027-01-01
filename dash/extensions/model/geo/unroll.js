// unroll.js: lays the surface about a place flat, as one takes the peel off an orange: where each point then lies on the table,
// to the right and up from that place. A picture that is laid on it there is not smeared where the body turns away, as it
// would be if it came from the front.
//
//   unrolled(state, { place, corners, list, size, up, flip })
//     place, corners   where it is, and the corners of the face there, as Surface.nearest gives them
//     list             the points that are asked about, which hang together
//     size             what is smaller than that counts for nothing: so it lies on the form, not on each pore of it
//     up               a way that is up on the table, as far as the surface has it; flip has right be left, for a side in the mirror
//   gives { spots, torn, looks, look, right, up }: two numbers for each of the list, NaN for one that was not reached, those of the
//   list where the peel is torn, where the large form looks at each, and how the table lies in space
//
// On the far side of a body the peel meets itself: two points side by side there lie far apart on the table (isTorn). What lies
// between them on the table does not lie between them on the body.
import { largeOf } from './large.js'
import { Heap } from './charts.js'
import { cross, tangent } from './vec.js'

const TORN = 2 // times as far apart on the table as on the body: two points with a tear between them

// isTorn says whether two points that are so far apart on the table, squared, and so far on the body, squared, have a tear between them.
// What is smaller than `size` counts for nothing here as well: about each bump of a rough surface two ways come to a little less or more.
export const isTorn = (table, body, size) => table > Math.max(body * TORN * TORN, size * size)

export function unrolled(state, { place, corners, list, size, up, flip = false }) {
  const { at, looks } = largeOf(state, size, list)
  // What is smoothed out also draws together along the surface: only how far it has gone out or in counts, so that nothing gets nearer
  // to anything else on the table.
  const { ground } = state
  const deep = new Float64Array(list.length) // how far the form lies within the surface
  list.forEach((i, l) => {
    let off = 0
    for (let k = 0; k < 3; k++) off += (at[l * 3 + k] - ground[i * 3 + k]) * looks[l * 3 + k]
    deep[l] = Math.max(0, -off)
    for (let k = 0; k < 3; k++) at[l * 3 + k] = ground[i * 3 + k] + looks[l * 3 + k] * off
  })
  const slot = state.slot?.length >= state.gone.length ? state.slot : (state.slot = new Int32Array(state.gone.length).fill(-1))
  list.forEach((i, l) => (slot[i] = l))
  try {
    return laid(state, { place, corners, list, size, up, flip, at, looks, deep, slot })
  } finally {
    for (const i of list) slot[i] = -1
  }
}

function laid(state, { place, corners, list, size, up, flip, at, looks, deep, slot }) {
  const { head, next, owner, first, sides, corners: of } = state
  const count = list.length
  const spots = new Float64Array(count * 2).fill(NaN)
  const right = new Float64Array(count * 3) // which way is right at each point that was reached
  const far = new Float64Array(count).fill(Infinity)
  const done = new Uint8Array(count)
  const torn = []
  const seeds = corners.map((i) => slot[i]).filter((l) => l >= 0)
  const look = [0, 0, 0]
  for (const l of seeds.length ? seeds : [0]) for (let k = 0; k < 3; k++) look[k] += looks[l * 3 + k]
  const long = Math.hypot(...look) || 1
  for (let k = 0; k < 3; k++) look[k] /= long
  const north = tangent(up, look)
  const east = cross(north, look).map((n) => (flip ? -n : n))
  const middle = middleOf(state, { place, corners, slot, at, seeds })
  const heap = new Heap()
  const turn = new Float64Array(3)
  const put = (l, u, v) => {
    const long = Math.hypot(u, v)
    if (!(long < far[l])) return
    far[l] = long
    heap.put(long, l)
  }
  for (const l of seeds.length ? seeds : [0]) {
    step(look, 0, east, 0, looks, l * 3, [at[l * 3] - middle[0], at[l * 3 + 1] - middle[1], at[l * 3 + 2] - middle[2]], flip, turn)
    spots[l * 2] = STEP[0]
    spots[l * 2 + 1] = STEP[1]
    right.set(turn, l * 3)
    done[l] = 1
  }
  for (const l of seeds.length ? seeds : [0]) around(l)
  while (heap.size) {
    const l = heap.take()
    if (done[l]) continue
    settle(l)
    around(l)
  }

  // between is the way from one point to another over the form. Where that is round it lies within the surface and is shorter: a thin rim
  // would be gone round as if it had no thickness. So as much is added as the surface goes round further than the form does.
  function between(l, m, out) {
    const [a, b] = [l * 3, m * 3]
    for (let k = 0; k < 3; k++) out[k] = at[b + k] - at[a + k]
    const more = ((deep[l] + deep[m]) / 2) * Math.acos(Math.min(1, Math.max(-1, looks[a] * looks[b] + looks[a + 1] * looks[b + 1] + looks[a + 2] * looks[b + 2])))
    if (!(more > 0)) return
    const { ground } = state
    const [i, j] = [list[l] * 3, list[m] * 3]
    let up = 0
    for (let k = 0; k < 3; k++) {
      WAY[k] = ground[j + k] - ground[i + k]
      HALF[k] = looks[a + k] + looks[b + k]
      up += HALF[k] * HALF[k]
    }
    const high = up > 0 ? (WAY[0] * HALF[0] + WAY[1] * HALF[1] + WAY[2] * HALF[2]) / up : 0
    let long = 0
    for (let k = 0; k < 3; k++) {
      WAY[k] -= HALF[k] * high
      long += WAY[k] * WAY[k]
    }
    if (!(long > 0)) return
    long = more / Math.sqrt(long)
    for (let k = 0; k < 3; k++) out[k] += WAY[k] * long
  }

  // around tells those beside a point that lies already how far they are by that one alone: so it is known whose turn is next.
  function around(l) {
    for (let c = head[list[l]]; c >= 0; c = next[c]) {
      const f = owner[c]
      for (let d = first[f], end = d + sides[f]; d < end; d++) {
        const m = slot[of[d]]
        if (m < 0 || done[m]) continue
        between(l, m, OFF)
        const [x, y, z] = OFF
        const o = l * 3
        const u = x * right[o] + y * right[o + 1] + z * right[o + 2]
        // What is up there is square to what is right.
        const v = (x * (looks[o + 1] * right[o + 2] - looks[o + 2] * right[o + 1]) + y * (looks[o + 2] * right[o] - looks[o] * right[o + 2]) + z * (looks[o] * right[o + 1] - looks[o + 1] * right[o])) * (flip ? -1 : 1)
        put(m, spots[l * 2] + u, spots[l * 2 + 1] + v)
      }
    }
  }

  // settle says where a point lies from those about it that lie already: the nearer one is, the more it counts. Where the peel meets
  // itself they say two things, and the mean of those would be anywhere on the table, such as in its middle: so only those count that
  // say what the one does that is the shortest way.
  function settle(m) {
    SAID.length = 0
    let best = 0
    for (let c = head[list[m]]; c >= 0; c = next[c]) {
      const f = owner[c]
      for (let d = first[f], end = d + sides[f]; d < end; d++) {
        const l = slot[of[d]]
        if (l < 0 || !done[l]) continue
        between(l, m, OFF)
        const long = OFF[0] * OFF[0] + OFF[1] * OFF[1] + OFF[2] * OFF[2]
        step(looks, l * 3, right, l * 3, looks, m * 3, OFF, flip, turn)
        const said = [spots[l * 2] + STEP[0], spots[l * 2 + 1] + STEP[1], turn[0], turn[1], turn[2], long]
        SAID.push(said)
        const far = said[0] * said[0] + said[1] * said[1]
        if (SAID.length === 1 || far < best) [best, SAID[0], SAID[SAID.length - 1]] = [far, said, SAID[0]]
      }
    }
    const [nearest] = SAID
    let [u, v, x, y, z, all] = [0, 0, 0, 0, 0, 0]
    for (const said of SAID) {
      if (isTorn((said[0] - nearest[0]) ** 2 + (said[1] - nearest[1]) ** 2, Math.max(said[5], nearest[5]), size)) {
        if (torn.at(-1) !== m) torn.push(m)
        continue
      }
      const w = 1 / Math.max(said[5], 1e-30)
      u += said[0] * w
      v += said[1] * w
      x += said[2] * w
      y += said[3] * w
      z += said[4] * w
      all += w
    }
    spots[m * 2] = u / all
    spots[m * 2 + 1] = v / all
    right.set(tangent([x, y, z], [looks[m * 3], looks[m * 3 + 1], looks[m * 3 + 2]]), m * 3)
    done[m] = 1
  }
  return { spots, torn, looks, look, right: east, up: north }
}

// middleOf is the place itself as the large form has it: as much of each corner of its face as the place is.
function middleOf(state, { place, corners, slot, at, seeds }) {
  if (seeds.length < corners.length) return place
  const parts = partsOf(state.ground, corners, place)
  return [0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + at[slot[i] * 3 + k] * parts[n], 0))
}

// partsOf is how much of each of three points a place between them is.
function partsOf(points, corners, p) {
  const [a, b, c] = corners.map((i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
  const [u, v, w] = [b, c, p].map((q) => q.map((n, k) => n - a[k]))
  const [uu, uv, vv, wu, wv] = [dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v)]
  const all = uu * vv - uv * uv
  if (!(all > 1e-30)) return [1, 0, 0]
  const [y, z] = [(vv * wu - uv * wv) / all, (uu * wv - uv * wu) / all]
  return [1 - y - z, y, z]
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

const STEP = new Float64Array(2)
const SAID = [] // what each of those about a point says of where it lies
const [OFF, WAY] = [new Float64Array(3), new Float64Array(3)]
const HALF = new Float64Array(3)

// step goes from a place where the surface looks to n (at o in its list) and right is `right` (at p) to another, `off` away, where it
// looks to m (at q). How far that is to the right and up goes into STEP, and which way is right there into `out`. It is told where
// the surface looks half way between them: so that a ball is gone round, and not cut across.
function step(n, o, right, p, m, q, off, flip, out) {
  for (let k = 0; k < 3; k++) HALF[k] = n[o + k] + m[q + k]
  const size = Math.hypot(HALF[0], HALF[1], HALF[2]) || 1
  for (let k = 0; k < 3; k++) HALF[k] /= size
  carried(right[p], right[p + 1], right[p + 2], n[o], n[o + 1], n[o + 2], HALF[0], HALF[1], HALF[2], out)
  const by = flip ? -1 : 1
  STEP[0] = dot(off, out)
  STEP[1] = by * (off[0] * (HALF[1] * out[2] - HALF[2] * out[1]) + off[1] * (HALF[2] * out[0] - HALF[0] * out[2]) + off[2] * (HALF[0] * out[1] - HALF[1] * out[0]))
  carried(out[0], out[1], out[2], HALF[0], HALF[1], HALF[2], m[q], m[q + 1], m[q + 2], out)
}

// carried takes a way (p, q, r) along a surface that looks to a to where it looks to b, by the shortest turn between them.
function carried(p, q, r, ax, ay, az, bx, by, bz, out) {
  const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
  const much = 1 / Math.max(1 + ax * bx + ay * by + az * bz, 1e-3)
  const [cx, cy, cz] = [y * r - z * q, z * p - x * r, x * q - y * p]
  out[0] = p + cx + (y * cz - z * cy) * much
  out[1] = q + cy + (z * cx - x * cz) * much
  out[2] = r + cz + (x * cy - y * cx) * much
}
