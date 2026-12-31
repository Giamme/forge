// weigh.js: how strongly each point of a body holds on to each bone. A point goes with the bone that is nearest to it
// through the body: the ribs are not the arm's, though it hangs right beside them. What grows out of the body, so that no
// bone is seen from there, a horn or an ear, goes with the place that it grows from. From there on the hold runs out over
// the skin as warmth does, about half as far as the limb is thick, so that a joint bends softly and nothing jumps a gap; a
// skull is of one piece, and takes little of that.
import { pointsOf } from '../geo/select.js'
import { boxOf, clamp } from '../geo/vec.js'
import { roleOf } from './kinds.js'
import { Sight } from './sight.js'

export const HOLDS = 4 // bones that a point holds on to at the most, as files and graphics cards have it
const SHARP = 8 // how clearly the nearest bone is ahead of the others
const LEAST = 0.01 // a hold below this is none
const AIR = 3 // a way that leaves the body is that much longer, and
const GAP = 8 // as many times what of it lies outside
const SEEN = 0.6 // the part of its points that see a bone in a body that holds its bones, and is no shirt over them
const LITTLE = 0.12 // a piece of a body that is no larger, as a part of all of it, is of one piece
const PAST = 2 // how much further a neck is from what lies past its end, for each metre of that
const FIRM = 3 // a skull is held as if its bone were so many times nearer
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
    const { first, near, loose } = standing(of, net, bones, strengthsOf(bones, strength))
    hold = smooth > 0 ? warmed(net, first, near, many, smooth) : first
    for (const { cells, by } of loose) for (const i of cells) hold.copyWithin(i * many, by * many, (by + 1) * many)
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

// standing is what each point holds on to before any of that runs out over the skin: { first, near, loose }, near being how
// firmly it stays so, as the way to its bone, and loose the pieces that grown gives.
function standing(of, net, bones, strengths) {
  const { first, near, seen } = firstOf(of, net, bones, strengths)
  const [count, many] = [near.length, bones.length]
  const heads = bones.flatMap(({ name }, b) => (roleOf(name) === 'head' ? [b] : []))
  for (const b of heads) for (let i = 0; i < count; i++) whole(first, i * many, many, b)
  const loose = seen.reduce((sum, one) => sum + one, 0) > count * SEEN ? grown(of, net, first, near, seen, many) : []
  for (const b of heads) for (let i = 0; i < count; i++) near[i] /= 1 + (FIRM - 1) * first[i * many + b]
  return { first, near, loose }
}

// whole has what is for the most part one bone's be all its own: a little of another bone, far away, would pull on it.
function whole(hold, at, many, bone) {
  const own = hold[at + bone]
  if (own <= 0.5 || own === 1) return
  const t = clamp((own - 0.5) / 0.35, 0, 1)
  const now = own + (1 - own) * t * t * (3 - 2 * t)
  for (let b = 0; b < many; b++) hold[at + b] *= b === bone ? now / own : (1 - now) / (1 - own)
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

// firstOf is what each point holds on to by its place alone, how far its bone is, and whether that is seen from there, with
// nothing but the body between them: { first, near, seen }.
function firstOf({ points }, net, bones, strengths) {
  const { normals, corners } = net
  const count = points.length / 3
  const many = bones.length
  const first = new Float32Array(count * many)
  const near = new Float32Array(count)
  const seen = new Uint8Array(count)
  const sight = new Sight(points, corners)
  const box = boxOf(points)
  const size = Math.hypot(...box.max.map((n, k) => n - box.min[k])) || 1
  const line = new Float64Array(many * 7) // where each begins, the way to its tip, and how long that is, squared
  bones.forEach((bone, b) => {
    for (let k = 0; k < 3; k++) {
      line[b * 7 + k] = bone.from[k]
      line[b * 7 + 3 + k] = bone.to[k] - bone.from[k]
      line[b * 7 + 6] += (bone.to[k] - bone.from[k]) ** 2
    }
  })
  // A neck and a head meet in a joint, and all of the skull that lies over it is as near to the one as to the other: what
  // is past the end of the neck is the head's.
  const head = bones.findIndex(({ name }) => roleOf(name) === 'head')
  const neck = head < 0 ? -1 : bones.findIndex((bone, b) => b !== head && Math.hypot(...bone.to.map((n, k) => n - bones[head].from[k])) < size * 1e-3)
  const far = new Float64Array(many)
  const cost = new Float64Array(many)
  const order = new Uint16Array(many)
  const thick = new Map() // how thick the body is at points that see a bone behind a nearer one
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
      if (b === neck && long > 0) far[b] += Math.max(0, (px * line[at + 3] + py * line[at + 4] + pz * line[at + 5]) / Math.sqrt(long) - Math.sqrt(long)) * PAST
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
      if (cost[b] >= best) continue
      best = cost[b]
      seen[i] = air > 1e-3 ? 0 : 1
    }
    if (seen[i] && best > far[order[0]] * 1.05) thick.set(i, through(sight, fx, fy, fz, -nx, -ny, -nz, best))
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
  doubted(net, near, seen, thick)
  return { first, near, seen }
}

