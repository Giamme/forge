// shade.js: a colour as CSS says it, in any of its forms, #2f5fd0, white, oklch(0.55 0.17 262) or the bare 220 63% 50% of a
// token that stands in hsl(): read to numbers, compared with another one, and said again in the form that one has.
import { split } from './css.js'

const NAMES = new Map(
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
    .split(/ (?=[a-z]+ [\da-f]{6})/)
    .map((pair) => pair.split(' ')),
)

export const colourNames = () => [...NAMES.keys()]

// ---- numbers

const times = (matrix, [x, y, z]) => matrix.map(([a, b, c]) => a * x + b * y + c * z)
// back is the matrix that takes back what another does.
function back([[a, b, c], [d, e, f], [g, h, i]]) {
  const of = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  return [
    [e * i - f * h, c * h - b * i, b * f - c * e],
    [f * g - d * i, a * i - c * g, c * d - a * f],
    [d * h - e * g, b * g - a * h, a * e - b * d],
  ].map((row) => row.map((n) => n / of))
}

// Every space is told to and from XYZ under D65, as css-color-4 has it: `light` takes a number of a colour to light, `dark`
// takes it back, and a matrix brings the three to XYZ.
const signed = (v, make) => Math.sign(v) * make(Math.abs(v))
const SRGB = { light: (v) => signed(v, (n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)), dark: (v) => signed(v, (n) => (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055)) }
const A98 = { light: (v) => signed(v, (n) => n ** (563 / 256)), dark: (v) => signed(v, (n) => n ** (256 / 563)) }
const PROPHOTO = { light: (v) => signed(v, (n) => (n <= 16 / 512 ? n / 16 : n ** 1.8)), dark: (v) => signed(v, (n) => (n >= 1 / 512 ? n ** (1 / 1.8) : 16 * n)) }
const [A, B] = [1.09929682680944, 0.018053968510807]
const REC2020 = { light: (v) => signed(v, (n) => (n < B * 4.5 ? n / 4.5 : ((n + A - 1) / A) ** (1 / 0.45))), dark: (v) => signed(v, (n) => (n > B ? A * n ** 0.45 - (A - 1) : 4.5 * n)) }
const LINEAR = { light: (v) => v, dark: (v) => v }

// lightOf is a part of an sRGB colour, 0 to 1, as light.
export const lightOf = SRGB.light

const OF_SRGB = [[506752 / 1228815, 87881 / 245763, 12673 / 70218], [87098 / 409605, 175762 / 245763, 12673 / 175545], [7918 / 409605, 87881 / 737289, 1001167 / 1053270]]
const OF_P3 = [[608311 / 1250200, 189793 / 714400, 198249 / 1000160], [35783 / 156275, 247089 / 357200, 198249 / 2500400], [0, 32229 / 714400, 5220557 / 5000800]]
const OF_A98 = [[573536 / 994567, 263643 / 1420810, 187206 / 994567], [591459 / 1989134, 6239551 / 9945670, 374412 / 4972835], [53769 / 1989134, 351524 / 4972835, 4929758 / 4972835]]
const OF_REC2020 = [[63426534 / 99577255, 20160776 / 139408157, 47086771 / 278816314], [26158966 / 99577255, 472592308 / 697040785, 8267143 / 139408157], [0, 19567812 / 697040785, 295819943 / 278816314]]
const OF_PROPHOTO = [[0.7977666449006423, 0.13518129740053308, 0.0313477341283922], [0.2880748288194013, 0.711835234241873, 0.00008993693872564], [0, 0, 0.8251046025104602]] // to XYZ under D50
const TO_D65 = [[0.955473421488075, -0.02309845494876471, 0.06325924320057072], [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323], [0.012314014864481998, -0.020507649298898964, 1.330365926242124]]
const TO_D50 = back(TO_D65)
const ONE = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

const LMS = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]] // of linear sRGB
const OKLAB = [[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]]
const [FROM_XYZ, FROM_LMS, FROM_OKLAB] = [OF_SRGB, LMS, OKLAB].map(back)

