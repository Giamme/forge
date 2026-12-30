// lettering.js: the text styles of a board: a whole way of setting text as one token, --type-title: 650 28px/1.2 var(--font-sans),
// which a text says with font: var(--type-title). What the shorthand has no word for stands beside it: --type-title-tracking,
// and --type-title-case.
import * as css from './css.js'
import { slug } from './board.js'
import { said, setStyle } from './style.js'
import { resolve, setToken, tokensIn, unsetToken } from './tokens.js'

const SIZE = /^[+-]?[\d.]+(px|rem|em|%|pt|vw|cqw)$|^(calc|clamp|min|max)\(/i
const WEIGHT = /^(\d{1,4}|bold|bolder|lighter)$/i
const SLANT = /^(italic|oblique)$/i

// readFont takes the shorthand apart: {slant, weight, size, line, family}, null for what is none.
export function readFont(value) {
  const words = css.split(value.replace(/\s*\/\s*(?![^()]*\))/g, '/'), ' ')
  let at = words.findIndex((word) => css.split(word, '/').length > 1)
  if (at < 0) at = words.findIndex((word) => SIZE.test(word))
  // All of them tokens: the typeface is the last one, and the size stands before it.
  if (at < 0) at = words.findLastIndex((word, i) => i < words.length - 1 && word.startsWith('var('))
  if (at < 0 || at === words.length - 1) return null
  const [size, line = null] = css.split(words[at], '/')
  const before = words.slice(0, at)
  return {
    slant: before.find((word) => SLANT.test(word)) ?? null,
    weight: before.find((word) => WEIGHT.test(word) || word.startsWith('var(')) ?? null,
    size,
    line,
    family: words.slice(at + 1).join(' '),
  }
}
// writeFont puts it together again.
export const writeFont = ({ slant, weight, size, line, family }) => [slant, weight, `${size}${line && line !== 'normal' ? `/${line}` : ''}`, family].filter(Boolean).join(' ')

export const PARTS = ['size', 'weight', 'line', 'family', 'slant', 'tracking', 'case']
const STYLES = { size: 'font-size', weight: 'font-weight', line: 'line-height', family: 'font-family', slant: 'font-style', tracking: 'letter-spacing', case: 'text-transform' }

// textStyles are the board's text styles: {name, title, token} and what each has of PARTS, null where it says none.
export function textStyles(tokens) {
  return tokens.list.flatMap((token) => {
    const parts = token.kind === 'type' ? readFont(token.shows) : null
    if (!parts) return []
    const beside = (part) => tokens.list.find(({ name }) => name === `${token.name}-${part}`)?.value ?? null
    return [{ name: token.name, title: token.name.replace(/^--(type|text|font)-/, '').replace(/^--/, ''), token, ...parts, tracking: beside('tracking'), case: beside('case') }]
  })
}

// styleNamed is the name of the token for a style that somebody calls so.
export const styleNamed = (title) => `--type-${slug(title).replace(/^(type|text)-/, '')}`

// setPart changes one part of a text style, for always or in a mode; null takes away what stands beside the shorthand.
export function setPart(draft, name, part, value, mode = 'base') {
  const tokens = tokensIn(draft)
  const style = textStyles(tokens).find((one) => one.name === name)
  if (!style) throw new Error(`There is no text style ${name}`)
  if (part === 'tracking' || part === 'case') {
    const beside = `${name}-${part}`
    const has = tokens.list.some((one) => one.name === beside)
    if (value !== null) {
      if (!has) placeBehind(draft, name, beside, value)
      else setToken(draft, null, beside, value, mode)
      if (!has) followUp(draft, name, part)
    } else if (has && mode !== 'base') unsetToken(draft, beside, mode)
    else if (has) setToken(draft, null, beside, part === 'case' ? 'none' : 'normal')
    return
  }
  const now = readFont(style.token.modes[mode] ?? (mode === 'dark' ? style.token.dark : null) ?? style.token.value) ?? style
  setToken(draft, null, name, writeFont({ ...now, [part]: value }), mode, { exact: true })
}

// placeBehind makes a token right behind another one.
function placeBehind(draft, name, beside, value) {
  const { place, decl } = tokensIn(draft).list.find((one) => one.name === name).says.find(({ key }) => key === 'base')
  const at = decl.ended ? decl.end + 1 : decl.end
  const { text, path } = place.sheet
  const line = text.lastIndexOf('\n', decl.start - 1) + 1
  const own = /^[ \t]*$/.test(text.slice(line, decl.start))
  const past = /^[ \t]*\/\*[^\n]*?\*\//.exec(text.slice(at))?.[0].length ?? 0
  draft.edit(path, [...(decl.ended ? [] : [{ start: at, end: at, text: ';' }]), { start: at + past, end: at + past, text: `${own ? `\n${text.slice(line, decl.start)}` : ' '}${beside}: ${value};` }])
}

