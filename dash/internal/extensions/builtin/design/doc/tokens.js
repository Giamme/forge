// tokens.js: the design tokens of a board: the custom properties that the root of its pages has, as a project writes them, in
// one sheet or in several, each with its value, what it is in the dark and in the modes that the sheets have (modes.js), and
// what is said of it. A change goes where the token stands, in the words that are there.
import * as css from './css.js'
import { within } from './edit.js'
import { tokensFile } from './links.js'
import { blockFor, contextsOf, holdsIn, keyOf, lookOf, SCHEME, whenOf } from './modes.js'
import { alikeOf, inForm, readShade } from './shade.js'

// ---- what a value is

const LENGTH = /^[+-]?(\d+\.?\d*|\.\d+)(px|rem|em|%|ch|ex|lh|rlh|vw|vh|vmin|vmax|[sld]v[wh]|cq[wh]|pt|cm|mm|in)$|^0$/i
const COUNTED = /^(calc|clamp|min|max|round)\(/i
const COLOUR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|contrast-color|device-cmyk)\([\s\S]*\)|currentcolor)$/i
const WORDS = /^(inherit|initial|unset|revert|none|auto|normal|serif|monospace|bold|sans-serif)$/i
export const isColour = (value) => COLOUR.test(value) || (/^[a-z]+$/i.test(value) && !WORDS.test(value) && (!!readShade(value) || (typeof CSS !== 'undefined' && !!CSS.supports?.('color', value))))

const SIZE = String.raw`(?:[\d.]+(?:px|rem|em|%|pt|vw|cqw)|(?:calc|clamp|min|max)\(.*?\)|var\([^()]*\))`
// A text style: "650 28px/1.2 var(--font-sans)" has a size, and a typeface behind it.
const STYLE = new RegExp(String.raw`^(?:(?:italic|oblique|normal|bold|bolder|lighter|small-caps|\d{1,4}|var\([^()]*\))\s+)*${SIZE}(?:\s*/\s*(?:[\d.]+[a-z%]*|normal|var\([^()]*\)|calc\(.*?\)))?\s+(?!\d)[^/]*[a-z"')][^/]*$`, 'i')
const LINE = String.raw`(?:solid|dashed|dotted|double|groove|ridge|inset|outset)`
const EDGE = new RegExp(String.raw`^${SIZE}\s+${LINE}(\s|$)|^${LINE}\s+${SIZE}(\s|$)`, 'i')

// What the name of a length, and that of a plain number, says that it is for: the first that fits.
const LENGTHS = [[/radius|round|corner/, 'radius'], [/line-?height|leading/, 'line'], [/tracking|letter-?spacing/, 'tracking'], [/space|gap|pad|gutter|inset|margin/, 'space'], [/text|font|type/, 'size']]
const NUMBERS = [[/weight/, 'weight'], [/line|leading/, 'line']]
const byName = (list, name) => list.find(([words]) => words.test(name))?.[1]

