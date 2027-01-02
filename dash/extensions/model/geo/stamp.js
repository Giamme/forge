// stamp.js: the brush that presses a picture into a surface: one print of it, or one after the other along a path. A print lies
// on the surface like a sticker (unroll.js): as it was drawn on what is flat, and not smeared on what is round. It lies on the
// form and not on each pore of it, so what was there stays on top.
//
// Nobody has to think of the mesh: where the picture has much in it, the surface gets as fine as it needs, and elsewhere it stays
// as it is, and what goes up steeply is built of rows (walls.js). A stroke does not pile up: where two prints lie over one another
// the one that goes further counts.
//
// One print takes longer than a picture on the screen may. So a stroke only notes where they go (`waiting`), and presses them in bit
// by bit, one after the other (goOn): at once for a file, and from picture to picture for a hand. Either gives the same body.
import { mixed } from './pattern.js'
import { EACH, FEWEST, lackOf } from './picture.js'
import { fade } from './select.js'
import { isTorn, unrolled } from './unroll.js'
import { RAD, between2, cross, dot, tangent, unit } from './vec.js'
import { STEEP } from './walls.js'

const ALONE = 20_000 // triangles of one print at the most,
const AMONG = 8000 // and of one among others along a path
const PART = 1 / 8 // of the room that a body has left: what a print alone may take of it,
const BIT = 1 / 16 // and one among others: a long row gets coarser bit by bit then, and does not end in the middle
const FIRST = 1 / 9 // of the radius: how fine the mesh is made before it is told where the picture lies
const SMALL = 0.2 // of half its shorter side: what of the surface is smaller than that is not seen by a print
const BEYOND = 1.25 // times as far as a print goes, how much of the surface is laid flat for it
const RIM = 0.03 // of its shorter side: how far from its rim a print is all there
const OFF = 0.05 // of the shortest edge: how far the picture may be from the mesh where it goes up steeply,
const HEM = 0.33 // how wide the hem of a wall is,
const ROW = 1.3 // and how far apart the rows of points on a wall are at the least;
const ROWS = 10 // as many of them it has at the most
const COARSER = 1.7 // times as coarse as the shortest edge: where the picture asks for no more than that it has no walls
const WALL = 3.5 // triangles of a row for each edge that it is long
const BLUR = 0.25 // of the shortest edge: what of the picture is smaller than that is evened out
const MOST = 3000 // prints of one stroke
const LOOKS = 20_000 // faces of a print that are looked at to see how much of the picture comes through
const FAR = 9 // widths away: a point that no print has reached
const ROUGH = 2 // times the shortest edge: how wide a tear in a picture that goes all about a body stays

const away = (at) => (x, y, z) => Math.hypot(x - at[0], y - at[1], z - at[2])

// leanOf is how far a print is turned on a surface that looks to `look`, in degrees, so that it stands upright where `up` is up and
// not the body's own y: for a body that lies on its side in the scene.
export function leanOf(look, up) {
  const [own, seen] = [[0, 1, 0], unit(up)].map((one) => tangent(one, look))
  const by = Math.atan2(dot(cross(own, seen), look), dot(own, seen)) / RAD
  return Math.abs(by) < 0.5 ? 0 : by
}

export class Stamp {
  constructor(live) {
    const { relief, p } = live
    Object.assign(this, { live, relief, count: 0, left: 0, last: null, way: null, job: null })
    this.missed = 0 // prints that there was no room for
    this.lacks = null // what of the picture does not come through, of the print of which the most is missing: see lackOf
    this.waiting = [] // the prints that are not pressed in yet, in their order: { place, r, up, across, turn, own, high, aside }
    const [w, h] = relief.shape > 1 ? [1 / relief.shape, 1] : [1, relief.shape]
    this.half = [w, h] // of a print, as parts of its radius
    this.turn = typeof p.turn === 'number' ? p.turn : p.turn[2]
    const [cos, sin] = [Math.abs(Math.cos(this.turn * RAD)), Math.abs(Math.sin(this.turn * RAD))]
    // Side by side they are as far apart as a print is long that way.
    this.gap = p.spacing ?? 2 * (p.follow ? h * cos + w * sin : Math.max(w, h))
    const { state, signs } = live
    // Of each point, for each side that it is mirrored to: where it lies on the print, and where the form beneath looks.
    this.now = null // the print that is being pressed in
    state.layers.set('spots', { wide: 2 * signs.length, data: new Float64Array(state.gone.length * 2 * signs.length).fill(FAR), mix: (...point) => this.mix(...point) })
    state.layers.set('fars', { wide: 1, data: new Float64Array(state.gone.length) }) // how far a print has it go
    state.layers.set('ways', { wide: 3 * signs.length, data: new Float64Array(state.gone.length * 3 * signs.length) })
  }

