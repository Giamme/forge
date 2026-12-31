// stamp.js: the brush that presses a picture into a surface: one print of it, or one after the other along a path. A print lies
// on the surface like a sticker (unroll.js): as it was drawn on what is flat, and not smeared on what is round. It lies on the
// form and not on each pore of it, so what was there stays on top.
//
// Nobody has to think of the mesh: where the picture has much in it, the surface gets as fine as it needs, and elsewhere it stays
// as it is. A stroke does not pile up: where two prints lie over one another the one that goes further counts.
import { fade } from './select.js'
import { unrolled } from './unroll.js'
import { RAD, cross, dot, tangent, unit } from './vec.js'

const ALONE = 20_000 // triangles of one print at the most,
const AMONG = 8000 // and of one among others along a path
const FIRST = 1 / 9 // of the radius: how fine the mesh is made before it is told where the picture lies
const SMALL = 0.2 // of the radius: what of the surface is smaller than that is not seen by a print
const BEYOND = 1.25 // times as far as a print goes, how much of the surface is laid flat for it
const RIM = 0.03 // of its shorter side: how far from its rim a print is all there
const MOST = 3000 // prints of one stroke
const FAR = 9 // widths away: a point that no print has reached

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
    Object.assign(this, { live, relief, count: 0, left: 0, last: null, way: null })
    const [w, h] = relief.shape > 1 ? [1 / relief.shape, 1] : [1, relief.shape]
    this.half = [w, h] // of a print, as parts of its radius
    this.turn = typeof p.turn === 'number' ? p.turn : p.turn[2]
    const [cos, sin] = [Math.abs(Math.cos(this.turn * RAD)), Math.abs(Math.sin(this.turn * RAD))]
    // Side by side they are as far apart as a print is long that way.
    this.gap = p.spacing ?? 2 * (p.follow ? h * cos + w * sin : Math.max(w, h))
    live.state.layers.set('spots', { wide: 2 * live.signs.length, data: new Float64Array(live.state.gone.length * 2 * live.signs.length).fill(FAR) })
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
    let h = Math.imul(this.count + 1, 374761393) ^ Math.imul(k + 1, 668265263) ^ Math.imul(this.live.p.seed + 1, 1103515245)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }

  // print is the next one.
  print(place, r) {
    const { live, half, way } = this
    const { p, state, much } = live
    if (this.count >= MOST) throw new Error(`more than ${MOST} prints lie on that path: say a larger spacing, or fewer places`)
    this.left = this.gap * r
    const vary = p.vary
    const up = p.follow && way ? way : [0, 1, 0]
    if (p.scatter) {
      const { at, corners, parts } = state.nearest(place)
      const look = unit([0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + live.layer('looks')[i * 3 + k] * parts[n], 0)))
      const across = way ?? [1, 0, 0]
      const side = [look[1] * across[2] - look[2] * across[1], look[2] * across[0] - look[0] * across[2], look[0] * across[1] - look[1] * across[0]]
      const [a, b] = [this.by(0) * 2 - 1, this.by(1) * 2 - 1].map((n) => n * p.scatter * r)
      place = at.map((n, k) => n + side[k] * a + across[k] * b)
    }
    const turn = this.turn + (vary ? (this.by(2) * 2 - 1) * 180 * vary : 0)
    const own = r * (1 - vary * 0.6 * this.by(3))
    const high = (p.height ?? much * r) * (1 - vary * 0.5 * this.by(4))
    this.count++
    const hits = live.hits(place, scattered(p, r))
    if (!hits.length) return
    const size = half.map((n) => n * own)
    const reach = Math.hypot(...size) * BEYOND
    const print = { hits, size, reach, up, turn, r: own }
    const least = this.fit(print)
    this.press(print, high, least)
  }

  // fit has the mesh be as fine as the picture needs it, and answers how far its points lie apart where that is finest, in metres.
  fit(print) {
    const { live, relief } = this
    const { p, state, form } = live
    const { hits, size, reach } = print
    const wide = size[0] * 2
    const lines = hits.map(({ at }) => away(at))
    if (form || p.detail === 0) return 0
    if (p.detail) {
      live.finer(hits, reach, lines)
      return p.detail
    }
    const least = Math.max(relief.leastFor(this.way ? AMONG : ALONE) * wide, 1e-5)
    live.finer(hits, reach, lines, { fine: Math.max(least, print.r * FIRST), isCoarser: false })
    this.lay(print)
    const { wide: many } = state.layers.get('spots')
    // What lies between two points lies between them on the picture as well.
    const want = (a, b) => {
      const spots = state.layers.get('spots').data
      let out = Infinity
      for (let g = 0; g < hits.length; g++) {
        const [i, j] = [a * many + g * 2, b * many + g * 2]
        const [u, v] = [(spots[i] + spots[j]) / 2, (spots[i + 1] + spots[j + 1]) / 2]
        const off = Math.max(-u, u - 1, -v, v - 1, 0)
        out = Math.min(out, (relief.farAt(u, v, least / wide) + off * 0.6) * wide)
      }
      return out
    }
    const seeds = new Set(hits.flatMap((hit, g) => live.around(hit, reach, lines[g])))
    live.refit([...seeds], want, null, least)
    live.again(hits)
    state.layers.get('spots').data.fill(FAR)
    return least
  }

  // lay says of each point about a print where it lies on it, from 0 to 1 to the right and up: in the layer `spots`.
  lay({ hits, size, reach, up, turn }) {
    const { live } = this
    const { state } = live
    const { data, wide: many } = state.layers.get('spots')
    const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
    return hits.map((hit, g) => {
      const { at, corners, sign } = hit
      const list = [...new Set([...corners, ...live.around(hit, reach, away(at))])]
      const laid = unrolled(state, { place: at, corners, list, size: size[0] > size[1] ? size[0] * SMALL : size[1] * SMALL, up: up.map((n, k) => n * sign[k]), flip: sign[0] * sign[1] * sign[2] < 0 })
      list.forEach((i, l) => {
        const [x, y] = [laid.spots[l * 2], laid.spots[l * 2 + 1]]
        const known = Number.isFinite(x)
        data[i * many + g * 2] = known ? (x * cos + y * sin) / (size[0] * 2) + 0.5 : FAR
        data[i * many + g * 2 + 1] = known ? (y * cos - x * sin) / (size[1] * 2) + 0.5 : FAR
      })
      return { list, looks: laid.looks, sign }
    })
  }

  // press has the surface go out and in as the picture says.
  press(print, high, least) {
    const { live, relief } = this
    const { state, fall, way: whole } = live
    const { size, hits } = print
    const wide = size[0] * 2
    const grain = Math.max(...hits.flatMap(({ corners }) => corners.map((i) => state.edgeNear(i, state.ground))))
    const apart = (least && least < grain ? least : grain) / wide
    const rim = Math.max(Math.min(...size) * 2 * RIM, apart * wide * 1.5)
    const sides = this.lay(print)
    const { data, wide: many } = state.layers.get('spots')
    const [most, sum, way, mask] = ['most', 'sum', 'way', 'mask'].map(live.layer)
    const moved = []
    sides.forEach(({ list, looks, sign }, g) => {
      list.forEach((i, l) => {
        const [u, v] = [data[i * many + g * 2], data[i * many + g * 2 + 1]]
        data[i * many + g * 2] = data[i * many + g * 2 + 1] = FAR
        if (!(u > 0 && u < 1 && v > 0 && v < 1)) return
        const inside = Math.min(Math.min(u, 1 - u) * wide, Math.min(v, 1 - v) * size[1] * 2)
        let far = relief.at(u, v, apart) * high * (1 - fade(inside / rim))
        if (fall) far *= fall(Math.min(1, Math.hypot(u * 2 - 1, v * 2 - 1)))
        if (mask) far *= mask[i]
        // It is told as a brush tells what it does (settleAt): all of this way, as strongly as it is far.
        const much = Math.abs(far)
        if (!(much > 1e-9) || much <= sum[i]) return
        if (!most[i]) live.list.push(i)
        most[i] = sum[i] = much
        for (let k = 0; k < 3; k++) way[i * 3 + k] = (whole ? whole[k] * sign[k] : looks[l * 3 + k]) * far
        moved.push(i)
      })
    })
    live.settleAt(moved)
    live.turned(moved)
  }
}

// scattered is how far off the surface a print may be meant: one that is thrown beside its path may come down beyond an edge.
const scattered = ({ scatter }, r) => r * (1 + scatter)
