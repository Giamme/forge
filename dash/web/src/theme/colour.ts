// A colour as people see it, for working one out from another: OKLCH, whose lightness is even over the hues, so a
// hue can be turned without a text getting harder to read. Hex in and hex out: the tokens are written so, and the
// 3D stage and the terminals read them.

export interface Seen {
  l: number // lightness, 0 to 1
  c: number // colourfulness, 0 (grey) to about 0.3
  h: number // hue, 0 to 360
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

// parts are the red, green and blue of a hex colour (#rgb, #rgba, #rrggbb, #rrggbbaa), 0 to 1, or null for any other
// spelling. How see-through it is, is left out.
export function parts(colour: string): [number, number, number] | null {
  const digits = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(colour.trim())?.[1]
  if (!digits) return null
  const hex = digits.length < 6 ? [...digits].map((d) => d + d).join('') : digits
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
}

export function seen(colour: string): Seen | null {
  const rgb = parts(colour)
  if (!rgb) return null
  const [r, g, b] = rgb.map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, y),
    h: ((Math.atan2(y, a) * 180) / Math.PI + 360) % 360,
  }
}

function rgbOf({ l, c, h }: Seen): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ]
}

// hexOf is a colour in hex. One a screen cannot show loses colourfulness until it can, and keeps its lightness and hue.
export function hexOf(colour: Seen): string {
  const l = Math.min(1, Math.max(0, colour.l))
  let c = Math.max(0, colour.c)
  let rgb = rgbOf({ l, c, h: colour.h })
  for (let i = 0; i < 40 && c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005); i++) {
    c = c < 0.002 ? 0 : c * 0.92
    rgb = rgbOf({ l, c, h: colour.h })
  }
  const pair = (v: number) =>
    Math.round(encoded(Math.min(1, Math.max(0, v))) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${rgb.map(pair).join('')}`
}
