// Molten metal that cools, set in letters. The pointer warms it: there it opens and glows, runs thin and follows, while the
// cold rest is thick and hardly moves. What glows throws its light over the dark metal beside it and over what stands on the
// page; a press is a blow that sends sparks. The processor draws all of it (metal.ts has the metal, letters.ts the letters), so
// it looks the same with any graphics card, and with none. It needs nothing of the page, which goes on beside it (molten.ts).
import type { Hand, Look, Place, Rgb } from './effect'
import { letters, type Letters, type Piece, type Signs } from './letters'
import { AWAY, cellsOf, clamp, metal, mix, noise, smooth, type Metal } from './metal'

export const SHINE_SIZE = { width: 64, height: 40 } // the light on what stands on the page, as a tiny picture

const FAINT = 2 // of 255: light that changed by less is the same
const ACROSS = 2 // parts of a letter that are looked at
const DOWN = 3
const BAND = 6 // lines of letters that are set anew together: every second band with each picture
const COLD = 0.04
const SPARKS_MOST = 220

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  left: number // seconds
}

// Curves are read from tables, which is quicker than to reckon them for every part of every letter.
const STEPS = 512
const table = (make: (x: number) => number, from = 0, to = 1) => Float32Array.from({ length: STEPS + 1 }, (_, i) => make(from + ((to - from) * i) / STEPS))
const step = (x: number) => (x <= 0 ? 0 : x >= 1 ? STEPS : (x * STEPS) | 0)
// the colour of iron by its heat: black, cherry, orange, straw, white
const HOTTEST = 1.1
const GLOW: readonly (readonly [from: number, to: number, colour: Rgb])[] = [
  [0.04, 0.2, [0.17, 0.018, 0.008]],
  [0.18, 0.4, [0.56, 0.085, 0.02]],
  [0.38, 0.62, [0.96, 0.29, 0.045]],
  [0.6, 0.82, [1, 0.57, 0.15]],
  [0.8, 1.08, [1, 0.88, 0.56]],
]
// and on a light page, where it is dark before it is bright
const BODY: typeof GLOW = [
  [0.2, 0.46, [0.93, 0.33, 0.09]],
  [0.46, 0.74, [1, 0.62, 0.2]],
  [0.74, 1.04, [1, 0.8, 0.42]],
]
const byPart = (make: (part: number) => Float32Array) => [make(0), make(1), make(2)] as const
const heated = (steps: typeof GLOW, cold: Rgb) => byPart((part) => table((t) => steps.reduce((c, [from, to, colour]) => mix(c, colour[part], smooth(from, to, t)), cold[part]), 0, HOTTEST))
const glow = heated(GLOW, [0, 0, 0])
const body = heated(BODY, [0.5, 0.11, 0.05])
const WHITE: Rgb = [1, 0.93, 0.78] // the head of a spark
const DAY: Rgb = [1, 0.9, 0.74] // light on a light page, on its ground
const FALLS: Rgb = [1, 0.72, 0.42] // and on its letters
const warmth = byPart((part) => table((l) => mix([1, 0.25, 0.055][part], [1, 0.52, 0.19][part], smooth(0.05, 0.95, l))))

// two lamps, mirrored in the folds: by where a fold looks, from -WIDEST to WIDEST
const WIDEST = 1.2
const strip = (x: number, mid: number, wide: number) => Math.exp(-(((x - mid) / wide) ** 2))
const lamps = table((a) => strip(a, -0.52, 0.075) + 0.5 * strip(a, 0.34, 0.18), -WIDEST, WIDEST)
const melts = table((t) => smooth(0.34, 0.92, t))
const edges = table((t) => mix(1.03, 0.22, smooth(0.06, 0.92, t)))
const opens = table((t) => t * 0.74 + 0.2 * smooth(0.06, 0.3, t))
const stirs = table((t) => smooth(0.2, 0.7, t))

