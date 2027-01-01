// picture.js: pictures of the project as heights: what a stamp presses into a surface, what a pattern of one's own puts all
// over it. Light is high and dark is low. They are read in their full depth: 256 greys make terraces on a fine mesh, so one of
// sixteen bits comes through as it is, and one of eight is evened out by less than half a step of its greys.
//
//   const heights = new Heights(bytesOf, changed)     reads them, each once: bytesOf(path) gives the bytes of a file
//   heights.told('textures/scar.png')                 the same, perhaps without data and cover: what a body that names it goes by. Only
//                                                     so many are kept whole, but what one is called stays known, so that a model with
//                                                     more of them than there is room for does not read them for ever
//   heights.of('textures/scar.png')                   { key, width, height, data, cover, step }: data has a number from 0 to 1 for
//                                                     each pixel, row by row from above; cover, where it has clear parts, how solid
//                                                     each is; step how far two of its greys lie apart; key is another one for another
//                                                     picture. null while it is read, and { wrong } where it cannot be
//   const relief = reliefOf(picture, { ground })      the same as a brush asks it (Relief)
import { byBrowser, isPng, unpacked } from '../paint/png.js'

export const KINDS = ['png', 'jpg', 'jpeg', 'webp']
const LARGEST = 2048 // pixels across that are kept of one
const ROOM = 256 * 1024 * 1024 // bytes that all of them take at the most
const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

// PICTURE is a field that names one.
export const PICTURE = { kind: 'text', refers: 'picture', of: null, most: 300 }

// ---- read

export class Heights {
  constructor(bytesOf, changed = () => {}, room = ROOM) {
    this.bytesOf = bytesOf
    this.room = room
    this.changed = changed // is called when one is there, or cannot be
    this.known = new Map() // path -> what `of` answers; that which was asked for last is at the end
    this.names = new Map() // path -> the same without its dots, also of those that were let go
    this.coming = new Map() // path -> a promise of it
  }

  of(path) {
    const found = this.known.get(path)
    if (!found) {
      this.bring(path)
      return null
    }
    this.known.delete(path)
    this.known.set(path, found)
    return found
  }

  // told is what is known of one, mostly without its dots.
  told(path) {
    const found = this.known.get(path) ?? this.names.get(path)
    if (!found) this.bring(path)
    return found ?? null
  }

  // bring reads one: a promise of what `of` answers from then on.
  bring(path) {
    if (this.known.has(path)) return Promise.resolve(this.known.get(path))
    if (!this.coming.has(path)) {
      const coming = this.read(path)
        .catch((error) => ({ wrong: `${path} ${error.kind === 'unavailable' ? 'is not there' : (error.about ?? 'cannot be read as a picture')}` }))
        .then((picture) => {
          if (this.coming.get(path) !== coming) return this.bring(path) // its file changed meanwhile
          this.coming.delete(path)
          this.known.set(path, picture)
          const { data: _, cover: _cover, ...name } = picture
          this.names.set(path, name)
          this.tidy(path)
          this.changed(path)
          return picture
        })
      this.coming.set(path, coming)
    }
    return this.coming.get(path)
  }

  async read(path) {
    const kind = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
    if (!KINDS.includes(kind)) throw Object.assign(new Error(), { about: `is no picture that Model reads: it takes .png, .jpg and .webp` })
    return heightsOf({ bytes: await this.bytesOf(path), mime: MIMES[kind] })
  }

  tidy = (last) => fitted(this.known, this.room, new Set([last]))

  // forget has some read anew that are others now. It answers whether there was any.
  forget = (paths) => paths.filter((path) => [this.known.delete(path), this.names.delete(path), this.coming.delete(path)].some(Boolean)).length > 0
}

// fitted lets go of pictures in a map until all of them take no more than `room` bytes, with the reliefs that were made of them: the
// first go first, and those of `stays` not at all.
export function fitted(all, room, stays) {
  let sum = 0
  for (const one of all.values()) sum += roomOf(one)
  for (const [key, one] of [...all]) {
    if (sum <= room) return
    if (stays.has(key)) continue
    all.delete(key)
    sum -= roomOf(one)
  }
}

