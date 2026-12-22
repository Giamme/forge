// cells.js: a picture made of squares, as pixel art is: each colour as one shape that keeps to the squares exactly.
import { colorOf, palette } from './colors.js'
import { prepare } from './picture.js'

export const MOST = 160 // squares along the longer side, of a picture that has none of its own

// cells reads the squares of a picture: {width, height, data}, one pixel for each. size is how many pixels one is wide; 0
// finds out.
export function cells({ width, height, data }, size = 0) {
  const own = size || squares({ width, height, data }).size
  const step = size || (Math.max(width, height) / own > MOST ? Math.max(width, height) / MOST : own)
  const [w, h] = [Math.max(1, Math.round(width / step)), Math.max(1, Math.round(height / step))]
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4
      if (step === own) {
        const from = (Math.min(height - 1, Math.floor((y + 0.5) * step)) * width + Math.min(width - 1, Math.floor((x + 0.5) * step))) * 4
        out.set(data.subarray(from, from + 4), at)
        continue
      }
      // What a square covers, mixed.
      const sum = [0, 0, 0, 0]
      let many = 0
      for (let v = Math.floor(y * step); v < Math.min(height, Math.ceil((y + 1) * step)); v++) {
        for (let u = Math.floor(x * step); u < Math.min(width, Math.ceil((x + 1) * step)); u++) {
          const from = (v * width + u) * 4
          for (let k = 0; k < 3; k++) sum[k] += data[from + k] * data[from + 3]
          sum[3] += data[from + 3]
          many++
        }
      }
      const solid = sum[3] / many > 127
      for (let k = 0; k < 3; k++) out[at + k] = solid ? sum[k] / sum[3] : 0
      out[at + 3] = solid ? 255 : 0
    }
  }
  return { width: w, height: h, data: out }
}

// squares says of what squares a picture is made: how many pixels wide one is, which is what all the places where it
// changes have in common; and at how many such places it does, across and down. size is 1 when it has none.
export function squares({ width, height, data }) {
  const whole = new Uint32Array(data.buffer, data.byteOffset, width * height)
  const common = (a, b) => (b ? common(b, a % b) : a)
  let [size, across, down] = [common(width, height), 0, 0]
  for (let x = 1; x < width && size > 1; x++) {
    let many = 0
    for (let y = 0; y < height; y++) if (whole[y * width + x] !== whole[y * width + x - 1]) many++
    if (many <= height * 0.002) continue
    size = common(size, x)
    across++
  }
  for (let y = 1; y < height && size > 1; y++) {
    let many = 0
    for (let x = 0; x < width; x++) if (whole[y * width + x] !== whole[(y - 1) * width + x]) many++
    if (many <= width * 0.002) continue
    size = common(size, y)
    down++
  }
  return { size, across, down }
}

// blocks makes one shape of all squares of a colour, the most common colour first: [{color, commands}] and the colours.
export function blocks(picture, many = 0) {
  const { width, height, data } = picture
  const whole = new Uint32Array(data.buffer, data.byteOffset, width * height)
  const count = new Map()
  for (const color of whole) count.set(color, (count.get(color) ?? 0) + 1)
  const parts = (color) => [color & 255, (color >>> 8) & 255, (color >>> 16) & 255, color >>> 24]
  let colors = [...count].sort((a, b) => b[1] - a[1]).map(([color, weight]) => colorOf({ rgba: parts(color), weight }))
  const label = new Uint8Array(width * height)
  if (colors.length > (many || 64)) {
    colors = palette(prepare(picture, true), { many: many || 32 })
    const nearest = new Map()
    for (const color of count.keys()) {
      const { look } = colorOf({ rgba: parts(color) })
      const far = colors.map((one) => one.look.reduce((sum, v, k) => sum + (v - look[k]) ** 2, 0))
      nearest.set(color, far.indexOf(Math.min(...far)))
    }
    for (let p = 0; p < whole.length; p++) label[p] = nearest.get(whole[p])
  } else {
    const place = new Map([...count].sort((a, b) => b[1] - a[1]).map(([color], i) => [color, i]))
    for (let p = 0; p < whole.length; p++) label[p] = place.get(whole[p])
  }
  const shapes = []
  for (const [color, { rgba }] of colors.entries()) if (rgba[3] > 5) shapes.push({ color, commands: around(label, width, height, color) })
  return { colors, shapes: shapes.filter((shape) => shape.commands.length) }
}

const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]]

// around walks along all edges of the squares of one colour, the colour on the right.
function around(label, width, height, color) {
  const is = (x, y) => x >= 0 && y >= 0 && x < width && y < height && label[y * width + x] === color
  const seen = new Uint8Array(width * height) // of a square, whether its upper edge was walked
  const out = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!is(x, y) || is(x, y - 1) || seen[y * width + x]) continue
      let [u, v, way] = [x, y, 0]
      const points = [[u, v]]
      do {
        if (way === 0) seen[v * width + u] = 1
        const [dx, dy] = WAYS[way]
        u += dx
        v += dy
        // The squares ahead, right and left of the way. Where two of its squares meet only at a corner, they stay apart.
        const right = is(u + (dx - dy - 1) / 2, v + (dy + dx - 1) / 2)
        const left = is(u + (dx + dy - 1) / 2, v + (dy - dx - 1) / 2)
        const next = !right ? (way + 1) % 4 : left ? (way + 3) % 4 : way
        if (next !== way) points.push([u, v])
        way = next
      } while (u !== x || v !== y || way !== 0)
      points.pop()
      out.push(['M', ...points[0]], ...points.slice(1).map((p) => ['L', ...p]), ['Z'])
    }
  }
  return out
}
