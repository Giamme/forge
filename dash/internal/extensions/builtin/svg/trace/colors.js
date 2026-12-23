// colors.js: the colours a picture is made of, as few as it takes: those of its flat parts, and never the ones that only
// its soft edges have.
import { eye, FLAT, EDGE } from './picture.js'

const CELLS = 600
const NEAR = 0.045 // how far apart two colours look at most that are the same to a picture
const MEANT = 0.015 // and two that it has exactly, each over a whole part of it: a cream disc on white is no white one
const PART = 0.002 // of a picture: how much of it such a colour fills at least

// palette finds a picture's colours: [{rgba (0 to 255), mix, look, weight}], the one with most first. many is how many
// at most; 0 leaves it to the picture. least is how many pixels a colour of its own has.
export function palette(picture, { many = 0, least = 6, skip = null } = {}) {
  const all = bins(picture, skip)
  if (!all.length) return []
  const whole = all.reduce((sum, bin) => sum + bin.weight, 0) * PART
  const groups = unmixed(settle(cells(all, whole), 2))
  join(groups, { many: many || 32, apart: many ? 0 : NEAR, whole, least: many ? 0 : Math.max(least, picture.n * 0.00004) })
  return groups.map((group) => colorOf(group)).sort((a, b) => b.weight - a.weight)
}

export const colorOf = ({ rgba, weight = 0 }) => {
  const [r, g, b, a] = rgba
  return { rgba, weight, mix: [(r * a) / 65025, (g * a) / 65025, (b * a) / 65025, a / 255], look: eye(r, g, b, a) }
}

// bins are the picture's colours, nearly equal ones together: their weight, their mean, and the one that is there most.
// Those of skip are left out.
function bins({ data, n, solid }, skip) {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, n)
  let count = 0
  const sure = new Uint32Array(n)
  const own = (p) => !skip || skip[p] < 0
  for (let p = 0; p < n; p++) if (solid[p] === FLAT && own(p)) sure[count++] = pixels[p]
  const flat = count
  for (let p = 0; p < n; p++) if (solid[p] !== FLAT && solid[p] !== EDGE && own(p)) sure[count++] = pixels[p]
  // A picture that is all edges, such as a gradient or a very small one, has its colours there.
  if (count < n * 0.02 && !skip) {
    count = 0
    for (let p = 0; p < n; p++) sure[count++] = pixels[p]
  }
  const all = new Map()
  const take = (colors, weight) => {
    colors.sort()
    for (let i = 0; i < colors.length; ) {
      let j = i + 1
      while (j < colors.length && colors[j] === colors[i]) j++
      const color = colors[i]
      let [r, g, b, a] = [color & 255, (color >>> 8) & 255, (color >>> 16) & 255, color >>> 24]
      if (a < 6) r = g = b = a = 0
      const key = ((r >> 3) << 15) | ((g >> 3) << 10) | ((b >> 3) << 5) | (a >> 3)
      let bin = all.get(key)
      if (!bin) all.set(key, (bin = { weight: 0, flat: 0, sum: [0, 0, 0, 0], most: 0, rgba: null }))
      const w = (j - i) * weight
      bin.weight += w
      if (weight === 1) bin.flat += w
      bin.sum[0] += r * w
      bin.sum[1] += g * w
      bin.sum[2] += b * w
      bin.sum[3] += a * w
      if (w > bin.most) [bin.most, bin.rgba] = [w, [r, g, b, a]]
      i = j
    }
  }
  take(sure.subarray(0, Math.min(flat, count)), 1)
  take(sure.subarray(Math.min(flat, count), count), 0.5)
  return [...all.values()].map((bin) => ({ ...bin, look: eye(...bin.sum.map((v) => Math.round(v / bin.weight))) }))
}

// meant says whether bins are one colour that somebody chose: most of them is exactly that, over a whole part.
const meant = ({ most, weight, flat }, whole) => most > weight * 0.6 && flat > whole

const far2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + (a[3] - b[3]) ** 2

// cells puts the bins that look nearly the same into groups, a few hundred at most. A colour that was meant has its own.
function cells(all, whole) {
  const own = all.filter((bin) => meant(bin, whole)).slice(0, CELLS / 2)
  for (let size = 0.03; ; size *= 1.3) {
    const groups = new Map()
    for (const bin of all) {
      const key = own.includes(bin) ? bin.look.join() : bin.look.map((v) => Math.round(v / size)).join()
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(bin)
    }
    if (groups.size <= CELLS) return [...groups.values()].map(gather)
  }
}

