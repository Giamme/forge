// field.js: how far a place is from a shape, less than nothing inside it. With such distances shapes run softly into
// one another, as clay does: the joins that blend are made of them.
import { areaOf, volumeOf, weld } from './body.js'
import { finer, outlinesOf, walled } from './shapes.js'
import { roundOff, through } from './path.js'
import { RAD, aimed, boxAfter, boxCentre, boxJoin, boxOf, boxSize, clamp, inverse, length, moved } from './vec.js'
import { closedUp, distanceOf } from './volume.js'

// distanceTo is the distance of a shape in its own place, or null for one that is only known by its mesh. Its edges are as
// round as `round` at least, so that a surface drawn with steps of about that size has clean ones.
function distanceTo(kind, p, round) {
  if (!SHAPES[kind] || (kind === 'extrude' && (p.twist || p.taper !== 1))) return null
  return SHAPES[kind]({ ...p, bevel: Math.max(p.bevel ?? 0, round) })
}

const ring = (part) => (part >= FULL - 1e-6 ? null : part)
const FULL = 360

const SHAPES = {
  box: ({ size, bevel }) => {
    const r = Math.min(bevel, ...size.map((n) => n / 2))
    const [a, b, c] = size.map((n) => n / 2 - r)
    return (x, y, z) => {
      const [u, v, w] = [Math.abs(x) - a, Math.abs(y) - b, Math.abs(z) - c]
      return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0) - r
    }
  },
  sphere: (p) => {
    const cut = p.radius * (1 - 2 * p.part)
    const ball = p.part >= 1 - 1e-9 ? (x, y, z) => Math.hypot(x, y, z) - p.radius : (x, y, z) => Math.max(Math.hypot(x, y, z) - p.radius, cut - y)
    return wedged(ball, ring(p.arc))
  },
  icosphere: (p) => (x, y, z) => Math.hypot(x, y, z) - p.radius,
  capsule: (p) => {
    const r = Math.min(p.radius, p.height / 2)
    const half = p.height / 2 - r
    return (x, y, z) => Math.hypot(x, y - clamp(y, -half, half), z) - r
  },
  torus: (p) => wedged((x, y, z) => Math.hypot(Math.hypot(x, z) - p.radius, y) - p.tube, ring(p.arc)),
  cylinder: (p) => {
    const top = p.top ?? p.radius
    const [low, high] = [-p.height / 2, p.height / 2]
    if (p.sides) {
      const corners = (r) => Array.from({ length: p.sides }, (_, i) => [Math.cos((270 - (360 * i) / p.sides) * RAD) * r, Math.sin((270 - (360 * i) / p.sides) * RAD) * r]).reverse()
      const wide = Math.max(p.radius, top)
      const flat = outline([corners(wide)])
      return (x, y, z) => {
        const size = Math.max((p.radius + ((top - p.radius) * clamp(y - low, 0, p.height)) / p.height) / wide, 1e-3)
        return sheet(flat(x / size, z / size) * size, Math.abs(y) - p.height / 2)
      }
    }
    const wall = p.wall > 0 && p.wall < Math.max(p.radius, top)
    const line = wall
      ? roundOff([[Math.max(p.radius - p.wall, 0), low], [p.radius, low], [top, high], [Math.max(top - p.wall, 0), high]], Math.min(p.bevel, p.wall / 2.001), 3) // prettier-ignore
      : axisClosed(roundOff([[0, low], [p.radius, low], [top, high], [0, high]], p.bevel, 3, false))
    return wedged(turned(line), ring(p.arc))
  },
  lathe: (p) => {
    let line = p.profile.map(([out, up]) => [Math.max(out, 0), up])
    line = p.smooth && line.length > 2 ? through(line, { parts: 4 }).map(([out, up]) => [Math.max(out, 0), up]) : roundOff(line, p.bevel, 3, false)
    const [first, last] = [line[0], line[line.length - 1]]
    const back = Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9
    if (!back && first[1] > last[1]) line.reverse()
    return wedged(turned(back ? line.slice(0, -1) : p.wall > 0 ? walled(line, p.wall) : axisClosed(line)), ring(p.arc))
  },
  extrude: (p) => {
    const flat = outline(outlinesOf(p.path, finer(p) * 0.4).flat())
    const b = Math.min(p.bevel, p.depth / 2)
    return (x, y, z) => sheet(flat(x, y) + b, Math.abs(z) - p.depth / 2 + b) - b
  },
  tube: (p) => {
    const radii = Array.isArray(p.radius) ? p.radius : p.points.map(() => p.radius)
    const known = p.points.map((at, i) => [...at, radii[Math.min(i, radii.length - 1)]])
    const line = p.smooth && known.length > 2 ? through(known, { closed: p.closed, parts: 5, places: 3 }) : known
    if (p.closed) line.push(line[0])
    const parts = line.slice(1).map((b, i) => limb(line[i], b))
    return (x, y, z) => {
      let near = Infinity
      for (const part of parts) near = Math.min(near, part(x, y, z))
      return near
    }
  },
}

