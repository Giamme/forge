// pad.js: a texture that somebody is just painting on. It is made once as brush.js makes any, and all that this took stays at
// hand: so a dab has only those spots made anew that it is on, in a few thousandths of a second. It runs beside the page, as
// brush.js does; live.js is the page's side of it.
import { closed, tilted, tiltOf, Work } from './brush.js'
import { Hand, filledStroke, laid, put } from './strokes.js'

const APART = 8 // places on the square that are told by themselves when a dab is on several of its pieces
const MARGIN = 8 // spots around each piece that go along with it: what is seen from afar takes some of them in

export class Pad {
  // The layer or the mask that is painted says `live` in the coats. glows is whether a layer of it glows, and stand the
  // same texture where somebody has just made it (standOf): then it need not be laid once more.
  constructor(ground, coats, size, pictures, { glows, stand }) {
    this.glows = glows
    this.live = coats.reduce((found, coat) => found ?? (coat && liveIn(coat.layers)), null) // how many layers are over it
    this.op = null // the layer that is painted, where it takes from elsewhere (wide.js)
    this.coats = coats
    this.pictures = { ...pictures }
    this.named = !Object.keys(pictures).length
    this.own = null // keep and add of the strokes (strokes.js), as they are now
    this.work = new Work(ground, coats, size, pictures, { pad: this })
    this.spots = this.work.spots
    if (!this.own && !this.op) throw new Error('nothing there is painted by hand')
    const { work } = this
    if (stand && !work.wides.size) {
      Object.assign(work, copied(stand))
      work.covers = work.covers.map((covers, r) => covers && again(covers, stand.kept[r], keptIn(coats[r].layers)))
    } else work.lays(this.live)
    const { high, tilts, out } = work
    this.normal = tilted(ground, this.spots, high, tilts)
    this.tilt = tiltOf(ground, this.spots, high, tilts, this.normal)
    this.sheets = { colour: out.colour, rough: out.rough, normal: this.normal, ...(glows ? { glow: out.glow } : {}) }
    this.now = new Float32Array(this.spots.count) // how much of the stroke that is under way is at each spot
    this.stroke = null
    this.touched = []
    this.beside = besideOf(this.spots)
    this.spots.tiles.visit([], () => {}) // made now, and not at the first dab
  }

  // take is asked by the mask that is live for what its strokes leave: the same for every run of the body.
  // full is whether they begin with all of the layer.
  take(spots, strokes, full, pictures) {
    if (!this.own) {
      this.strokes = strokes
      const { keep, add } = laid(spots, strokes, pictures)
      this.own = { keep: keep.slice(), add: add.slice(), full }
      this.before = { keep: keep.slice(), add: add.slice() }
    }
    return this.own
  }

  // wide is told of the layer that is painted, where that takes what lies beneath from elsewhere.
  wide(op) {
    this.op = op
    this.strokes = op.layer.strokes
  }
  get smudges() {
    return this.op?.layer.kind === 'smudge'
  }

  // maps are the whole texture as it is now, to show. What it spreads beside the pieces stays in the pad's own sheets.
  maps() {
    const { work, spots, normal, glows } = this
    const maps = closed(spots, { ...work.out }, normal, work.span, { all: true, glows })
    for (const key of ['colour', 'normal', 'rough', 'glow']) if (maps[key]) maps[key] = maps[key].slice()
    return { ...maps, covers: work.covers }
  }

  // begin is a new stroke: what it says without its places. full may be another than before, as the first one decides.
  // pictures are those that its tip needs.
  begin({ stroke, full, pictures = {} }) {
    this.settle()
    Object.assign(this.pictures, pictures)
    this.stroke = { ...filledStroke(stroke), points: [] }
    this.told()
    if (this.smudges) this.op.hold()
    this.hand = new Hand(this.spots, this.stroke, this.pictures)
    this.last = null
    return this.redo(this.fills(full))
  }

