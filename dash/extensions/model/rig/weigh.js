// weigh.js: how strongly each point of a body holds on to each bone. A point goes with the bone that is nearest to it
// through the body: the ribs are not the arm's, though it hangs right beside them. From there on the hold runs out over the
// skin as warmth does, about half as far as the limb is thick, so that a joint bends softly and nothing jumps a gap.
import { pointsOf } from '../geo/select.js'
import { boxOf, clamp } from '../geo/vec.js'
import { Sight } from './sight.js'

export const HOLDS = 4 // bones that a point holds on to at the most, as files and graphics cards have it
const SHARP = 8 // how clearly the nearest bone is ahead of the others
const LEAST = 0.01 // a hold below this is none
const AIR = 3 // a way that leaves the body is that much longer, and
const GAP = 8 // as many times what of it lies outside
const SWEEPS = 60
const FAINT = 1e-4 // what is less is not carried on
const STILL = 5e-4 // it is warm enough when no point changes by more

// weighed gives { bones: [name], joints, weights }: four of each a point, the strongest first, adding up to 1. bones say
// where each is at rest, { name, from, to }, in the body's place, and what is said of them is as SKIN in fields.js has it.
export function weighed(of, { bones, smooth = 1, strength, rigid, adjust }) {
  const count = of.points.length / 3
  const many = bones.length
  const names = bones.map((bone) => bone.name)
  let hold
  if (many === 1) hold = new Float32Array(count).fill(1)
  else {
    const net = netOf(of)
    const { first, near } = firstOf(of, net, bones, strengthsOf(bones, strength))
    hold = smooth > 0 ? warmed(net, first, near, many, smooth) : first
  }
  const number = (name) => names.indexOf(name)
  for (const { select, bone, how = 'add', value = 1 } of adjust ?? []) held(of, hold, many, select, (i, much) => put(hold, i * many, many, number(bone), how, value, much))
  for (const { select, bone } of rigid ?? []) held(of, hold, many, select, (i, much) => put(hold, i * many, many, number(bone), 'replace', 1, much))
  return { bones: names, ...strongest(hold, count, many) }
}

function held(of, hold, many, select, work) {
  const much = pointsOf(of, select)
  if (!much.some((n) => n > 0)) throw new Error(`nothing of the body is chosen by ${JSON.stringify(select)}`)
  much.forEach((n, i) => n > 0 && work(i, n))
}

// put gives one bone more or less of a point; the others share the rest as they did.
function put(hold, at, many, bone, how, value, much) {
  const was = hold[at + bone]
  const now = clamp({ add: was + value * much, less: was - value * much, replace: was + (value - was) * much }[how], 0, 1)
  let rest = 0
  for (let b = 0; b < many; b++) if (b !== bone) rest += hold[at + b]
  if (rest < 1e-6) return void (hold[at + bone] = 1) // there is nobody else to take it
  hold[at + bone] = now
  for (let b = 0; b < many; b++) if (b !== bone) hold[at + b] *= (1 - now) / rest
}

const strengthsOf = (bones, strength) => bones.map(({ name }) => strength?.find(({ bone }) => bone === name)?.by ?? 1)

// ---- how a body hangs together, as plain lists of numbers