// Size is what the letters are set on, as the page says it (molten.ts).
export interface Size {
  n: number // another one for each size
  across: number // letters
  down: number
  wide: number // a letter, in the dots of the picture
  high: number
  ratio: number // dots to a pixel of the window
  unit: number // pixels of the window to one of the metal's
}

// Picture is the next one: no more of it than what changed.
export interface Picture {
  n: number // of its size
  pieces: Piece[]
  dots: Uint8ClampedArray<ArrayBuffer> // theirs, one piece after the other
  light: Uint8ClampedArray<ArrayBuffer> | null // what falls on the page now, where that is another than before
}

export interface Cast {
  lay(look: Look, size: Size, signs: Signs): void // signs are as large as the letters of this size
  draw(dt: number, hand: Hand, strikes: readonly Place[], spare?: ArrayBuffer | null): Picture | null // spare is room that is free again
  ease(): void // no light on the page from now on
  rest(): void
}

export function cast(): Cast {
  let look: Look | null = null
  let set: Size | null = null
  let page: Letters | null = null
  let iron: Metal | null = null
  let one = { wide: 1, high: 1 } // a letter, in the metal's pixels
  let seen = new Float32Array() // how much is seen at each letter: words have their place to themselves
  let grain = new Float32Array() // no two parts of letters take the ink alike
  let columns: Steps = stepsOf(0, 1, 2)
  let rows = columns
  let tall = new Float32Array() // for each part of a letter: how high the metal is there,
  let skin = new Float32Array() // where its skin opens first,
  let warm = new Float32Array() // how warm it is,
  let stir = new Float32Array() // what moves in it,
  let flying = new Float32Array() // and how hot a spark over it
  let plain = false // no light on the page
  let whole = true // the next picture is all new
  let turn = 0 // which bands it has
  let sparks: Spark[] = []
  const shining = new Uint8ClampedArray(SHINE_SIZE.width * SHINE_SIZE.height * 4)
  const shone = new Uint8ClampedArray(shining.length) // as the page has it

  const lay = (next: Look, size: Size, signs: Signs) => {
    look = next
    whole = true
    if (!page || size.n !== set?.n) {
      set = size
      const { across, down, wide, high, ratio, unit } = size
      page = letters(signs, across, down, wide, high)
      one = { wide: wide / ratio / unit, high: high / ratio / unit }
      const room = [across * one.wide, down * one.high] as const
      if (!iron || iron.wide !== cellsOf(room[0]) || iron.high !== cellsOf(room[1])) {
        iron = metal(...room)
        // It was hot a while ago.
        for (let i = 0; i < 20; i++) iron.step(0.24, { x: AWAY, y: AWAY, wasX: AWAY, wasY: AWAY, there: 0 }, [])
      }
      columns = stepsOf(across * ACROSS, one.wide / ACROSS / iron.cell, iron.wide)
      rows = stepsOf(down * DOWN, one.high / DOWN / iron.cell, iron.high)
      const parts = across * down * ACROSS * DOWN
      ;[tall, skin, warm, stir, flying] = Array.from({ length: 5 }, () => new Float32Array(parts))
      grain = Float32Array.from({ length: parts }, () => 0.7 + Math.random() * 0.6)
      seen = new Float32Array(across * down)
    }
    const { across, unit } = size
    for (let i = 0; i < seen.length; i++) seen[i] = clearing(next, ((i % across) + 0.5) * one.wide * unit, (Math.floor(i / across) + 0.5) * one.high * unit)
  }

  // spread reads the metal's cells for every part of every letter, in some of their lines.
  let line: Float32Array[] = []
  const spread = ({ wide, foldX, foldY, seamX, seamY, fine, live, heat }: Metal, first: number, last: number) => {
    const from = [foldX, foldY, seamX, seamY, fine, live, heat]
    if (line[0]?.length !== wide) line = from.map(() => new Float32Array(wide))
    const [fx, fy, sx, sy, fi, li, he] = line
    for (let y = first, o = first * columns.long; y < last; y++) {
      const above = rows.cell[y] * wide
      const by = rows.by[y]
      for (let k = 0; k < from.length; k++) {
        const [sheet, to] = [from[k], line[k]]
        for (let x = 0; x < wide; x++) to[x] = sheet[above + x] + (sheet[above + wide + x] - sheet[above + x]) * by
      }
      for (let x = 0; x < columns.long; x++, o++) {
        const i = columns.cell[x]
        const b = columns.by[x]
        const px = fx[i] + (fx[i + 1] - fx[i]) * b
        const py = fy[i] + (fy[i + 1] - fy[i]) * b
        const t = he[i] + (he[i + 1] - he[i]) * b
        const f = fi[i] + (fi[i + 1] - fi[i]) * b
        const s = li[i] + (li[i + 1] - li[i]) * b
        const melt = melts[step(t)]
        const folds = noise(px, py) + 0.34 * noise(px * 2.03 + 7.1, py * 2.03 + 7.1)
        // Where it is cold its skin is shut.
        const seam = t < COLD ? 0.62 : 1 - Math.abs(noise(sx[i] + (sx[i + 1] - sx[i]) * b, sy[i] + (sy[i + 1] - sy[i]) * b)) * 2.1
        skin[o] = 0.62 + (seam - 0.62) * (0.25 + 0.75 * f)
        tall[o] = folds * (1 - 0.45 * melt) * (0.5 + 0.5 * f) + f * s * 0.05 * melt - (seam > 0.8 ? f * (seam - 0.8) * 0.06 * (1 - melt) : 0)
        warm[o] = t
        stir[o] = s
      }
    }
  }

  // type finds the letter for each place, and its colour: the metal's own light where it is warm, and the light that falls on it
  // where it is not.
  const ink = new Float32Array(ACROSS * DOWN)
  const colour = new Float32Array(3)
  const ground = new Float32Array(3)
  const type = ({ wide, high, cell, heat, light, time }: Metal, { put }: Letters, { desk, ink: steel, hot, dark }: Look, first: number, last: number) => {
    const line = columns.long
    const across = line / ACROSS
    const deep = [3.75 / (one.wide / ACROSS), 3.75 / (one.high / DOWN)]
    const pale = [desk[0] * 0.89, desk[1] * 0.89, desk[2] * 0.89]
    for (let y = first, place = first * across; y < last; y++) {
      const cy = clamp((((y + 0.5) * one.high) / cell) | 0, 0, high - 1)
      const [up, under] = [Math.max(0, cy - 2) * wide, Math.min(high - 1, cy + 2) * wide]
      for (let x = 0; x < across; x++, place++) {
        const mid = y * DOWN * line + line + x * ACROSS
        const i = columns.cell[x * ACROSS + 1]
        const L = between(light, x * ACROSS + 1, y * DOWN + 1, wide)
        // where the light comes from
        let dx = light[cy * wide + Math.min(wide - 1, i + 2)] - light[cy * wide + Math.max(0, i - 2)]
        let dy = light[up + i] - light[under + i]
        const far = 1.15 / (Math.sqrt(dx * dx + dy * dy) + 0.01)
        dx *= far
        dy *= far
        const dz = 1 / Math.sqrt(dx * dx + dy * dy + 0.16)
        const words = seen[place]
        let top = 0
        let own = 0
        let lamp = 0
        let fell = 0
        let steely = 0
        let near = 0
        let mirrored = 0
        let spark = 0
        const lone = L < 0.01 // nothing hot is near
        for (let part = 0; part < 6; part++) {
          const sx = x * ACROSS + (part & 1)
          const sy = y * DOWN + (part >> 1)
          const o = sy * line + sx
          const t = warm[o]
          let gx = (tall[sx < line - 1 ? o + 1 : o] - tall[sx ? o - 1 : o]) * deep[0]
          let gy = (tall[sy ? o - line : o] - tall[sy < rows.long - 1 ? o + line : o]) * deep[1]
          const steep = 23 / (1 + Math.sqrt(gx * gx + gy * gy) * 9)
          gx *= -steep
          gy *= -steep
          const nz = 1 / Math.sqrt(1 + gx * gx + gy * gy)
          const rx = 2 * nz * nz * gx
          const ry = 2 * nz * nz * gy
          const rz = 2 * nz * nz - 1
          const lit = lamps[step((rx * 0.55 - ry * 0.85 + WIDEST) / (2 * WIDEST))]
          const sky = 0.5 + 0.5 * ry
          const at = step(t)
          const melt = melts[at]
          const edge = edges[at]
          const open = t < COLD ? 0 : smooth(edge - 0.05 - melt * 0.22, edge + 0.04 + melt * 0.2, skin[o] + stir[o] * 0.12)
          const dull = t * 0.66 - 0.05
          const mine = dull + (opens[at] + (skin[o] - 0.7) * 0.16 - dull) * open + (stir[o] * 0.2 + tall[o] * 0.22 - 0.02) * stirs[at]
          const face = Math.max(0, (gx * dx + gy * dy + 0.4) * nz * dz)
          const back = Math.max(0, (rx * dx + ry * dy + rz * 0.4) * dz)
          const gloss = back * back * back * back * back * back * back
          const cold = 1 - melt
          let v: number
          if (dark) {
            const falls = L * (face * face * 0.95 + gloss * 1.25 + lit * 0.4 + 0.09) * cold
            const metal = (lit * (0.07 - 0.04 * melt) + sky * sky * 0.02) * (1 - 0.45 * melt)
            const mx = clamp((columns.at[sx] + (rx * 90) / cell) | 0, 0, wide - 1)
            const my = clamp((rows.at[sy] - (ry * 90) / cell) | 0, 0, high - 1)
            const beside = lone ? 0 : heat[my * wide + mx] * 0.92
            const mirror = (0.08 + 0.6 * lit + 0.16 * sky) * (1 - open) * cold
            const bright = glow[0][step(mine / HOTTEST)] * (0.8 + 0.3 * nz) + lit * 0.22 * melt * t + falls + metal + glow[0][step(beside / HOTTEST)] * mirror
            v = Math.sqrt(clamp(bright * 1.15))
            if (v > top) {
              top = v
              own = mine
              lamp = lit * 0.22 * melt * t
              fell = falls
              steely = metal
              near = beside
              mirrored = mirror
            }
          } else {
            const shade = (1 - sky) * 0.075 + 0.06 * smooth(0.1, 0.75, Math.sqrt(rx * rx + ry * ry)) * (1 - lit)
            const heats = smooth(0.12, 0.3, mine) * (smooth(0.1, 0.5, t) * 0.55 * (1 - open) + open)
            const falls = clamp(L * (face * face * 1.5 + gloss * 1.1 + 0.3), 0, 0.92) * (1 - heats)
            const green = (1 - pale[1]) * lit * 0.42 - shade
            const red = heats * (0.75 - body[2][step(mine / HOTTEST)] * 0.6)
            v = clamp(Math.abs(green * (1 - heats)) * 2.3 + red * 1.5 + falls * 0.24)
            if (v > top) {
              top = v
              own = mine
              lamp = lit
              fell = falls
              steely = green
              near = heats
            }
          }
          const s = flying[o]
          if (s > spark) spark = s
          ink[part] = s > v ? s : v
        }
        if (spark > top) top = spark
        // What is brightest at a place has the letter: the rest of it is drawn back.
        const clear = smooth(0.15, 0.9, words) * 0.93
        const wavers = 0.22 * noise(x * 0.23 + time * 0.35, y * 0.23)
        for (let part = 0; part < 6; part++) {
          const v = ink[part]
          ink[part] = top > 0.001 ? ((v * v) / top) * clear * (grain[place * 6 + part] + wavers) : 0
        }
        const t = warm[mid]
        const mine = step(own / HOTTEST)
        const beneath = step((t * 0.8) / HOTTEST)
        const beside = step(near / HOTTEST)
        const falls = step(L)
        if (dark) {
          let most = 0.001
          for (let k = 0; k < 3; k++) {
            const c = glow[k][mine] + warmth[k][falls] * fell + steel[k] * steely + glow[k][beside] * mirrored + lamp * (1 - 0.22 * k)
            colour[k] = c
            if (c > most) most = c
          }
          const by = ((0.1 + 0.95 * Math.min(1, most) ** 0.62) * (0.45 + 0.55 * words) * 255) / most
          for (let k = 0; k < 3; k++) {
            colour[k] = Math.min(255, colour[k] * by)
            ground[k] = Math.min(255, (desk[k] * 0.66 + (warmth[k][falls] * L * 0.05 + glow[k][beneath] * 0.13) * (0.4 + 0.6 * words)) * 255)
          }
        } else {
          for (let k = 0; k < 3; k++) {
            const cool = pale[k] + steely * (1 - steel[k] * 0.2) * 3
            const c = mix(mix(cool, FALLS[k], fell * 0.7), body[k][mine] + lamp * 0.1, near)
            colour[k] = clamp(c) * 255
            const under = mix(mix(desk[k] * 0.89, body[k][beneath], smooth(0.15, 0.5, t)), DAY[k], clamp(L * 0.5) * (1 - t))
            ground[k] = mix(desk[k] * 0.93, under, 0.2 + 0.2 * clamp(L)) * 255
          }
        }
        if (spark > 0.05) for (let k = 0; k < 3; k++) colour[k] = mix(colour[k], mix(hot[k], WHITE[k], dark ? smooth(0.45, 1, spark) : 0) * 255, smooth(0.05, 0.4, spark))
        put(place, ink, colour, ground)
      }
    }
  }
  // between reads the cells at a part of a letter.
  const between = (from: Float32Array, x: number, y: number, wide: number) => {
    const o = rows.cell[y] * wide + columns.cell[x]
    const b = columns.by[x]
    const over = from[o] + (from[o + 1] - from[o]) * b
    return over + (from[o + wide] + (from[o + wide + 1] - from[o + wide]) * b - over) * rows.by[y]
  }

  // The light that falls on what stands on the page: what it adds on a dark page, and how it tints a light one.
  const throwLight = ({ wide, high, light }: Metal, dark: boolean) => {
    const { width, height } = SHINE_SIZE
    for (let y = 0, o = 0; y < height; y++) {
      for (let x = 0; x < width; x++, o += 4) {
        const fell = light[Math.min(high - 1, ((y + 0.5) * high) / height | 0) * wide + Math.min(wide - 1, ((x + 0.5) * wide) / width | 0)]
        const l = fell / (1 + fell * 0.5)
        const [r, g, b] = dark ? warmth.map((part) => part[step(l)] * l * 0.3) : [0.3, 0.237, 0.174].map((part) => part * Math.min(1, l * 0.8))
        const a = Math.max(r, g, b, 1e-3)
        shining[o] = (r / a) * 255
        shining[o + 1] = (g / a) * 255
        shining[o + 2] = (b / a) * 255
        shining[o + 3] = a * 255
      }
    }
    // While nobody moves it changes so little that nobody sees it, but the window draws all that lies under it anew.
    for (let o = 0; o < shining.length; o++) {
      const a = o | 3
      if (Math.abs(shining[o] * shining[a] - shone[o] * shone[a]) <= FAINT * 255) continue
      shone.set(shining)
      return shining.slice()
    }
    return null
  }

  // Struck metal throws sparks, and so does a hand that is quick. They fall, and are gone in a second.
  const fly = ({ x, y }: Place, many: number, vx = 0, vy = 0) => {
    for (let i = 0; i < many && sparks.length < SPARKS_MOST; i++) {
      const way = -Math.PI * Math.random() * 1.16 + 0.25
      const fast = 140 + Math.random() ** 2 * 620
      sparks.push({ x, y, vx: Math.cos(way) * fast + vx * 0.35, vy: Math.sin(way) * fast + vy * 0.35 - 60, left: 0.35 + Math.random() * 0.65 })
    }
  }
  const age = (dt: number) => {
    for (const s of sparks) {
      const held = Math.exp(-dt * 1.1)
      s.left -= dt
      s.vx *= held
      s.vy += 980 * dt
      s.x += s.vx * dt
      s.y += s.vy * dt
    }
    sparks = sparks.filter((s) => s.left > 0 && s.y < rows.long * one.high)
    flying.fill(0)
    for (const s of sparks) {
      const fast = Math.hypot(s.vx, s.vy) || 1
      for (let back = 0; back < Math.min(40, 8 + fast * 0.05); back += 4) {
        const x = Math.floor(((s.x - (s.vx / fast) * back) / one.wide) * ACROSS)
        const y = Math.floor(((s.y - (s.vy / fast) * back) / one.high) * DOWN)
        if (x >= 0 && y >= 0 && x < columns.long && y < rows.long) flying[y * columns.long + x] = Math.max(flying[y * columns.long + x], Math.min(1, s.left * 2.2) * (1 - back / 60))
      }
    }
  }

  return {
    lay,
    draw(dt, hand, strikes, spare) {
      if (!look || !set || !page || !iron) return null
      // The metal counts in its own pixels.
      const { unit, n, down } = set
      const own = { x: hand.x / unit, y: hand.y / unit, wasX: hand.wasX / unit, wasY: hand.wasY / unit, there: hand.there }
      const struck = strikes.map(({ x, y }) => ({ x: x / unit, y: y / unit }))
      for (const at of struck) fly(at, 46)
      const far = Math.hypot(own.x - own.wasX, own.y - own.wasY)
      if (hand.there > 0.5 && far > 40 && Math.random() < 0.5) fly(own, far > 90 ? 2 : 1, ((own.x - own.wasX) / dt) * 0.5, ((own.y - own.wasY) / dt) * 0.5)
      age(dt)
      iron.step(dt, own, struck)
      iron.form()
      for (let first = whole ? 0 : turn * BAND; first < down; first += whole ? BAND : BAND * 2) {
        const last = Math.min(down, first + BAND)
        spread(iron, Math.max(0, first * DOWN - 1), Math.min(rows.long, last * DOWN + 1))
        type(iron, page, look, first, last)
      }
      whole = false
      turn = 1 - turn
      return { n, ...page.changed(spare), light: plain ? null : throwLight(iron, look.dark) }
    },
    ease: () => void (plain = true),
    rest: () => void (page = null),
  }
}

// Steps are the parts of the letters in one direction: where each is among the metal's cells.
interface Steps {
  long: number
  at: Float32Array // in cells
  cell: Int32Array // the cell before it
  by: Float32Array // and how far from that to the next
}
function stepsOf(long: number, one: number, cells: number): Steps {
  const at = Float32Array.from({ length: long }, (_, i) => (i + 0.5) * one)
  const between = at.map((x) => clamp(x - 0.5, 0, cells - 1.001))
  const cell = Int32Array.from(between)
  return { long, at, cell, by: between.map((x, i) => x - cell[i]) }
}

// clearing is how much of the metal is seen at a place of the window.
function clearing({ quiet }: Look, x: number, y: number): number {
  return quiet.reduce((least, { left, top, right, bottom, soft, least: to }) => {
    const away = Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0))
    return Math.min(least, mix(to, 1, smooth(0, soft, away)))
  }, 1)
}