// doubted has those points see no bone that look at it down through a horn from its end: one that is far behind the one it
// grows by. thick says how thick the body is there; at its very tip it is as thick as beside it.
function doubted({ from, end, to }, near, seen, thick) {
  for (const [i, own] of thick) {
    let least = own
    for (let k = from[i]; k < end[i]; k++) least = Math.min(least, thick.get(to[k]) ?? least)
    if (near[i] > least * 4) seen[i] = 0
  }
}

// through is how far it is from a place under the skin straight through the body, or most where it is further.
function through(sight, x, y, z, wayX, wayY, wayZ, most) {
  const long = Math.sqrt(wayX * wayX + wayY * wayY + wayZ * wayZ) || 1
  const by = most / long
  const many = sight.meets(x, y, z, wayX * by, wayY * by, wayZ * by, 1)
  let least = 1
  for (let k = 0; k < many; k++) least = Math.min(least, sight.far[k])
  return least * most
}

// grown has the points from which no bone is seen hold on to what the nearest of the others does, by the way over the skin.
// It gives the little pieces that no skin leads to, { cells, by }: each goes along with the point by of the skin nearest to
// it, as the piece that it is. A larger one stays as it is.
function grown({ points }, { from, end, to }, first, near, seen, many) {
  const count = near.length
  const far = new Float64Array(count).fill(Infinity)
  const root = new Int32Array(count).fill(-1)
  const heap = new Heap()
  const reach = (i, much, of) => {
    if (much >= far[i]) return
    far[i] = much
    root[i] = of
    heap.push(much, i)
  }
  for (let i = 0; i < count; i++) if (seen[i]) for (let k = from[i]; k < end[i]; k++) if (!seen[to[k]]) reach(i, 0, i)
  while (heap.size) {
    const [much, i] = heap.pop()
    if (much > far[i]) continue
    for (let k = from[i]; k < end[i]; k++) {
      const j = to[k]
      if (!seen[j]) reach(j, much + Math.hypot(points[i * 3] - points[j * 3], points[i * 3 + 1] - points[j * 3 + 1], points[i * 3 + 2] - points[j * 3 + 2]), root[i])
    }
  }
  for (let i = 0; i < count; i++) {
    if (seen[i] || root[i] < 0) continue
    first.copyWithin(i * many, root[i] * many, (root[i] + 1) * many)
    near[i] = near[root[i]] + far[i]
  }

  const out = []
  const done = new Uint8Array(count)
  const known = (i) => seen[i] || root[i] >= 0
  const spanOf = (cells) => {
    const box = boxOf(cells.flatMap((i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]))
    return Math.hypot(...box.max.map((n, k) => n - box.min[k]))
  }
  const all = boxOf(points)
  const size = Math.hypot(...all.max.map((n, k) => n - all.min[k]))
  for (let i = 0; i < count; i++) {
    if (done[i] || known(i) || from[i] === end[i]) continue
    const cells = [i]
    done[i] = 1
    for (let n = 0; n < cells.length; n++) for (let k = from[cells[n]]; k < end[cells[n]]; k++) if (!done[to[k]]) (done[to[k]] = 1), cells.push(to[k])
    if (spanOf(cells) > size * LITTLE) continue
    let [least, by] = [Infinity, -1]
    const step = Math.ceil(cells.length / 200)
    for (let n = 0; n < cells.length; n += step) {
      const [x, y, z] = [points[cells[n] * 3], points[cells[n] * 3 + 1], points[cells[n] * 3 + 2]]
      for (let j = 0; j < count; j++) {
        if (!known(j)) continue
        const much = (points[j * 3] - x) ** 2 + (points[j * 3 + 1] - y) ** 2 + (points[j * 3 + 2] - z) ** 2
        if (much < least) [least, by] = [much, j]
      }
    }
    if (by >= 0) out.push({ cells, by })
  }
  return out
}

// Heap gives back the least of what it got first.
class Heap {
  keys = []
  what = []
  get size() {
    return this.keys.length
  }
  push(key, one) {
    let at = this.keys.length
    for (; at > 0; at = (at - 1) >> 1) {
      const up = (at - 1) >> 1
      if (this.keys[up] <= key) break
      this.keys[at] = this.keys[up]
      this.what[at] = this.what[up]
    }
    this.keys[at] = key
    this.what[at] = one
  }
  pop() {
    const out = [this.keys[0], this.what[0]]
    const [key, one] = [this.keys.pop(), this.what.pop()]
    const { length } = this.keys
    if (!length) return out
    let at = 0
    for (;;) {
      let next = at * 2 + 1
      if (next >= length) break
      if (next + 1 < length && this.keys[next + 1] < this.keys[next]) next++
      if (this.keys[next] >= key) break
      this.keys[at] = this.keys[next]
      this.what[at] = this.what[next]
      at = next
    }
    this.keys[at] = key
    this.what[at] = one
    return out
  }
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
