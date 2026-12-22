// ink.js: a drawing of one colour on paper: how much ink each pixel holds, in whatever light the paper lies. A sketch
// that was photographed, a scan, an icon on a white or on a dark ground.

const luma = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255
const { min, max, round, floor, ceil } = Math

// ink answers {data, color, dark}: the picture as ink alone (its opacity says how much, so that an edge between two
// pixels stays one), the colour the ink has, and whether it was light on dark. level (0 to 1) is how readily something is
// ink; light says that the ink is the light part: true, false, or null to see for itself.
export function ink({ width, height, data }, { level = 0.5, light = null, photo = false } = {}) {
  const n = width * height
  let shown = 0
  let [sum, squares] = [0, 0]
  for (let i = 0; i < n * 4; i += 4) {
    if (data[i + 3] < 128) continue
    const v = luma(data[i], data[i + 1], data[i + 2])
    shown++
    sum += v
    squares += v * v
  }
  const mean = sum / (shown || 1)
  const spread = Math.sqrt(max(0, squares / (shown || 1) - mean * mean))
  // On nothing at all, whatever is there is the ink, unless it has light and dark of its own.
  if (shown < n * 0.99 && spread < 0.12) return drawn(data, n, (p) => data[p * 4 + 3] / 255 + (level - 0.5) * 0.9)
  const back = shown < n * 0.99 && mean > 0.75 ? 0 : 1
  const v = new Float32Array(n)
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const a = data[i + 3] / 255
    v[p] = luma(data[i], data[i + 1], data[i + 2]) * a + back * (1 - a)
  }
  const dark = light ?? border(v, width, height) < 0.42
  if (dark) for (let p = 0; p < n; p++) v[p] = 1 - v[p]
  // How much darker than the paper around it, in the light that falls there.
  const paper = photo ? paperOf(v, width, height) : null
  const grey = photo ? softened(v, width, height) : v
  const depth = new Float32Array(n)
  for (let p = 0; p < n; p++) depth[p] = max(0, min(1, 1 - grey[p] / (paper ? paper[p] : 1)))
  const { cut, ground, full } = halves(depth)
  const span = max(0.02, full - ground)
  const at = (photo ? cut : (ground + full) / 2) + (0.5 - level) * span * 0.9
  // A photo's edge is as wide as its lens makes it; what is drawn has one of a pixel.
  const steep = (photo ? 1.7 : 1) / span
  return { ...drawn(data, n, (p) => (depth[p] - at) * steep + 0.5), dark }
}

function drawn(data, n, much) {
  const out = new Uint8ClampedArray(n * 4)
  const color = [0, 0, 0]
  let all = 0
  for (let p = 0; p < n; p++) {
    const v = max(0, min(1, much(p)))
    out[p * 4 + 3] = v * 255
    if (v < 0.95) continue
    all++
    for (let k = 0; k < 3; k++) color[k] += data[p * 4 + k]
  }
  return { data: out, color: color.map((v) => round(v / (all || 1))), dark: false }
}

// border is how light a picture is all around, in its middle value.
function border(v, width, height) {
  const all = []
  for (let x = 0; x < width; x++) all.push(v[x], v[(height - 1) * width + x])
  for (let y = 0; y < height; y++) all.push(v[y * width], v[y * width + width - 1])
  return all.sort((a, b) => a - b)[all.length >> 1]
}

// softened takes the finest grain out: each pixel with its neighbours, itself counting four times.
function softened(v, width, height) {
  const out = new Float32Array(v.length)
  for (let y = 0; y < height; y++) {
    const [up, down] = [max(0, y - 1) * width, min(height - 1, y + 1) * width]
    for (let x = 0; x < width; x++) {
      const [l, r, own] = [max(0, x - 1), min(width - 1, x + 1), y * width]
      out[own + x] = (4 * v[own + x] + 2 * (v[own + l] + v[own + r] + v[up + x] + v[down + x]) + v[up + l] + v[up + r] + v[down + l] + v[down + r]) / 16
    }
  }
  return out
}

// paperOf is how light the paper is at each pixel: the light part of each patch of it, and where a patch is all ink, of
// those around it.
function paperOf(v, width, height) {
  const size = max(8, round(max(width, height) / 20))
  const [across, down] = [ceil(width / size), ceil(height / size)]
  let tiles = new Float32Array(across * down)
  for (let ty = 0; ty < down; ty++) {
    for (let tx = 0; tx < across; tx++) {
      const some = []
      for (let y = ty * size; y < min(height, (ty + 1) * size); y += 2) for (let x = tx * size; x < min(width, (tx + 1) * size); x += 2) some.push(v[y * width + x])
      tiles[ty * across + tx] = some.sort((a, b) => a - b)[floor(some.length * 0.85)]
    }
  }
  const over = (from, reach, take) => {
    const to = new Float32Array(from.length)
    for (let y = 0; y < down; y++) {
      for (let x = 0; x < across; x++) {
        const near = []
        for (let v = max(0, y - reach); v <= min(down - 1, y + reach); v++) for (let u = max(0, x - reach); u <= min(across - 1, x + reach); u++) near.push(from[v * across + u])
        to[y * across + x] = take(near)
      }
    }
    return to
  }
  // Wide ink goes, and a shadow stays as large as it is.
  tiles = over(over(tiles, 2, (near) => max(...near)), 2, (near) => min(...near))
  tiles = over(tiles, 1, (near) => near.reduce((a, b) => a + b, 0) / near.length)
  const out = new Float32Array(v.length)
  for (let y = 0; y < height; y++) {
    const ty = min(down - 1, max(0, (y + 0.5) / size - 0.5))
    const [y0, fy] = [floor(ty), ty - floor(ty)]
    const y1 = min(down - 1, y0 + 1)
    for (let x = 0; x < width; x++) {
      const tx = min(across - 1, max(0, (x + 0.5) / size - 0.5))
      const [x0, fx] = [floor(tx), tx - floor(tx)]
      const x1 = min(across - 1, x0 + 1)
      const top = tiles[y0 * across + x0] * (1 - fx) + tiles[y0 * across + x1] * fx
      const low = tiles[y1 * across + x0] * (1 - fx) + tiles[y1 * across + x1] * fx
      out[y * width + x] = max(0.05, top * (1 - fy) + low * fy)
    }
  }
  return out
}

// halves cuts what there is into two at the place that parts it best (Otsu's way): where, and what either half mostly is.
function halves(depth) {
  const count = new Float64Array(256)
  for (const d of depth) count[round(d * 255)]++
  let [all, sum] = [0, 0]
  for (let i = 0; i < 256; i++) {
    all += count[i]
    sum += i * count[i]
  }
  let [best, cut, below, low] = [-1, 128, 0, 0]
  for (let i = 0; i < 255; i++) {
    below += count[i]
    low += i * count[i]
    if (!below || below === all) continue
    const between = below * (all - below) * (low / below - (sum - low) / (all - below)) ** 2
    if (between > best) [best, cut] = [between, i + 0.5]
  }
  const middle = (from, to, share) => {
    let part = 0
    for (let i = from; i <= to; i++) part += count[i]
    let seen = 0
    for (let i = from; i <= to; i++) if ((seen += count[i]) >= part * share) return i / 255
    return to / 255
  }
  return { cut: cut / 255, ground: middle(0, floor(cut), 0.5), full: middle(ceil(cut), 255, 0.6) }
}
