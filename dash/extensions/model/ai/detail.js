// detail.js: how much there is to see on a thing at each width, told by a picture of it. What was made as the real thing is has
// light and dark of every width on all of it: its forms, then its parts, then seams, screws, grain and scratches. What was left
// early is bare where the small things would be, however good its outline is. So this tells two things: how much of its surface
// shows nothing from near, and where that is.
//
// A picture is { data, width, height }, four bytes for each dot, see-through where the thing is not.

// The widths that are told apart, as parts of the thing's own length. What is finer than 1/80 of it counts as small.
export const WIDTHS = [400, 200, 100, 50, 25]
const FINE = 3 // so many of them are small
export const LONG = 800 // dots that a thing is long in the picture that is measured
const CELL = 24 // dots that a cell is wide

// detailOf measures a picture in which the thing is LONG dots long: { bands, cells, across }. bands is how strong light and dark
// are at each of WIDTHS, as a part of how bright it is there; cells are { x, y, fine, tone }, in dots, of all places that the
// thing covers.
export function detailOf({ data, width, height }) {
  const count = width * height
  const on = new Float32Array(count)
  const light = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const a = data[i * 4 + 3] / 255
    on[i] = a > 0.98 ? 1 : 0
    light[i] = on[i] * (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114)
  }
  const size = { width, height }
  const mean = blurred(light, on, size, 40)
  let last = light
  const bands = []
  const differences = WIDTHS.map((_, k) => {
    const next = blurred(light, on, size, 2 ** k)
    const out = new Float32Array(count)
    let sum = 0
    let much = 0
    for (let i = 0; i < count; i++) {
      if (!on[i]) continue
      out[i] = (last[i] - next[i]) / (mean[i] + 8)
      sum += out[i] * out[i]
      much++
    }
    bands.push(Math.sqrt(sum / (much || 1)))
    last = next
    return out
  })
  const cells = []
  for (let y = 0; y + CELL <= height; y += CELL) {
    for (let x = 0; x + CELL <= width; x += CELL) {
      let [covered, sum, tone] = [0, 0, 0]
      for (let v = y; v < y + CELL; v++) {
        for (let u = x; u < x + CELL; u++) {
          const i = v * width + u
          if (!on[i]) continue
          covered++
          tone += light[i]
          for (let k = 0; k < FINE; k++) sum += differences[k][i] * differences[k][i]
        }
      }
      if (covered > CELL * CELL * 0.9) cells.push({ x: x + CELL / 2, y: y + CELL / 2, fine: Math.sqrt(sum / covered), tone: tone / covered })
    }
  }
  return { bands, cells }
}

// blurred is the mean of what lies round each dot of the thing, near to a bell in its weights, and only of dots of the thing.
function blurred(light, on, { width, height }, radius) {
  let [top, under] = [light, on]
  for (let turn = 0; turn < 2; turn++) {
    for (const across of [true, false]) {
      top = meant(top, width, height, radius, across)
      under = meant(under, width, height, radius, across)
    }
  }
  const out = new Float32Array(light.length)
  for (let i = 0; i < out.length; i++) out[i] = on[i] ? top[i] / Math.max(under[i], 1e-6) : 0
  return out
}

function meant(list, width, height, radius, across) {
  const out = new Float32Array(list.length)
  const [lines, long, step, next] = across ? [height, width, 1, width] : [width, height, width, 1]
  for (let line = 0; line < lines; line++) {
    const from = line * next
    let sum = 0
    for (let i = 0; i < Math.min(radius, long); i++) sum += list[from + i * step]
    for (let i = 0; i < long; i++) {
      if (i + radius < long) sum += list[from + (i + radius) * step]
      if (i - radius - 1 >= 0) sum -= list[from + (i - radius - 1) * step]
      out[from + i * step] = sum / (2 * radius + 1)
    }
  }
  return out
}

// bareOf is what part of the cells shows less than a limit.
export const bareOf = (cells, limit) => cells.filter(({ fine }) => fine < limit).length / (cells.length || 1)

// ---- colours

const GRAIN = 16 // steps of each of a colour's three numbers, as they are counted
const HUES = 5 // colours that are told

// coloursOf is what a picture is made of: { hues, dark, middle, light, strong }. hues are [{ colour, share }], the largest share first;
// dark, middle and light are how bright its darkest, its middle and its lightest dots are, from 0 to 100, leaving out a twentieth at
// either end; strong is how strong its colours are on the mean, 0 being grey.
export function coloursOf({ data, width, height }) {
  const bins = new Map()
  const bright = new Uint32Array(256)
  let [count, strong] = [0, 0]
  for (let i = 0; i < width * height * 4; i += 4) {
    if (data[i + 3] < 250) continue
    const own = [data[i], data[i + 1], data[i + 2]]
    const key = own.reduce((sum, n) => sum * GRAIN + ((n * GRAIN) >> 8), 0)
    const bin = bins.get(key) ?? { sum: [0, 0, 0], count: 0 }
    for (let k = 0; k < 3; k++) bin.sum[k] += own[k]
    bin.count++
    bins.set(key, bin)
    bright[Math.round(own[0] * 0.299 + own[1] * 0.587 + own[2] * 0.114)]++
    strong += Math.max(...own) - Math.min(...own)
    count++
  }
  if (!count) return null
  const at = (part) => {
    let [sum, n] = [0, 0]
    while (n < 255 && (sum += bright[n]) < part * count) n++
    return Math.round(n / 2.55)
  }
  return { hues: huesOf([...bins.values()], count), dark: at(0.05), middle: at(0.5), light: at(0.95), strong: Math.round(strong / count / 2.55) }
}

// huesOf gathers the colours of a picture about a few: it begins with those that there is most of, each far from the ones before.
function huesOf(bins, count) {
  const all = bins.map(({ sum, count: many }) => ({ at: sum.map((n) => n / many), many }))
  const far = (a, b) => Math.hypot((a[0] - b[0]) * 0.9, (a[1] - b[1]) * 1.2, (a[2] - b[2]) * 0.7)
  let middles = [all.reduce((a, b) => (b.many > a.many ? b : a)).at]
  while (middles.length < Math.min(HUES, all.length)) {
    const next = all.reduce((best, one) => {
      const score = one.many * Math.min(...middles.map((middle) => far(one.at, middle))) ** 2
      return score > best.score ? { score, at: one.at } : best
    }, { score: -1, at: null }) // prettier-ignore
    if (!next.at || !(next.score > 0)) break
    middles.push(next.at)
  }
  let groups = []
  for (let turn = 0; turn < 8; turn++) {
    groups = middles.map(() => ({ sum: [0, 0, 0], many: 0 }))
    for (const { at, many } of all) {
      const own = groups[middles.reduce((best, middle, i) => (far(at, middle) < far(at, middles[best]) ? i : best), 0)]
      for (let k = 0; k < 3; k++) own.sum[k] += at[k] * many
      own.many += many
    }
    middles = groups.map(({ sum, many }, i) => (many ? sum.map((n) => n / many) : middles[i]))
  }
  const hex = (at) => `#${at.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
  return groups.map(({ many }, i) => ({ colour: hex(middles[i]), share: many / count })).filter(({ share }) => share > 0.01).sort((a, b) => b.share - a.share) // prettier-ignore
}
