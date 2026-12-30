// hues.js: colours as numbers: what a colour of CSS comes to, however it is written, how far two of them are apart for the eye,
// and how well one can be read on another. #fff, #ffffff, white and rgb(255 255 255) are one colour here.

const NAMES = new Map()
// Each name with its six digits, the ones after the other.
const LIST =
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
for (const [, name, digits] of LIST.matchAll(/([a-z]+) ([\da-f]{6})/g)) NAMES.set(name, digits)
export const colourNames = () => [...NAMES.keys()]

// ---- what is written, as [red, green, blue, how solid], 0 to 255 and 0 to 1

const within = (n, least, most) => Math.min(most, Math.max(least, n))
// part reads one number of a colour: whole is what 100 % of it is.
function part(text, whole = 1) {
  if (text === 'none') return 0
  const n = parseFloat(text)
  return /%$/.test(text) ? (n / 100) * whole : n
}
const angle = (text) => part(text) * ({ turn: 360, rad: 180 / Math.PI, grad: 0.9 }[/[a-z]+$/.exec(text)?.[0]] ?? 1)

const toLinear = (c) => (Math.abs(c) <= 0.04045 ? c / 12.92 : Math.sign(c) * ((Math.abs(c) + 0.055) / 1.055) ** 2.4)
const toGamma = (c) => (Math.abs(c) <= 0.0031308 ? c * 12.92 : Math.sign(c) * (1.055 * Math.abs(c) ** (1 / 2.4) - 0.055))
const ofLinear = (rgb) => rgb.map((c) => within(toGamma(c), 0, 1) * 255)

function fromHsl(h, s, l) {
  const at = (n) => {
    const k = (((n + h / 30) % 12) + 12) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [at(0), at(8), at(4)].map((c) => within(c, 0, 1) * 255)
}
function fromOklab(L, a, b) {
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((n) => n ** 3)
  return ofLinear([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s])
}
function fromLab(L, a, b) {
  const y = (L + 16) / 116
  const back = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27))
  const [X, Y, Z] = [back(y + a / 500) * 0.9642956764, back(y), back(y - b / 200) * 0.8251046025]
  return ofLinear([3.1341359569 * X - 1.6173863321 * Y - 0.4906619462 * Z, -0.978795502 * X + 1.9162543774 * Y + 0.0334427396 * Z, 0.0719553799 * X - 0.2289768264 * Y + 1.4053860351 * Z])
}
const round = (h) => [Math.cos((h * Math.PI) / 180), Math.sin((h * Math.PI) / 180)]

const FROM = {
  rgb: (r, g, b) => [r, g, b].map((c) => within(part(c, 255), 0, 255)),
  hsl: (h, s, l) => fromHsl(angle(h), within(part(s, 100) / 100, 0, 1), within(part(l, 100) / 100, 0, 1)),
  hwb: (h, w, b) => {
    const [white, black] = [part(w, 100) / 100, part(b, 100) / 100]
    if (white + black >= 1) return Array(3).fill((white / (white + black)) * 255)
    return fromHsl(angle(h), 1, 0.5).map((c) => c * (1 - white - black) + white * 255)
  },
  oklab: (L, a, b) => fromOklab(part(L), part(a, 0.4), part(b, 0.4)),
  oklch: (L, c, h) => fromOklab(part(L), ...round(angle(h)).map((n) => n * part(c, 0.4))),
  lab: (L, a, b) => fromLab(part(L, 100), part(a, 125), part(b, 125)),
  lch: (L, c, h) => fromLab(part(L, 100), ...round(angle(h)).map((n) => n * part(c, 150))),
}

// read gives a colour of CSS as numbers, null for what is none, or one that only a browser can work out, such as color-mix().
export function read(text) {
  const said = String(text ?? '').trim().toLowerCase()
  const digits = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(said)?.[1] ?? NAMES.get(said)
  if (digits) {
    const pairs = digits.length < 5 ? [...digits].map((one) => one + one) : digits.match(/../g)
    const [r, g, b, a = 255] = pairs.map((pair) => parseInt(pair, 16))
    return [r, g, b, a / 255]
  }
  if (said === 'transparent') return [0, 0, 0, 0]
  const [, name, inner] = /^(rgb|hsl|hwb|oklab|oklch|lab|lch)a?\(([^()]*)\)$/.exec(said) ?? []
  if (!name) return null
  const parts = inner.split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3 || parts.length > 4 || parts.some((one) => !/^(none|[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(%|deg|turn|rad|grad)?)$/.test(one))) return null
  return [...FROM[name](...parts), parts[3] === undefined ? 1 : within(part(parts[3]), 0, 1)]
}

// ---- how two of them are to the eye

// oklab is a colour by how light it is and which way it leans: in these numbers what looks as far apart is as far apart.
export function oklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map((c) => toLinear(c / 255))
  const [l, m, s] = [0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B, 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B, 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B].map(Math.cbrt)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

// far is how far two colours are apart: 0 for the same one, 1 from black to white.
export function far(a, b) {
  if (a[3] < 0.004 && b[3] < 0.004) return 0
  const [x, y] = [oklab(a), oklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2], a[3] - b[3])
}
export const SAME = 0.004 // apart: two ways to write one colour, rounded
export const NEAR = 0.02 // apart: nobody sees which of the two it is

// over is one colour laid on another.
export function over(top, under) {
  const solid = top[3] + under[3] * (1 - top[3])
  return solid ? [...[0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / solid), solid] : [0, 0, 0, 0]
}
const light = (rgb) => {
  const [r, g, b] = rgb.map((c) => toLinear(c / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// contrast is how far apart two colours are as WCAG counts it, from 1 to 21.
export function contrast(a, b) {
  const [x, y] = [light(a), light(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