// netOf gives { from, to, pull, area, normals, corners, closed }: the neighbours of point i are to[from[i]] up to
// to[from[i + 1]], and pull says how well warmth goes there.
function netOf({ points, faces }) {
  const count = points.length / 3
  const area = new Float64Array(count)
  const normals = new Float64Array(count * 3)
  const degree = new Uint32Array(count + 1)
  let triangles = 0
  for (const face of faces) {
    triangles += face.length - 2
    for (const i of face) degree[i + 1] += 2
  }
  for (let i = 0; i < count; i++) degree[i + 1] += degree[i]
  const next = degree.slice(0, count)
  const to = new Uint32Array(degree[count])
  const pull = new Float32Array(to.length)
  const corners = new Uint32Array(triangles * 3)
  const link = (a, b, much) => {
    for (let k = degree[a]; k < next[a]; k++) {
      if (to[k] !== b) continue
      pull[k] += much
      return
    }
    to[next[a]] = b
    pull[next[a]++] = much
  }
  let at = 0
  for (const face of faces) {
    let [x, y, z] = [0, 0, 0]
    const wide = face.length
    for (let i = 0; i < wide; i++) {
      const [a, b] = [face[i] * 3, face[(i + 1) % wide] * 3]
      x += (points[a + 1] - points[b + 1]) * (points[a + 2] + points[b + 2])
      y += (points[a + 2] - points[b + 2]) * (points[a] + points[b])
      z += (points[a] - points[b]) * (points[a + 1] + points[b + 1])
    }
    const size = Math.sqrt(x * x + y * y + z * z) / 2
    for (let i = 0; i < wide; i++) {
      const [a, b] = [face[i], face[(i + 1) % wide]]
      area[a] += size / wide
      normals[a * 3] += x
      normals[a * 3 + 1] += y
      normals[a * 3 + 2] += z
      let long = 0
      for (let k = 0; k < 3; k++) long += (points[a * 3 + k] - points[b * 3 + k]) ** 2
      // The middle of the face stands so far over the edge as the edge between two places is wide.
      const much = Math.min((2 * size) / (wide * Math.max(long, 1e-18)), 20)
      link(a, b, much)
      link(b, a, much)
      if (i > 0 && i < wide - 1) {
        corners[at++] = face[0]
        corners[at++] = a
        corners[at++] = b
      }
    }
  }
  return { from: degree, end: next, to, pull, area, normals, corners }
}

// firstOf is what each point holds on to by its place alone, and how far its bone is: { first, near }.
function firstOf({ points }, { normals, corners }, bones, strengths) {
  const count = points.length / 3
  const many = bones.length
  const first = new Float32Array(count * many)
  const near = new Float32Array(count)
  const sight = new Sight(points, corners)
  const box = boxOf(points)
  const size = Math.hypot(...box.max.map((n, k) => n - box.min[k])) || 1
  const line = new Float64Array(many * 7) // where each begins, the way to its tip, and how long that is, squared
  bones.forEach(({ from, to }, b) => {
    for (let k = 0; k < 3; k++) {
      line[b * 7 + k] = from[k]
      line[b * 7 + 3 + k] = to[k] - from[k]
      line[b * 7 + 6] += (to[k] - from[k]) ** 2
    }
  })
  const far = new Float64Array(many)
  const cost = new Float64Array(many)
  const order = new Uint16Array(many)
  for (let i = 0; i < count; i++) {
    const x = points[i * 3]
    const y = points[i * 3 + 1]
    const z = points[i * 3 + 2]
    for (let b = 0; b < many; b++) {
      const at = b * 7
      const px = x - line[at]
      const py = y - line[at + 1]
      const pz = z - line[at + 2]
      const long = line[at + 6]
      const t = long > 0 ? clamp((px * line[at + 3] + py * line[at + 4] + pz * line[at + 5]) / long, 0, 1) : 0
      const dx = px - line[at + 3] * t
      const dy = py - line[at + 4] * t
      const dz = pz - line[at + 5] * t
      far[b] = Math.sqrt(dx * dx + dy * dy + dz * dz) / strengths[b]
      order[b] = b
    }
    // A hair below the skin, or the way would begin on both sides of it.
    const nx = normals[i * 3]
    const ny = normals[i * 3 + 1]
    const nz = normals[i * 3 + 2]
    const back = (size * 1e-5) / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
    const fx = x - nx * back
    const fy = y - ny * back
    const fz = z - nz * back
    let best = Infinity
    let tried = 0
    // The nearest first, for as long as another one may still count.
    for (; tried < many; tried++) {
      let next = tried
      for (let k = tried + 1; k < many; k++) if (far[order[k]] < far[order[next]]) next = k
      const b = order[next]
      order[next] = order[tried]
      order[tried] = b
      if (far[b] > best * 1.65) break
      const at = b * 7
      const px = fx - line[at]
      const py = fy - line[at + 1]
      const pz = fz - line[at + 2]
      const long = line[at + 6]
      const t = long > 0 ? clamp((px * line[at + 3] + py * line[at + 4] + pz * line[at + 5]) / long, 0, 1) : 0
      const air = sight.outside(fx, fy, fz, line[at + 3] * t - px, line[at + 4] * t - py, line[at + 5] * t - pz)
      cost[b] = air > 1e-3 ? far[b] * (AIR + GAP * air) : far[b]
      if (cost[b] < best) best = cost[b]
    }
    near[i] = Math.max(best, size * 1e-4)
    let sum = 0
    for (let k = 0; k < tried; k++) {
      const b = order[k]
      const much = (near[i] / Math.max(cost[b], near[i])) ** SHARP
      if (much < 0.02) continue
      first[i * many + b] = much
      sum += much
    }
    for (let k = 0; k < tried; k++) first[i * many + order[k]] /= sum
  }
  return { first, near }
}

