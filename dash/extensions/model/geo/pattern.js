// pattern.js: patterns that a surface goes in and out by: noise of several kinds, and those that people know from walls,
// skins and barks. at(p, n, seed) is how far out it goes at a place, from about -1 to 1, where a bump is about 1 wide;
// n is where the surface looks there, since a wall has its bricks on each of its sides. The same place has always the
// same.
import { RAD, turnBack, turnOf } from './vec.js'

const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10)
const mix = (a, b, t) => a + (b - a) * t
const WAYS = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]] // prettier-ignore

// mixed is a whole number that belongs to three others: the same each time for one seed.
export const mixed = (x, y, z, seed) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177) ^ Math.imul(seed + 1, 1103515245)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return h ^ (h >>> 16)
}

// noise is a smooth number between about -1 and 1 for every place, the same each time for one seed.
export const noise = ([x, y, z], seed = 1) => soft(x, y, z, seed)

function soft(x, y, z, seed) {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const [xf, yf, zf] = [x - xi, y - yi, z - zi]
  const corner = (dx, dy, dz) => {
    const way = WAYS[(mixed(xi + dx, yi + dy, zi + dz, seed) >>> 0) % 12]
    return way[0] * (xf - dx) + way[1] * (yf - dy) + way[2] * (zf - dz)
  }
  const [u, v, w] = [ease(xf), ease(yf), ease(zf)]
  return mix(
    mix(mix(corner(0, 0, 0), corner(1, 0, 0), u), mix(corner(0, 1, 0), corner(1, 1, 0), u), v),
    mix(mix(corner(0, 0, 1), corner(1, 0, 1), u), mix(corner(0, 1, 1), corner(1, 1, 1), u), v),
    w,
  )
}

// cells gives how far it is to the nearest and to the second of some places that chance has strewn, one in each cell.
const CELL = new Float64Array(2)
function cells(x, y, z, seed) {
  const [xi, yi, zi] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  let [one, two] = [9, 9]
  for (let i = xi - 1; i <= xi + 1; i++) {
    for (let j = yi - 1; j <= yi + 1; j++) {
      for (let k = zi - 1; k <= zi + 1; k++) {
        const h = mixed(i, j, k, seed) >>> 0
        const [dx, dy, dz] = [i + ((h & 1023) + 0.5) / 1024 - x, j + (((h >>> 10) & 1023) + 0.5) / 1024 - y, k + ((h >>> 20) + 0.5) / 4096 - z]
        const far = dx * dx + dy * dy + dz * dz
        if (far < one) [one, two] = [far, one]
        else if (far < two) two = far
      }
    }
  }
  CELL[0] = Math.sqrt(one)
  CELL[1] = Math.sqrt(two)
}

const step = (low, high, n) => {
  const t = Math.min(1, Math.max(0, (n - low) / (high - low)))
  return t * t * (3 - 2 * t)
}

// flat has a pattern that is drawn on paper, right and up, on every side of a body: each side shows it as strongly as it
// looks that way.
const flat = (draw) => (x, y, z, n, seed) => sides(n, (axis) => (axis === 0 ? draw(z, y, seed) : axis === 1 ? draw(x, z, seed) : draw(x, y, seed)))

// sides asks each side that a place looks to, by its axis and whether it looks along that or against it: show(axis, 1 or -1).
function sides(n, show) {
  let [sum, all] = [0, 0]
  for (let axis = 0; axis < 3; axis++) {
    const much = Math.max(0, Math.abs(n[axis]) - 0.35) ** 3
    if (much < 1e-6) continue
    all += much
    sum += much * show(axis, n[axis] < 0 ? -1 : 1)
  }
  return all ? sum / all : 0
}