  // told has the layer that takes from elsewhere know the strokes as they are.
  told() {
    if (this.op) this.op.layer = { ...this.op.layer, strokes: this.strokes }
  }

  // set has other strokes be there than those that were painted, after somebody took one back or changed one.
  set({ strokes, full, pictures = {} }) {
    Object.assign(this.pictures, pictures)
    this.back()
    this.stroke = null
    this.strokes = strokes
    this.told()
    if (this.smudges) {
      const { op } = this
      const [was, done] = [op.result, op.done]
      op.work()
      const others = Object.entries(op.result)
      return this.redo(Array.from(done.keys()).filter((n) => done[n] !== op.done[n] || others.some(([key, list]) => list[n] !== was[key][n])))
    }
    const { own, before } = this
    const { keep, add } = laid(this.spots, strokes, this.pictures)
    const hit = []
    for (let n = 0; n < keep.length; n++) if (keep[n] !== own.keep[n] || add[n] !== own.add[n]) hit.push(n)
    for (const list of [own, before]) {
      list.keep.set(keep)
      list.add.set(add)
    }
    if (this.op) this.op.work(hit)
    const all = this.fills(full)
    return this.redo(all.length ? all : hit)
  }

  // fills says whether the strokes begin with all of the layer, and gives the spots that are others by that: all, or none.
  fills(full = this.own?.full) {
    if (!this.own || Boolean(full) === Boolean(this.own.full)) return []
    this.own.full = full
    return Array.from({ length: this.spots.count }, (_, n) => n)
  }

  // lay has it go on through some more places.
  lay({ points }) {
    const line = this.last ? [this.last, ...points] : points
    this.last = points.at(-1)
    return this.redo(this.cover(line))
  }

  // cover puts a line of the stroke on the spots, and gives those that there is more on than before.
  cover(line) {
    const { stroke, now, own, before } = this
    const { strength, erase } = stroke
    const hit = new Set()
    this.hand.go(line, (n, v) => {
      if (v <= now[n]) return
      if (!now[n]) this.touched.push(n)
      now[n] = v
      if (own) {
        own.keep[n] = before.keep[n]
        own.add[n] = before.add[n]
        put(own.keep, own.add, n, v * strength, erase)
      }
      hit.add(n)
    })
    const all = [...hit]
    stroke.points.push(...(stroke.points.length ? line.slice(1) : line))
    if (this.smudges) this.op.smear(all, (n) => now[n], stroke, this.op.wayOf(stroke, stroke.points))
    else if (all.length) this.op?.work(all)
    return all
  }

  // end closes the stroke with the places that are written down of it, which may be fewer: from then on the pad is as the
  // texture that is made of the file.
  end({ points }) {
    const were = this.back()
    this.hand = new Hand(this.spots, this.stroke, this.pictures)
    this.stroke.points = []
    this.cover(points)
    // What lies over it and takes from elsewhere may be another one anywhere.
    const far = this.work.ops.some(({ key }) => key < this.live)
    const patch = this.redo(far ? Array.from({ length: this.spots.count }, (_, n) => n) : [...new Set([...were, ...this.touched])])
    this.settle()
    this.strokes = [...this.strokes, { ...this.stroke, points }]
    this.stroke = null
    return patch
  }

  // stand is the texture as it is now: see standOf.
  stand() {
    if (this.stroke || !this.named || this.work.wides.size) return null
    const { strokes, own } = this
    const now = (value) => (Array.isArray(value) ? value.map(now) : value && typeof value === 'object' ? { ...Object.fromEntries(Object.entries(value).map(([key, one]) => [key, now(one)])), ...(value.live ? { strokes, ...(value.by ? { full: own.full } : {}) } : {}) } : value)
    return standOf(this.work, this.coats.map(now), { copy: false })
  }

  // cancel takes the stroke back that is under way.
  cancel() {
    const were = this.back()
    this.stroke = null
    return this.redo(were)
  }