const roomOf = (picture) => [picture, ...[...(known.get(picture)?.values() ?? [])].flatMap(({ levels }) => levels)].reduce((sum, { data, cover }) => sum + (data?.byteLength ?? 0) + (cover?.byteLength ?? 0), 0)

// heightsOf reads the bytes of a file: { key, width, height, data, cover, step, cut }.
export async function heightsOf({ bytes, mime = 'image/png' }, most = LARGEST) {
  const deep = isPng(bytes) ? await unpacked(bytes) : null
  const whole = deep ? greysOf(deep) : greysOfBytes(await byBrowser(bytes, mime, { colorSpaceConversion: 'none' }))
  const { width, height, data, cover } = smaller(whole, most)
  const { cut = false } = whole
  const step = deep?.depth === 16 ? 0 : 1 / 255
  return { key: keyOf(bytes), width, height, data: step ? evened(data, width, height, step) : data, cover, step, cut }
}

const LIGHT = [0.2126, 0.7152, 0.0722]

function greysOf({ width, height, depth, colour, many, table, solid, rows }) {
  const count = width * height
  const at = depth === 16 ? (i) => (rows[i * 2] * 256 + rows[i * 2 + 1]) / 65535 : (i) => rows[i] / 255
  const pick = colour === 3 ? (i, k) => (k < 3 ? (table[rows[i] * 3 + k] ?? 0) / 255 : (solid?.[rows[i]] ?? 255) / 255) : (i, k) => (k === 3 ? (many === 2 ? at(i * 2 + 1) : many === 4 ? at(i * 4 + 3) : 1) : at(i * many + (many < 3 ? 0 : k)))
  return greys(width, height, count, pick)
}

const greysOfBytes = ({ width, height, data }) => greys(width, height, width * height, (i, k) => data[i * 4 + k] / 255)

// greys are the heights that some colours stand for: how light they are. A picture that is one colour and clear beside it, as a
// sign mostly is, is as high as it is solid.
function greys(width, height, count, pick) {
  const data = new Float32Array(count)
  const cover = new Float32Array(count)
  const sum = [0, 0, 0]
  let [clear, low, high, blue] = [false, 1, 0, 0]
  for (let i = 0; i < count; i++) {
    const [r, g, b, a] = [pick(i, 0), pick(i, 1), pick(i, 2), pick(i, 3)]
    const n = (data[i] = r * LIGHT[0] + g * LIGHT[1] + b * LIGHT[2])
    cover[i] = a
    if (a < 0.98) clear = true
    if (a > 0.5) {
      if (n < low) low = n
      if (n > high) high = n
    }
    sum[0] += r
    sum[1] += g
    sum[2] += b
    if (b > 0.7 && b > r + 0.1 && b > g + 0.1) blue++
  }
  if (blue > count * 0.7 && Math.abs(sum[0] / count - 0.5) < 0.08 && Math.abs(sum[1] / count - 0.5) < 0.08) throw Object.assign(new Error(), { about: 'is a picture of bumps, blue as games have them, and not one of heights: take the one of heights that belongs to it, light and dark' })
  if (!clear) return { width, height, data, cover: null }
  return high - low < 0.03 ? { width, height, data: cover, cover: null, cut: true } : { width, height, data, cover }
}

// smaller is a very large one with no more than `most` pixels across, each the mean of those that it stands for.
function smaller({ width, height, data, cover }, most) {
  const by = Math.ceil(Math.max(width, height) / most)
  if (by <= 1) return { width, height, data, cover }
  const [w, h] = [Math.max(1, Math.floor(width / by)), Math.max(1, Math.floor(height / by))]
  const mean = (list) => {
    if (!list) return null
    const out = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0
        for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) sum += list[(y * by + j) * width + x * by + i]
        out[y * w + x] = sum / (by * by)
      }
    }
    return out
  }
  return { width: w, height: h, data: mean(data), cover: mean(cover) }
}

