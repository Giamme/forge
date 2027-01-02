// wearing.js: the pictures of a body that wears what others look like that lie about it, as a light body does the bumps and colours
// of its sculpt. From each spot of its picture a ray goes to the others: out to the furthest part that stands on it there, and in to
// what lies below. Where that changes from one spot to the next, several rays share a spot, so that outlines are smooth.
import { joinLow, topOf } from '../geo/groups.js'
import { Tree as Nearest } from '../geo/tree.js'
import { RAD } from '../geo/vec.js'
import { lit } from '../doc/looks.js'
import { Ground, lightIn } from './ground.js'
import { closed, put, spanOf, tilted } from './brush.js'
import { back } from './laying.js'
import { PIXEL, sample } from './patterns.js'
import { Tree } from './tree.js'

const FAR = 0.25 // of how long the body is: no ray goes further when nobody says how far
const LIES = 0.004 // of the same: with no more air than that between them one part lies on another
const HAIR = 1e-4 // of the same: so far below its surface a ray begins, so that it meets what lies right on it
const ITS = 0.6 // of how far a place is from the spot that asks: another part of the body so near to it has it as its own
const POINTS = 200_000 // of one body that are asked how far they are
const TURN = Math.cos(10 * RAD) // looks that are further apart than that from one spot to the next want several rays
const STEP = 1.5 // spots: where the surface is so much higher from one to the next it is another part
const RAYS = 24_000_000 // for all spots that want several, about
const ASIDE = 0.85 // spots: how far beside the middle of one these go at most
const WIDER = 0.2 // how much wider at most what shines gets by that, as the square of how wide it is
const DRAWN = 0.08 // of all light: where a spot is so much brighter than the one beside it, something is drawn there, such as a letter
const FACES = 0.5 // the cosine up to which two faces look the same way

// worn has a body wear others: { fresh, strips } where its places on the square will not do, or { maps, missed, unseen }. mesh and
// shift are as in Ground. sources are the others: { positions, normals, uvs, index, from, still, runs, looks, open }, in the place of the
// body, with still where the corners of one that is bent are at rest, and looks saying for each run what it is made of, and slots of
// pictures { width, height, data, up, laid }. reach is how far from the body they are looked for, and then the first of them on the way
// in counts, or null for as far as they stand on it; occlusion how dark their hollows become. missed is the part of the body that finds
// nothing before it. apart are the boxes of the parts that are not in its form, six numbers each: those count with a little air below them too.
// unseen are the numbers of those of them that came onto no spot.
export function worn({ mesh, shift, size, sources, reach, occlusion, apart = [] }) {
  const ground = new Ground({ mesh, shift, wanted: mesh.runs.map(() => true) })
  if (ground.fresh) return { fresh: true, strips: ground.strips }
  const spots = ground.spots(size)
  const others = new Others(sources)
  const loose = others.boxed(apart, ground.long * 1e-3)
  const find = reach === null ? finder(ground, others, loose) : (at, look) => others.first(at, look, reach)
  const seen = new Seen(ground, spots, others, find)
  seen.once()
  seen.smooth()
  const { count, cell } = spots
  const all = size * size * 4
  const out = { colour: new Uint8ClampedArray(all), rough: new Uint8ClampedArray(all), glow: new Uint8ClampedArray(all) }
  const span = { colour: spanOf(), rough: spanOf(), glow: spanOf() }
  const { hits, ways, tilts, look } = seen
  const light = occlusion ? spots.reckoned(((ask) => (_, __, n) => ask(hits.subarray(n * 3, n * 3 + 3), ways.subarray(n * 3, n * 3 + 3), n))(lightIn(others.tree, ground.long / 3, ground.long * 1e-4)), spots.sparsely) : null
  for (let n = 0; n < count; n++) {
    const to = cell[n] * 4
    const o = n * WIDE
    put(out.colour, to, span.colour, back(look[o]), back(look[o + 1]), back(look[o + 2]), look[o + 3])
    put(out.rough, to, span.rough, look[o + 6] * (light ? 1 - (1 - light[n]) * occlusion : 1), look[o + 4], look[o + 5], 1)
    put(out.glow, to, span.glow, back(look[o + 7]), back(look[o + 8]), back(look[o + 9]), 1)
  }
  return { maps: closed(spots, out, tilted(ground, spots, new Float32Array(count), tilts), span), missed: seen.missed / (spots.inner || 1), unseen: others.without(loose, seen.met) }
}

