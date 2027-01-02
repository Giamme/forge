// Snow: what falls behind Home in the last days of the year (season.ts). The pointer blows it aside, and it settles on the
// composer and the widgets until the pointer brushes it off.
import type { Box, Effect, Hand, Look, Quiet, Rgb } from './effect'

interface Flake {
  x: number
  y: number
  r: number
  fall: number // pixels a second
  sway: number
  vx: number
  vy: number
  out: boolean // it lies somewhere, and comes again from above
}

interface Shelf extends Box {
  high: Float32Array // how high the snow lies, every few pixels
}

const MOST = 320
const EVERY = 3 // pixels from one measure of a shelf to the next
const HIGHEST = 5.5
const COLD: Rgb = [0.49, 0.62, 0.82] // snow on a light page is its shadow

const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i] - v) * t)
const hex = (colour: readonly number[]) => `#${colour.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`

// seen is how much of a flake shows at a point: less behind words.
function seen(x: number, y: number, quiet: readonly Quiet[]): number {
  let least = 1
  for (const q of quiet) {
    const d = Math.hypot(Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)) / q.soft
    if (d < 1) least = Math.min(least, 0.25 + 0.75 * d * d * (3 - 2 * d))
  }
  return least
}

export function snow(canvas: HTMLCanvasElement): Effect | null {
  const g = canvas.getContext('2d')
  if (!g) return null
  let look: Look | null = null
  let flakes: Flake[] = []
  let shelves: Shelf[] = []

  const flake = (y = -6): Flake => {
    const near = Math.random()
    return { x: Math.random() * (look?.width ?? 0), y, r: 0.7 + near * 1.5, fall: 17 + near * 34, sway: Math.random() * 7, vx: 0, vy: 0, out: false }
  }

  const settle = (p: Flake, was: number) => {
    for (const s of shelves) {
      if (p.x < s.left + 6 || p.x > s.right - 6 || was > s.top) continue
      const at = Math.floor((p.x - s.left) / EVERY)
      if (p.y < s.top - (s.high[at] ?? 0)) continue
      for (let i = -4; i <= 4; i++) {
        if (at + i > 2 && at + i < s.high.length - 3) s.high[at + i] = Math.min(HIGHEST, s.high[at + i] + p.r * 0.3 * Math.exp((-i * i) / 6))
      }
      p.out = true
      return
    }
  }

  const brush = (hand: Hand) => {
    const fast = Math.hypot(hand.vx, hand.vy)
    if (hand.there < 0.5 || fast < 60) return
    for (const s of shelves) {
      if (Math.abs(hand.y - s.top) > 26) continue
      const at = Math.floor((hand.x - s.left) / EVERY)
      for (let i = -7; i <= 7; i++) {
        if (!(s.high[at + i] > 0.3)) continue
        s.high[at + i] *= 0.55
        const free = Math.random() < 0.3 && flakes.find((p) => p.out)
        if (free) Object.assign(free, flake(s.top - 5), { x: hand.x + i * EVERY, vx: hand.vx * 0.9 + i * 12, vy: -70 - Math.random() * 60 })
      }
    }
  }

  const fall = (dt: number, hand: Hand) => {
    const { width, height } = look!
    for (const p of flakes) {
      if (p.out) {
        if (Math.random() < dt * 0.7) Object.assign(p, flake())
        continue
      }
      const dx = p.x - hand.x
      const dy = p.y - hand.y
      const far = Math.hypot(dx, dy) || 1
      const blown = hand.there * Math.exp(-(far * far) / 9000)
      p.vx += (blown * (hand.vx * 2.2 + (dx / far) * 320) - p.vx * 1.9) * dt
      p.vy += (blown * (hand.vy * 1.6 + (dy / far) * 220) - p.vy * 1.9) * dt
      const was = p.y
      p.sway += dt
      p.x += (Math.sin(p.sway) * 9 + p.vx) * dt
      p.y += (p.fall + p.vy) * dt
      settle(p, was)
      if (p.y > height + 8 || p.x < -20 || p.x > width + 20) p.out = true
    }
    brush(hand)
  }

  const paint = ({ width, height, ink: words, dark, quiet }: Look) => {
    g.clearRect(0, 0, width, height)
    g.fillStyle = hex(dark ? words : mix(words, COLD, 0.9))
    for (const p of flakes) {
      if (p.out) continue
      g.globalAlpha = (0.28 + p.r * 0.2) * seen(p.x, p.y, quiet)
      g.beginPath()
      g.arc(p.x, p.y, p.r, 0, 7)
      g.fill()
    }
    g.globalAlpha = dark ? 0.82 : 0.5
    for (const s of shelves) {
      g.beginPath()
      g.moveTo(s.left + 6, s.top + 1)
      for (let i = 2; i < s.high.length - 2; i++) g.lineTo(s.left + i * EVERY, s.top + 1 - s.high[i])
      g.lineTo(s.right - 6, s.top + 1)
      g.fill()
    }
  }

  return {
    idle: 33,
    moving: 16,
    ready: () => true,
    lay(next) {
      const had = look
      look = next
      const ratio = Math.min(2, devicePixelRatio)
      if (had?.width !== next.width || had.height !== next.height) {
        canvas.width = Math.round(next.width * ratio)
        canvas.height = Math.round(next.height * ratio)
        g.setTransform(ratio, 0, 0, ratio, 0, 0)
        const many = Math.min(MOST, Math.round((next.width * next.height) / 3800))
        flakes = Array.from({ length: many }, (_, i) => flakes[i] ?? flake(Math.random() * next.height))
      }
      // What lay on a thing stays on it where the page moved it.
      shelves = next.shelves.map((box, i) => {
        const long = Math.max(0, Math.floor((box.right - box.left) / EVERY))
        const was = shelves[i]?.high
        return { ...box, high: was?.length === long ? was : new Float32Array(long) }
      })
    },
    draw(dt, hand) {
      if (!look) return
      fall(dt, hand)
      paint(look)
    },
    ease: () => false,
    rest() {
      canvas.width = canvas.height = 1
      look = null
      flakes = []
      shelves = []
    },
    end() {},
  }
}
