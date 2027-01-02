// The metal itself, as numbers: how it flows, how warm it is, and the light that it throws. It lies in cells of a few letters
// each, and all of it is a few thousand of them, so that the processor does a step in about a millisecond. Lengths are in its
// own pixels (molten.ts says how large one is), from the top left.
import type { Hand, Place } from './effect'

const CELL = 16
const FAR = 420 // the most that a part of it is carried before the picture of it gives way

export const clamp = (x: number, least = 0, most = 1) => (x < least ? least : x > most ? most : x)
export const mix = (a: number, b: number, by: number) => a + (b - a) * by
export function smooth(from: number, to: number, x: number): number {
  const t = clamp((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}

// NOISE is smooth and never the same: hills and hollows about one apart, from -0.7 to 0.7.
const MIXED = new Uint8Array(512)
const LEANS = new Float32Array(512)
{
  let seed = 20
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const order = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) {
    const k = Math.floor(next() * (i + 1))
    ;[order[i], order[k]] = [order[k], order[i]]
  }
  for (let i = 0; i < 512; i++) {
    MIXED[i] = order[i & 255]
    const way = ((i >> 1) / 256) * Math.PI * 2
    LEANS[i] = i & 1 ? Math.sin(way) : Math.cos(way)
  }
}
export function noise(x: number, y: number): number {
  const fx = Math.floor(x)
  const fy = Math.floor(y)
  const dx = x - fx
  const dy = y - fy
  const i = fx & 255
  const k = fy & 255
  const a = MIXED[MIXED[i] + k] << 1
  const b = MIXED[MIXED[i + 1] + k] << 1
  const c = MIXED[MIXED[i] + k + 1] << 1
  const d = MIXED[MIXED[i + 1] + k + 1] << 1
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10)
  const v = dy * dy * dy * (dy * (dy * 6 - 15) + 10)
  const above = LEANS[a] * dx + LEANS[a + 1] * dy
  const below = LEANS[c] * dx + LEANS[c + 1] * (dy - 1)
  const top = above + (LEANS[b] * (dx - 1) + LEANS[b + 1] * dy - above) * u
  return top + (below + (LEANS[d] * (dx - 1) + LEANS[d + 1] * (dy - 1) - below) * u - top) * v
}
const swell = (x: number, y: number) => noise(x, y) + 0.34 * noise(x * 2.03 + 7.1, y * 2.03 + 7.1)

export interface Metal {
  wide: number // cells across
  high: number
  cell: number
  time: number
  heat: Float32Array // 0 cold, 1 as hot as it gets
  // the surface: where in the hills each cell is drawn from (foldX, foldY: the folds, seamX, seamY: the seams of its skin), how
  // much of the fine lines is left where the flow has pulled it, and what moves in it while it is warm
  foldX: Float32Array
  foldY: Float32Array
  seamX: Float32Array
  seamY: Float32Array
  fine: Float32Array
  live: Float32Array
  light: Float32Array // what falls on it from what is hot
  step(dt: number, hand: Pick<Hand, 'x' | 'y' | 'wasX' | 'wasY' | 'there'>, strikes: readonly Place[]): void
  form(): void // the surface and the light, as they are now
}

export const AWAY = -9999

export const cellsOf = (pixels: number) => Math.max(8, Math.ceil(pixels / CELL))