export const PATTERNS = {
  soft: { about: 'soft hills, as of clay or cloth', at: (x, y, z, n, seed) => (soft(x, y, z, seed) + soft(x * 2.03 + 11.7, y * 2.03 + 11.7, z * 2.03 + 11.7, seed) * 0.5) * 1.2 },
  rough: {
    about: 'rough on every scale, as broken stone',
    at: (x, y, z, n, seed) => {
      let [sum, much, k] = [0, 1, 1]
      for (let i = 0; i < 5; i++, much *= 0.55, k *= 2.03) sum += soft(x * k + i * 7.1, y * k, z * k, seed) * much
      return sum
    },
  },
  ridged: {
    about: 'sharp ridges with valleys between, as mountains and wrinkles',
    at: (x, y, z, n, seed) => {
      let [sum, much, k] = [0, 1, 1]
      for (let i = 0; i < 4; i++, much *= 0.5, k *= 2.03) sum += (1 - Math.abs(soft(x * k + i * 7.1, y * k, z * k, seed)) * 2.4) * much
      return sum / 1.4 - 0.4
    },
  },
  cells: { about: 'pebbles that lie side by side', at: (x, y, z, n, seed) => (cells(x, y, z, seed), step(0, 0.55, CELL[1] - CELL[0]) * 1.4 - 0.7) },
  cracks: { about: 'thin cracks between flat pieces, as dry earth', at: (x, y, z, n, seed) => (cells(x, y, z, seed), step(0.02, 0.14, CELL[1] - CELL[0]) - 1) },
  pores: { about: 'small round dents, as in skin or an orange', at: (x, y, z, n, seed) => (cells(x, y, z, seed), step(0.05, 0.42, CELL[0]) - 1) },
  warts: { about: 'small round bumps, as on a toad', at: (x, y, z, n, seed) => (cells(x, y, z, seed), 1 - step(0.02, 0.42, CELL[0])) },
  waves: { about: 'even waves that run along y', at: (x, y) => Math.sin(y * Math.PI * 2) },
  bark: {
    about: 'long furrows up and down, as bark',
    at: (x, y, z, n, seed) => {
      const bend = soft(x * 0.7, y * 0.35, z * 0.7, seed + 7) * 0.9
      cells(x + bend, y * 0.22, z + bend, seed)
      return step(0, 0.4, CELL[1] - CELL[0]) * 1.5 - 1 + soft(x * 3, y * 0.9, z * 3, seed) * 0.35
    },
  },
  scales: {
    about: 'scales that lie over one another, as of a fish or a dragon',
    at: flat((u, v) => {
      // The row above hangs over the one below: whichever comes lower down here is on top.
      let best = -1
      for (let row = Math.floor(v * 1.6); row <= Math.floor(v * 1.6) + 1; row++) {
        const du = (((u + (row & 1) / 2) % 1) + 1) % 1 - 0.5
        const dv = v * 1.6 - row - 0.55
        const far = Math.hypot(du * 1.75, dv < 0 ? dv * 0.8 : dv * 0.5)
        if (far < 0.95) best = Math.max(best, (dv < 0 ? 1 - step(0.72, 0.95, far) : 1) * (0.95 - dv * 0.55) - 0.55)
      }
      return best
    }),
  },
  bricks: {
    about: 'bricks with their joints between, twice as wide as high',
    at: flat((u, v) => {
      const row = Math.floor(v * 2)
      const [a, b] = [(((u + (row & 1) / 2) % 1) + 1) % 1, v * 2 - row]
      return Math.min(step(0.02, 0.07, Math.min(a, 1 - a)), step(0.04, 0.14, Math.min(b, 1 - b))) - 1
    }),
  },
  weave: {
    about: 'threads over and under one another, as cloth',
    at: flat((u, v) => {
      const [i, j] = [Math.floor(u * 2), Math.floor(v * 2)]
      const [a, b] = [u * 2 - i - 0.5, v * 2 - j - 0.5]
      const over = (i + j) & 1
      const [across, along] = over ? [a, b] : [b, a]
      return Math.cos(across * Math.PI) * (0.45 + 0.55 * Math.cos(along * Math.PI)) * 1.6 - 0.8
    }),
  },
}

// patternOf gives a pattern as a function of a place and of where the surface looks there. size is how wide a bump is,
// turn how the pattern is turned, as a quaternion or nothing.
export function patternOf(kind, size, seed = 1, turn = null) {
  const { at } = PATTERNS[kind]
  const back = turn && [-turn[0], -turn[1], -turn[2], turn[3]]
  return (x, y, z, n) => {
    if (!back) return at(x / size, y / size, z / size, n, seed)
    const [px, py, pz] = spun(back, x, y, z)
    return at(px / size, py / size, pz / size, spun(back, n[0], n[1], n[2]), seed)
  }
}

// repeated is a picture (picture.js) again and again over a body, `size` wide, as patternOf has a pattern: from all six sides, upright
// and never in the mirror. A number for turn turns it on each side where it lies, three turn all of it about x, y and z.
export function repeated(relief, size, turn = 0) {
  const flat = typeof turn === 'number'
  const back = !flat && turn.some((n) => n) ? turnBack(turnOf(turn)) : null
  const [cos, sin] = flat ? [Math.cos(turn * RAD), Math.sin(turn * RAD)] : [1, 0]
  const high = size * relief.shape
  const draw = (x, y, apart) => relief.at((x * cos + y * sin) / size, (y * cos - x * sin) / high, apart)
  return (x, y, z, n, apart = 0) => {
    if (back) {
      ;[x, y, z] = spun(back, x, y, z)
      n = spun(back, n[0], n[1], n[2])
    }
    return sides(n, (axis, way) => draw(axis === 0 ? -z * way : axis === 1 ? x : x * way, axis === 1 ? -z * way : y, apart / size))
  }
}

function spun([qx, qy, qz, qw], x, y, z) {
  const [tx, ty, tz] = [2 * (qy * z - qz * y), 2 * (qz * x - qx * z), 2 * (qx * y - qy * x)]
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx]
}
