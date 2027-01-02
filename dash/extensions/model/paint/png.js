// png.js: pictures of a texture as .png files, and those of the project as numbers. It needs no canvas, so that it does the
// same everywhere; only what is no plain .png is read by the browser.
import { chunk, deflated, joined, long4 } from '../out/film.js'

const MAGIC = [137, 80, 78, 71, 13, 10, 26, 10]

// pngOf writes a square of four bytes a spot, row by row from below, as a .png. What is solid everywhere has no fourth.
export async function pngOf(data, size) {
  let clear = false
  for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] !== 255
  const wide = clear ? 4 : 3
  const row = size * wide
  const out = new Uint8Array((row + 1) * size)
  const now = new Uint8Array(row)
  let last = new Uint8Array(row)
  const tries = [new Uint8Array(row), new Uint8Array(row), new Uint8Array(row)]
  for (let y = 0; y < size; y++) {
    const from = (size - 1 - y) * size * 4
    for (let x = 0; x < size; x++) for (let k = 0; k < wide; k++) now[x * wide + k] = data[from + x * 4 + k]
    // Each row is told by what it is more than the one above, or than what is left of it: whichever is less to tell.
    const sums = [0, 0, 0]
    for (let i = 0; i < row; i++) {
      const left = i < wide ? 0 : now[i - wide]
      const up = last[i]
      const corner = i < wide ? 0 : last[i - wide]
      const p = left + up - corner
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]
      const near = a <= b && a <= c ? left : b <= c ? up : corner
      const three = [now[i] - left, now[i] - up, now[i] - near]
      for (let k = 0; k < 3; k++) {
        const n = three[k] & 255
        tries[k][i] = n
        sums[k] += n < 128 ? n : 256 - n
      }
    }
    const best = sums[0] <= sums[1] && sums[0] <= sums[2] ? 0 : sums[1] <= sums[2] ? 1 : 2
    out[y * (row + 1)] = [1, 2, 4][best]
    out.set(tries[best], y * (row + 1) + 1)
    last = now.slice()
  }
  return joined([Uint8Array.from(MAGIC), chunk('IHDR', [...long4(size), ...long4(size), 8, clear ? 6 : 2, 0, 0, 0]), chunk('IDAT', await deflated(out)), chunk('IEND', [])])
}

// readPicture reads a picture: { width, height, data }, four bytes a pixel, row by row from above. A very large one comes
// smaller: no more than `most` across. whole is how wide it is by itself.
export async function readPicture({ bytes, mime }, most = 2048) {
  const own = isPng(bytes) ? await plainPng(bytes) : isDrawing(bytes) ? await fromDrawing(bytes, most) : null
  const { width, height, data } = own ?? (await byBrowser(bytes, mime))
  const by = Math.ceil(Math.max(width, height) / most)
  if (by <= 1) return { width, height, data, whole: width }
  const [w, h] = [Math.floor(width / by), Math.floor(height / by)]
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0, 0]
      for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) for (let k = 0; k < 4; k++) sum[k] += data[((y * by + j) * width + x * by + i) * 4 + k]
      for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = sum[k] / (by * by)
    }
  }
  return { width: w, height: h, data: out, whole: width }
}

// isDrawing says whether a file is an .svg, and fromDrawing has the browser draw it, as large as the largest picture may be: it
// has no pixels of its own.
const isDrawing = (bytes) => /<svg[\s>]/.test(new TextDecoder().decode(bytes.subarray(0, 4000)))

async function fromDrawing(bytes, most) {
  const root = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('this is no SVG drawing')
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const own = ['width', 'height'].map((side) => (/%/.test(root.getAttribute(side) ?? '') ? NaN : parseFloat(root.getAttribute(side))))
  const [wide, high] = own.every((n) => n > 0) ? own : box.length === 4 && box[2] > 0 && box[3] > 0 ? box.slice(2) : [300, 150]
  if (box.length !== 4 || !box.every(Number.isFinite)) root.setAttribute('viewBox', `0 0 ${wide} ${high}`)
  const k = most / Math.max(wide, high)
  const [width, height] = [wide, high].map((n) => Math.max(1, Math.round(n * k)))
  root.setAttribute('width', width)
  root.setAttribute('height', height)
  const image = new Image()
  const href = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }))
  try {
    image.src = href
    await image.decode()
    return pixelsOf(image, width, height)
  } finally {
    URL.revokeObjectURL(href)
  }
}

// pixelsOf are the pixels of what a canvas can draw, four bytes each, row by row from above.
function pixelsOf(image, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const paper = canvas.getContext('2d', { willReadFrequently: true })
  paper.drawImage(image, 0, 0, width, height)
  return { width, height, data: new Uint8Array(paper.getImageData(0, 0, width, height).data.buffer) }
}

// byBrowser has the browser read a picture: four bytes a pixel. how is what createImageBitmap takes besides.
export async function byBrowser(bytes, mime, how = {}) {
  const image = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: 'none', ...how })
  const out = pixelsOf(image, image.width, image.height)
  image.close?.()
  return out
}