export function metal(width: number, height: number): Metal {
  const wide = cellsOf(width)
  const high = cellsOf(height)
  const many = wide * high
  const sheet = () => new Float32Array(many)
  let [vx, vx2, vy, vy2, heat, heat2, farX, farX2, farY, farY2, press, press2] = Array.from({ length: 12 }, sheet)
  const [spread, far, pass] = [sheet(), sheet(), sheet()]
  const surface = { foldX: sheet(), foldY: sheet(), seamX: sheet(), seamY: sheet(), fine: sheet(), live: sheet(), light: sheet() }
  let time = Math.random() * 400

  // at reads a sheet between its cells, x and y in cells.
  const at = (from: Float32Array, x: number, y: number) => {
    const cx = clamp(x, 0, wide - 1.001)
    const cy = clamp(y, 0, high - 1.001)
    const i = cx | 0
    const k = cy | 0
    const o = k * wide + i
    const dx = cx - i
    const top = from[o] + (from[o + 1] - from[o]) * dx
    return top + (from[o + wide] + (from[o + wide + 1] - from[o + wide]) * dx - top) * (cy - k)
  }
  const around = (from: Float32Array, x: number, y: number) => {
    const o = y * wide + x
    return (from[x ? o - 1 : o] + from[x < wide - 1 ? o + 1 : o] + from[y ? o - wide : o] + from[y < high - 1 ? o + wide : o]) * 0.25
  }

  // flow moves the metal: the pointer pushes it, a press drives it apart, and where it is cold it is held back.
  const flow = (dt: number, { x: hx, y: hy, wasX, wasY, there }: Parameters<Metal['step']>[1], strikes: readonly Place[]) => {
    const held = (v: number) => clamp(v / dt, -1500, 1500) * there
    const pushX = held(hx - wasX)
    const pushY = held(hy - wasY)
    const push = Math.min(1, Math.hypot(pushX, pushY) / 260)
    const t = time * 0.05
    const e = 0.02
    for (let y = 0, o = 0; y < high; y++) {
      const py = (y + 0.5) * CELL
      for (let x = 0; x < wide; x++, o++) {
        const px = (x + 0.5) * CELL
        const fromX = x - (vx[o] * dt) / CELL
        const fromY = y - (vy[o] * dt) / CELL
        const warm = smooth(0.12, 0.75, heat[o])
        // thick metal moves as one piece
        const one = mix(0.55, 0.04, warm)
        let a = mix(at(vx, fromX, fromY), around(vx, x, y), one)
        let b = mix(at(vy, fromX, fromY), around(vy, x, y), one)
        if (push > 0) {
          const near = Math.exp(-along(px, py, hx, hy, wasX, wasY) / 2600) * push * mix(0.16, 0.55, warm)
          a += (pushX - a) * near
          b += (pushY - b) * near
        }
        for (const at of strikes) {
          const [dx, dy] = [px - at.x, py - at.y]
          const r = Math.hypot(dx, dy) + 1
          const by = (Math.exp((-r * r) / 9000) * 520) / r
          a += dx * by
          b += dy * by
        }
        // it never lies quite still
        const cx = px / 520
        const cy = py / 520
        const stirs = (mix(5, 26, warm) * dt * 2) / (2 * e)
        a += (noise(cx + t, cy + e) - noise(cx + t, cy - e)) * stirs
        b += (noise(cx + t - e, cy) - noise(cx + t + e, cy)) * stirs
        // and is held back by its thickness, and by the edge
        const edge = x && y && x < wide - 1 && y < high - 1 ? Math.exp(-dt * mix(5.5, 0.75, warm)) : 0
        vx2[o] = a * edge
        vy2[o] = b * edge
      }
    }
    ;[vx, vx2, vy, vy2] = [vx2, vx, vy2, vy]
  }

  // even keeps the flow from piling up or thinning out anywhere.
  const even = () => {
    for (let y = 1; y < high - 1; y++) {
      for (let x = 1, o = y * wide + 1; x < wide - 1; x++, o++) spread[o] = (vx[o + 1] - vx[o - 1] + vy[o + wide] - vy[o - wide]) * 0.5
    }
    for (let i = 0; i < 12; i++) {
      relax(press, press2, spread, wide, high)
      ;[press, press2] = [press2, press]
    }
    for (let y = 1; y < high - 1; y++) {
      for (let x = 1, o = y * wide + 1; x < wide - 1; x++, o++) {
        vx[o] -= 0.5 * (press[o + 1] - press[o - 1])
        vy[o] -= 0.5 * (press[o + wide] - press[o - wide])
      }
    }
  }

  // warm carries the heat along, and how far each part was carried.
  const warm = (dt: number, { x: hx, y: hy, wasX, wasY, there }: Parameters<Metal['step']>[1], strikes: readonly Place[]) => {
    const fades = Math.exp(-dt * 0.1)
    for (let y = 0, o = 0; y < high; y++) {
      const py = (y + 0.5) * CELL
      for (let x = 0; x < wide; x++, o++) {
        const px = (x + 0.5) * CELL
        const fromX = x - (vx[o] * dt) / CELL
        const fromY = y - (vy[o] * dt) / CELL
        const fx = (at(farX, fromX, fromY) - vx[o] * dt) * fades
        const fy = (at(farY, fromX, fromY) - vy[o] * dt) * fades
        const most = Math.min(1, FAR / (Math.hypot(fx, fy) + 1))
        farX2[o] = fx * most
        farY2[o] = fy * most
        let t = mix(at(heat, fromX, fromY), around(heat, x, y), 0.1)
        // the pointer warms what is under it
        if (there > 0.01) t += (1 - t) * Math.exp(-along(px, py, hx, hy, wasX, wasY) / 5200) * there * Math.min(1, dt * 3)
        for (const at of strikes) t = Math.max(t, Math.exp(-((px - at.x) ** 2 + (py - at.y) ** 2) / 3000))
        // what is left of the heat wells up here and there
        const below = smooth(-0.05, 0.6, noise(px / 430 + time * 0.021, py / 430 - time * 0.013) + 0.5 * noise(px / 170 - time * 0.017, py / 170 - time * 0.017)) * 0.4
        if (t < below) t += (below - t) * dt * 0.5
        // the hotter, the faster it gives it away
        heat2[o] = clamp(t - (0.105 * t + 0.62 * t * t * t * t) * dt)
      }
    }
    ;[heat, heat2, farX, farX2, farY, farY2] = [heat2, heat, farX2, farX, farY2, farY]
  }

  // blur spreads a sheet evenly, by cells to each side: three times over it is as round as light.
  const blur = (what: Float32Array, by: number) => {
    const all = by * 2 + 1
    const line = (from: Float32Array, to: Float32Array, start: number, step: number, long: number) => {
      const last = start + (long - 1) * step
      let sum = from[start] * (by + 1)
      for (let i = 1; i <= by; i++) sum += from[Math.min(last, start + i * step)]
      for (let i = 0, o = start; i < long; i++, o += step) {
        to[o] = sum / all
        sum += from[Math.min(last, o + (by + 1) * step)] - from[Math.max(start, o - by * step)]
      }
    }
    for (let i = 0; i < 3; i++) {
      for (let y = 0; y < high; y++) line(what, pass, y * wide, 1, wide)
      for (let x = 0; x < wide; x++) line(pass, what, x, wide, high)
    }
  }

  return {
    wide,
    high,
    cell: CELL,
    ...surface,
    get heat() {
      return heat
    },
    get time() {
      return time
    },
    step(dt, hand, strikes) {
      time += dt
      flow(dt, hand, strikes)
      even()
      warm(dt, hand, strikes)
    },
    form() {
      const t = time * 0.022
      const { foldX, foldY, seamX, seamY, fine, live, light } = surface
      for (let y = 0, o = 0; y < high; y++) {
        for (let x = 0; x < wide; x++, o++) {
          const px = ((x + 0.5) * CELL + farX[o]) / 560
          const py = ((y + 0.5) * CELL + farY[o]) / 560
          const qx = swell(px * 0.8 + t, py * 0.8 - t * 0.6)
          const qy = swell(px * 0.8 + 5.2 - t * 0.7, py * 0.8 + 1.3 + t)
          const rx = swell(px + 1.5 * qx + 1.7 + t * 0.8, py + 1.5 * qy + 9.2)
          const ry = swell(px + 1.5 * qx + 8.3, py + 1.5 * qy + 2.8 - t * 0.9)
          foldX[o] = px + 1.45 * rx
          foldY[o] = py + 1.45 * ry
          seamX[o] = px * 2.6 + rx * 1.5 + 3.1
          seamY[o] = py * 2.6 + ry * 1.5 + 3.1
          live[o] = noise(px * 5 + rx * 2 + time * 0.16, py * 5 + ry * 2 - time * 0.12)
          // what the flow has pulled too thin to be drawn is left out
          const [l, r] = [x ? o - 1 : o, x < wide - 1 ? o + 1 : o]
          const [u, d] = [y ? o - wide : o, y < high - 1 ? o + wide : o]
          const by = 1 / (CELL * 2)
          fine[o] = 1 - smooth(2.6, 7.5, Math.hypot(1 + (farX[r] - farX[l]) * by, (farY[r] - farY[l]) * by, (farX[d] - farX[u]) * by, 1 + (farY[d] - farY[u]) * by))
          light[o] = far[o] = smooth(0.2, 0.92, heat[o]) ** 1.5
        }
      }
      // near and far, and hot metal is never quite even
      blur(light, 2)
      blur(far, 11)
      const breath = 1 + 0.05 * Math.sin(time * 1.3) + 0.035 * Math.sin(time * 3.1 + 1)
      for (let o = 0; o < many; o++) {
        const f = (light[o] * 0.55 + far[o] * 9) * breath
        light[o] = f / (1 + f * 0.32)
      }
    },
  }
}

// relax is one step towards it. A function by itself, as WebKit takes six times as long for the same lines inside of even.
function relax(from: Float32Array, to: Float32Array, spread: Float32Array, wide: number, high: number): void {
  for (let y = 1; y < high - 1; y++) {
    for (let o = y * wide + 1, end = o + wide - 2; o < end; o++) to[o] = (from[o + 1] + from[o - 1] + from[o + wide] + from[o - wide] - spread[o]) * 0.25
  }
}

// along is how far a place is from the way from a to b, times itself.
function along(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const on = clamp(((x - ax) * dx + (y - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-4))
  return (x - ax - dx * on) ** 2 + (y - ay - dy * on) ** 2
}
