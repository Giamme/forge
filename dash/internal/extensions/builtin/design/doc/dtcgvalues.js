// dtcgvalues.js: a value of a token as the design tokens format (dtcg.js) has it, and one of that format as CSS says it. Each of
// its types has a shape: a colour is numbers in a space, a length a number and a unit, a shadow has parts, and a part may be
// another token.
import * as css from './css.js'
import { pxOf } from './length.js'
import { readFont, writeFont } from './lettering.js'
import { hexOf, inSpace, isSpace, readShade, say, shadeOf } from './shade.js'
import { namesIn, resolve } from './tokens.js'

const EASES = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }
const LINES = /^(solid|dashed|dotted|double|groove|ridge|outset|inset)$/
const WEIGHTS = { thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600, bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950 }
const round = (n, digits = 5) => Number(n.toFixed(digits))
export const isObject = (one) => !!one && typeof one === 'object' && !Array.isArray(one)

// ---- a value of CSS as the format has it

const ALIAS = /^var\(\s*(--[\w-]+)\s*\)$/

function colour(text, how) {
  const shade = readShade(text) ?? shadeOf(text)
  if (!shade) return null
  const told = how.figma || (shade.space === 'srgb' && /^(#|[a-z]+$)/i.test(text)) ? inSpace(shade, 'srgb') : shade
  const space = told.space
  const parts = told.parts.map((part, i) => (part === 'none' ? 'none' : space === 'srgb' ? round(Math.min(1, Math.max(0, part))) : round(part, space === 'hsl' && i ? 3 : 5)))
  return { colorSpace: space, components: parts, ...(shade.alpha < 1 && { alpha: round(shade.alpha, 4) }), hex: hexOf(shade, { alpha: false }) }
}

function dimension(text, how) {
  const [, n, unit] = /^([+-]?[\d.]+)(px|rem)?$/.exec(text) ?? []
  if (n !== undefined && (unit || Number(n) === 0)) return how.figma && unit === 'rem' ? { value: round(Number(n) * 16, 3), unit: 'px' } : { value: Number(n), unit: unit ?? 'px' }
  const em = /^([+-]?[\d.]+)em$/.exec(text)
  if (em && !how.figma) return { value: Number(em[1]), unit: 'rem' }
  const px = pxOf(text)
  return px === null ? null : { value: px, unit: 'px' }
}

const duration = (text) => {
  const [, n, unit] = /^([+-]?[\d.]+)(ms|s)$/i.exec(text) ?? []
  return n === undefined ? null : { value: Number(n), unit: unit.toLowerCase() }
}
const curve = (text) => {
  const numbers = /^cubic-bezier\(([^()]*)\)$/i.exec(text)?.[1].split(',').map(Number)
  return numbers ? (numbers.length === 4 && !numbers.some(Number.isNaN) ? numbers : null) : (EASES[text.toLowerCase()] ?? null)
}
const families = (text, how) => {
  const list = css.split(text).map((one) => one.replace(/^["']|["']$/g, ''))
  return list.length === 1 || how.figma ? list[0] : list
}

// shapes say how a value of a type is written: a part that is a token is a reference, how.ref. Each answers null for what
// the format cannot say.
const SHAPES = {
  color: colour,
  dimension,
  duration,
  cubicBezier: curve,
  fontFamily: families,
  fontWeight: (text) => (/^\d+$/.test(text) ? Number(text) : text === 'normal' || text === 'bold' ? text : null),
  number: (text) => (/^[+-]?[\d.]+$/.test(text) ? Number(text) : null),
  strokeStyle: (text) => (LINES.test(text) ? text : null),
  shadow(text, how) {
    const all = css.split(text).map((one) => {
      const words = css.split(one, ' ')
      const inset = words.indexOf('inset')
      if (inset >= 0) words.splice(inset, 1)
      const isLong = (word) => (ALIAS.test(word) ? how.kind(word) !== 'color' : !!SHAPES.dimension(word, how) && !readShade(word))
      const lengths = words.filter(isLong)
      const [color, ...more] = words.filter((word) => !isLong(word))
      if (lengths.length < 2 || lengths.length > 4 || !color || more.length) return null
      const [offsetX, offsetY, blur = '0', spread = '0'] = lengths
      const parts = { color: how.part('color', color), offsetX: how.part('dimension', offsetX), offsetY: how.part('dimension', offsetY), blur: how.part('dimension', blur), spread: how.part('dimension', spread) }
      return Object.values(parts).includes(null) ? null : { ...parts, ...(inset >= 0 && { inset: true }) }
    })
    if (!all.length || all.includes(null)) return null
    return all.length === 1 ? all[0] : all
  },
  gradient(text, how) {
    const inside = /^(?:repeating-)?(?:linear|radial|conic)-gradient\(([\s\S]*)\)$/i.exec(text)?.[1]
    const stops = inside ? css.split(inside).map((part) => css.split(part, ' ')) : []
    const isShade = (word) => (ALIAS.test(word) ? how.kind(word) === 'color' : !!how.part('color', word))
    if (stops.length && !isShade(stops[0][0])) stops.shift()
    if (stops.length < 2 || stops.some((words) => !isShade(words[0]) || words.slice(1).some((word) => !/^[\d.]+%$/.test(word)))) return null
    const list = stops.flatMap(([color, ...places]) => (places.length ? places : [null]).map((place) => ({ color: how.part('color', color), position: place && parseFloat(place) / 100 })))
    list[0].position ??= 0
    list.at(-1).position ??= 1
    // One that says no place stands in the middle of those around it.
    for (let i = 1; i < list.length; i++) {
      if (list[i].position !== null) continue
      const next = list.findIndex((stop, j) => j > i && stop.position !== null)
      list[i].position = list[i - 1].position + (list[next].position - list[i - 1].position) / (next - i + 1)
    }
    return list.map(({ color, position }) => ({ color, position: round(position, 4) }))
  },
  border(text, how) {
    const words = css.split(text, ' ')
    const style = words.find((word) => LINES.test(word))
    const color = words.find((word) => word !== style && (ALIAS.test(word) ? how.kind(word) === 'color' : how.part('color', word)))
    const width = words.find((word) => word !== style && word !== color)
    const parts = { color: color && how.part('color', color), width: width && how.part('dimension', width), style }
    return words.length === 3 && Object.values(parts).every(Boolean) ? parts : null
  },
  transition(text, how) {
    const words = css.split(text, ' ')
    const isTime = (word) => (ALIAS.test(word) ? how.kind(word) === 'time' : !!duration(word))
    const [time, delay = '0ms'] = words.filter(isTime)
    const [ease = 'ease', ...more] = words.filter((word) => !isTime(word))
    const parts = { duration: time && how.part('duration', time), delay: how.part('duration', delay), timingFunction: how.part('cubicBezier', ease) }
    return !more.length && Object.values(parts).every(Boolean) ? parts : null
  },
  typography(text, how, token) {
    const font = readFont(text)
    if (!font) return null
    const size = how.part('dimension', font.size)
    const px = pxOf(how.resolve(font.size))
    const beside = (part) => how.token(`${token.name}-${part}`)?.value
    const spaced = (tracking) => {
      const em = /^([+-]?[\d.]+)em$/.exec(tracking)
      return em && px !== null ? { value: round(Number(em[1]) * px, 3), unit: 'px' } : how.part('dimension', tracking === 'normal' ? '0' : tracking)
    }
    const line = font.line ?? 'normal'
    const lined = how.resolve(line)
    const height = /^[\d.]+$/.test(lined) ? how.part('number', line) : lined === 'normal' ? 1.2 : pxOf(lined) && px ? round(pxOf(lined) / px, 3) : null
    const parts = { fontFamily: how.part('fontFamily', font.family), fontSize: size, fontWeight: how.part('fontWeight', font.weight ?? '400'), letterSpacing: spaced(beside('tracking') ?? '0'), lineHeight: height }
    return Object.values(parts).includes(null) ? null : parts
  },
}

// TYPES are the types that a token of a kind (tokens.js) can have, the likeliest first.
const TYPES = {
  color: ['color'], gradient: ['gradient'], font: ['fontFamily'], size: ['dimension'], weight: ['fontWeight'], line: ['number', 'dimension'], tracking: ['dimension'], space: ['dimension'], radius: ['dimension'], shadow: ['shadow'],
  length: ['dimension'], border: ['border'], number: ['number'], time: ['duration'], ease: ['cubicBezier'], type: ['typography'], other: ['strokeStyle', 'transition'],
}

const KINDS = { color: 'color', dimension: 'length', fontFamily: 'font', fontWeight: 'weight', duration: 'time', cubicBezier: 'ease', number: 'number', border: 'border', shadow: 'shadow', gradient: 'gradient', typography: 'type' }
// kindFor is the kind that a token of a type has, at the least.
export const kindFor = (type) => KINDS[type] ?? 'other'

// toldAs is a value as the format has it, {type, value}, or null for one that it has no word for.
export function toldAs(token, text, how) {
  const plain = token.fn && !ALIAS.test(text) ? `${token.fn}(${text})` : text
  const alias = ALIAS.exec(text)?.[1]
  const types = TYPES[token.kind] ?? []
  if (alias && how.refs.has(alias)) {
    const type = how.typeOf(alias)
    return type && { type, value: how.refs.get(alias) }
  }
  for (const type of types) {
    const value = SHAPES[type](plain, how, token) ?? (namesIn(plain).length ? SHAPES[type](how.resolve(plain), how, token) : null)
    if (value !== null) return { type, value }
  }
  return null
}

// howFor is what the shapes ask of the other tokens: refs has {a.b} for each that the file says.
export function howFor(tokens, refs, { figma = false } = {}) {
  const byName = new Map(tokens.list.map((token) => [token.name, token]))
  const types = new Map()
  const how = {
    figma,
    refs,
    token: (name) => byName.get(name) ?? null,
    kind: (word) => byName.get(ALIAS.exec(word)?.[1])?.kind ?? null,
    resolve: (text) => resolve(tokens, text),
    typeOf(name) {
      if (!types.has(name)) {
        types.set(name, null) // one that comes back to itself has none
        const token = byName.get(name)
        types.set(name, token ? (toldAs(token, token.value, how)?.type ?? null) : null)
      }
      return types.get(name)
    },
    // part is a part of a value: another token, by its name, or a value of the type.
    part(type, word) {
      const bare = /^\w+\(\s*var\(\s*(--[\w-]+)\s*\)\s*\)$/.exec(word)?.[1]
      const name = ALIAS.exec(word)?.[1] ?? (bare && byName.get(bare)?.fn ? bare : null)
      if (name && refs.has(name) && how.typeOf(name) === type) return refs.get(name)
      return SHAPES[type](how.resolve(word), how)
    },
  }
  return how
}

// ---- a value of the format as CSS has it

export const REF = /^\{([^{}]+)\}$/
const quoted = (name) => (/^[A-Za-z_-][\w-]*$/.test(name) ? name : `"${name.replace(/["\\]/g, '\\$&')}"`)

function shadeText(value) {
  if (!isObject(value) || !isSpace(value.colorSpace) || !Array.isArray(value.components) || value.components.length !== 3) {
    if (typeof value?.hex === 'string' && readShade(value.hex)) return value.hex
    throw new Error('has no colour that can be read')
  }
  const { colorSpace: space, components, alpha = 1 } = value
  const numbers = components.map((part) => (part === 'none' ? 'none' : Number(part)))
  if (numbers.some(Number.isNaN)) throw new Error('has a colour with a part that is no number')
  if (space === 'srgb') {
    const isStep = (n) => n !== 'none' && Math.abs(n * 255 - Math.round(n * 255)) < 0.02
    if (numbers.every(isStep) && isStep(alpha)) return hexOf({ space, parts: numbers, alpha })
    if (numbers.every(isStep)) return say({ space, parts: numbers, alpha })
    // The hex says it where it was only cut short.
    if (alpha === 1 && value.hex && hexOf({ space, parts: numbers, alpha: 1 }) === String(value.hex).toLowerCase()) return value.hex.toLowerCase()
    return `color(srgb ${numbers.join(' ')}${alpha < 1 ? ` / ${alpha}` : ''})`
  }
  const name = /^(hsl|hwb|lab|lch|oklab|oklch)$/.test(space) ? space : null
  const words = numbers.map((part, i) => (i && /^(hsl|hwb)$/.test(space) && part !== 'none' ? `${part}%` : String(part)))
  const seen = alpha < 1 ? ` / ${alpha}` : ''
  return name ? `${name}(${words.join(' ')}${seen})` : `color(${space} ${words.join(' ')}${seen})`
}

const measured = (value, units) => {
  if (typeof value === 'string' && css.isValue(value)) return value.trim() // as the format was before
  if (typeof value === 'number' && value === 0) return '0'
  if (!isObject(value) || !Number.isFinite(value.value) || !units.test(value.unit)) throw new Error(`has no ${units.test('px') ? 'length in px or rem' : 'time in ms or s'}`)
  return `${value.value}${value.unit}`
}

const needs = (value, ...names) => {
  const missing = names.find((name) => value?.[name] === undefined)
  if (missing) throw new Error(`has no ${missing}`)
}
const isNone = (length) => length === undefined || length?.value === 0

// WRITES say how a value of a type is written in CSS. part writes a part of it, of another type.
const WRITES = {
  color: (value) => (typeof value === 'string' && readShade(value) ? value : shadeText(value)),
  dimension: (value) => measured(value, /^(px|rem)$/),
  duration: (value) => measured(value, /^(ms|s)$/),
  number(value) {
    if (!Number.isFinite(Number(value)) || value === '') throw new Error('is no number')
    return String(value)
  },
  fontWeight(value) {
    const weight = typeof value === 'number' ? value : (WEIGHTS[value] ?? Number(value))
    if (!(weight >= 1 && weight <= 1000)) throw new Error(`has no weight ${value}`)
    return value === 'bold' || value === 'normal' ? value : String(weight)
  },
  fontFamily(value, { ref }) {
    const list = [value].flat()
    if (!list.length || list.some((one) => typeof one !== 'string')) throw new Error('names no typeface')
    return list.map((one) => (REF.test(one) ? ref(one) : quoted(one))).join(', ')
  },
  cubicBezier(value) {
    if (typeof value === 'string' && css.isValue(value)) return value
    if (!Array.isArray(value) || value.length !== 4 || value.some((n) => typeof n !== 'number')) throw new Error('needs four numbers')
    return Object.entries(EASES).find(([, numbers]) => String(numbers) === String(value))?.[0] ?? `cubic-bezier(${value.join(', ')})`
  },
  strokeStyle(value) {
    if (isObject(value)) return 'dashed' // CSS has no word for its dashes
    if (!LINES.test(value)) throw new Error(`has no line ${value}`)
    return value
  },
  border(value, { part }) {
    needs(value, 'width', 'style', 'color')
    return [part('dimension', value.width), part('strokeStyle', value.style), part('color', value.color)].join(' ')
  },
  transition(value, { part }) {
    needs(value, 'duration', 'timingFunction')
    return [part('duration', value.duration), part('cubicBezier', value.timingFunction), ...(isNone(value.delay) ? [] : [part('duration', value.delay)])].join(' ')
  },
  shadow(value, { part, ref }) {
    const all = [value].flat().map((one) => {
      if (typeof one === 'string' && REF.test(one)) return ref(one)
      needs(one, 'color', 'offsetX', 'offsetY')
      const lengths = ['offsetX', 'offsetY', 'blur'].map((name) => (isNone(one[name]) ? '0' : part('dimension', one[name])))
      return [...(one.inset === true ? ['inset'] : []), ...lengths, ...(isNone(one.spread) ? [] : [part('dimension', one.spread)]), part('color', one.color)].join(' ')
    })
    return all.join(', ')
  },
  gradient(value, { part, ref }) {
    const at = (position) => (typeof position === 'number' ? `${round(Math.min(1, Math.max(0, position)) * 100, 3)}%` : `calc(${part('number', position)} * 100%)`)
    const stops = [value].flat().map((stop) => (typeof stop === 'string' ? ref(stop) : `${part('color', stop.color)} ${at(stop.position)}`))
    return `linear-gradient(90deg, ${(stops.length === 1 ? [stops[0], stops[0]] : stops).join(', ')})`
  },
  typography(value, { part }) {
    needs(value, 'fontFamily', 'fontSize')
    const { fontWeight: weight, lineHeight: line } = value
    return writeFont({ slant: null, weight: weight === undefined ? null : part('fontWeight', weight), size: part('dimension', value.fontSize), line: line === undefined ? null : part(isObject(line) ? 'dimension' : 'number', line), family: part('fontFamily', value.fontFamily) })
  },
}

// cssFor writes a value of a type; ref gives what a reference to another token is.
export function cssFor(type, value, ref) {
  if (typeof value === 'string' && REF.test(value)) return ref(value)
  if (!Object.hasOwn(WRITES, type ?? '')) throw new Error(type ? `is of the type ${type}, which the format does not have` : 'says no type, nor does its group')
  return WRITES[type](value, { ref, part: (of, one) => cssFor(of, one, ref) })
}