// ---- what is worn

// Others are the bodies that are looked at, all in one tree.
class Others {
  constructor(sources) {
    const corners = sources.reduce((sum, one) => sum + one.positions.length / 3, 0)
    const count = sources.reduce((sum, one) => sum + one.runs.reduce((all, run) => all + run.count, 0), 0)
    this.points = new Float32Array(corners * 3)
    this.normals = new Float32Array(corners * 3)
    this.uvs = new Float32Array(corners * 2)
    this.tris = new Uint32Array(count)
    this.runs = [] // of all of them: what each is made of
    this.runOf = new Uint16Array(count / 3)
    this.openOf = new Uint8Array(count / 3) // 1 where a triangle is of a body with holes, which has no inside
    this.sources = sources
    let [base, to] = [0, 0]
    for (const one of sources) {
      this.points.set(one.positions, base * 3)
      this.normals.set(one.normals, base * 3)
      this.uvs.set(one.uvs, base * 2)
      one.runs.forEach(({ start, count: many }, r) => {
        this.runOf.fill(this.runs.length, to / 3, (to + many) / 3)
        this.openOf.fill(one.open ? 1 : 0, to / 3, (to + many) / 3)
        for (let i = start; i < start + many; i++) this.tris[to++] = one.index[i] + base
        this.runs.push(one.looks[r])
      })
      base += one.positions.length / 3
    }
    this.tree = new Tree(this.points, this.tris)
    this.way = [0, 0, 0] // where the triangle looks that was asked last
    this.pieceOf = this.pieces()
  }

  // pieces gives each triangle the number of its piece, which is what hangs together by its points.
  pieces() {
    const { tris, sources } = this
    const up = new Int32Array(this.points.length / 3).map((_, i) => i)
    let base = 0
    for (const { from, positions } of sources) {
      // Corners in one place are one point: by the number that the mesh has for it, or by where they are.
      const known = new Map()
      for (let i = 0; i < positions.length / 3; i++) {
        const key = from ? from[i] : `${positions[i * 3]} ${positions[i * 3 + 1]} ${positions[i * 3 + 2]}`
        if (known.has(key)) joinLow(up, known.get(key) + base, i + base)
        else known.set(key, i)
      }
      base += positions.length / 3
    }
    for (let i = 0; i < tris.length; i += 3) {
      joinLow(up, tris[i], tris[i + 1])
      joinLow(up, tris[i], tris[i + 2])
    }
    return Int32Array.from({ length: tris.length / 3 }, (_, t) => topOf(up, tris[t * 3]))
  }