// plainPng reads a .png of eight or sixteen bits, or null where it is of another kind.
async function plainPng(bytes) {
  const { depth, laced, solid, colour } = kindOf(bytes)
  if (laced || (depth !== 8 && depth !== 16) || (solid && colour !== 3)) return null
  const found = await unpacked(bytes)
  if (!found) return null
  const { width, height, many, table, row, rows } = found
  const out = new Uint8Array(width * height * 4)
  const step = depth / 8 // of sixteen bits the first eight are taken
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [from, to] = [y * row + x * many * step, (y * width + x) * 4]
      if (colour === 3) {
        for (let k = 0; k < 3; k++) out[to + k] = table[rows[from] * 3 + k]
        out[to + 3] = solid?.[rows[from]] ?? 255
      } else {
        const grey = many < 3
        for (let k = 0; k < 3; k++) out[to + k] = rows[from + (grey ? 0 : k * step)]
        out[to + 3] = many === 2 ? rows[from + step] : many === 4 ? rows[from + 3 * step] : 255
      }
    }
  }
  return { width, height, data: out }
}

// kindOf is what a .png says of itself before its picture begins: { width, height, depth, colour, laced, table, solid }, with
// `parts` for unpacked, the pieces of the picture as they are packed.
function kindOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at) => view.getUint32(at)
  const [depth, colour, , , laced] = bytes.subarray(24, 29)
  const out = { width: word(16), height: word(20), depth, colour, laced, table: null, solid: null, parts: [] }
  for (let at = 8; at + 12 <= bytes.length; ) {
    const long = word(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + long)
    if (name === 'IDAT') out.parts.push(body)
    else if (name === 'PLTE') out.table = body
    else if (name === 'tRNS') out.solid = body
    else if (name === 'IEND') break
    at += 12 + long
  }
  return out
}

export const isPng = (bytes) => MAGIC.every((n, i) => bytes[i] === n)

// The seven times that a laced .png goes over its picture: where each begins, and how far its spots lie apart.
const LACES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]

// inflated is the first `many` bytes of what is packed, or null where there are fewer. It unpacks no further: a small file can
// hold a thousand times as much as its picture asks for. A browser unpacks all that it is given at once, so it gets a bit at a time.
async function inflated(packed, many) {
  const out = new Uint8Array(many)
  let from = 0
  const bits = new ReadableStream({ pull: (into) => (from < packed.length ? into.enqueue(packed.slice(from, (from += 16384))) : into.close()) }, { highWaterMark: 0 })
  const reader = bits.pipeThrough(new DecompressionStream('deflate')).getReader()
  let at = 0
  while (at < many) {
    const { value, done } = await reader.read()
    if (done) return null
    out.set(value.subarray(0, many - at), at)
    at += value.length
  }
  reader.cancel().catch(() => {})
  return out
}

// unpacked reads a .png of eight or sixteen bits as its bytes are: { width, height, depth, colour, many, table, solid, row, rows },
// many numbers a spot, row bytes a row, from above. It is null for one of another kind.
export async function unpacked(bytes) {
  const { parts, laced, ...kind } = kindOf(bytes)
  const { width, height, depth, colour, table } = kind
  const many = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour]
  if ((depth !== 8 && depth !== 16) || !width || !height || width * height > 64e6 || !many || (colour === 3 && !table)) return null
  const wide = (many * depth) / 8
  // Each row has one more, which says how it is written.
  const passes = (laced ? LACES : [[0, 0, 1, 1]]).map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, w: Math.ceil((width - x0) / dx), h: Math.ceil((height - y0) / dy) })).filter(({ w, h }) => w > 0 && h > 0)
  const raw = await inflated(joined(parts), passes.reduce((sum, { w, h }) => sum + (w * wide + 1) * h, 0))
  if (!raw) return null
  const row = width * wide
  const rows = new Uint8Array(row * height)
  let at = 0
  for (const { x0, y0, dx, dy, w, h } of passes) {
    const long = w * wide
    let last = new Uint8Array(long)
    for (let y = 0; y < h; y++, at += long + 1) {
      const now = plainRow(raw.subarray(at + 1, at + 1 + long), last, raw[at], wide)
      const to = (y0 + y * dy) * row
      if (!laced) rows.set(now, to)
      else for (let x = 0; x < w; x++) for (let k = 0; k < wide; k++) rows[to + (x0 + x * dx) * wide + k] = now[x * wide + k]
      last = now
    }
  }
  return { ...kind, many, row, rows }
}

// plainRow is a row of a .png by itself, which was told by what it is more than the one above or than what is left of it.
function plainRow(told, last, kind, wide) {
  const now = told.slice()
  for (let i = 0; i < now.length; i++) {
    const left = i < wide ? 0 : now[i - wide]
    const up = last[i]
    const corner = i < wide ? 0 : last[i - wide]
    let by = 0
    if (kind === 1) by = left
    else if (kind === 2) by = up
    else if (kind === 3) by = (left + up) >> 1
    else if (kind === 4) {
      const p = left + up - corner
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]
      by = a <= b && a <= c ? left : b <= c ? up : corner
    }
    now[i] = (now[i] + by) & 255
  }
  return now
}
