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
// smaller: no more than `most` across.
export async function readPicture({ bytes, mime }, most = 2048) {
  const own = MAGIC.every((n, i) => bytes[i] === n) ? await plainPng(bytes) : null
  const { width, height, data } = own ?? (await byBrowser(bytes, mime))
  const by = Math.ceil(Math.max(width, height) / most)
  if (by <= 1) return { width, height, data }
  const [w, h] = [Math.floor(width / by), Math.floor(height / by)]
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sum = [0, 0, 0, 0]
      for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) for (let k = 0; k < 4; k++) sum[k] += data[((y * by + j) * width + x * by + i) * 4 + k]
      for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = sum[k] / (by * by)
    }
  }
  return { width: w, height: h, data: out }
}

async function byBrowser(bytes, mime) {
  const image = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: 'none' })
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
  const paper = canvas.getContext('2d', { willReadFrequently: true })
  paper.drawImage(image, 0, 0)
  image.close?.()
  return { width: canvas.width, height: canvas.height, data: new Uint8Array(paper.getImageData(0, 0, canvas.width, canvas.height).data.buffer) }
}

// plainPng reads a .png of eight or sixteen bits, or null where it is of another kind.
async function plainPng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at) => view.getUint32(at)
  const [width, height] = [word(16), word(20)]
  const [depth, colour, , , laced] = bytes.subarray(24, 29)
  if (laced || (depth !== 8 && depth !== 16) || !width || !height || width * height > 64e6) return null
  const parts = []
  let table = null
  let solid = null
  for (let at = 8; at + 12 <= bytes.length; ) {
    const long = word(at)
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + long)
    if (name === 'IDAT') parts.push(body)
    else if (name === 'PLTE') table = body
    else if (name === 'tRNS') solid = body
    else if (name === 'IEND') break
    at += 12 + long
  }
  const many = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour]
  if (!many || (colour === 3 && !table) || (solid && colour !== 3)) return null
  const raw = new Uint8Array(await new Response(new Response(joined(parts)).body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
  const wide = (many * depth) / 8
  const row = width * wide
  if (raw.length < (row + 1) * height) return null
  const out = new Uint8Array(width * height * 4)
  let last = new Uint8Array(row)
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)]
    const now = raw.slice(y * (row + 1) + 1, (y + 1) * (row + 1))
    for (let i = 0; i < row; i++) {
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
    last = now
    const step = depth / 8 // of sixteen bits the first eight are taken
    for (let x = 0; x < width; x++) {
      const [from, to] = [x * wide, (y * width + x) * 4]
      if (colour === 3) {
        for (let k = 0; k < 3; k++) out[to + k] = table[now[from] * 3 + k]
        out[to + 3] = solid?.[now[from]] ?? 255
      } else {
        const grey = many < 3
        for (let k = 0; k < 3; k++) out[to + k] = now[from + (grey ? 0 : k * step)]
        out[to + 3] = many === 2 ? now[from + step] : many === 4 ? now[from + 3 * step] : 255
      }
    }
  }
  return { width, height, data: out }
}