function gather(bins) {
  const group = { bins, weight: 0, flat: 0, look: [0, 0, 0, 0], sum: [0, 0, 0, 0], most: 0, rgba: null }
  for (const bin of bins) {
    group.weight += bin.weight
    group.flat += bin.flat
    for (let k = 0; k < 4; k++) {
      group.look[k] += bin.look[k] * bin.weight
      group.sum[k] += bin.sum[k]
    }
    if (bin.most > group.most) [group.most, group.common] = [bin.most, bin.rgba]
  }
  group.look = group.look.map((v) => v / group.weight)
  // The colour that a third of it has is the one that was meant; else the mean.
  group.rgba = group.most > group.weight * 0.3 ? group.common : group.sum.map((v) => Math.round(v / group.weight))
  return group
}

// settle gives each bin to the group it is nearest to, a few times over.
function settle(groups, times) {
  for (let i = 0; i < times && groups.length > 1; i++) {
    const next = groups.map(() => [])
    for (const group of groups) {
      for (const bin of group.bins) {
        let [best, most] = [0, Infinity]
        for (let g = 0; g < groups.length; g++) {
          const d = far2(bin.look, groups[g].look)
          if (d < most) [best, most] = [g, d]
        }
        next[best].push(bin)
      }
    }
    groups = next.filter((bins) => bins.length).map(gather)
  }
  return groups
}

// unmixed leaves out what no part of the picture is filled with and what is only a mix of two others: a line thinner than
// a pixel over something, or where such lines cross.
function unmixed(groups) {
  const sure = groups.filter((group) => group.flat > 2 || group.flat > group.weight * 0.1)
  if (sure.length < 2) return groups
  const mix = (group) => colorOf(group).mix
  const large = sure.sort((a, b) => b.weight - a.weight).slice(0, 40).map(mix)
  const between = (c) =>
    large.some((a, i) =>
      large.slice(i + 1).some((b) => {
        const [d, e] = [a.map((v, k) => v - b[k]), c.map((v, k) => v - b[k])]
        const d2 = d.reduce((sum, v) => sum + v * v, 0)
        const t = d.reduce((sum, v, k) => sum + v * e[k], 0) / d2
        return t > 0.05 && t < 0.95 && Math.hypot(...e.map((v, k) => v - t * d[k])) < 0.05
      }),
    )
  return groups.filter((group) => group.flat > 2 || group.flat > group.weight * 0.1 || !between(mix(group)))
}

// join puts the two groups together that this changes the picture least by, until there are no more than many and none
// are as good as the same.
function join(groups, { many, apart, whole, least }) {
  const all = groups.reduce((sum, group) => sum + group.weight, 0) || 1
  const cost = (a, b) => {
    const [v, w] = [(a.weight / all) ** 0.6, (b.weight / all) ** 0.6]
    return (far2(a.look, b.look) * v * w) / (v + w)
  }
  const near = groups.map(() => [Infinity, -1])
  const find = (i) => {
    near[i] = [Infinity, -1]
    for (let j = 0; j < groups.length; j++) {
      if (j === i || !groups[j]) continue
      const c = cost(groups[i], groups[j])
      if (c < near[i][0]) near[i] = [c, j]
    }
  }
  let left = groups.length
  for (let i = 0; i < groups.length; i++) find(i)
  while (left > 1) {
    let [best, i] = [Infinity, -1]
    for (let g = 0; g < groups.length; g++) {
      if (!groups[g]) continue
      const [c, j] = near[g]
      const small = Math.min(groups[g].weight, groups[j].weight) < least
      const same = far2(groups[g].look, groups[j].look) < (meant(groups[g], whole) && meant(groups[j], whole) ? Math.min(apart, MEANT) : apart) ** 2
      if (left <= many && !small && !same) continue
      if (c < best) [best, i] = [c, g]
    }
    if (i < 0) break
    const j = near[i][1]
    groups[i] = gather([...groups[i].bins, ...groups[j].bins])
    groups[j] = null
    left--
    find(i)
    for (let g = 0; g < groups.length; g++) if (groups[g] && g !== i && (near[g][1] === i || near[g][1] === j || cost(groups[g], groups[i]) < near[g][0])) find(g)
  }
  groups.splice(0, groups.length, ...groups.filter(Boolean))
}