// warmed has the hold of each bone run out over the skin: every point is kept at what it has by its place, the more so the
// nearer its bone is, and draws towards its neighbours. Only the bones that a point or one of its neighbours knows are
// looked at: some says which, a bit for each.
function warmed({ from, end, to, pull, area }, first, near, many, smooth) {
  const count = near.length
  const hold = first.slice()
  const keep = new Float32Array(count)
  const all = new Float32Array(count)
  const wide = Math.ceil(many / 32)
  const some = new Uint32Array(count * wide)
  for (let i = 0; i < count; i++) {
    keep[i] = (4 * area[i]) / (near[i] * smooth) ** 2
    all[i] = keep[i]
    for (let k = from[i]; k < end[i]; k++) all[i] += pull[k]
    for (let b = 0; b < many; b++) if (first[i * many + b] > 0) some[i * wide + (b >> 5)] |= 1 << (b & 31)
  }
  for (let sweep = 0; sweep < SWEEPS * Math.max(1, smooth); sweep++) {
    let most = 0
    const over = sweep < 2 ? 1 : 1.6 // it goes a little further each time than it has to: it is there sooner
    for (let n = 0; n < count; n++) {
      const i = sweep % 2 ? count - 1 - n : n
      if (!(all[i] > 0)) continue
      const at = i * many
      for (let w = 0; w < wide; w++) {
        let bits = some[i * wide + w]
        for (let k = from[i]; k < end[i]; k++) bits |= some[to[k] * wide + w]
        let known = 0
        while (bits) {
          const low = bits & -bits
          bits ^= low
          const b = w * 32 + 31 - Math.clz32(low)
          let sum = keep[i] * first[at + b]
          for (let k = from[i]; k < end[i]; k++) sum += pull[k] * hold[to[k] * many + b]
          const by = (sum / all[i] - hold[at + b]) * over
          const now = hold[at + b] + by
          if (now < FAINT && now > -FAINT && !(first[at + b] > 0)) {
            hold[at + b] = 0
            continue
          }
          hold[at + b] = now
          known |= low
          if (by > most) most = by
          else if (-by > most) most = -by
        }
        some[i * wide + w] = known
      }
    }
    if (most < STILL) break
  }
  return hold
}

// strongest keeps the four strongest of each point, so that they add up to 1.
function strongest(hold, count, many) {
  const joints = new Uint16Array(count * HOLDS)
  const weights = new Float32Array(count * HOLDS)
  for (let i = 0; i < count; i++) {
    const at = i * many
    let sum = 0
    for (let k = 0; k < HOLDS && k < many; k++) {
      let best = -1
      for (let b = 0; b < many; b++) if (hold[at + b] > (best < 0 ? (k ? LEAST : -1) : hold[at + best])) best = b
      if (best < 0) break
      joints[i * HOLDS + k] = best
      weights[i * HOLDS + k] = Math.max(hold[at + best], k ? 0 : 1e-6)
      sum += weights[i * HOLDS + k]
      hold[at + best] = -1
    }
    let rest = 1
    for (let k = HOLDS - 1; k > 0; k--) {
      weights[i * HOLDS + k] /= sum
      rest -= weights[i * HOLDS + k]
    }
    weights[i * HOLDS] = rest
  }
  return { joints, weights }
}
