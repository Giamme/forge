// noise.js: numbers by chance that are the same each time for one place and one seed: what the patterns are made of. A place
// is told in cells. Where wx or wy is said, what comes after so many cells along x or y is what was at the beginning, so
// that a square goes on into itself; 0 is for never.
const [A, B, C, D, E] = [374761393, 668265263, 2147483647 - 1274126177, 1103515245, 1274126177]
const PART = 1 / 4294967296

const wrap = (n, w) => (w ? ((n % w) + w) % w : n)

// chance is a number from 0 to 1 for three whole numbers.
export function chance(x, y, z, seed) {
  let h = Math.imul(x, A) ^ Math.imul(y, B) ^ Math.imul(z, C) ^ Math.imul(seed + 1, D)
  h = Math.imul(h ^ (h >>> 13), E)
  h = Math.imul(h ^ (h >>> 15), B)
  return ((h ^ (h >>> 16)) >>> 0) * PART
}

// slope is how much one corner of a cell gives, by one of twelve ways that it may lean.
function slope(h, x, y, z) {
  h = Math.imul(h ^ (h >>> 13), E)
  h = (h ^ (h >>> 16)) & 15
  const u = h < 8 ? x : y
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z
  return (h & 1 ? -u : u) + (h & 2 ? -v : v)
}

// soft is a smooth number from about -1 to 1.
export function soft(x, y, z, seed, wx = 0, wy = 0) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const xf = x - xi
  const yf = y - yi
  const zf = z - zi
  const x0 = Math.imul(wx ? wrap(xi, wx) : xi, A)
  const x1 = Math.imul(wx ? wrap(xi + 1, wx) : xi + 1, A)
  const y0 = Math.imul(wy ? wrap(yi, wy) : yi, B)
  const y1 = Math.imul(wy ? wrap(yi + 1, wy) : yi + 1, B)
  const s = Math.imul(seed + 1, D)
  const z0 = Math.imul(zi, C) ^ s
  const z1 = Math.imul(zi + 1, C) ^ s
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
  const w = zf * zf * zf * (zf * (zf * 6 - 15) + 10)
  const a = slope(x0 ^ y0 ^ z0, xf, yf, zf)
  const b = slope(x1 ^ y0 ^ z0, xf - 1, yf, zf)
  const c = slope(x0 ^ y1 ^ z0, xf, yf - 1, zf)
  const d = slope(x1 ^ y1 ^ z0, xf - 1, yf - 1, zf)
  const e = slope(x0 ^ y0 ^ z1, xf, yf, zf - 1)
  const f = slope(x1 ^ y0 ^ z1, xf - 1, yf, zf - 1)
  const g = slope(x0 ^ y1 ^ z1, xf, yf - 1, zf - 1)
  const h = slope(x1 ^ y1 ^ z1, xf - 1, yf - 1, zf - 1)
  const p = a + (b - a) * u
  const q = c + (d - c) * u
  const r = e + (f - e) * u
  const t = g + (h - g) * u
  const low = p + (q - p) * v
  const high = r + (t - r) * v
  return low + (high - low) * w
}

// clouds are several of them over one another, each twice as fine and half as strong: from about -1 to 1.
export function clouds(x, y, z, octaves, seed, wx = 0, wy = 0) {
  let sum = 0
  let part = 0.5
  let all = 0
  let k = 1
  for (let i = 0; i < octaves; i++) {
    sum += soft(x * k + i * 17, y * k + i * 31, z * k + i * 7.3, seed + i * 101, wx * k, wy * k) * part
    all += part
    part *= 0.5
    k *= 2
  }
  return (sum / all) * 1.45
}

// ridges are clouds folded at their middle: sharp crests from 0 to 1, as of mountains and bark.
export function ridges(x, y, z, octaves, seed, wx = 0, wy = 0) {
  let sum = 0
  let part = 0.5
  let all = 0
  let k = 1
  let last = 1
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(soft(x * k + i * 17, y * k + i * 31, z * k + i * 7.3, seed + i * 101, wx * k, wy * k)) * 1.6
    n = n > 0 ? n * n : 0
    sum += n * part * last
    last = n < 1 ? n : 1
    all += part
    part *= 0.5
    k *= 2
  }
  return sum / all
}

// CELL is what cells found last: how far the nearest of the points that are strewn about is, and the next one, a number of
// its own for the nearest, and the way to it.
export const CELL = new Float64Array(6)

// cells looks which of the points, one in every cell, is the nearest. calm from 0 to 1 has them stand in rows.
export function cells(x, y, z, seed, wx = 0, wy = 0, calm = 0) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const s = Math.imul(seed + 1, D)
  const loose = 1 - calm
  let near = 99
  let next = 99
  let id = 0
  let fx = 0
  let fy = 0
  let fz = 0
  for (let k = -1; k <= 1; k++) {
    const hz = Math.imul(zi + k, C) ^ s
    for (let j = -1; j <= 1; j++) {
      const hy = Math.imul(wy ? wrap(yi + j, wy) : yi + j, B) ^ hz
      for (let i = -1; i <= 1; i++) {
        let h = Math.imul(wx ? wrap(xi + i, wx) : xi + i, A) ^ hy
        h = Math.imul(h ^ (h >>> 13), E)
        h = Math.imul(h ^ (h >>> 15), B)
        h ^= h >>> 16
        const dx = i + 0.5 + (((h & 1023) / 1023) - 0.5) * loose - (x - xi)
        const dy = j + 0.5 + ((((h >>> 10) & 1023) / 1023) - 0.5) * loose - (y - yi)
        const dz = k + 0.5 + ((((h >>> 20) & 1023) / 1023) - 0.5) * loose - (z - zi)
        const d = dx * dx + dy * dy + dz * dz
        if (d < near) {
          next = near
          near = d
          id = h
          fx = dx
          fy = dy
          fz = dz
        } else if (d < next) next = d
      }
    }
  }
  id = Math.imul(id ^ (id >>> 11), A)
  CELL[0] = Math.sqrt(near)
  CELL[1] = Math.sqrt(next)
  CELL[2] = ((id ^ (id >>> 15)) >>> 0) * PART
  CELL[3] = fx
  CELL[4] = fy
  CELL[5] = fz
}

export const step = (low, high, n) => {
  if (low === high) return n < low ? 0 : 1
  const t = (n - low) / (high - low)
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)
}