// kindOf says what a token is for: color, gradient (or a picture), type (a text style), space, radius, size (of type), font,
// weight, line, tracking, shadow, border, length, time, ease or other. The value says most of it and the name the rest; where
// neither does, used does: what the board's styles use it for (rolesOf).
export function kindOf(name, value, used = null) {
  if (isColour(value)) return 'color'
  if (/^((repeating-)?(linear|radial|conic)-gradient|url|image-set)\(/i.test(value)) return 'gradient'
  if (/shadow|elevation/.test(name)) return 'shadow'
  if (LENGTH.test(value) || COUNTED.test(value)) return byName(LENGTHS, name) ?? used ?? (/size/.test(name) ? 'size' : 'length')
  if (/^[+-]?[\d.]+m?s$/i.test(value)) return 'time'
  if (/^(cubic-bezier|steps|linear)\(|^(ease(-in|-out|-in-out)?|linear|step-(start|end))$/i.test(value)) return 'ease'
  if (/^[+-]?[\d.]+$/.test(value)) return byName(NUMBERS, name) ?? used ?? (Number(value) >= 100 && Number(value) % 50 === 0 ? 'weight' : 'number')
  if (EDGE.test(value)) return 'border'
  if (STYLE.test(value) && !/^var\([^()]*\)$/.test(value)) return 'type'
  if (/font|family|face|typeface/.test(name) || /\b(serif|sans-serif|monospace|system-ui)\b/.test(value)) return 'font'
  return used ?? 'other'
}

// What a property takes: the kind of a token that it names.
const ROLES = [
  [/^font-size$/, 'size'], [/^line-height$/, 'line'], [/^font-weight$/, 'weight'], [/^font-family$/, 'font'], [/^font$/, 'type'], [/^letter-spacing$/, 'tracking'], [/radius$/, 'radius'],
  [/^(padding|margin|gap|row-gap|column-gap|inset|scroll-margin|scroll-padding)(-|$)/, 'space'], [/^(box|text)-shadow$/, 'shadow'], [/^(transition|animation)-(duration|delay)$/, 'time'], [/timing-function$/, 'ease'],
]
const SPACES = /^(rgb|hsl|hwb|lab|lch|oklab|oklch)a?$/i
const SAID = /(?:^|[;{"'\s])(-{0,2}[a-z][\w-]*)\s*:\s*([^;{}]*?var\(\s*--[^;{}]*)/gi

const known = new Map() // the text of a file -> what it uses tokens for
function rolesIn(text) {
  let found = known.get(text)
  if (found) return found
  if (known.size > 400) known.clear()
  known.set(text, (found = new Map()))
  for (const [, property, value] of text.matchAll(SAID)) {
    const kind = ROLES.find(([takes]) => takes.test(property))?.[1]
    for (const [, fn, name] of value.matchAll(/(?:([\w-]+)\(\s*)?var\(\s*(--[\w-]+)/g)) {
      const role = found.get(name) ?? { kind: null, fn: null }
      role.kind ??= kind ?? null
      if (SPACES.test(fn)) role.fn ??= fn.toLowerCase().replace(/^(rgb|hsl)a$/, '$1')
      found.set(name, role)
    }
  }
  return found
}
// rolesOf says what the files of a board use a token for: {kind, fn}, fn the function of a colour that it stands in.
function rolesOf(texts) {
  const all = [...(texts ?? [])].filter(([path]) => /\.(css|html)$/.test(path)).map(([, text]) => rolesIn(text))
  return (name) => {
    const own = all.map((one) => one.get(name)).filter(Boolean)
    return { kind: own.find(({ kind }) => kind)?.kind ?? null, fn: own.find(({ fn }) => fn)?.fn ?? null }
  }
}

// COLOURISH are the names that a colour has, where three plain numbers do not say it.
const COLOURISH = /rgb|colou?r|primary|secondary|tertiary|accent|brand|ground|surface|border|muted|ink|text|link|ring|danger|error|warn|success|info|gr[ae]y|neutral|red|green|blue|white|black|-\d00?$|-950$/
const BARE = /^[\d.]+(deg|%)?(\s*,\s*|\s+)[\d.]+%?(\s*,\s*|\s+)[\d.]+(deg|%)?(\s*\/\s*[\d.]+%?)?$/
// standsIn is the function that a token of bare numbers stands in, where nothing says it: hsl for 0 0% 100%. Null for one that is
// a value by itself.
function standsIn(name, value, fn) {
  if (!BARE.test(value)) return null
  const fits = (one) => !!one && !!readShade(`${one}(${value})`)
  if (fits(fn)) return fn
  if (/^[\d.]+(deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%/.test(value)) return fits('hsl') ? 'hsl' : null
  if (/^(0?\.\d+|[01]|[\d.]+%)\s+0?\.\d+\s+[\d.]+(deg)?$/.test(value)) return fits('oklch') ? 'oklch' : null
  const [, ...parts] = /^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})$/.exec(value) ?? []
  return parts.length && parts.every((n) => n < 256) && COLOURISH.test(name) ? 'rgb' : null
}

// ended is where a bracket ends that is open at i, past it.
function ended(text, i) {
  for (let depth = 1; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && !--depth) return i + 1
  }
  return text.length
}

// ---- reading the sheets

const parsed = new Map() // the text of a sheet -> its items: what a draft has is read more than once
function itemsOf(text) {
  if (!parsed.has(text)) {
    if (parsed.size > 24) parsed.clear()
    parsed.set(text, css.parse(text).items)
  }
  return parsed.get(text)
}

// withImports lists some sheets, each behind those that it imports from the board: {path, root, system, text, items}. root is
// the sheet that stands in the list.
function withImports(sheets, read) {
  const list = []
  const add = (sheet, depth) => {
    for (const item of depth < 5 ? sheet.items : []) {
      const address = item.kind === 'at' && item.name === 'import' && /^(?:url\(\s*)?["']?([^"')\s]+)/.exec(item.prelude)?.[1]
      const path = address ? within(sheet.path, address) : null
      const other = path && !list.some((one) => one.path === path) && read(path)
      if (other) add({ ...other, path, root: sheet.root, system: sheet.system }, depth + 1)
    }
    if (!list.some((one) => one.path === sheet.path)) list.push(sheet)
  }
  for (const sheet of sheets) add({ ...sheet, root: sheet.path }, 0)
  return list
}

// noted is what a comment behind a declaration on its line says of a token: {about, outdated, instead}, with the place of it.
const NOTE = /[ \t]*;?[ \t]*\/\*([\s\S]*?)\*\//y
function noted(text, decl) {
  NOTE.lastIndex = decl.end
  const found = NOTE.exec(text)
  if (!found || found[0].slice(0, found[0].indexOf('/*')).includes('\n')) return null
  const words = found[1].replace(/\s+/g, ' ').trim()
  const [, about, why] = /^(.*?)(?:(?:@deprecated\b|^deprecated\b|\bdeprecated(?=\s*:))\s*:?\s*(.*))?$/i.exec(words)
  return {
    start: decl.end + found[0].indexOf('/*'),
    end: decl.end + found[0].length,
    about: about.trim() || null,
    outdated: why === undefined ? null : why.trim() || true,
    instead: why === undefined ? null : (/(--[\w-]+)/.exec(why)?.[1] ?? null),
  }
}

// bareOf is a declaration without the comment that follows a last one with no semicolon: it is no part of the value.
export function bareOf(decl) {
  const more = decl.ended ? null : /\s*\/\*(?:(?!\*\/)[\s\S])*\*\/$/.exec(decl.value)
  if (!more) return decl
  const to = decl.to - more[0].length
  return { ...decl, value: decl.value.slice(0, more.index), to, end: to }
}

const SIDES = /light-dark\(/i
// sideOf is what a value is in the light or in the dark, where it says both in a light-dark().
function sideOf(value, scheme) {
  for (let text = value; ; ) {
    const at = text.search(SIDES)
    if (at < 0) return text
    const from = text.indexOf('(', at) + 1
    const to = ended(text, from)
    const both = css.split(text.slice(from, to - 1))
    text = text.slice(0, at) + (both[scheme === 'dark' ? 1 : 0] ?? both[0] ?? '') + text.slice(to)
  }
}
const isPair = (value) => /^light-dark\([\s\S]*\)$/i.test(value) && css.split(value, ' ').length === 1

// MACHINERY are the names that a tool made for itself, and nobody chooses.
const MACHINERY = /^--(tw|un)-/

// isAfter says that a word of the sheets wins over another one.
const isAfter = (a, b) => a.important - b.important || b.isLayered - a.isLayered || a.weight - b.weight || a.order - b.order || a.n - b.n
const strongest = (says) => says.reduce((most, one) => (!most || isAfter(one, most) > 0 ? one : most), null)

// readSheets reads some sheets: the words that they say of tokens, by name, and places, the rules for the root of a page.
function readSheets(sheets) {
  const says = new Map()
  const places = []
  const machinery = new Set()
  const loose = [] // rules that a class or an attribute alone names: they are a mode only if they say what the root says too
  let n = 0
  sheets.forEach((sheet, order) => {
    for (const item of css.walk(sheet.items)) {
      if (item.kind === 'decl' || !item.items) continue
      const decls = item.items.filter((one) => one.kind === 'decl').map(bareOf)
      if (item.kind === 'at' && !decls.length) continue
      for (const { when, key, worn, weight, isRoot, isLayered, isTheme } of contextsOf(item)) {
        const place = { when, key, worn, weight, isLayered, isTheme, order, sheet, item, n: n++, names: [] }
        const found = []
        for (const decl of decls) {
          if (!decl.name.startsWith('--') || /^initial$/i.test(decl.value)) continue
          if (MACHINERY.test(decl.name)) {
            machinery.add(decl.name)
            continue
          }
          place.names.push(decl.name)
          const word = { name: decl.name, raw: decl.value, value: sideOf(decl.value, 'light'), when, key, worn, weight, isLayered, isTheme, important: decl.important, order, n: n++, place, decl }
          found.push(word)
          if (SIDES.test(decl.value) && !when[SCHEME]) found.push({ ...word, value: sideOf(decl.value, 'dark'), when: { ...when, [SCHEME]: 'dark' }, key: keyOf({ ...when, [SCHEME]: 'dark' }), isHalf: true, n: n++ })
        }
        const isMode = decls.every((decl) => decl.name.startsWith('--') || decl.name === 'color-scheme')
        if (!isRoot && (!isMode || !found.length)) continue
        if (isRoot) keep(place, found)
        else loose.push([place, found])
      }
    }
  })
  function keep(place, found) {
    places.push(place)
    for (const word of found) says.set(word.name, [...(says.get(word.name) ?? []), word])
  }
  const base = new Set([...says].filter(([, all]) => all.some(({ key }) => key === 'base')).map(([name]) => name))
  for (const [place, found] of loose) if (place.when[SCHEME] || found.every(({ name }) => base.has(name))) keep(place, found)
  places.sort((a, b) => a.n - b.n)
  return { says, places, machinery: [...machinery] }
}

// groupsOf lists the modes that the sheets have, but for the light and the dark: [{id, names: [{name, worn, changes}]}].
// changes is how many tokens one says.
function groupsOf(places) {
  const groups = new Map()
  for (const { when, worn, names } of places) {
    for (const [group, name] of Object.entries(when)) {
      if (group === SCHEME) continue
      const all = groups.get(group) ?? new Map()
      const one = all.get(name) ?? { name, worn: [], says: new Set() }
      if (Object.keys(when).length === 1) one.worn.push(...worn.filter((word) => !one.worn.includes(word)))
      for (const token of names) one.says.add(token)
      groups.set(group, all.set(name, one))
    }
  }
  return [...groups].map(([id, all]) => ({ id, names: [...all.values()].map(({ says, worn, ...one }) => ({ ...one, worn: worn.length ? worn : [`[data-${id}="${one.name}"]`], changes: says.size })) }))
}

const switched = (places, scheme) => places.find(({ key }) => key === scheme)?.worn[0] ?? null
// lit is what the root wears for the light, where a rule is for that alone: one that is for the root as well holds by itself.
const lit = (places) => switched(places.filter(({ item, worn }) => worn[0] !== 'media' && !places.some((other) => other.item === item && other.key === 'base')), 'light')
// hasLight says that what always holds in some tokens is their dark, and that rules of the light alone say the light.
export const hasLight = ({ places = [] }) => places.some(({ key, item }) => key === 'light' && !places.some((other) => other.item === item && other.key === 'base'))
const kept = new WeakMap() // the items of a sheet -> what was read of it with the others

function readTokens(sheets, path, texts) {
  const last = sheets.at(-1)
  const items = sheets.map((sheet) => sheet.items)
  let read = last && kept.get(last.items)
  if (last && !(read && read.items.length === items.length && read.items.every((one, i) => one === items[i]))) {
    read = { items, ...readSheets(sheets) }
    kept.set(last.items, read)
  }
  if (!read) return { path: null, list: [], dark: null, light: null, groups: [], sheets: [], places: [], machinery: [] }
  const { says, places, machinery } = read
  const roleOf = rolesOf(texts)
  const list = [...says].map(([name, all]) => {
    const of = (key) => strongest(all.filter((one) => one.key === key))
    const [base, dark, light] = ['base', 'dark', 'light'].map(of)
    const first = base ?? dark ?? light ?? strongest(all)
    const { sheet } = first.place
    const note = noted(sheet.text, first.decl) ?? all.map((one) => noted(one.place.sheet.text, one.decl)).find(Boolean)
    const modes = Object.fromEntries([...new Set(all.map(({ key }) => key))].filter((key) => !/^(base|dark|light)$/.test(key)).map((key) => [key, of(key).value]))
    // What the shared system says under the board's own word for it.
    const under = !sheet.system && strongest(all.filter((one) => one.key === 'base' && one.place.sheet.system))
    return {
      name, value: first.value, dark: dark?.value ?? null, light: light?.value ?? null, modes, says: all,
      sheet: sheet.path, system: !!sheet.system, isTheme: first.isTheme, over: under ? { sheet: under.place.sheet.path, value: under.value } : null,
      about: note?.about ?? null, outdated: note?.outdated ?? null, instead: note?.instead ?? null,
    }
  })
  const found = new Map(list.map((token) => [token.name, token]))
  const seen = (value, depth = 0) => {
    const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)
    const to = alias && depth < 8 && found.get(alias[1])
    return to ? seen(to.value, depth + 1) : value
  }
  for (const token of list) {
    const shows = seen(token.value)
    const { kind, fn } = roleOf(token.name)
    const alias = /^var\(\s*(--[\w-]+)/.exec(token.value)?.[1]
    token.fn = standsIn(token.name, shows, fn ?? (alias && roleOf(alias).fn))
    token.shows = token.fn ? `${token.fn}(${shows})` : shows
    token.use = token.fn ? `${token.fn}(var(${token.name}))` : `var(${token.name})`
    token.kind = token.fn ? 'color' : kindOf(token.name, shows, kind)
  }
  // Beside a text style stand its spacing and its case: they are parts of it.
  for (const token of list) {
    const style = /^(--.+)-(tracking|case)$/.exec(token.name)
    if (style && found.get(style[1])?.kind === 'type') Object.assign(token, { kind: style[2], of: style[1] })
  }
  const dark = switched(places, 'dark') ?? (list.some((token) => token.says.some((one) => one.isHalf)) ? 'media' : null)
  return { path, list, dark, light: lit(places), groups: groupsOf(places), sheets, places, machinery }
}

// sheetsOf are the sheets of a board that hold its tokens, the weakest first: those of the shared system, then its own.
function sheetsOf(board) {
  const { tokensPath: path } = board
  const own = path ? board.sheet(path) : null
  return board.tokenSheets ?? (own ? [{ path, text: own.text, items: own.items, system: false }] : [])
}

const last = new WeakMap() // a board -> its tokens, until it says something else

// tokensOf reads the board's tokens: {path, list, dark, light, groups, sheets}. path is the board's own sheet of them, dark and
// light how the files turn those values on: media, or the attribute or class that a page's root wears. A token is {name, value,
// dark, modes, shows, kind, use, sheet, system, about, outdated, instead}: modes has its value in each mode that says one
// (keyOf of modes.js), shows what stands behind an alias, use what a style says to have it, and sheet where it stands. system
// says that this is the shared design system's; over is what that says of one that the board has its own word for.
export function tokensOf(board) {
  const { turns, over = null } = board
  const sheets = sheetsOf(board)
  const has = last.get(board)
  if (has && turns !== undefined && has.turns === turns && has.over === over && has.items.length === sheets.length && has.items.every((one, i) => one === sheets[i].items)) return has.tokens
  const texts = board.texts && over ? [...new Set([...board.texts.keys(), ...over.texts.keys()])].map((path) => [path, board.text(path) ?? '']) : board.texts
  const tokens = readTokens(withImports(sheets, (path) => board.sheet?.(path)), board.tokensPath ?? null, texts)
  if (typeof board === 'object') last.set(board, { turns, over, items: sheets.map(({ items }) => items), tokens })
  return tokens
}

// tokensIn reads them as a draft has them by now: what one change of several makes, the next one goes by.
export function tokensIn(draft, path = draft.board.tokensPath ?? 'tokens.css') {
  const read = (one) => {
    const text = draft.text(one)
    return text === null ? null : { text, items: itemsOf(text) }
  }
  const list = (draft.tokenSheets ?? draft.board.tokenSheets ?? []).map(({ path: one, system }) => ({ path: one, system }))
  if (!list.some((one) => one.path === path)) list.push({ path, system: false })
  const sheets = list.map((one) => ({ system: false, ...one, ...(read(one.path) ?? { text: '', items: [] }) }))
  return readTokens(withImports(sheets, read), path, [...draft.board.texts.keys()].map((one) => [one, draft.text(one) ?? '']))
}

// readCss reads the tokens of a stylesheet that is no file of a board, as one that somebody brings.
export const readCss = (text, path = 'tokens.css') => readTokens([{ path, root: path, system: false, text, items: css.parse(text).items }], path, [[path, text]])

// ---- what a value comes to

// stepsOf are the board's tokens of a kind that are plain lengths, in pixels: {name, n}.
export const stepsOf = ({ tokens }, kind) =>
  tokens.list.flatMap((token) => {
    const [, n, unit] = (token.kind === kind && /^([\d.]+)(px|rem)?$/.exec(token.shows)) || []
    return n === undefined ? [] : [{ name: token.name, n: Number(n) * (unit === 'rem' ? 16 : 1) }]
  })

// valueIn is what a token is in a look, a scheme or {scheme, modes}: of all that the sheets say of it there, what wins.
export function valueIn(token, look = 'light') {
  const at = lookOf(look)
  if (token.says) return strongest(token.says.filter(({ when }) => holdsIn(when, at)))?.value ?? token.value
  return (at[SCHEME] === 'dark' && token.dark) || token.value
}
// isSaidIn says that a token has a word of its own for a mode.
export const isSaidIn = (token, mode) => token.says.some(({ key }) => key === keyOf(whenOf(mode)))

const VAR = /var\(\s*(--[\w-]+)\s*/g
// eachVar gives a value with what make says in the place of each var() in it: make gets its name and what stands in for it.
function eachVar(value, make) {
  let out = ''
  let i = 0
  VAR.lastIndex = 0
  for (let found = VAR.exec(value); found; found = VAR.exec(value)) {
    const to = ended(value, VAR.lastIndex)
    const rest = value.slice(VAR.lastIndex, to - 1)
    out += value.slice(i, found.index) + make(found[1], rest.startsWith(',') ? rest.slice(1).trim() : undefined, value.slice(found.index, to))
    i = VAR.lastIndex = to
  }
  return out + value.slice(i)
}

// resolve gives what a value with var(--token) in it comes to, in a look.
export function resolve(tokens, value, look = 'light', depth = 0) {
  return eachVar(String(value), (name, other, whole) => {
    const token = tokens.list.find((t) => t.name === name)
    const said = token ? valueIn(token, look) : other
    return said === undefined || depth > 8 ? whole : resolve(tokens, said, look, depth + 1)
  })
}

// paints says that a value is a token that stands for a gradient or a picture, where it could be a colour.
export const paints = (tokens, value) => tokens.list.some(({ name, kind }) => kind === 'gradient' && value.replace(/\s/g, '') === `var(${name})`)

// namesIn are the tokens that a value names.
export const namesIn = (value) => [...String(value ?? '').matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name]) => name)

// ---- changing them

const NAME = /^--[A-Za-z0-9_-]+$/
function mustBeName(name) {
  if (!NAME.test(name)) throw new Error(`${name} is not a token's name: use --words-with-dashes`)
}

// ringOf is the way from a token back to itself, once it would have a value: the names on it, or null. A token that is
// made of itself says nothing anywhere.
function ringOf(list, name, value) {
  const made = new Map(list.map((token) => [token.name, token.says.flatMap(({ raw }) => namesIn(raw))]))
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

// behind is where the line of a declaration ends, with what is said of it.
function behind(text, decl) {
  return noted(text, decl)?.end ?? (decl.ended ? decl.end + 1 : decl.end)
}

const plainly = (said) => String(said ?? '').replace(/\*\//g, '* /').replace(/\s+/g, ' ').trim()
// noteFor is what is said of a token, as the words of the comment behind it.
export function noteFor({ about = null, outdated = null, instead = null }) {
  const why = instead ? `use ${instead}` : outdated === true || !outdated ? '' : plainly(outdated)
  return [plainly(about), ...(outdated || instead ? [['@deprecated', why].filter(Boolean).join(' ')] : [])].filter(Boolean).join(' ')
}
const lineOf = ([name, value, note]) => `${name}: ${value};${note ? ` /* ${note} */` : ''}`

// added puts declarations, [name, value, what is said of it], at the end of a rule.
function added(text, rule, lines) {
  const last = rule.items.findLast((item) => item.kind === 'decl')
  const near = last && bareOf(last)
  const written = lines.map(lineOf)
  if (!near) {
    const [edit] = css.setDecl(text, rule, ...lines[0])
    const indent = css.indentAt(text, rule.start) + css.step(text)
    return [{ ...edit, text: edit.text.replace(`${lines[0][0]}: ${lines[0][1]};`, () => written.join(`\n${indent}`)) }]
  }
  const own = /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', near.start - 1) + 1, near.start))
  const at = behind(text, near)
  const between = own ? `\n${css.indentAt(text, near.start)}` : ' '
  // A last one without its semicolon gets it first.
  return [...(near.ended ? [] : [{ start: near.end, end: near.end, text: ';' }]), { start: at, end: at, text: written.map((line) => between + line).join('') }]
}

// bareIn is a value as a token has to say it that stands in a function: hsl(0 0% 100%) is 0 0% 100% there.
function bareIn(tokens, token, value) {
  const { fn } = token
  const inside = new RegExp(`^${fn}a?\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)$`, 'i').exec(value.trim())?.[1].trim()
  if (inside && (!readShade(value) || BARE.test(inside))) return inside
  const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value.trim())?.[1]
  if (alias && tokens.list.find((one) => one.name === alias)?.fn === fn) return value
  const now = inForm(resolve(tokens, value), resolve(tokens, token.value), fn)
  if (!readShade(`${fn}(${now})`)) throw new Error(`${token.name} holds the numbers of ${fn}(): it cannot be ${value}`)
  return now
}

// besideOf are the places where a file says a mode in more than one way, as for the dark by the browser's word and by an
// attribute: each has to say what the others do.
function besideOf(places) {
  const found = new Map()
  for (const place of places) found.set(`${place.sheet.path} ${place.worn} ${place.isLayered}`, place)
  return [...found.values()]
}

// mustFit says why a token cannot have a value: what is no value of CSS, and one that comes back to the token itself.
function mustFit(tokens, name, value) {
  mustBeName(name)
  if (!css.isValue(value)) throw new Error(/\S/.test(value) ? `${name} cannot be ${value}: that is no value of CSS` : `${name} needs a value`)
  const ring = ringOf(tokens.list, name, value)
  if (ring) throw new Error(ring.length ? `${name} cannot be made of ${ring[0]}, which is made of it` : `${name} cannot be made of itself`)
}

// setToken gives a token a value, for always or in a mode (dark, density=compact). It goes where the token says it now; a
// new one to the end of the tokens. path is the sheet, null for the one where the token stands. own has the board say it over
// what the shared system says. A colour keeps the form that it has there, unless exact says that the value stays as it is.
export function setToken(draft, path, name, value, mode = 'base', { own = false, exact = false } = {}) {
  const tokens = tokensIn(draft, path ?? (draft.board.tokensPath || undefined))
  mustFit(tokens, name, value)
  const token = tokens.list.find((one) => one.name === name)
  const home = path ?? (own || !token ? tokensFile(draft) : tokens.sheets.find((sheet) => sheet.path === token.sheet).root)
  const isHere = ({ place }) => place.sheet.path === home || place.sheet.root === home
  const has = (key) => tokens.places.some((place) => place.key === key && isHere({ place }))
  const asked = keyOf(whenOf(mode))
  // Without rules for the light, what always holds is the light.
  const key = asked === 'light' && !has('light') ? 'base' : asked
  const saysAs = (one) => (token?.says ?? []).filter((word) => word.key === one && isHere(word))
  const winner = strongest(saysAs(key))
  const to = token?.fn ? bareIn(tokens, token, value) : exact || !token ? value.trim() : inForm(value, winner?.value ?? token.value)
  // The dark of a colour stands beside its light where the sheet has it so.
  const isBeside = !winner && key === 'dark' && !has('dark') && isColour(to) && tokens.list.some((one) => one.says.some(({ isHalf }) => isHalf))
  const pair = winner ? isPair(winner.raw) && winner : isBeside && strongest(saysAs('base'))
  if (pair) setSide(draft, pair, to, winner && !winner.isHalf ? 'light' : 'dark')
  else if (!winner || winner.isHalf) addTo(draft, tokens, home, key, [[name, to]])
  else {
    const dark = winner.raw === winner.value ? null : sideOf(winner.raw, 'dark')
    const same = saysAs(key).filter((one) => one === winner || (!one.isHalf && one.raw === winner.raw))
    for (const [sheet, all] of Map.groupBy(same, (one) => one.place.sheet.path)) write(draft, sheet, all.map((one) => say(one, to)))
    // A value with a light-dark() somewhere in it, such as a shadow: its dark gets a word of its own.
    if (dark && !token.says.some((one) => one.key === 'dark' && !one.isHalf)) setToken(draft, home, name, dark, 'dark', { exact: true })
  }
}
// setSide says one side of a light-dark(), or of a value that becomes one.
function setSide(draft, word, to, side) {
  const [light, dark] = ['light', 'dark'].map((one) => (one === side ? to : sideOf(word.raw, one)))
  write(draft, word.place.sheet.path, [say(word, light === dark ? light : `light-dark(${light}, ${dark})`)])
}

// setTokens gives many tokens other values in one go, each [name, value, mode]: what setToken does for each, but where a line
// only gets another value it reads the sheets once for all of them.
export function setTokens(draft, changes) {
  const tokens = tokensIn(draft)
  const edits = new Map()
  const rest = []
  for (const change of changes) {
    const [name, value, mode = 'base'] = change
    const token = tokens.list.find((one) => one.name === name)
    const words = token?.says.filter((one) => one.key === keyOf(whenOf(mode)) && one.place.sheet.path === token.sheet) ?? []
    const winner = strongest(words)
    if (!winner || !css.isValue(value) || words.some(({ isHalf, raw, value: said }) => isHalf || raw !== said) || ringOf(tokens.list, name, value)) {
      rest.push(change)
      continue
    }
    const to = token.fn ? bareIn(tokens, token, value) : inForm(value, winner.value)
    const all = words.filter((one) => one === winner || one.raw === winner.raw).map((one) => say(one, to))
    edits.set(token.sheet, [...(edits.get(token.sheet) ?? []), ...all])
  }
  for (const [path, all] of edits) write(draft, path, all)
  for (const [name, value, mode] of rest) setToken(draft, null, name, value, mode)
}

// addTo writes lines of a mode that the sheet does not say yet: to the end of its rules, or into one of their own.
function addTo(draft, tokens, home, key, lines) {
  const there = tokens.places.filter((place) => place.key === key && (place.sheet.path === home || place.sheet.root === home))
  const fit = there.filter(({ names }) => names.length)
  const places = key === 'base' ? [(fit.length ? fit : there).findLast(({ isTheme }) => !isTheme) ?? (fit.length ? fit : there).at(-1)].filter(Boolean) : besideOf(there)
  for (const [sheet, all] of Map.groupBy(places, (place) => place.sheet.path)) write(draft, sheet, all.flatMap((place) => added(place.sheet.text, place.item, lines)))
  if (!places.length) addPlace(draft, tokens, home, whenOf(key), lines)
}

// addTokens writes many new tokens in one go, each [name, value, what is said of it], for always or in a mode.
export function addTokens(draft, path, lines, mode = 'base') {
  for (const [name, value] of lines) {
    mustBeName(name)
    if (!css.isValue(value)) throw new Error(`${name} cannot be ${value}: that is no value of CSS`)
  }
  if (lines.length) addTo(draft, tokensIn(draft, path), path, keyOf(whenOf(mode)), lines)
}
const say = ({ decl }, to) => ({ start: decl.from, end: decl.to, text: to })
const write = (draft, path, edits) => draft.edit(path, edits)

// addPlace writes a rule for a mode that the sheet has none for: behind the last of its group, or behind the tokens.
export function addPlace(draft, tokens, path, when, lines) {
  const text = draft.text(path) ?? ''
  const here = tokens.places.filter(({ sheet }) => sheet.path === path)
  const said = lines.map(lineOf)
  const unit = css.step(text)
  if (!Object.keys(when).length) {
    const top = css.parse(text).items
    const past = top.findLastIndex((item) => item.kind === 'at' && /^(charset|import)$/.test(item.name))
    const at = past < 0 ? 0 : top[past].end
    return write(draft, path, [{ start: at, end: at, text: `${past < 0 ? '' : '\n\n'}${blockFor(when, said, unit)}\n${past < 0 && text ? '\n' : ''}` }])
  }
  const groups = Object.keys(when).filter((group) => group !== SCHEME)
  const near = here.findLast((place) => groups.some((group) => place.when[group])) ?? here.at(-1)
  let item = near?.item
  while (item?.parent) item = item.parent
  const at = item ? item.end : text.trimEnd().length
  return write(draft, path, [{ start: at, end: at, text: `${at ? '\n\n' : ''}${blockFor(when, said, unit, { dark: tokens.dark, worn: wornLike(tokens) })}${at ? '' : '\n'}` }])
}

// wornLike gives what the root wears for a mode of a group: what the sheets say, or the like of it for a new one.
const wornLike = (tokens) => (group, name) => {
  const names = tokens.groups.find(({ id }) => id === group)?.names ?? []
  const own = names.find((one) => one.name === name)?.worn[0]
  if (own) return own
  const like = names.find(({ worn: [word] }) => word.startsWith('.'))
  return like ? like.worn[0].replace(like.name, name) : null
}

// cutOut takes declarations out of a sheet, each with the line it stands on and what is said of it.
export const cutOut = (text, words) =>
  words.map(({ decl, place }) => {
    const line = text.lastIndexOf('\n', decl.start - 1) + 1
    const end = behind(text, decl)
    const alone = line > place.item.open && /^[ \t]*$/.test(text.slice(line, decl.start)) && /^[ \t]*(\n|$)/.test(text.slice(end))
    if (alone) return { start: line - 1, end: end + /^[ \t]*/.exec(text.slice(end))[0].length, text: '' }
    const spaces = /^[ \t]*/.exec(text.slice(end, place.item.close))[0].length
    const before = end + spaces >= place.item.close ? /[ \t]*$/.exec(text.slice(place.item.open, decl.start))[0].length : 0
    return { start: decl.start - before, end: end + (before ? 0 : spaces), text: '' }
  })

const isOnce = (words) => words.filter((one, i) => words.findIndex(({ decl }) => decl === one.decl) === i)
function cutWords(draft, words) {
  for (const [path, all] of Map.groupBy(isOnce(words), (one) => one.place.sheet.path)) write(draft, path, cutOut(all[0].place.sheet.text, all))
}

const partsOf = (tokens, name) => tokens.list.filter((token) => token.of === name).map((token) => token.name)

// unsetToken has a token say nothing of its own for a mode: there it is what it is without that.
export function unsetToken(draft, name, mode) {
  const token = tokensIn(draft).list.find((one) => one.name === name)
  const key = keyOf(whenOf(mode))
  const words = token?.says.filter((one) => one.key === key) ?? []
  for (const half of words.filter(({ isHalf }) => isHalf)) write(draft, half.place.sheet.path, [say(half, sideOf(half.raw, 'light'))])
  cutWords(draft, words.filter(({ isHalf }) => !isHalf))
}

// dropOwn takes away what the board says of a token over the shared system, which then holds again.
export const dropOwn = (draft, name) => cutWords(draft, tokensIn(draft).list.find((one) => one.name === name)?.says.filter(({ place }) => !place.sheet.system) ?? [])

// placesIn are the places where a text names a token as a value: {start, end, at} of its var(), at being where the name stands,
// and around, the function of a colour that it stands in: {start, end, fn, more}, more being how much of it shows.
function placesIn(text, name) {
  const list = []
  for (const found of text.matchAll(new RegExp(`var\\(\\s*(?=${name}(?![\\w-]))`, 'g'))) {
    const at = found.index + found[0].length
    const end = ended(text, found.index + 4)
    const [before, fn] = /\b(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(\s*$/i.exec(text.slice(Math.max(0, found.index - 12), found.index)) ?? []
    const to = fn ? ended(text, end) : end
    list.push({ start: found.index, end, at, around: fn ? { start: found.index - before.length, end: to, fn: fn.toLowerCase(), more: text.slice(end, to - 1).replace(/^[\s,/]+/, '').trim() } : null })
  }
  return list
}
// rawOf is what a token says for always, in the light and in the dark where it says both in one word.
export function rawOf(token) {
  const raw = strongest(token.says.filter(({ key }) => key === 'base'))?.raw
  return raw && isPair(raw) ? raw : token.value
}
// writeOut has a value stand wherever the files that isMeant names use a token.
export function writeOut(draft, name, value, isMeant = () => true) {
  for (const file of draft.board.texts.keys()) {
    const text = draft.text(file)
    if (!/\.(css|html)$/.test(file) || text === null || !isMeant(file)) continue
    const places = placesIn(text, name)
    draft.edit(file, places.filter(({ start }, i) => !places.slice(0, i).some((one) => start < one.end)).map(({ start, end }) => ({ start, end, text: value })))
  }
}

// dropToken takes a token away. Where the board uses it, what it was stands from then on. Of one that the board has its own
// word for over the shared system, that word goes.
export function dropToken(draft, path, name) {
  const tokens = tokensIn(draft, path ?? undefined)
  const token = tokens.list.find((one) => one.name === name)
  if (!token) return
  if (token.over) {
    dropOwn(draft, name)
    return
  }
  writeOut(draft, name, rawOf(token))
  for (const one of [name, ...partsOf(tokens, name)]) cutWords(draft, tokensIn(draft, path ?? undefined).list.find((it) => it.name === one)?.says ?? [])
}

const mentions = (text, name) => [...text.matchAll(new RegExp(`${name}(?![\\w-])`, 'g'))].filter(({ index }) => !/[\w-]/.test(text[index - 1] ?? ''))

// renameToken gives a token another name, in its file and wherever the board uses it. The parts of a text style go along.
export function renameToken(draft, path, name, to) {
  mustBeName(to)
  const tokens = tokensIn(draft, path ?? undefined)
  if (tokens.list.some((t) => t.name === to)) throw new Error(`There is a token ${to} already`)
  callAnew(draft, new Map([[name, to], ...partsOf(tokens, name).map((part) => [part, part.replace(name, to)])]))
}
// callAnew has the files that isMeant names call some tokens otherwise: names is a Map(was -> now).
export function callAnew(draft, names, isMeant = () => true) {
  for (const file of draft.board.texts.keys()) {
    if (!/\.(css|html)$/.test(file) || !isMeant(file)) continue
    const text = draft.text(file) ?? ''
    draft.edit(file, [...names].flatMap(([from, next]) => mentions(text, from).map((m) => ({ start: m.index, end: m.index + from.length, text: next }))))
  }
}

// madeOf are a token and all that it is made of.
function madeOf(list, name, found = new Set()) {
  if (found.has(name)) return found
  found.add(name)
  for (const token of list) if (token.name === name || token.of === name) for (const { raw } of token.says) for (const one of namesIn(raw)) madeOf(list, one, found)
  return found
}

// replaceToken has another token stand wherever the board uses one, but for what that other one is made of. The first one
// stays, with nothing that uses it. isMeant says which files.
export function replaceToken(draft, name, to, isMeant = () => true) {
  const tokens = tokensIn(draft)
  const [from, next] = [name, to].map((one) => tokens.list.find((token) => token.name === one))
  if (!from || !next) throw new Error(`There is no token ${from ? to : name}`)
  if (from === next) return
  const made = madeOf(tokens.list, to)
  const stays = tokens.list.filter((token) => made.has(token.name) || made.has(token.of)).flatMap((token) => token.says)
  const shown = (more) => (more.endsWith('%') ? more : `${Number((Number(more) * 100).toFixed(1))}%`)
  for (const file of draft.board.texts.keys()) {
    const text = draft.text(file)
    if (!/\.(css|html)$/.test(file) || text === null || !isMeant(file)) continue
    const own = stays.filter(({ place }) => place.sheet.path === file)
    const uses = placesIn(text, name).filter(({ start }) => !own.some(({ decl }) => start >= decl.start && start < decl.end))
    draft.edit(
      file,
      uses.map(({ start, end, at, around }) => {
        if (from.fn === next.fn) return { start: at, end: at + name.length, text: to }
        if (!from.fn || !around) return { start, end, text: next.use }
        // The numbers of a colour gave way to a colour: how much of it shows is said of that one.
        return { start: around.start, end: around.end, text: !around.more ? next.use : next.fn ? next.use.replace(/\)$/, ` / ${around.more})`) : `color-mix(in srgb, ${next.use} ${shown(around.more)}, transparent)` }
      }),
    )
  }
}

// setAbout says what a token is for, and whether it is outdated and what to use instead: the comment behind it on its line.
export function setAbout(draft, name, { about = null, outdated = null, instead = null }) {
  const token = tokensIn(draft).list.find((one) => one.name === name)
  if (!token) throw new Error(`There is no token ${name}`)
  const word = strongest(token.says.filter(({ key }) => key === 'base')) ?? token.says[0]
  const { text, path } = word.place.sheet
  const words = noteFor({ about, outdated, instead })
  const has = noted(text, word.decl)
  const at = word.decl.ended ? word.decl.end + 1 : word.decl.end
  if (has) return write(draft, path, [{ start: words ? has.start : at, end: has.end, text: words && `/* ${words} */` }])
  return words ? write(draft, path, [{ start: at, end: at, text: `${word.decl.ended ? '' : ';'} /* ${words} */` }]) : undefined
}

// moveToken puts a token before or behind another one, where that stands in the file: the lists have them in that order.
export function moveToken(draft, name, to, where = 'before') {
  const tokens = tokensIn(draft)
  const [word, other] = [name, to].map((one) => strongest(tokens.list.find((token) => token.name === one)?.says.filter(({ key }) => key === 'base') ?? []))
  if (!word || !other || name === to) return
  if (word.place.sheet.path !== other.place.sheet.path) throw new Error(`${name} and ${to} stand in two files`)
  const { text, path } = word.place.sheet
  const own = `${text.slice(word.decl.start, word.decl.end)};${text.slice(word.decl.ended ? word.decl.end + 1 : word.decl.end, behind(text, word.decl))}`
  const line = /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', other.decl.start - 1) + 1, other.decl.start))
  const between = line ? `\n${css.indentAt(text, other.decl.start)}` : ' '
  const at = where === 'before' ? other.decl.start : behind(text, other.decl)
  const end = !other.decl.ended && where !== 'before' ? [{ start: other.decl.end, end: other.decl.end, text: ';' }] : []
  const [gone] = cutOut(text, [word])
  // Right behind the one before it, or before the one behind it, it stands there already.
  if (at >= gone.start && at <= gone.end) return
  write(draft, path, [gone, ...end, { start: at, end: at, text: where === 'before' ? own + between : between + own }])
}

// asRoot has a page of the browser read what a sheet says in the @theme of Tailwind, which only Tailwind knows.
export function asRoot(draft, path) {
  const text = draft.text(path) ?? ''
  write(draft, path, css.parse(text).items.filter((item) => item.kind === 'at' && item.name === 'theme' && item.items).map((item) => ({ start: item.start, end: item.open - 1, text: ':root ' })))
}

// usesOf counts where the board's files use its tokens: name -> how often. isMeant picks the files, where not all of them count.
export function usesOf(board, isMeant = () => true) {
  const uses = new Map()
  for (const [file, text] of board.texts) {
    if (!/\.(css|html)$/.test(file) || !isMeant(file)) continue
    for (const name of namesIn(text)) uses.set(name, (uses.get(name) ?? 0) + 1)
  }
  return uses
}

// ---- colours written out

const TAKES = /color$|^(background|border|outline|box-shadow|text-shadow|fill|stroke|text-decoration|column-rule|caret|filter|mask|background-image|border-(top|right|bottom|left|block|inline)(-(start|end))?)$/
const SHADE = /url\((?:"[^"]*"|'[^']*'|[^)]*)\)|"[^"]*"|'[^']*'|#[0-9a-f]{3,8}(?![\w-])|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w.#-])[a-z]+(?![\w(-])/gi

// shadesIn are the colours that a value writes out: [{start, end, text}]. One that is made of a token is none.
function shadesIn(value, named = true) {
  const list = []
  SHADE.lastIndex = 0
  for (let found = SHADE.exec(value); found; found = SHADE.exec(value)) {
    let [text] = found
    if (text.endsWith('(') && !/^url/i.test(text)) {
      text = value.slice(found.index, ended(value, SHADE.lastIndex))
      SHADE.lastIndex = found.index + text.length
    } else if (/^(url\(|["'])/i.test(text) || (!named && !text.startsWith('#')) || /^transparent$/i.test(text)) continue
    if (readShade(text)) list.push({ start: found.index, end: found.index + text.length, text })
  }
  return list
}

const written = new Map() // the text of a file, and whether it holds tokens -> the colours that it writes out
function shadesOf(file, text, isTokens) {
  const key = `${isTokens} ${file.endsWith('.css')} ${text}`
  let found = written.get(key)
  if (found) return found
  if (written.size > 400) written.clear()
  written.set(key, (found = []))
  const read = (part, start, items) => {
    for (const { kind, name, value, from } of css.walk(items)) {
      if (kind !== 'decl' || (isTokens && name.startsWith('--'))) continue
      for (const one of shadesIn(value, TAKES.test(name))) found.push({ start: start + from + one.start, end: start + from + one.end, text: one.text })
    }
  }
  if (file.endsWith('.css')) read(text, 0, css.parse(text).items)
  else {
    for (const m of text.matchAll(/(<style[^>]*>)([\s\S]*?)<\/style>|(\sstyle=)("[^"]*"|'[^']*')/gi)) {
      const [start, part] = m[1] ? [m.index + m[1].length, m[2]] : [m.index + m[3].length + 1, m[4].slice(1, -1)]
      read(part, start, m[1] ? css.parse(part).items : css.inline(part).items)
    }
  }
  return found
}

// writtenColors finds where a board writes a colour out: [{file, start, end, text}]. What the tokens
// themselves say is not among them.
function writtenColors(from, sheets) {
  return [...(from.board ?? from).texts.keys()].flatMap((file) => {
    const text = from.text(file)
    return /\.(css|html)$/.test(file) && text !== null ? shadesOf(file, text, sheets.some(({ path }) => path === file)).map((one) => ({ file, ...one })) : []
  })
}

// rawColors are the colours the board writes out though it could name them, the most used first: {color, n,
// token}, with the token that has that very value already. #fff, #FFFFFF and white are one.
export function rawColors(from) {
  const { sheets, list } = tokensOf(from.board ?? from)
  const found = Map.groupBy(writtenColors(from, sheets), ({ text }) => alikeOf(text))
  const named = new Map(list.filter((token) => token.kind === 'color' && !namesIn(token.shows).length).map((token) => [alikeOf(token.shows), token.name]).reverse()) // of two the first one
  return [...found]
    .map(([alike, all]) => {
      const words = [...Map.groupBy(all, ({ text }) => text.toLowerCase())].sort((a, b) => b[1].length - a[1].length)
      return { color: words[0][0], n: all.length, token: named.get(alike) ?? null }
    })
    .sort((a, b) => b.n - a.n)
}

// nameColor makes a colour that is written out a token, or uses the one there is, wherever the board has it.
export function nameColor(draft, color, name) {
  const { path, list, sheets } = tokensIn(draft)
  const token = list.find((one) => one.name === name)
  const places = Map.groupBy(writtenColors(draft, sheets).filter((place) => alikeOf(place.text) === alikeOf(color)), (place) => place.file)
  for (const [file, all] of places) draft.edit(file, all.map(({ start, end }) => ({ start, end, text: token?.use ?? `var(${name})` })))
  if (!token) setToken(draft, path, name, color)
}