  // looks says how much a triangle looks some way, from -1 to 1, and has its own way in `way`: out of its body, whichever way round its
  // corners go in one that is mirrored.
  looks(t, x, y, z) {
    const { points: p, normals: n, tris, way } = this
    const [a, b, c] = [tris[t * 3] * 3, tris[t * 3 + 1] * 3, tris[t * 3 + 2] * 3]
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    way[0] = uy * vz - uz * vy
    way[1] = uz * vx - ux * vz
    way[2] = ux * vy - uy * vx
    const turned = way[0] * (n[a] + n[b] + n[c]) + way[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + way[2] * (n[a + 2] + n[b + 2] + n[c + 2]) < 0 ? -1 : 1
    const long = (Math.sqrt(way[0] * way[0] + way[1] * way[1] + way[2] * way[2]) || 1) * turned
    way[0] /= long
    way[1] /= long
    way[2] /= long
    return way[0] * x + way[1] * y + way[2] * z
  }

  // first is the triangle that a ray meets which comes from so far out and goes as far in, or -1.
  first(at, look, reach) {
    return this.tree.ray(at[0] + look[0] * reach, at[1] + look[1] * reach, at[2] + look[2] * reach, -look[0], -look[1], -look[2], reach * 2) < reach * 2 ? this.tree.hit : -1
  }

  // boxed tells which pieces are those of some boxes: the number of a piece -> { boxes: their numbers, long: how long it is }. A piece that fills
  // a box, but for `little`, is that of the box.
  boxed(boxes, little) {
    if (!boxes.length) return new Map()
    const { tris, sources, pieceOf } = this
    const points = sources.some(({ still }) => still) ? Float32Array.from(this.points) : this.points
    let base = 0
    for (const { still, positions } of sources) {
      if (still) points.set(still, base * 3)
      base += positions.length / 3
    }
    const pieces = new Map() // its number -> its box
    for (let i = 0; i < tris.length; i++) {
      const top = pieceOf[(i / 3) | 0]
      if (!pieces.has(top)) pieces.set(top, [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])
      const piece = pieces.get(top)
      for (let k = 0; k < 3; k++) {
        const n = points[tris[i] * 3 + k]
        if (n < piece[k]) piece[k] = n
        if (n > piece[3 + k]) piece[3 + k] = n
      }
    }
    const out = new Map()
    for (const [top, own] of pieces) {
      const its = boxes.flatMap((box, i) => (own.every((n, k) => Math.abs(n - box[k]) < little) ? [i] : []))
      if (its.length) out.set(top, { boxes: its, long: Math.max(...[0, 1, 2].map((k) => own[k + 3] - own[k])) })
    }
    return out
  }

  // without gives the numbers of the boxes of those pieces that are not among the triangles that were met.
  without(loose, met) {
    const seen = new Set()
    met.forEach((is, t) => is && seen.add(this.pieceOf[t]))
    return [...new Set([...loose].flatMap(([top, { boxes }]) => (seen.has(top) ? [] : boxes)))].sort((a, b) => a - b)
  }
}

// finder gives what finds the place of the others that a spot of a body wears, when nobody says how far to look: the triangle, or
// -1, with the place on it in the tree's hitU and hitV. It is the furthest that stands on the body there: on the way out one goes on
// for as long as there is no air, or hardly any, so a wall behind it is not met. Over that bit of air lies another part, a bolt or a plate:
// where the same piece goes on beyond it that is the other side of a fold. Where nothing stands there it is what lies below. Of the loose
// pieces, which the form of the body has not, one may hang over it as far as it is long: the cap of a button on its foot would be on no picture.
function finder(ground, others, loose) {
  const { tree, pieceOf } = others
  const { long } = ground
  const own = new Nearest(ground.at, ground.mesh.index)
  const [out, deep] = reaches(ground, others, own)
  const [hair, lies] = [long * HAIR, long * LIES]
  const crossed = [] // on the way out: how far each is, its triangle, the place on it, and whether one comes out there
  const place = [0, 0, 0]
  // isIts says of a place so far from a spot whether that is its own, and not one that lies on another part of the body.
  const isIts = (at, look, far, t) => {
    if (Math.abs(far) < lies) return true
    for (let k = 0; k < 3; k++) place[k] = at[k] + look[k] * far
    if (!own.nearest(place[0], place[1], place[2], Math.abs(far) * ITS)) return true
    others.looks(t, 0, 0, 0)
    const { index } = ground.mesh
    const { at: p } = ground
    const [a, b, c] = [index[own.found * 3] * 3, index[own.found * 3 + 1] * 3, index[own.found * 3 + 2] * 3]
    const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    return (x * others.way[0] + y * others.way[1] + z * others.way[2]) / (Math.hypot(x, y, z) || 1) < FACES
  }
  // beyond is the first of those that a ray went through that is not in the same place as another, and facing that of those in one place which
  // looks most along a way: on an edge two faces meet, and the spots along it would wear now the one and now the other.
  const beyond = (i, many) => {
    const last = tree.met[i].far + hair * 0.01
    for (i++; i < many && tree.met[i].far <= last; ) i++
    return i
  }
  const facing = (i, many, x, y, z) => {
    const end = beyond(i, many)
    let [best, most] = [i, -Infinity]
    if (end > i + 1) for (let k = i; k < end; k++) {
      const looks = others.looks(tree.met[k].t, x, y, z)
      if (looks > most + 1e-6) [best, most] = [k, looks]
    } // prettier-ignore
    return best
  }
  return (at, look) => {
    const [x, y, z] = look
    crossed.length = 0
    const many = tree.through(at[0] - x * hair, at[1] - y * hair, at[2] - z * hair, x, y, z, out + hair)
    for (let i = 0; i < many; ) {
      const { far, t, u, v } = tree.met[facing(i, many, x, y, z)]
      crossed.push({ far: far - hair, t, u, v, isOut: others.looks(t, x, y, z) > 0, isOpen: others.openOf[t] === 1, isIn: false })
      i = beyond(i, many)
    }
    // From the far end back: between two of them it is inside of something where more ends lie beyond than beginnings.
    let inside = 0
    for (let i = crossed.length - 1; i >= 0; i--) {
      const one = crossed[i]
      if (!one.isOpen) inside = one.isOut ? inside + 1 : Math.max(0, inside - 1)
      one.isIn = inside > 0
    }
    const under = (from = hair) => {
      const below = tree.through(at[0] + x * from, at[1] + y * from, at[2] + z * from, -x, -y, -z, deep + from)
      if (!below) return Infinity
      const { far, t, u, v } = tree.met[facing(0, below, x, y, z)]
      Object.assign(tree, { hit: t, hitU: u, hitV: v })
      return far
    }
    let last = -1
    let level = 0
    // What lies below the first of them: looked for from just below that, as the foot of a part lies right on the face that it stands on, and
    // would be met itself.
    const foot = crossed.length && !crossed[0].isOut && crossed[0].far <= lies ? crossed[0].far - hair * 0.05 : null
    let whose = foot !== null && under(foot) < deep + foot ? pieceOf[tree.hit] : -1
    for (let i = 0; i < crossed.length; i++) {
      const one = crossed[i]
      if (!one.isIn && (one.far - level > Math.max(lies, loose.get(pieceOf[one.t])?.long ?? 0) || (!one.isOut && pieceOf[one.t] === whose))) break
      level = one.far
      whose = pieceOf[one.t]
      if (one.isOut) last = i
    }
    for (; last >= 0; last--) {
      const one = crossed[last]
      if (!one.isOut || !isIts(at, look, one.far, one.t)) continue
      tree.hitU = one.u
      tree.hitV = one.v
      return one.t
    }
    const far = under()
    if (!(far < deep + hair)) return -1
    const [t, u, v] = [tree.hit, tree.hitU, tree.hitV]
    if (!isIts(at, look, hair - far, t)) return -1
    tree.hitU = u
    tree.hitV = v
    return t
  }
}

// reaches are how far the others stand out of a body at the most, and how far they lie below it: by all of their points, so that
// one bolt on a large plate counts, but for those of a body that has very many side by side.
function reaches({ at, long, mesh: { index } }, { sources }, own) {
  let [out, deep] = [0, 0]
  for (const { positions: p } of sources) {
    const step = Math.max(1, Math.floor(p.length / 3 / POINTS)) * 3
    for (let i = 0; i < p.length; i += step) {
      if (own.nearest(p[i], p[i + 1], p[i + 2], Math.min(out, deep))) continue
      own.nearest(p[i], p[i + 1], p[i + 2])
      const [a, b, c] = [index[own.found * 3] * 3, index[own.found * 3 + 1] * 3, index[own.found * 3 + 2] * 3]
      const [ux, uy, uz, vx, vy, vz] = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2], at[c] - at[a], at[c + 1] - at[a + 1], at[c + 2] - at[a + 2]]
      const isOut = (p[i] - own.at[0]) * (uy * vz - uz * vy) + (p[i + 1] - own.at[1]) * (uz * vx - ux * vz) + (p[i + 2] - own.at[2]) * (ux * vy - uy * vx) > 0
      if (isOut) out = Math.max(out, own.far)
      else deep = Math.max(deep, own.far)
    }
  }
  // A ray goes along the way that the body looks, evened out between its faces: that is somewhat longer than straight up.
  return [out, deep].map((n) => Math.min(long * FAR, n * 1.5 + long * 0.002))
}