  // go goes on to a place of the path, and prints on the way there. The first print waits until it is known which way the path goes.
  go(place, r) {
    const { last } = this
    if (!last) return void (this.last = { place, r })
    const way = place.map((n, k) => n - last.place[k])
    const far = Math.hypot(...way)
    if (far < 1e-9) return
    // It does not swing round in a corner at once.
    this.way = this.way ? unit(unit(way).map((n, k) => n + this.way[k])) : unit(way)
    if (!this.count) this.print(last.place, last.r)
    let at = 0
    // The last one is where the path ends, also when it is a hair further.
    const hair = r * 1e-6
    while (this.left <= far - at + hair) {
      at = Math.min(far, at + this.left)
      const t = at / far
      this.print(last.place.map((n, k) => n + way[k] * t), last.r + (r - last.r) * t)
    }
    this.left = Math.max(0, this.left - (far - at))
    this.last = { place, r }
  }

  // end does the print of a stroke that has one place alone.
  end() {
    if (this.last && !this.count) this.print(this.last.place, this.last.r)
  }

  // by is a number from 0 to 1 that belongs to a print: another one for each k.
  by(k) {
    return (mixed(this.count, k, 0, this.live.p.seed) >>> 0) / 4294967296
  }

  // print notes where the next one goes, and has it pressed in at once unless there is time for that later.
  print(place, r) {
    const { live, way } = this
    const { p, much } = live
    if (this.count >= MOST) throw new Error(`more than ${MOST} prints lie on that path: say a larger spacing, or fewer places`)
    this.left = this.gap * r
    if (live.full) return void this.missed++
    const { vary } = p
    this.waiting.push({
      place,
      r,
      up: p.follow && way ? way : [0, 1, 0],
      across: way ?? [1, 0, 0],
      turn: this.turn + (vary ? (this.by(2) * 2 - 1) * 180 * vary : 0),
      own: r * (1 - vary * 0.6 * this.by(3)),
      high: (p.height ?? much * r) * (1 - vary * 0.5 * this.by(4)),
      aside: p.scatter ? [this.by(0) * 2 - 1, this.by(1) * 2 - 1].map((n) => n * p.scatter * r) : null,
    })
    this.count++
    if (!live.later) while (this.waiting.length) this.goOn()
  }

  // goOn does a bit of the first one that waits.
  goOn() {
    this.job ??= this.pressing(this.waiting[0])
    if (!this.job.next().done) return
    this.job = null
    this.waiting.shift()
    if (!this.live.full) return
    // What is printed stays, and the others are not begun.
    this.missed += this.waiting.length
    this.count -= this.waiting.length
    this.waiting.length = 0
  }

