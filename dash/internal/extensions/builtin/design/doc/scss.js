// scss.js: the variables of a Sass file as tokens: $accent: #2f5fd0; and $space: (small: 8px, large: 16px);. A sum, or a colour made
// lighter, darker or mixed, is said as CSS says it. What only Sass can count is told, and left out. Those of Less are the same with another sign: @accent: #2f5fd0;.
import * as css from './css.js'

const VARIABLE = { $: /(^|[;{}\n])\s*\$([\w-]+)\s*:\s*/g, '@': /(^|[;{}\n])\s*@([\w-]+)\s*:(?!:)\s*/g }
const named = (word) => word.replace(/_/g, '-').replace(/["']/g, '').trim().replace(/[^\w-]+/g, '-')

// endOf is where a value ends: at the ; behind it, over what stands in brackets and quotes.
function endOf(text, from) {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    const sign = text[i]
    if (sign === '"' || sign === "'") {
      for (i++; i < text.length && text[i] !== sign; i++) if (text[i] === '\\') i++
    } else if (sign === '(') depth++
    else if (sign === ')') depth--
    else if (sign === ';' && depth <= 0) return i
    else if (sign === '\n' && depth <= 0 && /^\s*(\$|@|}|\n|$)/.test(text.slice(i + 1))) return i // the form without semicolons
  }
  return text.length
}

// said is what a file says without its comments, each letter of them as a blank.
const said = (text) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, (word, before = '') => before + ' '.repeat(word.length - before.length))
const isCounted = /(^|[^\w-])(map-get|map\.get|darken|lighten|rgba|mix|percentage|math\.\w+|color\.\w+|adjust-color|scale-color|transparentize|fade-?out|fade-?in|fade|saturate|desaturate|spin|shade|tint|e|unit|if)\(/

// What Sass and Less make of a colour, as CSS has it: of the same lightness, opacity and share.
const share = (n) => /^\d*\.?\d+%$/.test(n)
const moved = (sign) => (colour, n) => share(n) && `hsl(from ${colour} h s calc(l ${sign} ${parseFloat(n)}))`
const clear = (colour, n, ...more) => !more.length && /^\d*\.?\d+%?$/.test(n) && `rgb(from ${colour} r g b / ${n})`
const mixed = (one, other, n = '50%') => share(n) && `color-mix(in srgb, ${one} ${n}, ${other})`
const [tint, shade] = ['white', 'black'].map((ground) => (colour, n) => mixed(ground, colour, n))
const COLOURS = { darken: moved('-'), lighten: moved('+'), rgba: clear, fade: clear, mix: mixed, tint, shade, 'tint-color': tint, 'shade-color': shade }
const made = (value) => {
  const [, name, inside] = /^([\w-]+)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)$/.exec(value) ?? []
  if (!Object.hasOwn(COLOURS, name ?? '')) return null
  const now = COLOURS[name](...css.split(inside).map((part) => made(part.trim()) ?? part.trim()))
  return now && !isCounted.test(now) ? now : null
}

// sumOf is a sum of numbers and variables as calc() has it: $gap * 2 is calc(var(--gap) * 2). Null for what is none.
const SUM = /^[\s()]*(-?[\d.]+[a-z%]*|-?V)([\s()]*([*/+]|\s-\s)[\s()]*(-?[\d.]+[a-z%]*|-?V))*[\s()]*$/
function sumOf(value) {
  const plain = value.replace(/math\.div\(([^(),]+|[^(),]*\([^()]*\)[^(),]*),([^(),]+)\)/g, '($1 / $2)').replace(/^\((.*)\)$/s, (all, inside) => (/^[^()]*(\([^()]*\)[^()]*)*$/.test(inside) ? inside : all))
  const bare = plain.replace(/var\([^()]*\)/g, 'V')
  // Of two numbers without a blank, 12px/1.5 is a size and its line height.
  return SUM.test(bare) && (/V/.test(bare) ? /[*/+]|\s-\s|-V/ : /\*|\s[/+-]\s/).test(bare) ? `calc(${plain.replace(/(^|[\s(])-(?=var\()/g, '$1-1 * ').replace(/\s*([*/+])\s*/g, ' $1 ').trim()})` : null
}

// asCss is such a file as plain CSS would have it, its variables as custom properties: color: $ink is color: var(--ink).
export const asCss = (text, sign = '$') => said(text).replace(sign === '$' ? /#\{\s*\$([\w-]+)\s*\}|(?<=:[^;{}]*)\$([\w-]+)/g : /@\{([\w-]+)\}|(?<=:[^;{}]*)@([\w-]+)/g, (_, one, other) => `var(--${named(one ?? other)})`)

// valueOf is the value of a variable as CSS has it; null for one that only Sass can count, and none for what is no value.
function valueOf(value, sign) {
  const now = value.replace(/#\{\s*(\$[\w-]+)\s*\}/g, '$1').replace(/^~(["'])(.*)\1$/, '$2').replace(sign === '$' ? /\$([\w-]+)/g : /@([\w-]+)/g, (_, word) => `var(--${named(word)})`)
  const other = made(now) ?? sumOf(now)
  if (other) return other
  const counts = isCounted.exec(now)
  const isCount = counts && !(counts[2] === 'rgba' && !/var\(/.test(now))
  if (isCount || /\s[*+/]\s|\s-\s/.test(now.replace(/calc\([^;]*\)|\([^()]*\)/g, ''))) return null
  return css.isValue(now) && !now.startsWith('{') ? now : undefined
}

// fromScss reads them: {tokens, problems}, as compare (bringing.js) takes them.
export function fromScss(text, sign = '$') {
  const bare = said(text)
  const tokens = new Map()
  const problems = []
  const add = (name, value) => {
    const [now, own] = [valueOf(value, sign), `--${named(name)}`]
    if (now === null) problems.push({ where: `${sign}${name}`, text: `is ${value}, which only ${sign === '$' ? 'Sass' : 'Less'} can count` })
    else if (now) tokens.set(own, { name: own, value: now, about: null, outdated: null, instead: null, modes: {} })
  }
  const all = (name, value) => {
    const inside = /^\(([\s\S]*)\)$/.exec(value.trim())?.[1]
    const pairs = inside === undefined ? [] : css.split(inside).filter((part) => part.trim())
    if (!pairs.length || !pairs.every((part) => /^\s*("[^"]*"|'[^']*'|[\w-]+)\s*:/.test(part))) return add(name, value.trim())
    return pairs.forEach((part) => {
      const at = part.indexOf(':')
      const key = named(part.slice(0, at))
      all(/^default$/i.test(key) ? name : `${name}-${key}`, part.slice(at + 1).trim())
    })
  }
  // One within a rule or a mixin is that one's own.
  let [depth, at] = [0, 0]
  for (const found of bare.matchAll(VARIABLE[sign])) {
    const from = found.index + found[0].length
    for (; at < from; at++) depth += { '{': 1, '(': 1, '}': -1, ')': -1 }[bare[at]] ?? 0
    if (depth > 0) continue
    all(found[2], bare.slice(from, endOf(bare, from)).replace(/!(default|global)\b/g, '').trim())
  }
  return { tokens: [...tokens.values()], problems }
}