// evened takes the terraces out of greys that lie a step apart: each goes where those about it would have it, first of a wide
// ring and then of narrower ones, but never by more than half a step. Black and white stay what they are.
function evened(from, width, height, step) {
  const now = Float32Array.from(from)
  const mean = new Float32Array(from.length)
  const half = step / 2
  for (const r of [32, 16, 8, 4, 2, 1, 1]) {
    if (r * 2 >= Math.min(width, height)) continue
    blurred(now, mean, width, height, r)
    for (let i = 0; i < now.length; i++) {
      const own = from[i]
      if (own > 0 && own < 1) now[i] = Math.min(own + half, Math.max(own - half, mean[i]))
    }
  }
  return now
}

// blurred writes into `to` the mean of a square about each pixel, r to each side; beyond the rim its last pixel goes on.
function blurred(from, to, width, height, r) {
  const wide = r * 2 + 1
  const row = new Float64Array(width)
  const sums = new Float64Array(width)
  const lineOf = (y) => {
    const o = Math.min(height - 1, Math.max(0, y)) * width
    let sum = 0
    for (let x = -r; x <= r; x++) sum += from[o + Math.min(width - 1, Math.max(0, x))]
    for (let x = 0; x < width; x++) {
      row[x] = sum
      sum += from[o + Math.min(width - 1, x + r + 1)] - from[o + Math.max(0, x - r)]
    }
    return row
  }
  const kept = new Map()
  const line = (y) => {
    const own = Math.min(height - 1, Math.max(0, y))
    if (!kept.has(own)) kept.set(own, lineOf(own).slice())
    return kept.get(own)
  }
  for (let y = -r; y <= r; y++) line(y).forEach((n, x) => (sums[x] += n))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) to[y * width + x] = sums[x] / (wide * wide)
    const [next, old] = [line(y + r + 1), line(y - r)]
    for (let x = 0; x < width; x++) sums[x] += next[x] - old[x]
    if (y - r > 0) kept.delete(y - r)
  }
}