  // pressing has the surface go out and in as the picture says. First it is made fine enough to be laid flat, and as fine as the picture
  // needs it. Then each point goes where the picture has it, and where that goes up steeply more come between them, which go there as
  // well: so a wall is as straight as it is drawn.
  *pressing({ place, r, up, across, turn, own, high, aside }) {
    const { live, relief, half } = this
    const { p, state, form } = live
    if (aside) {
      const { at, corners, parts } = state.nearest(place)
      place = thrown(at, unit([0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + live.layer('looks')[i * 3 + k] * parts[n], 0))), across, aside)
    }
    const hits = live.hits(place, scattered(p, r))
    if (!hits.length) return
    const size = half.map((n) => n * own)
    const reach = Math.hypot(...size) * BEYOND
    const room = live.room / hits.length
    const share = Math.max(FEWEST, room * (this.way ? BIT : PART))
    const wide = size[0] * 2
    const near = Math.max(...hits.flatMap(({ corners }) => corners.map((i) => state.edgeNear(i, state.ground))))
    let stays = form || p.detail === 0 // whether the mesh stays as it is
    if (!stays && (p.detail ? (size[0] * size[1] * 4 * EACH) / p.detail ** 2 > room : room < FEWEST * 2)) {
      // One that is as fine as the picture needs it takes no more room.
      stays = !p.detail && near < relief.leastFor(ALONE) * wide * COARSER
      if (!stays) {
        live.full = true
        this.missed++
        this.count--
        return
      }
    }
    // Where there is nothing in the picture the surface is left as it is: a rounded edge beside a print keeps its light.
    const [far, first] = [relief.wide * Math.max(...size), own * FIRST]
    const lines = hits.map(({ at }) => away(at))
    let least = 0
    if (!stays && p.detail) live.finer(hits, far + p.detail, lines)
    else if (!stays) {
      const [steep, long] = [Math.abs(high) / wide, relief.outline(Math.abs(high) / wide, STEEP)]
      least = Math.max(relief.leastFor(Math.min(share, this.way ? AMONG : ALONE), (e) => (long / e) * (Math.min(ROWS, steep / (e * ROW)) + 2) * WALL) * wide, 1e-5)
      live.finer(hits, far + first, lines, { fine: Math.max(least, first), isCoarser: false })
    }
    yield
    const edge = least || (stays ? 0 : p.detail) // how long the shortest edges are that it may have
    const grain = edge || near
    const print = (this.now = { hits, size, small: Math.min(...size) * SMALL, reach, up, turn, high, least, edge, wide, tall: size[1] * 2, apart: grain / wide, rim: Math.max(Math.min(...size) * 2 * RIM, grain * 1.5), isTorn: false })
    const under = new Set(this.lay(print))
    yield
    if (least) for (const i of yield* live.refitting([...under], this.wanted(print), null, least)) under.add(i)
    yield
    // A tear goes from point to point. It is as fine as all else now, and so are the two rims of the picture there.
    if (least && print.isTorn) {
      for (const i of this.lay(print)) under.add(i)
      yield
    }
    for (const i of under) {
      this.put(print, i)
      live.dirty?.push(i)
    }
    if (edge && Math.abs(high) > edge) {
      yield
      const row = Math.abs(high) / Math.min(ROWS, Math.max(1, Math.floor(Math.abs(high) / (edge * ROW))))
      for (const i of yield* live.walling([...under], this.steep(print), { off: edge * OFF, hem: edge * HEM, row, place: (i) => (this.put(print, i), state.place(i)) })) under.add(i)
      yield
    }
    if (!form) this.seen(print, under)
    this.settle(print, under)
    this.now = null
  }

  // seen finds out how much of its picture a print shows: how far from that the middle of a face lies, in all that goes up and down in it.
  // A mesh that is too coarse smears it, and nobody would know why.
  seen(print, under) {
    const { live, relief } = this
    const { state } = live
    const { corners, first, sides, owner, head, gone } = state
    const [spots, fars, mask] = ['spots', 'fars', 'mask'].map(live.layer)
    const all = live.signs.length * 2
    const { wide, high, tall, edge } = print
    const step = Math.max(1, Math.ceil(under.size / LOOKS))
    const mean = relief.mean * high
    let [off, sum, longest, count, n] = [0, 0, 0, 0, 0]
    for (const i of under) {
      if (n++ % step || gone[i] || head[i] < 0) continue
      const [from, many] = [first[owner[head[i]]], sides[owner[head[i]]]]
      const [a, b, c] = [corners[from] * all, corners[from + 1] * all, corners[from + 2] * all]
      if (this.torn(print, corners[from], corners[from + 1], 0) || this.torn(print, corners[from], corners[from + 2], 0)) continue
      let [u, v, far, much] = [0, 0, 0, 0]
      for (let k = from; k < from + many; k++) {
        u += spots[corners[k] * all] / many
        v += spots[corners[k] * all + 1] / many
        far += fars[corners[k]] / many
        if (mask) much += mask[corners[k]] / many
      }
      if (!(u > 0 && u < 1 && v > 0 && v < 1)) continue
      const is = this.farOf(print, u, v, 0) * (mask ? much : 1)
      const area = Math.abs((spots[b] - spots[a]) * (spots[c + 1] - spots[a + 1]) - (spots[b + 1] - spots[a + 1]) * (spots[c] - spots[a]))
      off += area * Math.abs(is - far)
      sum += area * Math.abs(is - mean)
      longest += state.edgeNear(i, state.ground)
      count++
    }
    const lost = sum ? off / sum : 0
    if (lost > (1 - (this.lacks?.shows ?? 1))) this.lacks = lackOf(relief, { file: live.p.file, lost, edge: edge || longest / count, wide, area: wide * tall, blur: BLUR }) ?? this.lacks
  }

  // torn says whether the picture ends between two points, for one of the sides that it is mirrored to: where it goes all about a body its
  // rims meet, and the one has nothing to do with the other.
  torn({ wide, tall, small }, a, b, g) {
    const { state, signs } = this.live
    const { data } = state.layers.get('spots')
    const [i, j] = [(a * signs.length + g) * 2, (b * signs.length + g) * 2]
    const [u, v] = [(data[i] - data[j]) * wide, (data[i + 1] - data[j + 1]) * tall]
    return isTorn(u * u + v * v, between2(state.ground, a, b), small)
  }

  // mix has a new point lie between two others on the picture, or where a tear goes through between them where the nearer one does.
  mix(i, a, b, t) {
    const { live, now } = this
    const { data } = live.state.layers.get('spots')
    const all = live.signs.length
    for (let g = 0; g < all; g++) {
      const by = now && this.torn(now, a, b, g) ? Math.round(t) : t
      for (let k = g * 2; k < g * 2 + 2; k++) data[i * all * 2 + k] = data[a * all * 2 + k] * (1 - by) + data[b * all * 2 + k] * by
    }
  }

  // isOn says whether a place of the picture is one of it.
  isOn(o, data = this.live.state.layers.get('spots').data) {
    return data[o] > 0 && data[o] < 1 && data[o + 1] > 0 && data[o + 1] < 1
  }

  // steep is the print as walls.js asks for it.
  steep(print) {
    const { live, relief } = this
    const { layers } = live.state
    const { hits, edge, wide } = print
    const all = live.signs.length
    const between = (a, b, t, g) => {
      const { data } = layers.get('spots')
      const [i, j] = [(a * all + g) * 2, (b * all + g) * 2]
      if (this.torn(print, a, b, g)) t = Math.round(t)
      for (let k = 0; k < 2; k++) SPOT[k] = data[i + k] * (1 - t) + data[j + k] * t
    }
    return {
      isFine: (a, b) => {
        for (let g = 0; g < hits.length; g++) {
          between(a, b, 0.5, g)
          if (this.isOn(0, SPOT) && !this.torn(print, a, b, g) && relief.farAt(SPOT[0], SPOT[1], 0) * wide < edge * COARSER) return true
        }
        return false
      },
      far: (i) => layers.get('fars').data[i],
      between: (a, b, t) => {
        let out = 0
        for (let g = 0; g < hits.length; g++) {
          between(a, b, t, g)
          const far = this.farOf(print, SPOT[0], SPOT[1])
          if (Math.abs(far) > Math.abs(out)) out = far
        }
        const mask = layers.get('mask')?.data
        return mask ? out * (mask[a] * (1 - t) + mask[b] * t) : out
      },
    }
  }

  // wanted is how long an edge may be: what lies between two points lies between them on the picture as well, and that says how
  // much of it there is to see.
  wanted(print) {
    const { hits, least, wide, tall } = print
    const { state, signs } = this.live
    const all = signs.length * 2
    const high = tall / wide // as a part of its width, as all else is told: a seam is a hundred times as wide as it is high
    return (a, b) => {
      const { data } = state.layers.get('spots')
      let out = Infinity
      for (let g = 0; g < hits.length; g++) {
        const [i, j] = [a * all + g * 2, b * all + g * 2]
        if (this.torn(print, a, b, g)) {
          if (this.isOn(i) || this.isOn(j)) out = Math.min(out, least * ROUGH)
          continue
        }
        const [u, v] = [(data[i] + data[j]) / 2, (data[i + 1] + data[j + 1]) / 2]
        const off = Math.max(-u, u - 1, -v * high, (v - 1) * high, 0)
        out = Math.min(out, (this.relief.farAt(u, v, least / wide) + off) * wide)
      }
      return out
    }
  }

  // lay says of each point about a print where it lies on it, from 0 to 1 to the right and up, and where the form looks there. It
  // answers which points those are.
  lay(print) {
    const { hits, size, small, reach, up, turn } = print
    const { live } = this
    const { state } = live
    const [spots, ways] = ['spots', 'ways'].map(live.layer)
    const many = live.signs.length
    const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
    const out = new Set()
    hits.forEach((hit, g) => {
      const { at, corners, sign } = hit
      const list = [...new Set([...corners, ...live.around(hit, reach, away(at))])]
      const laid = unrolled(state, { place: at, corners, list, size: small, up: up.map((n, k) => n * sign[k]), flip: sign[0] * sign[1] * sign[2] < 0 })
      list.forEach((i, l) => {
        out.add(i)
        const [x, y] = [laid.spots[l * 2], laid.spots[l * 2 + 1]]
        const [o, w] = [(i * many + g) * 2, (i * many + g) * 3]
        const known = Number.isFinite(x)
        spots[o] = known ? (x * cos + y * sin) / (size[0] * 2) + 0.5 : FAR
        spots[o + 1] = known ? (y * cos - x * sin) / (size[1] * 2) + 0.5 : FAR
        for (let k = 0; k < 3; k++) ways[w + k] = laid.looks[l * 3 + k]
      })
      print.isTorn ||= laid.torn.some((l) => this.isOn((list[l] * many + g) * 2))
    })
    return [...out]
  }

  // farOf is how far a print goes out at a place of its picture, where what is smaller than `even` of its width is evened out.
  farOf({ apart, rim, wide, tall, high }, u, v, even = apart * BLUR) {
    if (!(u > 0 && u < 1 && v > 0 && v < 1)) return 0
    const { live, relief } = this
    const inside = Math.min(Math.min(u, 1 - u) * wide, Math.min(v, 1 - v) * tall)
    const far = relief.at(u, v, even) * high * (inside < rim ? 1 - fade(inside / rim) : 1)
    return live.fall ? far * live.fall(Math.min(1, Math.hypot(u * 2 - 1, v * 2 - 1))) : far
  }

  // goes writes which way a print has a point go, all of that way, and answers how far: of the sides of a mirror the one that goes furthest.
  goes(print, i) {
    const { live } = this
    const [spots, ways, fars, mask] = ['spots', 'ways', 'fars', 'mask'].map(live.layer)
    const all = live.signs.length
    let [most, side] = [0, 0]
    for (let g = 0; g < print.hits.length; g++) {
      const far = this.farOf(print, spots[(i * all + g) * 2], spots[(i * all + g) * 2 + 1])
      if (Math.abs(far) > Math.abs(most)) [most, side] = [far, g]
    }
    if (mask) most *= mask[i]
    fars[i] = most
    const o = (i * all + side) * 3
    const size = live.way ? 1 : Math.sqrt(ways[o] ** 2 + ways[o + 1] ** 2 + ways[o + 2] ** 2) || 1
    for (let k = 0; k < 3; k++) GOES[k] = ((live.way ? live.way[k] * print.hits[side].sign[k] : ways[o + k]) / size) * most
    return Math.abs(most)
  }

  // put has a point stand where the print has it, or where those before it left it where they went further.
  put(print, i) {
    const { live } = this
    const { points } = live.state
    const [was, most, sum, way] = ['was', 'most', 'sum', 'way'].map(live.layer)
    const isHigher = this.goes(print, i) > Math.max(sum[i], 1e-9)
    const part = !isHigher && sum[i] ? most[i] / sum[i] : 0
    for (let k = 0; k < 3; k++) points[i * 3 + k] = was[i * 3 + k] + (isHigher ? GOES[k] : way[i * 3 + k] * part)
  }

  // settle ends a print: what it did is told as a brush tells it (settleAt), all of one way, as strongly as it is far.
  settle(print, list) {
    const { live } = this
    const { state } = live
    const [spots, fars, most, sum, way] = ['spots', 'fars', 'most', 'sum', 'way'].map(live.layer)
    const all = live.signs.length * 2
    const known = new Set(live.list)
    const moved = []
    for (const i of list) {
      if (state.gone[i]) continue
      const far = this.goes(print, i)
      spots.fill(FAR, i * all, i * all + all)
      fars[i] = 0
      if (!(far > 1e-9) || far <= sum[i]) continue
      if (!known.has(i)) live.list.push(i)
      most[i] = sum[i] = far
      for (let k = 0; k < 3; k++) way[i * 3 + k] = GOES[k]
      moved.push(i)
    }
    live.settleAt(moved)
    live.turned(moved)
  }
}

const GOES = new Float64Array(3)
const SPOT = new Float64Array(2)

// thrown is where a print comes down that is thrown beside its place, where the surface looks to `look`: so far to the side of the way
// that the path goes, and along it.
export function thrown(at, look, across, [a, b]) {
  const side = cross(look, across)
  return at.map((n, k) => n + side[k] * a + across[k] * b)
}

// scattered is how far off the surface a print may be meant: one that is thrown beside its path may come down beyond an edge.
const scattered = ({ scatter }, r) => r * (1 + scatter)
