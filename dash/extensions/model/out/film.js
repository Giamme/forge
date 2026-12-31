// film.js: pictures in a row as one file that moves: a .gif, which every page, chat and mail shows, or a .png that moves,
// for a model with nothing behind it, since its edges and shadows stay soft. Either has 256 colours at most. They are
// chosen for all pictures together, and what lies between two of them is made of dots of both. The dots lie in the same
// places in every picture: so what stands still stays as it is, and only what is another is written.
import { clamp } from '../geo/vec.js'

const NEAR = 2 // of 255: a colour that is no further from what stands there is left standing
const ROUNDS = 4 // how often the colours are moved to the middle of what they stand for
const WEIGHT = [2, 4, 3, 2.25] // how much an eye sees of a difference in red, green, blue, and in how solid it is
const NOISE = 0.2 // how much two colours that are far apart are kept from being mixed

// A pattern of thresholds, from 0 to 1, in which each is far from those that are about the same.
const SIDE = 8
const DOTS = Float32Array.from({ length: SIDE * SIDE }, (_, i) => {
  let [x, y, at] = [i % SIDE, Math.floor(i / SIDE), 0]
  for (let bit = SIDE / 2, k = 1; bit; bit >>= 1, k *= 4) at += k * (((x & bit ? 1 : 0) ^ (y & bit ? 1 : 0)) * 2 + (y & bit ? 1 : 0))
  return (at + 0.5) / (SIDE * SIDE)
})

// ---- which colours

// coloursFor finds the colours for some pictures: four numbers each, as `even` gives them. clear says that not all is
// solid.
export function coloursFor(pictures, most, clear = false) {
  const { colours, weights, count } = tally(pictures, clear)
  if (count <= most) return colours
  // The colours are parted where they differ most, until there are enough groups.
  const order = Int32Array.from({ length: count }, (_, i) => i)
  const groups = [measured(colours, weights, order, 0, count)]
  while (groups.length < most) {
    const widest = groups.reduce((a, b) => (b.worth > a.worth ? b : a))
    if (!widest.worth) break
    const { from, to, axis, middle } = widest
    let [i, j] = [from, to - 1]
    while (i <= j) {
      if (colours[order[i] * 4 + axis] <= middle) i++
      else [order[i], order[j--]] = [order[j], order[i]]
    }
    groups[groups.indexOf(widest)] = measured(colours, weights, order, from, i)
    groups.push(measured(colours, weights, order, i, to))
  }
  // Then each goes to the nearest one, and those to the middle of what came to them.
  const found = Float32Array.from(groups.flatMap(({ mean }) => mean))
  for (let round = 0; round < ROUNDS; round++) {
    const sums = new Float64Array(groups.length * 5)
    for (let i = 0; i < count; i++) {
      const at = nearest(found, colours[i * 4], colours[i * 4 + 1], colours[i * 4 + 2], colours[i * 4 + 3]) * 5
      for (let k = 0; k < 4; k++) sums[at + k] += colours[i * 4 + k] * weights[i]
      sums[at + 4] += weights[i]
    }
    for (let at = 0; at < groups.length; at++) if (sums[at * 5 + 4]) for (let k = 0; k < 4; k++) found[at * 4 + k] = sums[at * 5 + k] / sums[at * 5 + 4]
  }
  return found
}

// tally counts colours, those that are hardly told apart as one: their mean, and what each weighs. What there is much of
// weighs more, but by far not as much more as there is: a small eye has its blue, however large the wall.
function tally(pictures, clear) {
  const [fine, solid] = clear ? [3, 2] : [2, 8]
  const bits = 8 - fine
  const known = new Int32Array(1 << 21)
  let sums = new Float64Array(5 * 4096)
  let count = 0
  for (const pixels of pictures) {
    for (let i = 0; i < pixels.length; i += 4) {
      const box = ((((((pixels[i] >> fine) << bits) | (pixels[i + 1] >> fine)) << bits) | (pixels[i + 2] >> fine)) << (8 - solid)) | (pixels[i + 3] >> solid)
      let at = known[box]
      if (!at) {
        at = known[box] = ++count
        if (count * 5 > sums.length) {
          const more = new Float64Array(sums.length * 2)
          more.set(sums)
          sums = more
        }
      }
      at = (at - 1) * 5
      sums[at] += pixels[i]
      sums[at + 1] += pixels[i + 1]
      sums[at + 2] += pixels[i + 2]
      sums[at + 3] += pixels[i + 3]
      sums[at + 4]++
    }
  }
  const [colours, weights] = [new Float32Array(count * 4), new Float32Array(count)]
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) colours[i * 4 + k] = sums[i * 5 + k] / sums[i * 5 + 4]
    weights[i] = sums[i * 5 + 4] ** 0.7
  }
  return { colours, weights, count }
}