// followUp has what wears a style take a part of it that it did not have before: the shorthand cannot say that.
function followUp(draft, name, part) {
  const used = new RegExp(`((?:^|[;{"'\\s])font\\s*:\\s*var\\(\\s*${name}\\s*\\))(\\s*;)?`, 'g')
  const property = STYLES[part]
  for (const file of draft.board.texts.keys()) {
    const text = draft.text(file)
    if (!/\.(css|html)$/.test(file) || text === null) continue
    draft.edit(file, [...text.matchAll(used)].flatMap((m) => {
      const end = m.index + m[1].length
      const after = text.slice(end, end + 400).split(/[}"']/)[0]
      if (new RegExp(`(^|[;\\s])${property}\\s*:`).test(after)) return []
      return [{ start: end, end, text: `; ${property}: var(${name}-${part})` }]
    }))
  }
}

// wornAs are the values of an element that has a text style: what it said itself of the same things goes.
export const wornAs = (style) => ({
  font: `var(${style.name})`,
  'letter-spacing': style.tracking === null ? null : `var(${style.name}-tracking)`,
  'text-transform': style.case === null ? null : `var(${style.name}-case)`,
})

// apartAs are the values of an element that lets go of a style and looks as it did: each part by itself.
export const apartAs = (style) => ({
  font: null,
  ...Object.fromEntries(['size', 'weight', 'line', 'family'].map((part) => [STYLES[part], style[part] ?? { weight: '400', line: 'normal' }[part]])),
  ...(style.slant && { 'font-style': style.slant }),
  ...(style.tracking !== null && { 'letter-spacing': style.tracking }),
  ...(style.case !== null && { 'text-transform': style.case }),
})

// styleOn is the text style that an element has, by its rules (style.js): {style, other}, other being the parts that it says
// itself over that. Null when it has none.
export function styleOn(tokens, rules) {
  const font = said(rules, 'font')
  const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(font?.value ?? '')?.[1]
  const style = name && textStyles(tokens).find((one) => one.name === name)
  if (!style) return null
  const isLater = (has) => {
    const [a, b] = [rules.indexOf(has.entry), rules.indexOf(font.entry)]
    return a > b || (a === b && has.decl.start > font.decl.start)
  }
  const other = PARTS.filter((part) => {
    const has = said(rules, STYLES[part])
    if (!has || has.decl === font.decl) return false
    if (part === 'tracking' || part === 'case') return has.value !== `var(${name}-${part})`
    return isLater(has)
  })
  // Something else of a stronger rule says all of it: the style does not show.
  return other.length >= 4 && ['size', 'weight', 'line', 'family'].every((part) => other.includes(part)) ? null : { style, other }
}

// takeOn gives elements a text style, and takeOff has them look as they do without it. Each is {view, key, rules}.
export const takeOn = (draft, items, style) => items.forEach(({ view, key, rules }) => setStyle(draft, view, key, { ...Object.fromEntries(['size', 'weight', 'line', 'family', 'slant'].map((part) => [STYLES[part], null])), ...wornAs(style) }, null, rules))

const round = (n, digits) => String(Number(n.toFixed(digits)))

// styleFrom reads a text as it is drawn into the parts of a style. What its rules say with a token, as its typeface, stays one.
export function styleFrom(tokens, { rules, shows }) {
  const own = (part) => {
    const value = said(rules, STYLES[part])?.value
    return value && value !== 'inherit' ? value : null
  }
  const size = parseFloat(shows('font-size'))
  const lined = shows('line-height')
  const line = own('line') ?? (lined === 'normal' ? null : round(parseFloat(lined) / size, 3))
  const tracked = shows('letter-spacing')
  const isTracked = tracked && tracked !== 'normal' && parseFloat(tracked) !== 0
  const cased = shows('text-transform')
  const slant = shows('font-style')
  const kindred = (value, kind) => tokens.list.find((token) => token.kind === kind && resolve(tokens, token.value) === value)
  const family = own('family') ?? shows('font-family')
  return {
    slant: SLANT.test(slant) ? slant : null,
    weight: own('weight') ?? shows('font-weight'),
    size: own('size') ?? `${round(size, 2)}px`,
    line,
    family: kindred(family, 'font')?.use ?? family,
    tracking: isTracked ? (own('tracking') ?? `${round(parseFloat(tracked) / size, 4)}em`) : null,
    case: cased && cased !== 'none' ? cased : null,
  }
}

// newStyle makes a text style a token of the board, with its parts.
export function newStyle(draft, path, name, { tracking = null, case: cased = null, ...font }) {
  if (tokensIn(draft).list.some((token) => token.name === name)) throw new Error(`There is a token ${name} already`)
  setToken(draft, path, name, writeFont(font), 'base', { exact: true })
  if (tracking !== null) setToken(draft, path, `${name}-tracking`, tracking, 'base', { exact: true })
  if (cased !== null) setToken(draft, path, `${name}-case`, cased, 'base', { exact: true })
}