// oklabOf is a colour of sRGB, its parts from 0 to 1, by how light it is and which way it leans: in these numbers what looks as far
// apart is as far apart.
export const oklabOf = (rgb) => times(OKLAB, times(LMS, rgb.map(SRGB.light)).map(Math.cbrt))

const WHITE = [0.3457 / 0.3585, 1, (1 - 0.3457 - 0.3585) / 0.3585] // D50
const [KAPPA, EPSILON] = [24389 / 27, 216 / 24389]

const grid = (matrix, { light, dark }, under = ONE, over = ONE) => {
  const undone = back(matrix)
  return { in: (parts) => times(under, times(matrix, parts.map(light))), out: (xyz) => times(undone, times(over, xyz)).map(dark) }
}
const lab = {
  in: ([L, a, b]) => {
    const y = (L + 16) / 116
    const cube = (v) => (v ** 3 > EPSILON ? v ** 3 : (116 * v - 16) / KAPPA)
    return times(TO_D65, [cube(a / 500 + y) * WHITE[0], (L > KAPPA * EPSILON ? y ** 3 : L / KAPPA) * WHITE[1], cube(y - b / 200) * WHITE[2]])
  },
  out: (xyz) => {
    const [x, y, z] = times(TO_D50, xyz).map((v, i) => v / WHITE[i]).map((v) => (v > EPSILON ? Math.cbrt(v) : (KAPPA * v + 16) / 116))
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
  },
}
const oklab = {
  in: (parts) => times(OF_SRGB, times(FROM_LMS, times(FROM_OKLAB, parts).map((v) => v ** 3))),
  out: (xyz) => times(OKLAB, times(LMS, times(FROM_XYZ, xyz)).map(Math.cbrt)),
}
// turned is a space told by how far a colour is from grey, and which way.
const turned = (space, grey) => ({
  in: ([L, c, h]) => space.in([L, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]),
  out: (xyz) => {
    const [L, a, b] = space.out(xyz)
    const c = Math.hypot(a, b)
    return [L, c, c < grey ? 0 : angle((Math.atan2(b, a) * 180) / Math.PI)]
  },
})
const srgb = grid(OF_SRGB, SRGB)

const angle = (h) => ((h % 360) + 360) % 360
const hueOf = ([r, g, b]) => {
  const most = Math.max(r, g, b)
  const span = most - Math.min(r, g, b)
  if (span < 1e-6) return 0
  return angle(60 * (most === r ? (g - b) / span : most === g ? (b - r) / span + 2 : (r - g) / span + 4))
}
const ofHue = (h, s, l) => {
  const by = s * Math.min(l, 1 - l)
  return [0, 8, 4].map((n) => {
    const k = (n + angle(h) / 30) % 12
    return l - by * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  })
}
const hsl = {
  in: ([h, s, l]) => srgb.in(ofHue(h, s / 100, l / 100)),
  out: (xyz) => {
    const rgb = srgb.out(xyz)
    const [most, least] = [Math.max(...rgb), Math.min(...rgb)]
    const [l, span] = [(most + least) / 2, most - least]
    return [hueOf(rgb), span < 1e-6 || l <= 0 || l >= 1 ? 0 : (span / (1 - Math.abs(2 * l - 1))) * 100, l * 100]
  },
}
const hwb = {
  in: ([h, w, k]) => {
    const all = Math.max(1, (w + k) / 100)
    const [white, black] = [w / 100 / all, k / 100 / all]
    return srgb.in(ofHue(h, 1, 0.5).map((v) => v * (1 - white - black) + white))
  },
  out: (xyz) => {
    const rgb = srgb.out(xyz)
    return [hueOf(rgb), Math.min(...rgb) * 100, (1 - Math.max(...rgb)) * 100]
  },
}