  // back has the strokes be what they were before this one, and gives the spots that it was on.
  back() {
    const { touched, own, before, now } = this
    for (const n of touched) {
      if (own) {
        own.keep[n] = before.keep[n]
        own.add[n] = before.add[n]
      }
      now[n] = 0
    }
    if (this.smudges && touched.length) this.op.back(touched)
    this.touched = []
    return touched
  }

  // settle has the next stroke go over this one.
  settle() {
    for (const n of this.touched) {
      if (this.own) {
        this.before.keep[n] = this.own.keep[n]
        this.before.add[n] = this.own.add[n]
      }
      this.now[n] = 0
    }
    this.touched = []
  }

  // redo makes the texture anew at some spots: { patches: [{ at: [x, y, w, h], maps: { colour, … } }] }, the parts of the
  // square that are others now, in spots from below, with four bytes for each.
  redo(hit) {
    if (!hit.length) return { patches: [] }
    const { spots, work } = this
    const { size, cell, of, tri, isle } = spots
    work.some(Uint32Array.from(hit).sort(), this.live)
    // A bump leans by what is beside it: those around the spots lean another way as well.
    const lean = hit.length < spots.count / 4 ? new Set(hit) : new Set(Array(spots.count).keys())
    for (const n of lean.size === spots.count ? [] : hit) {
      const c = cell[n]
      const x = c % size
      for (const o of [x ? of[c - 1] : -1, x < size - 1 ? of[c + 1] : -1, of[c - size] ?? -1, of[c + size] ?? -1]) if (o >= 0) lean.add(o)
    }
    const [at, look] = [new Float32Array(3), new Float32Array(3)]
    const boxes = new Map()
    for (const n of lean) {
      spots.place(n, at, look)
      this.tilt(n, look[0], look[1], look[2])
      const c = cell[n]
      const x = c % size
      const y = (c - x) / size
      const home = isle[tri[n]]
      const box = boxes.get(home)
      if (!box) boxes.set(home, [x, y, x, y])
      else {
        if (x < box[0]) box[0] = x
        if (y < box[1]) box[1] = y
        if (x > box[2]) box[2] = x
        if (y > box[3]) box[3] = y
      }
    }
    let all = [...boxes.values()]
    if (all.length > APART) all = [all.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])])]
    all = all.map(([x0, y0, x1, y1]) => [Math.max(0, x0 - MARGIN), Math.max(0, y0 - MARGIN), Math.min(size - 1, x1 + MARGIN), Math.min(size - 1, y1 + MARGIN)])
    return { patches: all.map(([x0, y0, x1, y1]) => {
      const [w, h] = [x1 - x0 + 1, y1 - y0 + 1]
      this.fringe(x0, y0, x1, y1)
      return { at: [x0, y0, w, h], maps: Object.fromEntries(Object.entries(this.sheets).map(([key, from]) => {
        const part = new Uint8Array(w * h * 4)
        for (let y = 0; y < h; y++) part.set(from.subarray(((y0 + y) * size + x0) * 4, ((y0 + y) * size + x0 + w) * 4), y * w * 4)
        return [key, part]
      })) }
    }) }
  }

  // fringe has what lies beside the pieces in a part of the square take the colours of the spots next to it.
  fringe(x0, y0, x1, y1) {
    const { beside, spots } = this
    for (const map of Object.values(this.sheets)) {
      for (let y = y0; y <= y1; y++) {
        for (let c = y * spots.size + x0; c <= y * spots.size + x1; c++) {
          const from = beside[c]
          if (from < 0) continue
          for (let k = 0; k < 4; k++) map[c * 4 + k] = map[from * 4 + k]
        }
      }
    }
  }
}

// ---- a texture as it stands

