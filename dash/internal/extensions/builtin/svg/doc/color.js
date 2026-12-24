// color.js: colours as numbers, [red, green, blue, opacity] from 0 to 1, as a drawing writes them, and as an eye sees
// them: in OKLab, where two that lie as far apart look as different.

const NAMES = new Map(
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
    .split(/ (?=[a-z]+ [\da-f]{6})/)
    .map((pair) => pair.split(' ')),
)

const share = (text, whole = 1) => (text.endsWith('%') ? parseFloat(text) / 100 : parseFloat(text) / whole)
const within = (v) => Math.min(1, Math.max(0, v))
const fromHex = (hex) => (hex.length < 6 ? [...hex].map((c) => parseInt(c + c, 16)) : hex.match(/../g).map((two) => parseInt(two, 16))).map((v) => v / 255)

function fromHue(h, s, l) {
  const a = s * Math.min(l, 1 - l)
  return [0, 8, 4].map((n) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  })
}

// read takes a colour that a drawing writes; null for what is none by itself: none, currentColor, url(#…), var(…).
export function read(text) {
  const said = String(text ?? '').trim().toLowerCase()
  if (said === 'transparent') return [0, 0, 0, 0]
  const hex = NAMES.get(said) ?? /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(said)?.[1]
  if (hex) {
    const [r, g, b, a = 1] = fromHex(hex)
    return [r, g, b, a]
  }
  const [, name, inside] = /^(rgb|hsl|hwb|oklab|oklch)a?\(([^()]*)\)$/.exec(said) ?? []
  const v = inside?.split(/[\s,/]+/).filter(Boolean)
  if (!v || v.length < 3 || v.length > 4 || v.some((part) => Number.isNaN(parseFloat(part)))) return null
  const a = v[3] ? within(share(v[3])) : 1
  const angle = (part) => parseFloat(part)
  if (name === 'rgb') return [...v.slice(0, 3).map((part) => within(share(part, 255))), a]
  if (name === 'hsl') return [...fromHue(angle(v[0]), within(parseFloat(v[1]) / 100), within(parseFloat(v[2]) / 100)), a]
  if (name === 'hwb') {
    const [w, k] = [parseFloat(v[1]) / 100, parseFloat(v[2]) / 100]
    const rest = Math.max(0, 1 - w - k)
    return [...fromHue(angle(v[0]), 1, 0.5).map((c) => within(w + k > 1 ? w / (w + k) : c * rest + w)), a]
  }
  const wide = (part) => (part.endsWith('%') ? parseFloat(part) * 0.004 : parseFloat(part))
  if (name === 'oklab') return [...fromLab([share(v[0]), wide(v[1]), wide(v[2])]), a]
  const [c, turn] = [wide(v[1]), (angle(v[2]) * Math.PI) / 180]
  return [...fromLab([share(v[0]), c * Math.cos(turn), c * Math.sin(turn)]), a]
}

// write is a colour's shortest hex, without its opacity: a drawing says that apart (fill-opacity), for the programs
// that read no more.
export function write([r, g, b]) {
  const hex = [r, g, b].map((v) => Math.round(within(v) * 255).toString(16).padStart(2, '0')).join('')
  return `#${/^(.)\1(.)\2(.)\3$/.test(hex) ? hex[0] + hex[2] + hex[4] : hex}`
}

// ---- as an eye sees them

export const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const curved = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

export function toLab([r, g, b]) {
  const [x, y, z] = [linear(r), linear(g), linear(b)]
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z)
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z)
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

export function fromLab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => within(curved(Math.max(0, v))))
}

// apart is how different two colours look, from 0 to about 1; under 0.02 they look the same.
export function apart(one, other) {
  const [a, b] = [toLab(one), toLab(other)]
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

// contrast is how well one can be read on the other, 1 to 21, as WCAG counts it.
export function contrast(one, other) {
  const light = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b) + 0.05
  const [a, b] = [light(one), light(other)]
  return Math.max(a, b) / Math.min(a, b)
}