const SPACES = {
  srgb,
  'srgb-linear': grid(OF_SRGB, LINEAR),
  'display-p3': grid(OF_P3, SRGB),
  'a98-rgb': grid(OF_A98, A98),
  'prophoto-rgb': grid(OF_PROPHOTO, PROPHOTO, TO_D65, TO_D50),
  rec2020: grid(OF_REC2020, REC2020),
  'xyz-d65': { in: (xyz) => xyz, out: (xyz) => xyz },
  'xyz-d50': { in: (xyz) => times(TO_D65, xyz), out: (xyz) => times(TO_D50, xyz) },
  hsl,
  hwb,
  lab,
  oklab,
  lch: turned(lab, 0.015),
  oklch: turned(oklab, 0.00004),
}
export const isSpace = (name) => Object.hasOwn(SPACES, name)
// HUES are the spaces that say a hue, and which of their numbers it is; WHOLE is what 100% of each number is.
const HUES = { hsl: 0, hwb: 0, lch: 2, oklch: 2 }
const WHOLE = { hsl: [360, 100, 100], hwb: [360, 100, 100], lab: [100, 125, 125], lch: [100, 150, 360], oklab: [1, 0.4, 0.4], oklch: [1, 0.4, 360] }

// ---- reading

const FUNCTION = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*([^()]*?)\s*\)$/
const TURNS = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 }

function number(text, whole, isHue) {
  if (text === 'none') return 'none'
  const [, n, unit] = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/.exec(text) ?? []
  if (n === undefined || (isHue ? unit === '%' : TURNS[unit])) return NaN
  return unit === '%' ? (Number(n) / 100) * whole : Number(n) * (TURNS[unit] ?? 1)
}

// readShade takes a colour written out: {space, parts, alpha}, a part that is not said is 'none'. Null for what is none by
// itself: a var(), a mix, currentcolor.
export function readShade(text) {
  const said = String(text ?? '').trim().toLowerCase()
  if (said === 'transparent') return { space: 'srgb', parts: [0, 0, 0], alpha: 0 }
  const hex = NAMES.get(said) ?? /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(said)?.[1]
  if (hex) {
    const [r, g, b, a = 1] = (hex.length < 6 ? [...hex].map((one) => one + one) : hex.match(/../g)).map((two) => parseInt(two, 16) / 255)
    return { space: 'srgb', parts: [r, g, b], alpha: a }
  }
  const [, called, inside] = FUNCTION.exec(said) ?? []
  if (!called) return null
  const name = called.replace(/^(rgb|hsl)a$/, '$1')
  const [colour, after, more] = inside.split('/')
  const words = colour.split(/\s*,\s*|\s+/).filter(Boolean)
  if (more !== undefined || words.includes('from')) return null
  const space = name === 'rgb' ? 'srgb' : name === 'color' ? words.shift()?.replace(/^xyz$/, 'xyz-d65') : name
  if (!isSpace(space) || (name === 'color' && WHOLE[space])) return null
  const last = after?.trim() ?? (words.length === 4 ? words.pop() : '1')
  const parts = words.map((word, i) => {
    if (name === 'rgb') return word.endsWith('%') || word === 'none' ? number(word, 1) : number(word) / 255
    return number(word, WHOLE[space]?.[i] ?? 1, HUES[space] === i)
  })
  const alpha = last === 'none' ? 0 : number(last, 1)
  if (parts.length !== 3 || parts.some(Number.isNaN) || Number.isNaN(alpha)) return null
  if (typeof parts[HUES[space]] === 'number') parts[HUES[space]] = angle(parts[HUES[space]])
  return { space, parts, alpha: Math.min(1, Math.max(0, alpha)) }
}

const plain = (parts) => parts.map((part) => (part === 'none' ? 0 : part))
// inSpace is the same colour told in another space.
export function inSpace(shade, space) {
  if (shade.space === space) return shade
  return { space, parts: SPACES[space].out(SPACES[shade.space].in(plain(shade.parts))), alpha: shade.alpha }
}

// isInside says that sRGB holds a colour, but for less than a step of its eight bits: numbers that are cut short miss by that.
export const isInside = (shade) => inSpace(shade, 'srgb').parts.every((part) => part === 'none' || Math.abs(part - 0.5) < 0.5 + 1 / 255)