// limb is a piece of a tube, from one ball to another.
function limb(a, b) {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const long = dx * dx + dy * dy + dz * dz || 1e-18
  const [r, s] = [Math.max(a[3], 0), Math.max(b[3], 0)]
  return (x, y, z) => {
    const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / long, 0, 1)
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (r + (s - r) * t)
  }
}

const sheet = (d, w) => Math.hypot(Math.max(d, 0), Math.max(w, 0)) + Math.min(Math.max(d, w), 0)

const axisClosed = (line) => [...(line[0][0] > 1e-9 ? [[0, line[0][1]]] : []), ...line, ...(line[line.length - 1][0] > 1e-9 ? [[0, line[line.length - 1][1]]] : [])]

// turned is the distance of a profile that goes round the y axis. The sides that lie on the axis are inside.
function turned(line) {
  const flat = outline([line], (a, b) => a[0] < 1e-9 && b[0] < 1e-9)
  return (x, y, z) => flat(Math.hypot(x, z), y)
}

// outline is the distance of a flat shape with its holes; skip(a, b) leaves a side out of the measure.
function outline(loops, skip = () => false) {
  const lines = loops.flatMap((loop) => loop.map((a, i) => [a, loop[(i + 1) % loop.length]])).map(([a, b]) => ({ ax: a[0], ay: a[1], bx: b[0], by: b[1], dx: b[0] - a[0], dy: b[1] - a[1], long: (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1e-18, skip: skip(a, b) }))
  return (x, y) => {
    let near = Infinity
    let inside = false
    for (const l of lines) {
      if (l.ay > y !== l.by > y && x < (l.dx * (y - l.ay)) / l.dy + l.ax) inside = !inside
      if (l.skip) continue
      const t = clamp(((x - l.ax) * l.dx + (y - l.ay) * l.dy) / l.long, 0, 1)
      const [ox, oy] = [x - l.ax - l.dx * t, y - l.ay - l.dy * t]
      const d = ox * ox + oy * oy
      if (d < near) near = d
    }
    return inside ? -Math.sqrt(near) : Math.sqrt(near)
  }
}

// wedged leaves of a round shape the part of `arc` degrees that looks to the front.
function wedged(of, arc) {
  if (!arc) return of
  const half = (arc / 2) * RAD
  const [sin, cos] = [Math.sin(half), Math.cos(half)]
  return (x, y, z) => {
    // The plane of the nearer side; past half a round, being in front of either is enough.
    const side = Math.abs(x) * cos - z * sin
    return half <= Math.PI / 2 ? Math.max(of(x, y, z), side) : Math.max(of(x, y, z), Math.min(side, z < 0 ? Infinity : -1e9))
  }
}

// ---- a tree of them ------------------------------------------------------------------------------------------

// soft is the smaller of two distances, run into one another over a width of k; cut and shared are for what is taken
// away and for what both have.
export const soft = (a, b, k) => (k > 0 ? Math.min(a, b) - (Math.max(k - Math.abs(a - b), 0) / k) ** 2 * k * 0.25 : Math.min(a, b))
const taken = (a, b, k) => -soft(-a, b, k)
const shared = (a, b, k) => -soft(-a, -b, k)

// fieldOf is the distance for a node of a join (see join.js), in the place of the join: { at, box, thin, leaves }.
// at(x, y, z) is the distance, box is where it can be less than nothing, thin the width of its thinnest part, and
// leaves the distances of its parts, for their colours.
//
// round is how long the steps are with which its surface is drawn, about, and reach how far beyond a part it has to be known.
export function fieldOf(node, round = 0, reach = 0) {
  // A size that is not the same all ways makes distances wrong: the smallest of them keeps every one short enough.
  const size = node.matrix ? Math.min(...[[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => length(aimed(node.matrix, v)))) : 1 // prettier-ignore
  const back = node.matrix && inverse(node.matrix)
  if (node.matrix && !back) throw new Error(`${node.name} has no size in one direction`)
  const out = node.join ? joinedField(node, node.blend ?? 0, round, reach) : leafField(node, round, reach / size, size)
  if (!node.matrix) return out
  const put = (of) => (x, y, z) => of(...moved(back, [x, y, z])) * size
  return { at: put(out.at), box: boxAfter(node.matrix, out.box), thin: out.thin * size, leaves: out.leaves.map((leaf) => ({ ...leaf, at: put(leaf.at) })) }
}

function leafField(node, round, reach, size) {
  const { kind, fields } = node.shape ?? {}
  const at = node.changed ? null : distanceTo(kind, fields, round)
  const box = boxOf(node.mesh.positions)
  if (!at) return meshField(node, box, round / size, reach)
  return { at, box, thin: thinOf(kind, fields, box), leaves: [{ at, node }] }
}

// meshField is the distance of a body that is known by its mesh alone: one that something was done to, or that somebody
// drew. It is worked out when it is first asked for.
const solids = new WeakMap()
function meshField(node, box, step, reach) {
  const { mesh } = node
  if (!solids.has(mesh)) {
    const { points, faces } = weld(mesh)
    solids.set(mesh, { points, index: Uint32Array.from(faces.flat()), at: new Map(), area: areaOf(mesh), volume: Math.abs(volumeOf(mesh)) })
  }
  const solid = solids.get(mesh)
  solid.gap ??= closedUp(solid.points, solid.index).gap
  if (solid.gap > solid.area * 1e-5) throw new Error(`${node.name} is not closed, so it has no inside to join: give it a thickness, or a face where it is open`)
  let far = null
  const at = (x, y, z) => {
    if (!far) {
      const key = `${step} ${reach}`
      if (!solid.at.has(key)) solid.at.set(key, distanceOf(solid.points, solid.index, step, reach))
      far = solid.at.get(key)
    }
    return far(x, y, z)
  }
  return { at, box, thin: Math.max(Math.min(...boxSize(box), (solid.volume / solid.area) * 3), 1e-6), leaves: [{ at, node }] }
}

function thinOf(kind, p, box) {
  const wide = Math.min(...box.max.map((n, k) => n - box.min[k]))
  if (kind === 'tube') return Math.max(...[p.radius].flat()) * 1.2
  if (p.wall > 0) return p.wall
  if (kind === 'torus') return p.tube * 2
  return Math.max(wide, 1e-6)
}

function joinedField(node, k, round, reach) {
  const fields = node.children.map((child) => fieldOf(child, round, Math.max(reach, k)))
  if (!fields.length) throw new Error(`${node.name} has nothing in it to join`)
  const [first, ...rest] = fields
  const all = fields.map((one) => one.at)
  const mix = { union: soft, subtract: taken, intersect: shared }[node.join]
  // A part whose ball is further away than what is known already says nothing here, and is not asked.
  const balls = fields.map(({ box }) => ({ c: boxCentre(box), r: length(boxSize(box)) / 2 }))
  const union = (x, y, z) => {
    let d = all[0](x, y, z)
    for (let i = 1; i < all.length; i++) {
      const { c, r } = balls[i]
      if (Math.hypot(x - c[0], y - c[1], z - c[2]) - r > Math.max(d, 0) + k) continue
      d = soft(d, all[i](x, y, z), k)
    }
    return d
  }
  const others = (x, y, z) => {
    let d = all[0](x, y, z)
    for (let i = 1; i < all.length; i++) d = mix(d, all[i](x, y, z), k)
    return d
  }
  const at = node.join === 'union' ? union : others
  const box = node.join === 'union' ? fields.map((one) => one.box).reduce(boxJoin) : first.box
  const thin = Math.min(...(node.join === 'subtract' ? [first.thin, ...rest.map((one) => one.thin * 2)] : fields.map((one) => one.thin)))
  const pad = node.join === 'union' ? k * 0.3 : 0
  return { at, box: { min: box.min.map((n) => n - pad), max: box.max.map((n) => n + pad) }, thin, leaves: fields.flatMap((one, i) => (node.join === 'subtract' && i ? [] : one.leaves)) }
}

// slopeOf is the way a distance grows fastest at a place: the normal of the surface there.
export function slopeOf(at, [x, y, z], step) {
  const v = [at(x + step, y, z) - at(x - step, y, z), at(x, y + step, z) - at(x, y - step, z), at(x, y, z + step) - at(x, y, z - step)]
  const size = Math.hypot(...v)
  return size > 1e-15 ? v.map((n) => n / size) : [0, 1, 0]
}
