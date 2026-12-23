// picture.js: a picture as the numbers a tracer works with: each pixel as pictures blend (red, green and blue times
// opacity) and as an eye sees it (OKLab times opacity), and whether it is a colour of the picture at all, or only the
// soft edge between two.

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))
export const CLEAR = 0.8 // how far nothing at all is from black, where black is 1 from white

export const EDGE = 0 // between two colours
export const TIP = 1 // a colour of its own, too narrow to have an inside
export const FLAT = 2 // among its own

// eye is a colour (0 to 255 each) as an eye sees it, times its opacity.
export function eye(r, g, b, a, out = [0, 0, 0, 0], at = 0) {
  const [R, G, B] = [LINEAR[r], LINEAR[g], LINEAR[b]]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  const o = a / 255
  out[at] = (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) * o
  out[at + 1] = (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * o
  out[at + 2] = (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s) * o
  out[at + 3] = CLEAR * o
  return out
}

// guess says whether a picture is a drawing, whose colours stay the same from pixel to pixel or change evenly, or a
// photo. In a small picture there is hardly anything but edges, so less has to stay the same there.
export function guess({ width, height, data }) {
  const step = Math.max(1, Math.floor((width * height) / 50000))
  let [same, even, all] = [0, 0, 0]
  for (let p = width + 1; p < width * (height - 1) - 1; p += step, all++) {
    let [equal, steady] = [true, true]
    for (let i = p * 4; i < p * 4 + 4; i++) {
      if (data[i] !== data[i + 4]) equal = false
      if (Math.abs(data[i - 4] + data[i + 4] - 2 * data[i]) > 1 || Math.abs(data[i - width * 4] + data[i + width * 4] - 2 * data[i]) > 1) steady = false
    }
    if (equal) same++
    if (steady) even++
  }
  return even > all * 0.42 || same > all * (Math.max(width, height) < 128 ? 0.25 : 0.62) ? 'drawing' : 'photo'
}

// calm evens out the grain of a photo and keeps its edges: each pixel becomes the mean of the calmest of the four
// squares it is a corner of.
export function calm({ width, height, data }, reach = 2) {
  const out = new Uint8ClampedArray(data.length)
  const [w, h] = [width + 1, height + 1]
  const sums = Array.from({ length: 5 }, () => new Float64Array(w * h)) // red, green, blue, opacity, and their squares
  for (let y = 0; y < height; y++) {
    const row = [0, 0, 0, 0, 0]
    for (let x = 0; x < width; x++) {
      const [i, at] = [(y * width + x) * 4, (y + 1) * w + x + 1]
      let squares = 0
      for (let k = 0; k < 4; k++) {
        const v = data[i + k]
        row[k] += v
        squares += v * v
      }
      row[4] += squares
      for (let k = 0; k < 5; k++) sums[k][at] = sums[k][at - w] + row[k]
    }
  }
  const [red, green, blue, clear, squares] = sums
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let [least, r, g, b, a] = [Infinity, 0, 0, 0, 0]
      for (let q = 0; q < 4; q++) {
        const x0 = q & 1 ? x : Math.max(0, x - reach)
        const x1 = q & 1 ? Math.min(width, x + reach + 1) : x + 1
        const y0 = (q & 2 ? y : Math.max(0, y - reach)) * w
        const y1 = (q & 2 ? Math.min(height, y + reach + 1) : y + 1) * w
        const n = ((x1 - x0) * (y1 - y0)) / w
        const v0 = (red[y1 + x1] - red[y0 + x1] - red[y1 + x0] + red[y0 + x0]) / n
        const v1 = (green[y1 + x1] - green[y0 + x1] - green[y1 + x0] + green[y0 + x0]) / n
        const v2 = (blue[y1 + x1] - blue[y0 + x1] - blue[y1 + x0] + blue[y0 + x0]) / n
        const v3 = (clear[y1 + x1] - clear[y0 + x1] - clear[y1 + x0] + clear[y0 + x0]) / n
        const spread = (squares[y1 + x1] - squares[y0 + x1] - squares[y1 + x0] + squares[y0 + x0]) / n - v0 * v0 - v1 * v1 - v2 * v2 - v3 * v3
        if (spread < least) {
          least = spread
          r = v0
          g = v1
          b = v2
          a = v3
        }
      }
      const at = (y * width + x) * 4
      out[at] = r
      out[at + 1] = g
      out[at + 2] = b
      out[at + 3] = a
    }
  }
  return { width, height, data: out }
}