// measured is a group of colours, with the direction in which it is widest and what is won by parting it there.
function measured(colours, weights, order, from, to) {
  const [sum, square] = [[0, 0, 0, 0], [0, 0, 0, 0]] // prettier-ignore
  let all = 0
  for (let i = from; i < to; i++) {
    const [at, weight] = [order[i] * 4, weights[order[i]]]
    all += weight
    for (let k = 0; k < 4; k++) {
      sum[k] += colours[at + k] * weight
      square[k] += colours[at + k] ** 2 * weight
    }
  }
  const mean = sum.map((n) => n / all)
  const wide = square.map((n, k) => (n - sum[k] * mean[k]) * WEIGHT[k])
  const axis = wide.indexOf(Math.max(...wide))
  return { from, to, mean, axis, middle: mean[axis], worth: to - from > 1 && wide[axis] > 1e-3 ? wide[axis] : 0 }
}

function nearest(colours, r, g, b, a) {
  let [best, least] = [0, Infinity]
  for (let at = 0; at < colours.length; at += 4) {
    const [x, y, z, w] = [colours[at] - r, colours[at + 1] - g, colours[at + 2] - b, colours[at + 3] - a]
    const far = x * x * WEIGHT[0] + y * y * WEIGHT[1] + z * z * WEIGHT[2] + w * w * WEIGHT[3]
    if (far < least) [best, least] = [at, far]
  }
  return best / 4
}

// ---- a picture in those colours

// Dots says which of the colours stands in a place of a picture.
class Dots {
  constructor(colours) {
    this.colours = colours
    this.count = colours.length / 4
    this.ways = new Float32Array(this.count * this.count * 5) // for two colours, how far another is on the way between them
    for (let i = 0; i < this.count; i++) for (let j = 0; j < this.count; j++) this.ways.set(this.way(i, j), (i * this.count + j) * 5)
    this.keys = new Int32Array(1 << 17).fill(-1) // the colours that were looked up last, and the two that each is made of
    this.pairs = new Uint16Array(1 << 17)
  }

  way(i, j) {
    const { colours } = this
    const to = WEIGHT.map((weight, k) => (colours[j * 4 + k] - colours[i * 4 + k]) * weight)
    const long = to.reduce((sum, n, k) => sum + n * (colours[j * 4 + k] - colours[i * 4 + k]), 0)
    if (!long) return [0, 0, 0, 0, 0]
    const by = to.map((n) => n / long)
    return [...by, -by.reduce((sum, n, k) => sum + n * colours[i * 4 + k], 0)]
  }

  // of is the number of the colour for one that stands at x, y.
  of(r, g, b, a, x, y) {
    const key = ((r >> 1) << 21) | ((g >> 1) << 14) | ((b >> 1) << 7) | (a >> 1)
    const slot = Math.imul(key, 0x9e3779b1) >>> 15
    if (this.keys[slot] !== key) {
      this.keys[slot] = key
      this.pairs[slot] = this.pairFor(r, g, b, a)
    }
    const pair = this.pairs[slot]
    const { ways } = this
    const at = ((pair >> 8) * this.count + (pair & 255)) * 5
    const part = r * ways[at] + g * ways[at + 1] + b * ways[at + 2] + a * ways[at + 3] + ways[at + 4]
    return part > DOTS[(y % SIDE) * SIDE + (x % SIDE)] ? pair & 255 : pair >> 8
  }

  // pairFor finds the two whose mixture comes nearest: the nearest one, and another that is not too far from that. It is
  // the nearest one alone where no other helps.
  pairFor(r, g, b, a) {
    const { colours, count, ways } = this
    const wanted = [r, g, b, a]
    const first = nearest(colours, r, g, b, a)
    let [second, most] = [first, 0]
    for (let j = 0; j < count; j++) {
      const at = (first * count + j) * 5
      const part = Math.min(1, r * ways[at] + g * ways[at + 1] + b * ways[at + 2] + a * ways[at + 3] + ways[at + 4])
      if (part <= 0) continue
      let [won, apart] = [0, 0] // how much nearer it comes than the first one alone, and how far the two are apart
      for (let k = 0; k < 4; k++) {
        const [off, wide] = [colours[first * 4 + k] - wanted[k], colours[j * 4 + k] - colours[first * 4 + k]]
        won += (off * off - (off + wide * part) ** 2) * WEIGHT[k]
        apart += wide * wide * WEIGHT[k]
      }
      won -= apart * Math.sqrt(part * (1 - part)) * NOISE
      if (won > most) [second, most] = [j, won]
    }
    return (first << 8) | second
  }
}

