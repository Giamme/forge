// tokens.js: the board's design tokens: the custom properties of its tokens file, each with its value and,
// when the file has one, its value in the dark.
import * as css from './css.js'

const ROOT = /(^|[\s,])(:root|html)\s*$/
const DARK = [/\[data-(?:theme|mode|color-scheme)=["']?dark["']?\]/, /\.dark\b/]

// modeOf says when a rule's tokens hold: always ('base'), in the dark ('dark'), or not a thing it knows.
function modeOf(rule) {
  const wide = []
  for (let up = rule.parent; up; up = up.parent) wide.push(up)
  const media = wide.find((up) => up.kind === 'at' && up.name === 'media')
  if (media) return /prefers-color-scheme:\s*dark/.test(media.prelude) && ROOT.test(rule.selector.replace(/:not\([^)]*\)/g, '')) ? 'dark' : null
  if (wide.length && !wide.every((up) => up.name === 'layer')) return null
  if (DARK.some((dark) => dark.test(rule.selector))) return 'dark'
  return ROOT.test(rule.selector) ? 'base' : null
}

// switchOf is how the file turns the dark on: 'media', or the attribute or class a page's root wears.
export function switchOf(items) {
  for (const rule of css.walk(items)) {
    if (rule.kind !== 'rule' || modeOf(rule) !== 'dark') continue
    const attr = DARK[0].exec(rule.selector)
    if (attr) return attr[0]
    if (DARK[1].test(rule.selector)) return '.dark'
    return 'media'
  }
  return null
}

const LENGTH = /^-?[\d.]+(px|rem|em|%|ch|vw|vh)$|^0$/
const COLOUR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(.*\)|transparent|currentcolor)$/i
export const isColour = (value) => COLOUR.test(value) || (/^[a-z]+$/i.test(value) && !/^(inherit|initial|unset|none|auto|normal|serif|monospace|bold|sans-serif)$/i.test(value) && typeof CSS !== 'undefined' && !!CSS.supports?.('color', value))

// kindOf says what a token is for: color, gradient (or a picture), space, radius, size (of type), font, weight, line,
// shadow, length, time or other. The value says most of it, the name the rest.
export function kindOf(name, value) {
  if (isColour(value)) return 'color'
  if (/^((repeating-)?(linear|radial|conic)-gradient|url|image-set)\(/i.test(value)) return 'gradient'
  if (/shadow|elevation/.test(name)) return 'shadow'
  if (LENGTH.test(value) || /^(calc|clamp|min|max)\(/.test(value)) {
    if (/radius|round|corner/.test(name)) return 'radius'
    if (/line-?height|leading/.test(name)) return 'line'
    if (/space|gap|pad|gutter|inset|margin/.test(name)) return 'space'
    if (/text|font|type|size/.test(name)) return 'size'
    return 'length'
  }
  if (/^-?[\d.]+m?s$/.test(value)) return 'time'
  if (/^[\d.]+$/.test(value)) return /weight/.test(name) || (Number(value) >= 100 && Number(value) % 50 === 0) ? 'weight' : /line|leading/.test(name) ? 'line' : 'number'
  if (/font|family|face|typeface/.test(name) || /\b(serif|sans-serif|monospace|system-ui)\b/.test(value)) return 'font'
  return 'other'
}

// tokensOf reads the board's tokens: {path, list: [{name, value, dark, kind}], dark}. dark says how the file
// turns its dark values on.
export function tokensOf(board) {
  const path = board.tokensPath
  const sheet = path && board.sheet(path)
  if (!sheet) return { path: null, list: [], dark: null }
  const found = new Map()
  for (const rule of css.walk(sheet.items)) {
    const mode = rule.kind === 'rule' ? modeOf(rule) : null
    if (!mode) continue
    for (const decl of rule.items) {
      if (decl.kind !== 'decl' || !decl.name.startsWith('--')) continue
      const token = found.get(decl.name) ?? { name: decl.name, value: null, dark: null }
      token[mode === 'dark' ? 'dark' : 'value'] = decl.value
      found.set(decl.name, token)
    }
  }
  const list = [...found.values()].map((token) => ({ ...token, value: token.value ?? token.dark }))
  const seen = (value, depth = 0) => {
    const alias = /^var\((--[\w-]+)\)$/.exec(value)
    const to = alias && depth < 8 && found.get(alias[1])
    return to ? seen(to.value ?? to.dark, depth + 1) : value
  }
  for (const token of list) {
    token.shows = seen(token.value)
    token.kind = kindOf(token.name, token.shows)
  }
  return { path, list, dark: switchOf(sheet.items) }
}

// tokensIn reads them as a draft has them by now: what one change of several makes, the next one goes by.
export const tokensIn = (draft, path = draft.board.tokensPath ?? 'tokens.css') => tokensOf({ tokensPath: path, sheet: () => ({ items: css.parse(draft.text(path) ?? '').items }) })

// stepsOf are the board's tokens of a kind that are plain lengths, in pixels: {name, n}.
export const stepsOf = ({ tokens }, kind) =>
  tokens.list.flatMap((token) => {
    const [, n, unit] = (token.kind === kind && /^([\d.]+)(px|rem)?$/.exec(token.shows)) || []
    return n === undefined ? [] : [{ name: token.name, n: Number(n) * (unit === 'rem' ? 16 : 1) }]
  })

// resolve gives what a value with var(--token) in it comes to, for a scheme.
export function resolve(tokens, value, scheme = 'light', depth = 0) {
  return String(value).replace(/var\((--[\w-]+)(?:\s*,\s*([^()]*))?\)/g, (whole, name, other) => {
    const token = tokens.list.find((t) => t.name === name)
    const said = token ? ((scheme === 'dark' && token.dark) || token.value) : other
    return said === undefined || depth > 8 ? whole : resolve(tokens, said, scheme, depth + 1)
  })
}

// paints says that a value is a token that stands for a gradient or a picture, where it could be a colour.
export const paints = (tokens, value) => tokens.list.some(({ name, kind }) => kind === 'gradient' && value.replace(/\s/g, '') === `var(${name})`)

// namesIn are the tokens that a value names.
export const namesIn = (value) => [...String(value ?? '').matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name]) => name)

// ringOf is the way from a token back to itself, once it would have a value: the names on it, or null. A token that is
// made of itself says nothing anywhere.
function ringOf(text, name, value) {
  const { list } = tokensOf({ tokensPath: 'tokens', sheet: () => ({ items: css.parse(text).items }) })
  const made = new Map(list.map((token) => [token.name, [...namesIn(token.value), ...namesIn(token.dark)]]))
  const look = (names, way) => {
    for (const one of names) {
      if (one === name) return way
      if (way.includes(one)) continue
      const found = look(made.get(one) ?? [], [...way, one])
      if (found) return found
    }
    return null
  }
  return look(namesIn(value), [])
}

const rulesOf = (text) => [...css.walk(css.parse(text).items)].filter((item) => item.kind === 'rule')

// setToken gives a token a value, in the light or in the dark; one that is new goes to the end of the file's
// tokens.
export function setToken(draft, path, name, value, mode = 'base') {
  if (!/^--[A-Za-z0-9_-]+$/.test(name)) throw new Error(`${name} is not a token's name: use --words-with-dashes`)
  if (!css.isValue(value)) throw new Error(/\S/.test(value) ? `${name} cannot be ${value}: that is no value of CSS` : `${name} needs a value`)
  const text = draft.text(path) ?? ''
  const ring = ringOf(text, name, value)
  if (ring) throw new Error(ring.length ? `${name} cannot be made of ${ring[0]}, which is made of it` : `${name} cannot be made of itself`)
  const rules = rulesOf(text).filter((rule) => modeOf(rule) === mode)
  const rule = rules.findLast((r) => css.declOf(r, name)) ?? rules.findLast((r) => r.items.some((d) => d.kind === 'decl' && d.name.startsWith('--')))
  if (rule) return draft.edit(path, css.setDecl(text, rule, name, value))
  if (mode === 'base') return draft.edit(path, [{ start: 0, end: 0, text: `:root {\n  ${name}: ${value};\n}\n${text ? '\n' : ''}` }])
  const base = rulesOf(text).findLast((r) => modeOf(r) === 'base')
  const at = base ? base.end : text.length
  draft.edit(path, [{ start: at, end: at, text: `\n\n@media (prefers-color-scheme: dark) {\n  :root {\n    ${name}: ${value};\n  }\n}` }])
}

// dropToken takes a token away. Where the board uses it, what it was stands from then on.
export function dropToken(draft, path, name) {
  const { list } = tokensIn(draft, path)
  const { value } = list.find((token) => token.name === name) ?? {}
  const used = new RegExp(`var\\(\\s*${name}\\s*(,[^()]*)?\\)`, 'g')
  if (value !== undefined) {
    for (const file of draft.board.texts.keys()) {
      const text = draft.text(file)
      if (/\.(css|html)$/.test(file) && text !== null) draft.edit(file, [...text.matchAll(used)].map((m) => ({ start: m.index, end: m.index + m[0].length, text: value })))
    }
  }
  for (;;) {
    const text = draft.text(path)
    const rule = rulesOf(text).find((r) => css.declOf(r, name))
    if (!rule) return
    draft.edit(path, css.dropDecl(text, rule, name))
  }
}

// renameToken gives a token another name, in its file and wherever the board uses it.
export function renameToken(draft, path, name, to) {
  if (!/^--[A-Za-z0-9_-]+$/.test(to)) throw new Error(`${to} is not a token's name: use --words-with-dashes`)
  if (tokensIn(draft, path).list.some((t) => t.name === to)) throw new Error(`There is a token ${to} already`)
  const used = new RegExp(`${name}(?![\\w-])`, 'g')
  for (const file of draft.board.texts.keys()) {
    if (!/\.(css|html)$/.test(file)) continue
    const edits = [...(draft.text(file) ?? '').matchAll(used)].filter((m) => !/[\w-]/.test(draft.text(file)[m.index - 1] ?? '')).map((m) => ({ start: m.index, end: m.index + name.length, text: to }))
    draft.edit(file, edits)
  }
}

// usesOf counts where the board's files use its tokens: name -> how often.
export function usesOf(board) {
  const uses = new Map()
  for (const [file, text] of board.texts) {
    if (!/\.(css|html)$/.test(file)) continue
    for (const name of namesIn(text)) uses.set(name, (uses.get(name) ?? 0) + 1)
  }
  return uses
}

// ---- colours written out

const WRITTEN = /(?<!url\(["']?)#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^()]*\)/gi

// stylesIn are the stretches of a file that say how things look: all of a stylesheet, and of a page its
// <style> and its style attributes.
function stylesIn(file, text) {
  if (file.endsWith('.css')) return [{ start: 0, end: text.length }]
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|\sstyle=("[^"]*"|'[^']*')/gi)].map((m) => ({ start: m.index, end: m.index + m[0].length }))
}

// writtenColors finds where a board writes a colour out: [{file, start, end, text}]. What the tokens
// themselves say is not among them.
function writtenColors(from, path) {
  const list = []
  for (const file of (from.board ?? from).texts.keys()) {
    const text = from.text(file)
    if (!/\.(css|html)$/.test(file) || text === null) continue
    for (const { start, end } of stylesIn(file, text)) {
      for (const m of text.slice(start, end).matchAll(WRITTEN)) {
        const at = start + m.index
        const line = text.slice(Math.max(text.lastIndexOf(';', at), text.lastIndexOf('{', at), text.lastIndexOf('}', at)) + 1, at)
        if (file === path && /^\s*(\/\*[\s\S]*\*\/\s*)?--[\w-]+\s*:/.test(line)) continue
        // An id in a selector or an address looks like one, too.
        if (!/:[^{}]*$/.test(line) && !/style=/.test(line)) continue
        list.push({ file, start: at, end: at + m[0].length, text: m[0] })
      }
    }
  }
  return list
}

// rawColors are the colours the board writes out though it could name them, the most used first: {color, n,
// token}, with the token that has that very value already.
export function rawColors(from) {
  const { path, list } = tokensOf(from.board ?? from)
  const found = new Map()
  for (const { text } of writtenColors(from, path)) found.set(text.toLowerCase(), (found.get(text.toLowerCase()) ?? 0) + 1)
  return [...found].map(([color, n]) => ({ color, n, token: list.find((t) => t.value.toLowerCase() === color)?.name ?? null })).sort((a, b) => b.n - a.n)
}

// nameColor makes a colour that is written out a token, or uses the one there is, wherever the board has it.
export function nameColor(draft, color, name) {
  const { path, list } = tokensIn(draft)
  const places = Map.groupBy(writtenColors(draft, path).filter((place) => place.text.toLowerCase() === color.toLowerCase()), (place) => place.file)
  for (const [file, all] of places) draft.edit(file, all.map(({ start, end }) => ({ start, end, text: `var(${name})` })))
  if (!list.some((token) => token.name === name)) setToken(draft, path, name, color)
}
