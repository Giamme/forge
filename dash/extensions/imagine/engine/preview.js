// preview.js: what a picture is becoming while the model still goes over it. The model works on 128 numbers for every 16
// by 16 pixels. What is noise in them after a step is taken out as the model itself would take it out if it went no
// further, and what is left becomes 2 by 2 dots of colour by a table (table.js), which the model's own decoder was asked
// for once: as good as a small picture of it, at no cost.
import { BIAS, SCALE, WEIGHTS } from './table.js'

const NUMBERS = 128
const DOTS = 12 // red, green and blue of 2 by 2 dots

// noises says how much of a picture is noise before each step, and after the last: the model's own schedule, for so many
// tokens (blocks of 16 by 16 pixels).
export function noises(tokens, steps) {
  const [far, near] = [0.00016927 * tokens + 0.45666666, 0.0000873809524 * tokens + 1.89833333]
  const slope = (far - near) / 190
  const shift = Math.exp(tokens > 4300 ? far : far + slope * (steps - 200))
  const at = Array.from({ length: steps }, (_, i) => 1 + (i * (1 / steps - 1)) / Math.max(1, steps - 1))
  return [...at.map((t) => shift / (shift + 1 / t - 1)), 0]
}

// Preview follows one picture: start holds the noise it is made from, by channel, as the library takes it.
export class Preview {
  constructor(start, { width, height, steps }) {
    Object.assign(this, { across: width / 16, down: height / 16 })
    this.noise = noises(this.across * this.down, steps)
    const tokens = this.across * this.down
    this.before = new Float32Array(start.length)
    for (let c = 0; c < NUMBERS; c++) for (let i = 0; i < tokens; i++) this.before[i * NUMBERS + c] = start[c * tokens + i]
  }

  // after answers the picture as it is after a step, {data (red, green, blue, 255), width, height}. now holds the
  // numbers after it, block by block.
  after(step, now) {
    const { across, down, before, noise } = this
    const ahead = noise[step + 1] / (noise[step] - noise[step + 1])
    const data = new Uint8ClampedArray(across * down * 4 * 4)
    for (let i = 0; i < across * down; i++) {
      const dots = Float32Array.from(BIAS)
      for (let c = 0; c < NUMBERS; c++) {
        const at = i * NUMBERS + c
        const clean = (now[at] + ahead * (now[at] - before[at])) * SCALE
        for (let d = 0; d < DOTS; d++) dots[d] += clean * WEIGHTS[c * DOTS + d]
      }
      const [x, y] = [(i % across) * 2, Math.floor(i / across) * 2]
      for (let d = 0; d < 4; d++) {
        const to = ((y + (d >> 1)) * across * 2 + x + (d & 1)) * 4
        data.set([dots[d * 3], dots[d * 3 + 1], dots[d * 3 + 2], 255], to)
      }
    }
    this.before = Float32Array.from(now)
    return { data, width: across * 2, height: down * 2 }
  }
}