const two = (part) => Math.round(Math.min(1, Math.max(0, part)) * 255).toString(16).padStart(2, '0')
// hexOf is the nearest that eight letters say: #2f5fd0, with its opacity behind it where something shows through.
export function hexOf(shade, { alpha = true } = {}) {
  const rgb = plain(inSpace(shade, 'srgb').parts).map(two).join('')
  return `#${rgb}${alpha && two(shade.alpha) !== 'ff' ? two(shade.alpha) : ''}`
}

// ---- mixes

const MIX = /^color-mix\(\s*in\s+([\w-]+)(?:\s+(shorter|longer|increasing|decreasing)\s+hue)?\s*,([\s\S]*)\)$/i

// shadeOf is the colour that a value without a var() comes to: one written out, or a mix of such.
export function shadeOf(text) {
  const own = readShade(text)
  if (own) return own
  const [, name, way, inside] = MIX.exec(String(text ?? '').trim()) ?? []
  const space = name?.toLowerCase().replace(/^xyz$/, 'xyz-d65')
  const both = inside ? split(inside) : []
  if (!isSpace(space) || both.length !== 2 || (way && way.toLowerCase() !== 'shorter')) return null
  const [one, other] = both.map((part) => {
    const words = split(part, ' ')
    const at = words.findIndex((word) => /^[\d.]+%$/.test(word))
    const share = at < 0 ? null : parseFloat(words.splice(at, 1)[0]) / 100
    return { shade: shadeOf(words.join(' ')), share }
  })
  if (!one.shade || !other.shade) return null
  const p = one.share ?? (other.share === null ? 0.5 : 1 - other.share)
  const q = other.share ?? 1 - p
  return p + q > 0 ? mixed(space, one.shade, other.shade, p / (p + q), Math.min(1, p + q)) : null
}

// mixed has so much of one colour, from 0 to 1, and the rest of another: with their opacity, and round the nearer way between
// two hues. A grey has no hue, and takes the one of the other.
function mixed(space, one, other, part, seen) {
  const [a, b] = [one, other].map((shade) => inSpace(shade, space))
  const [from, to] = [plain(a.parts), plain(b.parts)]
  const alpha = a.alpha * part + b.alpha * (1 - part)
  const hue = HUES[space]
  const isGrey = (shade) => new Set(hexOf(shade, { alpha: false }).match(/[\da-f]{2}/g)).size === 1 || shade.alpha === 0
  if (hue !== undefined && isGrey(a)) from[hue] = to[hue]
  else if (hue !== undefined && isGrey(b)) to[hue] = from[hue]
  const parts = from.map((n, i) => {
    if (i === hue) return angle(n + (((to[i] - n + 540) % 360) - 180) * (1 - part))
    return alpha ? (n * a.alpha * part + to[i] * b.alpha * (1 - part)) / alpha : n
  })
  return { space, parts, alpha: alpha * seen }
}

// alikeOf is what several ways of saying one colour have in common: #fff, #FFFFFF, white and rgb(255 255 255) are one. What
// sRGB does not hold, and what is no colour by itself, is known by its words.
export function alikeOf(text) {
  if (!likes.has(text)) {
    if (likes.size > 4000) likes.clear()
    const shade = shadeOf(text)
    likes.set(text, shade && isInside(shade) ? hexOf(shade) : String(text).trim().toLowerCase().replace(/\s+/g, ' '))
  }
  return likes.get(text)
}
const likes = new Map() // a board says the same few colours over and over

// ---- writing

// DIGITS are how many a number has behind the point: as few as say the colour, from the first to the last.
const DIGITS = { srgb: [[0, 0, 0], [1, 1, 1], [3, 3, 3]], hsl: [[0, 0, 0], [1, 1, 1], [2, 2, 2]], hwb: [[0, 0, 0], [1, 1, 1], [2, 2, 2]], lab: [[2, 2, 2], [3, 3, 3]], lch: [[2, 2, 2], [3, 3, 3]], oklab: [[3, 3, 3], [4, 4, 4], [5, 5, 5]], oklch: [[3, 3, 1], [4, 4, 2], [5, 5, 3]] }
const OTHERS = [[4, 4, 4], [5, 5, 5]]
const cut = (n, digits) => String(Number(n.toFixed(digits)) || 0)