// prepare reads a picture, {width, height, data} as a canvas gives it. hard says that its edges are to be taken as they
// are, pixel by pixel.
export function prepare({ width, height, data }, hard = false) {
  const n = width * height
  const [mix, look, solid] = [new Float32Array(n * 4), new Float32Array(n * 4), new Uint8Array(n)]
  let [last, from] = [-1, 0]
  const whole = new Uint32Array(data.buffer, data.byteOffset, n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (p && whole[p] === last) {
      for (let k = 0; k < 4; k++) [mix[i + k], look[i + k]] = [mix[from + k], look[from + k]]
      continue
    }
    ;[last, from] = [whole[p], i]
    const a = data[i + 3] < 6 ? 0 : data[i + 3]
    for (let k = 0; k < 3; k++) mix[i + k] = (data[i + k] * a) / 65025
    mix[i + 3] = a / 255
    eye(data[i], data[i + 1], data[i + 2], a, look, i)
  }
  const grain = grainOf(mix, width, height)
  sort(mix, width, height, solid, Math.max(0.035, grain * 3))
  let [edges, borders] = [0, 0]
  for (let p = 0; p < n; p++) {
    if (solid[p] === EDGE) edges++
    else if (solid[p] === TIP) borders++
  }
  // Soft edges as a drawing has them, or hard ones, as in pixel art or a picture of few colours.
  return { width, height, n, data, mix, look, solid, grain, soft: !hard && edges > borders * 0.2 }
}

const apart2 = (v, p, q) => (v[p] - v[q]) ** 2 + (v[p + 1] - v[q + 1]) ** 2 + (v[p + 2] - v[q + 2]) ** 2 + (v[p + 3] - v[q + 3]) ** 2

// grainOf is how much neighbours differ where nothing is drawn: 0 in a drawing, more in a photo.
function grainOf(mix, width, height) {
  const count = new Uint32Array(256)
  let all = 0
  const step = Math.max(1, Math.floor((width * height) / 60000))
  for (let p = 0; p < width * height - 1; p += step) {
    if ((p + 1) % width === 0) continue
    count[Math.min(255, Math.floor(Math.sqrt(apart2(mix, p * 4, p * 4 + 4)) * 255))]++
    all++
  }
  let seen = 0
  for (let v = 0; v < 256; v++) if ((seen += count[v]) >= all * 0.4) return v / 255
  return 0
}

function sort(mix, width, height, solid, flat) {
  const least = flat * flat
  const pairs = [[1, 0], [0, 1], [1, 1], [1, -1]]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const at = (dx, dy) => (Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))) * 4
      const c = p * 4
      if (apart2(mix, c, at(-1, 0)) < least && apart2(mix, c, at(1, 0)) < least && apart2(mix, c, at(0, -1)) < least && apart2(mix, c, at(0, 1)) < least) {
        solid[p] = FLAT
        continue
      }
      solid[p] = TIP
      for (const [dx, dy] of pairs) {
        const [q, r] = [at(-dx, -dy), at(dx, dy)]
        let [d2, along, off] = [0, 0, 0]
        for (let k = 0; k < 4; k++) {
          const [d, e] = [mix[r + k] - mix[q + k], mix[c + k] - mix[q + k]]
          d2 += d * d
          along += d * e
          off += e * e
        }
        if (d2 < 0.0064) continue
        const t = along / d2
        if (t > 0.02 && t < 0.98 && off - t * t * d2 < 0.0016 + 0.01 * d2) {
          solid[p] = EDGE
          break
        }
      }
    }
  }
}