// standOf is a texture that was made, for a pad that begins with the same: { ground, size, text, kept, out, high, tilts, span,
// covers }. The maps are copies, as they themselves go to the page.
export function standOf(work, coats, { copy = true } = {}) {
  const own = { out: work.out, high: work.high, tilts: work.tilts, span: work.span, covers: work.covers }
  return { ground: work.ground, size: work.spots.size, text: textOf(coats), kept: coats.map((coat) => coat && keptIn(coat.layers)), ...(copy ? copied(own) : own) }
}
const copied = ({ out, high, tilts, span, covers }) => ({ out: Object.fromEntries(Object.entries(out).map(([key, map]) => [key, map.slice()])), high: high.slice(), tilts: tilts?.slice() ?? null, span: structuredClone(span), covers: structuredClone(covers) })

// Layers that leave nothing: hidden ones, and strokes that nobody has painted yet.
const isIdle = (layer) => Boolean(layer.hidden) || (layer.kind === 'strokes' && !layer.strokes?.length)

// textOf is what a texture is made of, as a text: the same for two that look the same because the one only has an idle layer
// more, or a mask on which nothing is painted.
export const textOf = (coats) => JSON.stringify(coats.map((coat) => coat && { ...coat, layers: plainly(coat.layers) }))
const plainly = (layers) => layers.filter((layer) => !isIdle(layer)).map(({ live: _, hidden: __, mask, layers: own, ...layer }) => {
  const masks = [mask ?? []].flat()
  const says = masks.filter((one, i) => one.by !== 'strokes' || one.strokes.length || (masks.length > 1 ? i === 0 : !one.full)).map(({ live: ___, ...one }) => (one.by === 'strokes' ? { ...one, full: Boolean(one.full), strokes: one.strokes.map(filledStroke) } : one))
  return { ...layer, ...(layer.kind === 'strokes' ? { strokes: layer.strokes.map(filledStroke) } : {}), ...(says.length ? { mask: says } : {}), ...(own ? { layers: plainly(own) } : {}) }
})

// keptIn says for each row of some layers whether it leaves something, and again puts numbers for the rows of one list to
// those of another that has the same but for idle ones.
const keptIn = (layers, kept = true) => layers.flatMap((layer) => {
  const own = kept && !isIdle(layer)
  return [own, ...(layer.kind === 'group' ? keptIn(layer.layers, own) : [])]
})
const again = (covers, had, has) => {
  const own = covers.filter((_, i) => had[i])
  return has.map((kept) => (kept ? own.shift() : 0))
}

// liveIn says how many layers of a list are over the one that is painted, itself with them, or null where none is.
function liveIn(layers) {
  let row = 0
  let found = null
  const go = (list) => {
    for (const layer of list) {
      if (layer.live || [layer.mask ?? []].flat().some((mask) => mask.live)) found = row
      row++
      if (layer.kind === 'group') go(layer.layers)
    }
  }
  go(layers)
  return found === null ? null : row - found
}

// besideOf says for each place of the square next to a piece which one of the piece is nearest, and -1 for all others.
function besideOf({ size, of }) {
  const out = new Int32Array(size * size).fill(-1)
  let edge = []
  for (let c = 0; c < of.length; c++) {
    const x = c % size
    if (of[c] < 0 && ((x && of[c - 1] >= 0) || (x < size - 1 && of[c + 1] >= 0) || of[c - size] >= 0 || of[c + size] >= 0)) edge.push(c)
  }
  const around = (c, take) => {
    const x = c % size
    if (x) take(c - 1)
    if (x < size - 1) take(c + 1)
    if (c >= size) take(c - size)
    if (c < size * (size - 1)) take(c + size)
  }
  for (let ring = 0; ring < MARGIN && edge.length; ring++) {
    const next = []
    const found = edge.map((c) => {
      let from = -1
      around(c, (o) => void (from < 0 && (from = of[o] >= 0 ? o : out[o])))
      return from
    })
    edge.forEach((c, i) => (out[c] = found[i]))
    for (const c of edge) around(c, (o) => void (of[o] < 0 && out[o] < 0 && (out[o] = -2) && next.push(o)))
    for (const c of next) out[c] = -1
    edge = next
  }
  return out
}