// say writes a colour in its space as CSS does. commas is the older way, percent has the lightness in percent, share the
// opacity, and bare leaves the function away.
export function say({ space, parts, alpha }, { commas = false, percent = false, bare = false, share = false } = {}) {
  const name = space === 'srgb' ? 'rgb' : WHOLE[space] ? space : 'color'
  const write = (digits) => {
    const words = parts.map((part, i) => {
      if (part === 'none') return 'none'
      if (space === 'srgb') return cut(Math.min(1, Math.max(0, part)) * 255, digits[i])
      if (i && (space === 'hsl' || space === 'hwb')) return `${cut(part, digits[i])}%`
      if (!i && percent && /lab|lch/.test(space)) return `${cut((part / WHOLE[space][0]) * 100, WHOLE[space][0] === 1 ? digits[i] - 2 : digits[i])}%`
      return cut(part, digits[i])
    })
    const opaque = alpha > 0.9995
    const seen = share ? `${cut(alpha * 100, 1)}%` : cut(alpha, 3)
    if (commas) return `${name}${opaque ? '' : 'a'}(${[...words, ...(opaque ? [] : [seen])].join(', ')})`
    const inside = `${name === 'color' ? `${space} ` : ''}${words.join(' ')}${opaque ? '' : ` / ${seen}`}`
    return bare ? inside : `${name}(${inside})`
  }
  const all = (DIGITS[space] ?? OTHERS).map(write)
  const whole = { space, parts, alpha: 1 }
  const isIt = (text) => hexOf(readShade(bare ? `${name}(${text})` : text), { alpha: false }) === hexOf(whole)
  return (isInside(whole) && all.find(isIt)) || all.at(-1)
}

// inForm says a colour in the form that another one has, so that a file keeps its way of saying them when a colour is changed:
// was in oklch() gives oklch(). Only the hex of a colour picker takes another form; what is said in a form of its own, as a
// name or as a var(), stays. fn is the function that a token without one stands in, hsl for 0 0% 100%: its value has to
// take that form.
export function inForm(text, was, fn = null) {
  const next = String(text).trim()
  const form = fn ? `${fn}(${was})` : String(was ?? '').trim()
  const shade = shadeOf(next)
  if (!shade || (!fn && !next.startsWith('#'))) return next
  const before = readShade(form)
  const [, name, inside] = FUNCTION.exec(form.toLowerCase()) ?? []
  if (!name) return next
  const space = before?.space ?? (fn && ({ rgb: 'srgb', rgba: 'srgb', hsla: 'hsl' }[fn] ?? fn))
  if (!isSpace(space)) return next
  const parts = [...inSpace(shade, space).parts]
  const hue = HUES[space]
  // A grey has no hue of its own: it keeps the one that was there.
  const [r, g, b] = plain(inSpace(shade, 'srgb').parts)
  if (hue !== undefined && Math.max(r, g, b) - Math.min(r, g, b) < 0.002) {
    parts[hue] = before?.parts[hue] ?? 0
    if (hue === 2) parts[1] = 0
  }
  const [first] = inside.replace(/^[a-z][\w-]*\s+/, '').split(/[\s,/]+/)
  return say({ space, parts, alpha: shade.alpha }, { commas: !fn && inside.includes(','), percent: first.endsWith('%'), bare: !!fn, share: /\/\s*[\d.]+%/.test(inside) })
}

// seenBy is a colour of which only a part shows, from 0 to 1, on top of what it lets through already.
export function seenBy(text, part) {
  const shade = readShade(text)
  if (!shade) return `color-mix(in srgb, ${text} ${cut(part * 100, 1)}%, transparent)`
  const next = { ...shade, alpha: shade.alpha * part }
  return /^(#|[a-z]+$)/i.test(text.trim()) ? hexOf(next) : say(next, { commas: text.includes(','), percent: shade.space !== 'srgb' && /\(\s*[\d.]+%/.test(text) })
}
