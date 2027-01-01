// model-picture-kit.js: pictures of heights for the tests of brushes: written as .png files of eight or sixteen bits, as another
// program writes them, and read as Model reads them.
import { deflateSync } from 'node:zlib'
import { chunk, joined, long4 } from '../../../extensions/model/out/film.js'
import { heightsOf } from '../../../extensions/model/geo/picture.js'

// pngOf is a grey picture as a file: at(u, v) is how light it is at a place from 0 to 1, whose v goes up; solid(u, v) how solid.
export function pngOf(width, height, at, { depth = 16, solid = null, laced = false } = {}) {
  const parts = [at, ...(solid ? [solid] : [])]
  const wide = (parts.length * depth) / 8
  const lines = []
  // A laced one goes over the picture seven times, finer each time.
  for (const [x0, y0, dx, dy] of laced ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]]) {
    for (let y = y0; y < height && x0 < width; y += dy) {
      const row = [0]
      for (let x = x0; x < width; x += dx) for (const one of parts) {
        const n = Math.min(1, Math.max(0, one((x + 0.5) / width, 1 - (y + 0.5) / height)))
        const whole = Math.round(n * (2 ** depth - 1))
        row.push(...(depth === 16 ? [whole >> 8, whole & 255] : [whole]))
      }
      lines.push(Uint8Array.from(row))
    }
  }
  const kind = [...long4(width), ...long4(height), depth, solid ? 4 : 0, 0, 0, laced ? 1 : 0]
  if (!wide) throw new Error('nothing in it')
  return joined([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', kind), chunk('IDAT', new Uint8Array(deflateSync(joined(lines)))), chunk('IEND', [])])
}

// palettePng is a picture of so many colours, three bytes each, and for each of its dots the number of one.
export const palettePng = (width, height, colours, numbers) => joined([
  Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', [...long4(width), ...long4(height), 8, 3, 0, 0, 0]),
  chunk('PLTE', colours.flat()),
  chunk('IDAT', new Uint8Array(deflateSync(Uint8Array.from(Array.from({ length: height }, (_, y) => [0, ...numbers.slice(y * width, (y + 1) * width)]).flat())))),
  chunk('IEND', []),
]) // prettier-ignore

export const picture = (at, { size = 256, high = size, ...how } = {}) => heightsOf({ bytes: pngOf(size, high, at, how) })

// dome is a soft hill in the middle, ring a thin wall round it at so much of its half width, and ramp gets lighter to the right.
export const dome = (u, v) => Math.max(0, 1 - 4 * ((u - 0.5) ** 2 + (v - 0.5) ** 2)) ** 2
export const ring = (far, wide = 0.05) => (u, v) => Math.exp(-(((Math.hypot(u - 0.5, v - 0.5) * 2 - far) / wide) ** 2))
export const ramp = (u) => u
// letter is an F, which is not the same in the mirror nor upside down.
export const letter = (u, v) => ((u > 0.2 && u < 0.35 && v > 0.1 && v < 0.9) || (u > 0.2 && u < 0.8 && v > 0.75 && v < 0.9) || (u > 0.2 && u < 0.6 && v > 0.45 && v < 0.58) ? 1 : 0)