// ---- what each spot sees

const WIDE = 10 // numbers for what one place looks like: colour and glow as light, not as they are written
const LIGHT = [0, 1, 2, 7, 8, 9] // which of them those are

// Seen is what the spots of a body see of the others: for each where it is, hits, where it looks there, ways, and by the pictures on
// it, tilts, and what it looks like.
class Seen {
  constructor(ground, spots, others, find) {
    Object.assign(this, { ground, spots, others, find })
    const { count } = spots
    this.hits = new Float32Array(count * 3)
    this.ways = new Float32Array(count * 3)
    this.tilts = new Float32Array(count * 3)
    this.look = new Float32Array(count * WIDE)
    this.tri = new Int32Array(count)
    this.met = new Uint8Array(others.tris.length / 3)
    this.missed = 0
    this.plain = others.runs.map(({ color, roughness, metalness, glow, opacity, maps = {} }) => ({ maps, numbers: [...color.map(lit), opacity, roughness, metalness, 1, ...glow.map(lit)] }))
    this.one = { hit: [0, 0, 0], way: [0, 0, 0], tilt: [0, 0, 0], look: new Array(WIDE).fill(0) }
  }

  // see looks from a place of the body: what is there is in `one`. It answers with the triangle, and found says whether that lies before
  // it, or is only the nearest.
  see(at, look) {
    const { others, one, plain } = this
    const { tree, tris, points, normals, uvs, runOf } = others
    let t = this.find(at, look)
    this.found = t >= 0
    if (t < 0) t = tree.nearest(at[0], at[1], at[2])
    const [q, r] = [tree.hitU, tree.hitV]
    const p = 1 - q - r
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]
    const { hit, way, tilt } = one
    for (let k = 0; k < 3; k++) {
      hit[k] = points[a * 3 + k] * p + points[b * 3 + k] * q + points[c * 3 + k] * r
      way[k] = normals[a * 3 + k] * p + normals[b * 3 + k] * q + normals[c * 3 + k] * r
    }
    const long = Math.sqrt(way[0] * way[0] + way[1] * way[1] + way[2] * way[2]) || 1
    for (let k = 0; k < 3; k++) tilt[k] = way[k] /= long
    const { maps, numbers } = plain[runOf[t]]
    for (let k = 0; k < WIDE; k++) one.look[k] = numbers[k]
    if (maps.colour || maps.rough || maps.shade || maps.glow || maps.normal) this.pictured(maps, t, uvs[a * 2] * p + uvs[b * 2] * q + uvs[c * 2] * r, uvs[a * 2 + 1] * p + uvs[b * 2 + 1] * q + uvs[c * 2 + 1] * r)
    return t
  }

  // pictured has that look as the pictures say which lie there.
  pictured(maps, t, u, v) {
    const { look, way, tilt } = this.one
    if (maps.colour) {
      taken(maps.colour, u, v)
      for (let k = 0; k < 3; k++) look[k] *= lit(PIXEL[k])
      look[3] *= PIXEL[3]
    }
    if (maps.rough) {
      taken(maps.rough, u, v)
      look[4] *= PIXEL[1]
      look[5] *= PIXEL[2]
    }
    if (maps.shade) {
      taken(maps.shade, u, v)
      look[6] = PIXEL[0]
    }
    if (maps.glow) {
      taken(maps.glow, u, v)
      for (let k = 0; k < 3; k++) look[7 + k] *= lit(PIXEL[k])
    }
    if (!maps.normal) return
    taken(maps.normal, u, v)
    const [x, y, z] = [PIXEL[0] * 2 - 1, PIXEL[1] * 2 - 1, PIXEL[2] * 2 - 1]
    const { points, uvs, tris } = this.others
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]
    const [v1, v2] = [uvs[b * 2 + 1] - uvs[a * 2 + 1], uvs[c * 2 + 1] - uvs[a * 2 + 1]]
    const det = (uvs[b * 2] - uvs[a * 2]) * v2 - (uvs[c * 2] - uvs[a * 2]) * v1
    const s = Math.sign(det)
    const right = [0, 1, 2].map((k) => ((points[b * 3 + k] - points[a * 3 + k]) * v2 - (points[c * 3 + k] - points[a * 3 + k]) * v1) * s)
    const along = right[0] * way[0] + right[1] * way[1] + right[2] * way[2]
    for (let k = 0; k < 3; k++) right[k] -= way[k] * along
    const wide = Math.hypot(...right)
    if (!(wide > 0) || !det) return
    const up = [way[1] * right[2] - way[2] * right[1], way[2] * right[0] - way[0] * right[2], way[0] * right[1] - way[1] * right[0]]
    for (let k = 0; k < 3; k++) tilt[k] = (right[k] / wide) * x + ((up[k] * s) / wide) * y + way[k] * z
  }

  // once has every spot see from its middle.
  once() {
    const { spots, one, tri, hits, ways, tilts, look, met } = this
    const [at, to] = [new Float32Array(3), new Float32Array(3)]
    for (let n = 0; n < spots.count; n++) {
      // A spot beyond the edge of its piece is as the edge is there: straight on from it there is another part, or nothing.
      spots.fill(n, 1, at, to, true)
      const t = this.see(at, to)
      if (!this.found && !spots.isBeyond(n)) this.missed++
      tri[n] = t
      met[t] = 1
      for (let k = 0; k < 3; k++) {
        hits[n * 3 + k] = one.hit[k]
        ways[n * 3 + k] = one.way[k]
        tilts[n * 3 + k] = one.tilt[k]
      }
      for (let k = 0; k < WIDE; k++) look[n * WIDE + k] = one.look[k]
    }
  }

  // smooth has those spots see from several places in them that see something else than one beside them, and take the mean: more of it from
  // near their middle, and some from just beyond, so that a narrow rounding that runs askew over the picture is as bright all along and
  // not in dashes. Where they look many ways within one spot what shines there is that much wider: a mirror that is bent is none.
  smooth() {
    const { spots, one, tilts, look, met } = this
    const list = this.changing()
    if (!list.length) return
    const many = Math.max(2, Math.min(4, Math.floor(Math.sqrt(RAYS / list.length))))
    const [at, to] = [new Float32Array(3), new Float32Array(3)]
    const [sum, all] = [new Float64Array(3), new Float64Array(WIDE)]
    const aside = (x) => Math.sign(x) * (1 - Math.sqrt(1 - 2 * Math.abs(x))) * ASIDE
    for (const n of list) {
      sum.fill(0)
      all.fill(0)
      for (let i = 0; i < many * many; i++) {
        // No two of them in one row or column, so that a side that goes along the picture has as many steps.
        const [x, y] = [i % many, Math.floor(i / many)]
        spots.beside(n, aside((x + (y + 0.5) / many) / many - 0.5), aside((y + (x + 0.5) / many) / many - 0.5), at, to)
        met[this.see(at, to)] = 1
        const long = Math.hypot(...one.tilt) || 1
        for (let k = 0; k < 3; k++) sum[k] += one.tilt[k] / long
        for (let k = 0; k < WIDE; k++) all[k] += one.look[k]
      }
      const long = Math.hypot(...sum) || 1
      for (let k = 0; k < 3; k++) tilts[n * 3 + k] = sum[k] / long
      for (let k = 0; k < WIDE; k++) look[n * WIDE + k] = all[k] / (many * many)
      look[n * WIDE + 4] = spread(look[n * WIDE + 4], long / (many * many))
    }
  }

  // changing are the spots beside which it looks another way, is made of something else or has another colour, or lies higher or lower.
  changing() {
    const { spots, others, ways, hits, tri, look } = this
    const { size, count, cell, of, isle, tri: on } = spots
    const { runOf } = others
    const most = (spots.px * STEP) ** 2
    const isDrawn = (n, o) => LIGHT.some((k) => Math.abs(look[n * WIDE + k] - look[o * WIDE + k]) > DRAWN)
    const is = new Uint8Array(count)
    for (let n = 0; n < count; n++) {
      const c = cell[n]
      for (const o of [c % size < size - 1 ? of[c + 1] : -1, c + size < of.length ? of[c + size] : -1]) {
        if (o < 0 || isle[on[o]] !== isle[on[n]] || (is[o] && is[n])) continue
        const [a, b] = [n * 3, o * 3]
        const same = ways[a] * ways[b] + ways[a + 1] * ways[b + 1] + ways[a + 2] * ways[b + 2]
        // How far the one lies above the plane of the other: steep walls between them are not seen by either.
        const [x, y, z] = [hits[a] - hits[b], hits[a + 1] - hits[b + 1], hits[a + 2] - hits[b + 2]]
        const high = x * ways[b] + y * ways[b + 1] + z * ways[b + 2]
        if (same < TURN || runOf[tri[n]] !== runOf[tri[o]] || high * high > most || isDrawn(n, o)) is[n] = is[o] = 1
      }
    }
    return Uint32Array.from({ length: is.reduce((sum, one) => sum + one, 0) }, ((n) => () => {
      while (!is[n]) n++
      return n++
    })(0))
  }
}

// spread is how rough a place is whose looks have a mean of such a length: 1 where all are alike, less the more ways they go (Toksvig).
const spread = (rough, long) => Math.sqrt(Math.sqrt(Math.min(1, rough ** 4 + Math.min(WIDER, (2 * (1 - long * long)) / Math.max(3 * long - long ** 3, 1e-3)))))

// taken reads a picture as it lies on a body: up says that its rows begin at the foot.
function taken({ laid, ...picture }, u, v) {
  const { repeat = [1, 1], offset = [0, 0], turn = 0 } = laid ?? {}
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  const [x, y] = [u * repeat[0], v * repeat[1]]
  const [a, b] = [x * cos + y * sin + offset[0], y * cos - x * sin + offset[1]]
  sample(picture, a, picture.up ? 1 - b : b)
}
