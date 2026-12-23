// preview.js: what a picture is becoming while the model still goes over it. The model works on 128 numbers for every 16
// by 16 pixels: 32 for each of 2 by 2 dots. What is noise in them after a step is taken out as the model itself would take
// it out if it went no further. What is left becomes a dot's colour by a table (table.js), from the dot's own numbers and
// those of the four dots beside it: as good as a small picture of it, at no cost.
import { BIAS, SCALE, WEIGHTS } from './table.js'

const NUMBERS = 128 // of one block of 16 by 16 pixels
const CHANNELS = 32 // of one dot
const PLACES = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]] // the dot itself, the ones above and below, left and right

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
    const tokens = this.across * this.down
    this.noise = noises(tokens, steps)
    this.before = new Float32Array(start.length)
    for (let c = 0; c < NUMBERS; c++) for (let i = 0; i < tokens; i++) this.before[i * NUMBERS + c] = start[c * tokens + i]
  }

  // after answers the picture as it is after a step, {data (red, green, blue, 255), width, height}. now holds the
  // numbers after it, block by block.
  after(step, now) {
    const { across, before, noise } = this
    const [width, height] = [across * 2, this.down * 2]
    const ahead = noise[step + 1] / (noise[step] - noise[step + 1])
    // at is where a dot's first number is; the next of its 32 are four further each.
    const at = (x, y) => ((y >> 1) * across + (x >> 1)) * NUMBERS + (y & 1) * 2 + (x & 1)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let [red, green, blue] = BIAS
        for (let p = 0; p < PLACES.length; p++) {
          const from = at(Math.min(width - 1, Math.max(0, x + PLACES[p][0])), Math.min(height - 1, Math.max(0, y + PLACES[p][1])))
          for (let c = 0; c < CHANNELS; c++) {
            const one = now[from + c * 4]
            const clean = (one + ahead * (one - before[from + c * 4])) * SCALE
            const weights = (p * CHANNELS + c) * 3
            red += clean * WEIGHTS[weights]
            green += clean * WEIGHTS[weights + 1]
            blue += clean * WEIGHTS[weights + 2]
          }
        }
        data.set([red, green, blue, 255], (y * width + x) * 4)
      }
    }
    this.before = Float32Array.from(now)
    return { data, width, height }
  }
}