// ---- the file

// Film is a file that moves while it is made. samples are some of its pictures, for the colours; each picture is the four
// bytes of every pixel, row by row, as a canvas has them. With clear it is a .png, else a .gif.
export class Film {
  constructor({ width, height, clear = false }, samples) {
    Object.assign(this, { width, height, clear, kind: clear ? 'png' : 'gif' })
    this.colours = coloursFor(samples.map((pixels) => this.even(pixels)), 255, clear)
    this.dots = new Dots(this.colours)
    this.stands = new Uint8Array(width * height) // the number of the colour that each pixel has
    this.was = null // and the picture of which it was made
    this.last = null // { box, dots, long }: the picture that is not written yet, since it may stay for longer
    this.out = clear ? new Png(this) : new Gif(this)
  }

  // even is a picture whose colours can be compared, also where they are not solid: each stands for how it looks on white
  // and on black, half and half.
  even(pixels) {
    if (!this.clear) return pixels
    const out = new Uint8ClampedArray(pixels)
    for (let i = 0; i < out.length; i += 4) {
      const a = out[i + 3]
      if (a < 255) for (let k = 0; k < 3; k++) out[i + k] = (out[i + k] * a) / 255 + (255 - a) / 2
    }
    return out
  }

  // add takes the next picture, which stays for `long` hundredths of a second.
  add(picture, long) {
    const { width, height, stands, dots, was } = this
    const pixels = this.even(picture)
    const [now, box] = [new Uint8Array(width * height), [width, height, -1, -1]]
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const at = i * 4
        const [r, g, b, a] = [pixels[at], pixels[at + 1], pixels[at + 2], pixels[at + 3]]
        if (was) {
          if (Math.abs(r - was[at]) <= NEAR && Math.abs(g - was[at + 1]) <= NEAR && Math.abs(b - was[at + 2]) <= NEAR && Math.abs(a - was[at + 3]) <= NEAR) continue
          was[at] = r
          was[at + 1] = g
          was[at + 2] = b
          was[at + 3] = a
        }
        const one = dots.of(r, g, b, a, x, y)
        if (was && one === stands[i]) continue
        stands[i] = one
        now[i] = one + 1
        if (x < box[0]) box[0] = x
        if (x > box[2]) box[2] = x
        if (y < box[1]) box[1] = y
        if (y > box[3]) box[3] = y
      }
    }
    this.was ??= new Uint8ClampedArray(pixels)
    if (box[2] < 0) this.last.long += long
    else {
      this.write()
      this.last = { box, long, dots: this.cut(this.clear ? stands : now, box) }
    }
  }

  // cut is a part of a picture, row by row.
  cut(numbers, [x0, y0, x1, y1]) {
    const wide = x1 - x0 + 1
    const out = new Uint8Array(wide * (y1 - y0 + 1))
    for (let y = y0; y <= y1; y++) out.set(numbers.subarray(y * this.width + x0, y * this.width + x1 + 1), (y - y0) * wide)
    return out
  }

  write() {
    if (this.last) this.out.add(this.last)
  }

  // end gives the bytes of the file.
  async end() {
    this.write()
    return joined(await this.out.end())
  }
}