// keyOf tells one file from another by what is in it.
export function keyOf(bytes) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 2654435761)
    b = Math.imul(b ^ bytes[i], 1597334677)
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${bytes.length}`
}

// ---- asked

// pictureIn is one that a stroke or a change names: one that is not there is an error that says so.
export function pictureIn(pictures, file) {
  if (!file) throw new Error('file: which picture of the project, by its path: a .png, .jpg or .webp whose light and dark are high and low')
  const picture = pictures?.[file]
  if (!picture) throw new Error(`file: ${file} is not at hand`)
  if (picture.wrong) throw new Error(`file: ${picture.wrong}`)
  return picture
}

// isLost says whether a stroke or a change names a picture that cannot be read: its file was renamed, or is gone. What it did is left
// out then, and all else of the body stays; who made the body says so (build.js).
export const isLost = (pictures, { file }) => Boolean(file && pictures?.[file]?.wrong)

// needHeights is a relief that goes out or in somewhere: with one that does nowhere there is nothing to press in.
export function needHeights(relief, file) {
  if (!relief.isBlank) return relief
  throw Object.assign(new Error(`file: ${blankSay(file)}`), { blank: true })
}
export const blankSay = (file) => `${file} is of one grey all over, which counts as its ground, so there is nothing in it to press in. With black as its ground, 0, all of a light one goes out, as a plate does`

const known = new WeakMap() // a picture -> its reliefs

// reliefOf is a picture as what goes out and in, told from its ground: the grey that stays where it is. again says that it is laid
// again and again, beside itself; one that does not go on into itself is blended where it ends then, unless blends is false.
export function reliefOf(picture, { ground = null, again = false, blends = again } = {}) {
  if (!known.has(picture)) known.set(picture, new Map())
  const all = known.get(picture)
  const key = `${ground} ${again} ${blends}`
  if (!all.has(key)) all.set(key, new Relief(picture, { ground, again, blends }))
  return all.get(key)
}

const CELLS = 48 // across a picture, of which each says how fine it is
const FAINT = 0.015 // of its whole height: what a coarser mesh may be off by
const BLANK = 5e-4 // of its whole height: what goes up and down by less has nothing in it
const COARSE = 1 / 10 // of its width: the coarsest mesh that a picture asks for where there is anything in it
const GROWS = 1 // of the way from there: how much coarser it may be further away
const MUCH = 0.15 // of what goes up and down in it: when more than that does not come through on a mesh, somebody has to hear of it,
const LITTLE = 0.06 // and where no more than that is missing it looks as it is
const TRIES = 4000 // places at which that is asked

export class Relief {
  constructor(picture, { ground, again, blends }) {
    // Of a sign that is cut out, what is clear is the ground.
    this.ground = ground ?? (picture.cut ? 0 : again ? mostOf(picture) : rimOf(picture))
    this.again = again
    const of = blends ? seamless(picture) : picture
    const { width, height, data, cover } = of
    const most = Math.max(this.ground, 1 - this.ground)
    // What is less than half a step of the greys away from the ground lies on it, and from two steps on each is what it says.
    const least = picture.step / 2 + 1e-6
    const own = new Float32Array(data.length)
    let [low, high] = [0, 0]
    for (let i = 0; i < own.length; i++) {
      const off = data[i] - this.ground
      const far = Math.abs(off)
      const out = far >= least * 4 ? far : (Math.max(0, far - least) * 4) / 3
      const n = (own[i] = ((Math.sign(off) * out) / most) * (cover ? cover[i] : 1))
      if (n < low) low = n
      if (n > high) high = n
    }
    Object.assign(this, { low, high, long: Math.max(width, height), shape: height / width })
    // Each level has half as many pixels across as the one before it.
    this.levels = [{ width, height, data: own }]
    while (Math.max(this.levels.at(-1).width, this.levels.at(-1).height) > 4) this.levels.push(halved(this.levels.at(-1)))
  }

  get isBlank() {
    return this.high - this.low < BLANK
  }

  // at is how far it goes out, from -1 to 1, at a place of it from 0 to 1, whose v goes up. apart is how far the points lie from one
  // another that ask, as a part of its width: what is finer than that is evened out for them. Beside it there is nothing, or itself.
  at(u, v, apart = 0) {
    const { levels, again } = this
    if (!again && (u < 0 || u > 1 || v < 0 || v > 1)) return 0
    const level = Math.min(levels.length - 1, Math.max(0, Math.log2(Math.max(apart * levels[0].width, 1e-9))))
    const l = Math.floor(level)
    const one = curved(levels[l], u, 1 - v, l, levels[0], again)
    if (level === l) return one
    const other = curved(levels[l + 1], u, 1 - v, l + 1, levels[0], again)
    return one + (other - one) * (level - l)
  }

  // mean is how far it goes out in the mean.
  get mean() {
    if (this.middle === undefined) this.middle = this.levels[0].data.reduce((sum, n) => sum + n, 0) / this.levels[0].data.length
    return this.middle
  }

  // lost is how much of what goes up and down in it does not come through on an even mesh whose edges are so long, as a part of its width:
  // from 0 to 1. It is how far from the picture the middle of a face lies, which is where the corners of that face have it. blur says
  // how much of what is finer than an edge is evened out for those: see at.
  lost(apart, blur = 1) {
    const { mean, shape } = this
    const far = apart / Math.sqrt(3)
    let [off, all] = [0, 0]
    for (let n = 1; n <= TRIES; n++) {
      // Places that lie evenly, each with a face that is turned another way.
      const [u, v, turn] = [(n * 0.7548776662466927) % 1, (n * 0.5698402909980532) % 1, n * 2.399963229728653]
      let has = 0
      for (let k = 0; k < 3; k++) has += this.at(u + far * Math.cos(turn + (k * 2 * Math.PI) / 3), v + (far * Math.sin(turn + (k * 2 * Math.PI) / 3)) / shape, apart * blur) / 3
      const is = this.at(u, v)
      off += Math.abs(is - has)
      all += Math.abs(is - mean)
    }
    return all ? off / all : 0
  }

  // needs is how long the edges of a mesh may be at the most for it to come through there, as a part of its width.
  needs(blur = 1) {
    this.longest ??= new Map()
    if (this.longest.has(blur)) return this.longest.get(blur)
    let [low, high] = [1 / this.levels[0].width, 1]
    while (low * 2 < high && this.lost(low * 2, blur) <= LITTLE) low *= 2
    high = Math.min(high, low * 2)
    for (let i = 0; i < 4; i++) {
      const middle = Math.sqrt(low * high)
      if (this.lost(middle, blur) <= LITTLE) low = middle
      else high = middle
    }
    this.longest.set(blur, low)
    return low
  }

  // wide is how far from its middle there is anything in it, as a part of half its longer side: all of it that a print needs the surface for.
  get wide() {
    if (this.furthest) return this.furthest
    const { width, height, data } = this.levels.find((one) => Math.max(one.width, one.height) <= 256) ?? this.levels.at(-1)
    const least = Math.max(this.high, -this.low) * FAINT
    let most = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (Math.abs(data[y * width + x]) <= least) continue
        const [i, j] = [(x + 0.5) * 2 - width, (y + 0.5) * 2 - height]
        most = Math.max(most, i * i + j * j)
      }
    }
    return (this.furthest = Math.sqrt(most) / Math.max(width, height))
  }

  // fine says of each piece of the picture how far points may lie apart there, as a part of its width, so that a mesh shows it as it is.
  get fine() {
    if (this.pieces) return this.pieces
    const { levels, shape, low, high } = this
    const across = shape > 1 ? Math.max(4, Math.round(CELLS / shape)) : CELLS
    const up = Math.max(4, Math.round(across * shape))
    const off = new Float64Array(across * up)
    const far = new Float64Array(across * up).fill(1 / levels[0].width)
    const isBare = this.bare(across, up)
    const most = Math.max(high - low, 1e-6) * FAINT
    for (let l = 1; l < levels.length; l++) {
      const { width, height, data } = levels[l - 1]
      const worst = new Float64Array(across * up)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const [u, v] = [((x + 0.5) * 2 ** (l - 1)) / levels[0].width, ((y + 0.5) * 2 ** (l - 1)) / levels[0].height]
          const c = Math.min(across - 1, Math.floor(u * across)) + across * Math.min(up - 1, Math.floor(v * up))
          const by = Math.abs(data[y * width + x] - straight(levels[l], u, v, l, levels[0], this.again))
          if (by > worst[c]) worst[c] = by
        }
      }
      let some = false
      for (let c = 0; c < off.length; c++) {
        off[c] += worst[c]
        if (off[c] > most) continue
        far[c] = 2 ** l / levels[0].width
        some = true
      }
      if (!some) break
    }
    // Beside a fine piece it gets coarser bit by bit.
    for (let c = 0; c < far.length; c++) far[c] = isBare[c] ? Infinity : Math.min(far[c], COARSE)
    const grown = far.slice()
    for (let y = 0; y < up; y++) {
      for (let x = 0; x < across; x++) {
        for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const [p, q] = [x + i, y + j]
          if (p >= 0 && q >= 0 && p < across && q < up) grown[x + across * y] = Math.min(grown[x + across * y], far[p + across * q] * 1.6)
        }
      }
    }
    // Where there is nothing in it the surface stays as it is, but for what goes over from one to the other.
    for (const step of [1, -1]) {
      for (let c = step > 0 ? 0 : grown.length - 1; c >= 0 && c < grown.length; c += step) {
        for (const d of [c % across === (step > 0 ? 0 : across - 1) ? -1 : c - step, c - step * across]) if (isBare[c] && d >= 0 && d < grown.length) grown[c] = Math.min(grown[c], grown[d] + GROWS / across)
      }
    }
    return (this.pieces = { across, up, far: grown })
  }

  // bare says of each piece whether nothing at all is in it. One that is laid all over has none of those.
  bare(across, up) {
    const { width, height, data } = this.levels[0]
    const out = new Uint8Array(across * up).fill(this.again ? 0 : 1)
    const least = Math.max(this.high, -this.low) * FAINT
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.abs(data[y * width + x]) > least) out[Math.floor(((x + 0.5) / width) * across) + across * Math.floor(((y + 0.5) / height) * up)] = 0
    return out
  }

  // farAt is that at one place, and never less than `least`.
  farAt(u, v, least) {
    const { across, up, far } = this.fine
    if (this.again) [u, v] = [u - Math.floor(u), v - Math.floor(v)]
    const [x, y] = [Math.min(across - 1, Math.max(0, Math.floor(u * across))), Math.min(up - 1, Math.max(0, Math.floor((1 - v) * up)))]
    return Math.max(least, far[x + across * y])
  }

  // leastFor is the shortest edge for which one of it takes no more than so many triangles, as a part of its width. walls says what
  // those take that stand on it (walls.js), of such an edge.
  leastFor(faces, walls = null) {
    this.least ??= new Map()
    if (!walls && this.least.has(faces)) return this.least.get(faces)
    const { across, up, far } = this.fine
    const area = this.shape / (across * up)
    const many = (least) => far.reduce((sum, one) => sum + (area * EACH) / Math.max(one, least) ** 2, walls?.(least) ?? 0)
    let [low, high] = [1 / this.levels[0].width, 1]
    if (many(low) <= faces) high = low
    for (let i = 0; i < 40 && high > low * 1.0001; i++) {
      const middle = Math.sqrt(low * high)
      if (many(middle) > faces) low = middle
      else high = middle
    }
    if (!walls) this.least.set(faces, high)
    return high
  }

  // outline is how long the walls are that a print of it gets, as a part of its width: of each height as long as the line that lies
  // at that height, in the mean. steep is how far it goes up against its width, and only what goes up more than `least` times as
  // far as along is a wall.
  outline(steep, least) {
    const key = Number(steep.toPrecision(2))
    this.outlines ??= new Map()
    if (this.outlines.has(key)) return this.outlines.get(key)
    const { width, height, data } = this.levels.find((one) => Math.max(one.width, one.height) <= 256) ?? this.levels.at(-1)
    let sum = 0
    for (let y = 0; y + 1 < height; y++) {
      for (let x = 0; x + 1 < width; x++) {
        const i = y * width + x
        const by = Math.sqrt((data[i + 1] - data[i]) ** 2 + (data[i + width] - data[i]) ** 2)
        if (by * width * key > least) sum += by
      }
    }
    this.outlines.set(key, sum / width)
    return sum / width
  }
}

// lackOf says of a picture on a mesh what of it does not come through, or null where that is too little to be seen: { file, shows, edge,
// needs, faces, size }. lost is how much that is, edge how long the edges are there, and it lies `wide` wide on so much area. shows is then what
// does come through, from 0 to 1; needs how long the edges would have to be, and faces how many of them that makes there; size how wide the
// picture would have to be for the edges that there are.
export function lackOf(relief, { file, lost, edge, wide, area, blur }) {
  if (!(lost > MUCH)) return null
  const needs = relief.needs(blur) * wide
  return { file, shows: 1 - lost, edge, needs, faces: (area * EACH) / needs ** 2, size: (edge * wide) / needs }
}

export const EACH = 2.8 // triangles on a square whose side is as long as their edges are, as fit.js makes them
export const FEWEST = 400 // and those that a body has to have room for: of fewer nothing would be seen

// halved is a level with half as many pixels each way.
function halved({ width, height, data }) {
  const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)]
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const [a, b] = [y * 2 * width, Math.min(height - 1, y * 2 + 1) * width]
    for (let x = 0; x < w; x++) {
      const [c, d] = [x * 2, Math.min(width - 1, x * 2 + 1)]
      out[y * w + x] = (data[a + c] + data[a + d] + data[b + c] + data[b + d]) / 4
    }
  }
  return { width: w, height: h, data: out }
}

const within = (n, most, again) => (again ? ((n % most) + most) % most : n < 0 ? 0 : n >= most ? most - 1 : n)

// straight is a level at a place of the picture, straight from one pixel to the next; its v goes down, as rows do.
function straight({ width, height, data }, u, v, l, whole, again) {
  const [x, y] = again ? [u * width - 0.5, v * height - 0.5] : [(u * whole.width) / 2 ** l - 0.5, (v * whole.height) / 2 ** l - 0.5]
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [fx, fy] = [x - x0, y - y0]
  const [a, b] = [within(x0, width, again), within(x0 + 1, width, again)]
  const [c, d] = [within(y0, height, again) * width, within(y0 + 1, height, again) * width]
  return (data[c + a] * (1 - fx) + data[c + b] * fx) * (1 - fy) + (data[d + a] * (1 - fx) + data[d + b] * fx) * fy
}

// curved is the same along a curve through the pixels (Catmull and Rom), so that a mesh finer than they are shows none of them. It goes no
// further than the four pixels about the place do: else there would be a ditch along every hard edge.
function curved({ width, height, data }, u, v, l, whole, again) {
  const [x, y] = again ? [u * width - 0.5, v * height - 0.5] : [(u * whole.width) / 2 ** l - 0.5, (v * whole.height) / 2 ** l - 0.5]
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  curve(x - x0, ACROSS)
  curve(y - y0, DOWN)
  let [sum, low, high] = [0, Infinity, -Infinity]
  for (let j = 0; j < 4; j++) {
    const row = within(y0 + j - 1, height, again) * width
    let line = 0
    for (let i = 0; i < 4; i++) {
      const n = data[row + within(x0 + i - 1, width, again)]
      line += n * ACROSS[i]
      if (i % 3 && j % 3) {
        if (n < low) low = n
        if (n > high) high = n
      }
    }
    sum += line * DOWN[j]
  }
  return sum < low ? low : sum > high ? high : sum
}
const [ACROSS, DOWN] = [new Float64Array(4), new Float64Array(4)]
function curve(t, out) {
  out[0] = ((2 - t) * t - 1) * t * 0.5
  out[1] = ((3 * t - 5) * t * t + 2) * 0.5
  out[2] = ((4 - 3 * t) * t + 1) * t * 0.5
  out[3] = (t - 1) * t * t * 0.5
}

// rimOf is the grey that goes round a picture: black, grey in the middle or white where it is about that.
function rimOf({ width, height, data, cover }) {
  if (cover) return 0
  const all = []
  for (let x = 0; x < width; x++) all.push(data[x], data[(height - 1) * width + x])
  for (let y = 0; y < height; y++) all.push(data[y * width], data[y * width + width - 1])
  const middle = all.sort((a, b) => a - b)[all.length >> 1]
  return [0, 0.5, 1].find((one) => Math.abs(one - middle) < 0.06) ?? middle
}

// mostOf is the ground of one that is laid all over: black for light things on black, white for dark ones on white, else the middle.
function mostOf({ data, cover }) {
  if (cover) return 0
  const all = Float32Array.from({ length: Math.min(data.length, 4096) }, (_, i) => data[Math.floor((i * data.length) / Math.min(data.length, 4096))]).sort()
  const middle = all[all.length >> 1]
  return middle < 0.15 ? 0 : middle > 0.85 ? 1 : 0.5
}

const BAND = 0.14 // of its width: how much of one that does not go on into itself is blended there

// seamless is a picture that goes on into itself, left to right and top to bottom. One that does so already stays as it is; of
// another one the last bit runs over into what comes before its first.
function seamless(picture) {
  let out = picture
  for (const down of [false, true]) {
    const { width, height, data, cover } = out
    const [long, wide] = down ? [height, width] : [width, height]
    const at = down ? (i, j) => i * width + j : (i, j) => j * width + i
    let [ends, own] = [0, 0]
    for (let j = 0; j < wide; j++) {
      ends += Math.abs(data[at(0, j)] - data[at(long - 1, j)])
      for (const i of [Math.floor(long / 4), Math.floor(long / 2), Math.floor(long * 0.75)]) own += Math.abs(data[at(i, j)] - data[at(Math.max(0, i - 1), j)]) / 3
    }
    const band = Math.floor(long * BAND)
    if (ends / wide < (own / wide) * 2.5 + 0.012 || band < 2) continue
    const less = long - band
    const [w, h] = down ? [width, less] : [less, height]
    const blended = (list) => {
      if (!list) return null
      const next = new Float32Array(w * h)
      for (let j = 0; j < wide; j++) {
        for (let i = 0; i < less; i++) {
          const t = i < band ? (i + 0.5) / band : 1
          const part = t * t * (3 - 2 * t)
          next[down ? i * w + j : j * w + i] = i < band ? list[at(i + less, j)] * (1 - part) + list[at(i, j)] * part : list[at(i, j)]
        }
      }
      return next
    }
    out = { ...out, width: w, height: h, data: blended(data), cover: blended(cover) }
  }
  return out
}