export function joined(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const word = (n) => [n & 255, (n >> 8) & 255]
const letters = (text) => [...text].map((c) => c.charCodeAt(0))

// Gif writes a .gif: its pictures lie one over the other, and the number 0 leaves what is there.
class Gif {
  constructor({ width, height, colours }) {
    const table = new Uint8Array(256 * 3)
    for (let i = 0; i < colours.length / 4; i++) for (let k = 0; k < 3; k++) table[(i + 1) * 3 + k] = Math.round(colours[i * 4 + k])
    this.parts = [Uint8Array.from([...letters('GIF89a'), ...word(width), ...word(height), 0xf7, 0, 0]), table, Uint8Array.from([0x21, 0xff, 11, ...letters('NETSCAPE2.0'), 3, 1, 0, 0, 0])]
  }

  add({ box: [x0, y0, x1, y1], dots, long }) {
    this.parts.push(Uint8Array.from([0x21, 0xf9, 4, 0b101, ...word(long), 0, 0, 0x2c, ...word(x0), ...word(y0), ...word(x1 - x0 + 1), ...word(y1 - y0 + 1), 0, 8]), squeezed(dots))
  }

  end = () => [...this.parts, Uint8Array.of(0x3b)]
}

// squeezed writes numbers in the way of a .gif: what came before gets a code of its own, of 9 bits first and 12 at the end.
const CODES = new Int32Array(1 << 20) // what follows on what: a code and in which round it was given
let rounds = 0
function squeezed(numbers) {
  const [CLEAR, END] = [256, 257]
  const out = new Uint8Array(Math.ceil(numbers.length * 1.6) + 64)
  let [at, held, bits, size, next, start] = [1, 0, 0, 9, END + 1, 0] // start is where the length of a block goes
  const byte = (n) => {
    if (at - start === 256) {
      out[start] = 255
      start = at++
    }
    out[at++] = n
  }
  const put = (code) => {
    held |= code << bits
    for (bits += size; bits >= 8; bits -= 8) {
      byte(held & 255)
      held >>>= 8
    }
  }
  const begin = () => {
    if (++rounds >= 1 << 19) {
      CODES.fill(0)
      rounds = 1
    }
  }
  begin()
  put(CLEAR)
  let run = numbers[0]
  for (let i = 1; i < numbers.length; i++) {
    const key = (run << 8) | numbers[i]
    const known = CODES[key]
    if (known >> 12 === rounds) {
      run = known & 4095
      continue
    }
    put(run)
    if (next === 4096) {
      put(CLEAR)
      begin()
      ;[size, next] = [9, END + 1]
    } else {
      if (next >= 1 << size) size++
      CODES[key] = (rounds << 12) | next++
    }
    run = numbers[i]
  }
  put(run)
  if (size < 12 && next >= 1 << size) size++ // a reader has counted on
  put(END)
  if (bits) byte(held & 255)
  out[start] = at - start - 1
  if (out[start]) out[at++] = 0
  return out.slice(0, at)
}

// Png writes a .png that moves: each picture takes the place of what lay there.
class Png {
  constructor({ width, height, colours }) {
    Object.assign(this, { width, height, colours })
    this.pictures = []
  }

  add({ box: [x0, y0, x1, y1], dots, long }) {
    const [wide, high] = [x1 - x0 + 1, y1 - y0 + 1]
    const rows = new Uint8Array((wide + 1) * high) // each row says first that it is written as it is
    for (let y = 0; y < high; y++) rows.set(dots.subarray(y * wide, (y + 1) * wide), y * (wide + 1) + 1)
    const data = deflated(rows)
    data.catch(() => {}) // the end hears of it
    this.pictures.push({ place: [wide, high, x0, y0], long, data })
  }

  async end() {
    const { width, height, colours, pictures } = this
    const count = colours.length / 4
    const [table, solid] = [new Uint8Array(count * 3), new Uint8Array(count)]
    for (let i = 0; i < count; i++) {
      const a = colours[i * 4 + 3]
      solid[i] = Math.round(a)
      for (let k = 0; k < 3; k++) table[i * 3 + k] = a < 0.5 ? 0 : clamp(Math.round(((colours[i * 4 + k] - (255 - a) / 2) * 255) / a), 0, 255)
    }
    const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', [...long4(width), ...long4(height), 8, 3, 0, 0, 0]), chunk('acTL', [...long4(pictures.length), ...long4(0)]), chunk('PLTE', table), chunk('tRNS', solid)]
    let order = 0
    for (const [i, { place, long, data }] of pictures.entries()) {
      parts.push(chunk('fcTL', [...long4(order++), ...place.flatMap(long4), long >> 8, long & 255, 0, 100, 0, 0]))
      parts.push(i ? chunk('fdAT', joined([Uint8Array.from(long4(order++)), await data])) : chunk('IDAT', await data))
    }
    return [...parts, chunk('IEND', [])]
  }
}

export const long4 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
export const deflated = async (bytes) => new Uint8Array(await new Response(new Response(bytes).body.pipeThrough(new CompressionStream('deflate'))).arrayBuffer())

const CRC = Int32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})
export function chunk(name, data) {
  const body = joined([Uint8Array.from(letters(name)), Uint8Array.from(data)])
  let sum = -1
  for (const n of body) sum = CRC[(sum ^ n) & 255] ^ (sum >>> 8)
  return joined([Uint8Array.from(long4(data.length)), body, Uint8Array.from(long4(~sum))])
}
