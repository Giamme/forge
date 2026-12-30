// values.js: what a board writes out where a token could stand: colours, sizes of type, gaps, corners and typefaces, wherever a
// page or a stylesheet says one, and which token says the same, or nearly. #fff, #ffffff and white are one colour here (hues.js).
import { whole } from './bits.js'
import * as css from './css.js'
import { far, NEAR, read, SAME } from './hues.js'
import { firstOf } from './fonts.js'
import { walk } from './markup.js'
import { isColour, stepsOf, tokensIn, tokensOf } from './tokens.js'

// A board, or a draft of one, is asked the same way. pathsOf are the files that say how things look; those of the shared system,
// and what is kept of a page as it was imported or was once, are none of the board's own.
const textsOf = (from) => (from.board ? new Set([...from.board.texts.keys(), ...from.texts.keys()]) : new Set(from.texts.keys()))
export const isOwn = (path) => !/^(\.\.\/|imported\/|versions\/)/.test(path)
export const pathsOf = (from) => [...textsOf(from)].filter((path) => /\.(css|html)$/.test(path) && isOwn(path) && from.text(path) !== null)

// ---- what is written out

const COLOURED = /colou?r|^background|^border|^outline|shadow$|^fill$|^stroke$|^text-decoration|^--/
const KINDS = [
  ['space', /^(padding|margin|gap|row-gap|column-gap|grid-gap|scroll-(padding|margin))(-|$)/],
  ['size', /^font(-size)?$/],
  ['radius', /^border(-[a-z]+-[a-z]+)?-radius$/],
]
const COLOUR = /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\([^()]*\)|(?<![\w.#-])[a-z]{3,}(?![\w(.-])/gi
const LENGTH = /(?<![\w.#-])(\d*\.?\d+)(px|rem)\b/g
const KEYWORDS = /^(transparent|currentcolor|inherit|initial|unset|none|auto|solid|dashed|dotted|inset)$/i

// blanked is a value with what is no plain word of it left out, each letter as a space: strings, addresses, and what a function
// works out. A colour that is mixed of others is one of its own.
function blanked(text) {
  let said = text
  const clear = (at, length) => (said = said.slice(0, at) + ' '.repeat(length) + said.slice(at + length))
  for (const m of text.matchAll(/"[^"]*"|'[^']*'|\/\*[\s\S]*?\*\//g)) clear(m.index, m[0].length)
  for (const m of text.matchAll(/\b(url|var|calc|clamp|min|max|env|attr|color-mix|light-dark|color|counter|format)\(|\((?=\s*from\b)/gi)) {
    let [depth, end] = [0, m.index + m[0].length - 1]
    do depth += { '(': 1, ')': -1 }[said[end++]] ?? 0
    while (depth > 0 && end < said.length)
    clear(m.index, end - m.index)
  }
  return said
}

const DARK = /prefers-color-scheme:\s*dark/
const DARK_ROOT = /\[data-(?:theme|mode|color-scheme)=["']?dark["']?\]|\.dark\b/
function isDark(item) {
  for (let up = item; up; up = up.parent) if ((up.kind === 'at' && up.name === 'media' && DARK.test(up.prelude)) || (up.kind === 'rule' && DARK_ROOT.test(up.selector))) return true
  return false
}
// What a font or a rule that moves says is no matter of the tokens.
const isApart = (item) => {
  for (let up = item; up; up = up.parent) if (up.kind === 'at' && /^(font-face|property|counter-style|page)$/.test(up.name)) return true
  return false
}

// inDecl lists what one declaration writes out: {kind, name, said, whole, at, start, end}, with colour the numbers of a colour, n the
// pixels of a length, and at where it stands in the whole value. Places count from where from is.
function inDecl({ name, value: text, from }) {
  const plain = blanked(text)
  const list = []
  if (COLOURED.test(name) && !/radius$|(width|style|offset)$|^background-(size|position|repeat|clip|origin)/.test(name)) {
    for (const m of plain.matchAll(COLOUR)) {
      const colour = KEYWORDS.test(m[0]) || (/^[a-z]+$/i.test(m[0]) && name.startsWith('--')) ? null : read(m[0])
      if (colour) list.push({ kind: 'color', name, said: text.slice(m.index, m.index + m[0].length), whole: text, at: m.index, colour, start: from + m.index, end: from + m.index + m[0].length })
    }
  }
  const [kind] = KINDS.find(([, names]) => names.test(name)) ?? []
  if (kind) {
    // Of a whole font only what stands before its line height is its size.
    for (const m of plain.matchAll(LENGTH)) {
      if (name === 'font' && /\/\s*$/.test(plain.slice(0, m.index))) continue
      list.push({ kind, name, said: m[0], whole: text, at: m.index, n: Number(m[1]) * (m[2] === 'rem' ? 16 : 1), start: from + m.index, end: from + m.index + m[0].length })
    }
  }
  if (name === 'font-family' && !/var\(/.test(text)) list.push({ kind: 'font', name, said: text, whole: text, at: 0, family: firstOf(text), start: from, end: from + text.length })
  return list
}

// inCss lists it for the text of a stylesheet, where says whether the names of tokens are its own business (isTokens).
function inCss(text, { isTokens = false } = {}) {
  const list = []
  for (const item of css.walk(css.parse(text).items)) {
    if (item.kind !== 'decl' || (isTokens && item.name.startsWith('--')) || isApart(item.parent)) continue
    const dark = isDark(item.parent)
    for (const one of inDecl(item)) list.push({ ...one, dark, key: null, selector: item.parent?.selector ?? null })
  }
  return list
}
// inTag lists it for what an element's tag says itself.
function inTag(node, text) {
  const style = node.attrs.find((one) => one.name === 'style')
  // What stands for a letter, as &quot;, makes the places of a style others than those in the page.
  if (!style || text.slice(style.from, style.to) !== style.value) return []
  return css.inline(style.value).items.filter((item) => item.kind === 'decl').flatMap((item) => inDecl({ ...item, from: item.from + style.from }).map((one) => ({ ...one, dark: false, key: node.key, selector: null })))
}

const known = new Map() // a file and its text -> what it writes out
const isTokensOf = (from) => {
  const own = from.board ?? from
  const paths = [own.tokensPath ?? 'tokens.css', ...(own.tokenSheets ?? []).map(({ path }) => path)]
  return (path) => paths.includes(path)
}

// writtenOut goes over the files of a board, or of a draft of one, and answers all that they write out: {file, kind, name, said, dark,
// key, selector, start, end}. key is that of the element whose tag says it, null in a stylesheet and in the <style> of a page.
export function* writtenOut(from, paths = pathsOf(from)) {
  const isTokens = isTokensOf(from)
  const all = []
  for (const file of paths) {
    const text = from.text(file)
    if (text === null) continue
    yield null
    const page = file.endsWith('.html') ? from.page(file) : null
    const name = `${file} ${isTokens(file)} ${text}`
    let list = known.get(name)
    // The keys of a page are those of the page that it was read from.
    if (!list || (page && list.page !== page)) {
      list = page ? [] : inCss(text, { isTokens: isTokens(file) })
      let n = 0
      for (const node of page ? walk(page.root) : []) {
        if (++n % 200 === 0) yield null
        if (node.type !== 'element') continue
        if (node.tag === 'style' && !node.svg) list.push(...inCss(text.slice(node.open, node.close)).map((one) => ({ ...one, start: one.start + node.open, end: one.end + node.open })))
        else list.push(...inTag(node, text))
      }
      list.page = page
      if (known.size > 300) known.clear()
      known.set(name, list)
    }
    for (const one of list) all.push({ ...one, file })
  }
  return all
}

// ofCss lists it for a piece of CSS, ofStyle for a style, {name: value}, and ofHtml for the style attributes of a piece of HTML: for
// what somebody is about to write, and no file has yet.
export const ofCss = (text) => inCss(text)
export const ofStyle = (values, selector = null) => Object.entries(values).flatMap(([name, to]) => (to === null ? [] : inDecl({ name, value: String(to), from: 0 }).map((one) => ({ ...one, dark: false, key: null, selector }))))
export const ofHtml = (page) => [...walk(page.root)].flatMap((node) => (node.type === 'element' ? inTag(node, page.text).map((one) => ({ ...one, selector: `<${node.tag}>` })) : []))

// ---- which token says it

const ROLES = [
  ['text', /(^|-)(text|ink|foreground|fg|heading|label|on)(-|$)/],
  ['line', /(^|-)(border|line|divider|stroke|outline|ring|separator|rule|hairline)(-|$)/],
  ['ground', /(^|-)(surface|bg|background|paper|ground|canvas|card|panel|page|popover|raised|sheet|base)(-|$)/],
]
// roleOf is what a colour is for, by the name of its token: words, a line or a ground; null where that says nothing.
export const roleOf = (name) => ROLES.find(([, words]) => words.test(name.replace(/^--(color-)?/, '')))?.[0] ?? null
// roleIn is that by the property that says it.
const roleIn = (name) => (/^(color|caret-color|text-decoration.*)$/.test(name) ? 'text' : /^(border|outline)/.test(name) ? 'line' : /^background/.test(name) ? 'ground' : null)

const NOTE = /^[ \t]*\/\*\s*([\s\S]*?)\s*\*\//
const OUTDATED = /\bdeprecated\b[^]*?(--[\w-]+)|\bdeprecated\b/i
// tokenNotes are the words behind the tokens of a sheet, on their lines: name -> {about, isOutdated, instead}.
export function tokenNotes(text) {
  const notes = new Map()
  for (const item of css.walk(css.parse(text ?? '').items)) {
    if (item.kind !== 'decl' || !item.name.startsWith('--')) continue
    const said = NOTE.exec(text.slice(item.ended ? item.end + 1 : item.end))?.[1]
    if (!said) continue
    const outdated = OUTDATED.exec(said)
    notes.set(item.name, { about: said, isOutdated: !!outdated, instead: outdated?.[1] ?? null })
  }
  return notes
}

// sheetsOf are the stylesheets that a board has its tokens in.
export const sheetsOf = (from) => [...new Set([(from.board ?? from).tokensPath, ...(from.tokenSheets ?? []).map(({ path }) => path)])].filter(Boolean)

// tokensFor are all the tokens that a board, or a draft of one, may say: those of the design system that it uses, too, but for the
// ones that it says itself.
export function tokensFor(from) {
  const own = from.board ? tokensIn(from) : tokensOf(from)
  const has = new Set(own.list.map(({ name }) => name))
  const theirs = (from.tokenSheets ?? []).filter(({ system }) => system).flatMap((sheet) => tokensOf({ tokensPath: sheet.path, tokenSheets: [sheet], sheet: () => sheet }).list)
  return { ...own, list: [...theirs.filter(({ name }) => !has.has(name)), ...own.list] }
}

// scaleOf are the tokens of a board, or of a draft, to hold values against: colours, with what each comes to in the light and in the
// dark, the steps of each kind of length, and typefaces. work reads a colour that only a browser can work out.
export function scaleOf(from, work = () => null) {
  const { list, ...tokens } = tokensFor(from)
  // Nobody is told to take an outdated one.
  const outdated = new Set(sheetsOf(from).flatMap((path) => [...tokenNotes(from.text(path))].flatMap(([name, { isOutdated }]) => (isOutdated ? [name] : []))))
  tokens.list = list.filter(({ name }) => !outdated.has(name))
  const shows = (name, dark, depth = 0) => {
    const token = list.find((one) => one.name === name)
    const said = token && ((dark && token.dark) || token.value)
    const alias = /^var\((--[\w-]+)\)$/.exec(said ?? '')
    return alias && depth < 8 ? shows(alias[1], dark, depth + 1) : said
  }
  const colour = (text) => (text ? (read(text) ?? work(text)) : null)
  const colours = tokens.list.flatMap((token) => {
    if (token.kind !== 'color' && !isColour(token.shows ?? '')) return []
    const [light, dark] = [colour(shows(token.name, false)), colour(shows(token.name, true))]
    return light ? [{ name: token.name, value: token.value, light, dark: dark ?? light, role: roleOf(token.name) }] : []
  })
  const steps = Object.fromEntries(['space', 'size', 'radius'].map((kind) => [kind, stepsOf({ tokens }, kind).sort((a, b) => a.n - b.n)]))
  const fonts = tokens.list.filter(({ kind }) => kind === 'font').map((token) => ({ name: token.name, family: firstOf(token.shows) }))
  return { tokens, colours, steps, fonts }
}

// A line may have the colour of the words, as an underline has.
const fitsRole = (wants, has) => !wants || !has || wants === has || wants === 'line' || (wants !== 'text' && has !== 'text')
const AFAR = 0.15 // apart: no colour that somebody would take for the other

// tokenFor is what the tokens say of one thing that is written out: {how, token, says}. how is 'is' for the very same, 'near' for
// what nobody tells from it, 'none' for a value that is no token's, with the nearest one as token, and null for what is no
// matter of theirs, as a line of one pixel.
export function tokenFor(scale, { kind, name, colour, n, family, dark }) {
  const none = (token = null, says = null) => ({ how: 'none', token, says })
  if (kind === 'color') {
    const wants = roleIn(name)
    const ranked = scale.colours
      .filter(({ role }) => fitsRole(wants, role))
      .map((one) => ({ one, by: far(colour, dark ? one.dark : one.light), off: one.role === wants ? 0 : one.role === null ? 1 : 2 }))
      .sort((a, b) => (a.by < SAME && b.by < SAME ? 0 : a.by - b.by) || a.off - b.off)
    const [best] = ranked
    if (!best || best.by > AFAR) return none()
    return { how: best.by < SAME ? 'is' : best.by < NEAR ? 'near' : 'none', token: best.one.name, says: best.one.value }
  }
  if (kind === 'font') {
    // What every computer has a typeface for is none of its own.
    const isPlain = /^(system-ui|ui-[\w-]+|sans-serif|serif|monospace|-apple-system|blinkmacsystemfont)$/i.test(family)
    if (/^(inherit|initial|unset|revert)$/i.test(family) || (isPlain && !scale.fonts.length)) return { how: null, token: null, says: null }
    const token = scale.fonts.find((one) => one.family.toLowerCase() === family.toLowerCase())
    const isMono = (words) => /mono|code|courier|menlo|consolas/i.test(words)
    const near = scale.fonts.find((one) => isMono(`${one.name} ${one.family}`) === isMono(family))
    return token ? { how: 'is', token: token.name, says: token.family } : none(near?.name ?? null, near?.family ?? null)
  }
  if ((kind === 'space' && n < 3) || n === 0 || (kind === 'radius' && (n < 2 || n >= 99))) return { how: null, token: null, says: null }
  const steps = scale.steps[kind]
  if (!steps.length) return none()
  // Between two steps that are as near, the larger one.
  const best = steps.reduce((a, b) => (Math.abs(b.n - n) <= Math.abs(a.n - n) ? b : a))
  const by = Math.abs(best.n - n)
  return { how: by < 0.05 ? 'is' : by <= 1 ? 'near' : 'none', token: best.name, says: `${best.n}px` }
}

// held is all that a board, or a draft of one, writes out, each with what the tokens say of it: [{...written, how, token, says}].
// What a board says is held against them once.
const holds = new WeakMap() // board -> {turns, list}
export function* held(from, work) {
  const last = holds.get(from)
  if (last && last.turns === from.turns && !from.over) return last.list
  const scale = scaleOf(from, work)
  const answers = new Map()
  const list = []
  for (const one of yield* writtenOut(from)) {
    const same = `${one.kind} ${one.name} ${one.said} ${one.dark}`
    if (!answers.has(same)) {
      yield null
      answers.set(same, tokenFor(scale, one))
    }
    list.push({ ...one, ...answers.get(same) })
  }
  if (from.turns !== undefined && !from.over) holds.set(from, { turns: from.turns, list })
  return list
}

// spelled are the colours that a board writes out, however each is written, the most used first: {said, n, how, token}, with said its
// spellings, #fff and white, and token the one that says it (how is 'is') or comes nearest.
export function spelled(from, work) {
  const found = []
  for (const { kind, colour, said, dark, how, token } of whole(held(from, work))) {
    if (kind !== 'color') continue
    const one = found.find((other) => other.dark === dark && far(other.colour, colour) < SAME) ?? found[found.push({ colour, dark, said: new Set(), n: 0, how, token }) - 1]
    one.said.add(said.toLowerCase())
    one.n++
    if (how === 'is' && one.how !== 'is') Object.assign(one, { how, token })
  }
  return found.map(({ said, n, how, token }) => ({ said: [...said], n, how, token })).sort((a, b) => b.n - a.n)
}

// inStead has a draft say a token wherever it writes out what isMeant picks, of those that its tokens say or nearly say.
export function inStead(draft, isMeant, work) {
  for (const [file, all] of Map.groupBy(whole(held(draft, work)).filter((one) => /^(is|near)$/.test(one.how) && isMeant(one)), (one) => one.file)) draft.edit(file, all.map(({ start, end, token }) => ({ start, end, text: `var(${token})` })))
}

// sayAll has a draft say a token wherever a colour is written out, in any of its spellings (spelled).
export function sayAll(draft, spellings, token, work) {
  const isIts = (one) => one.kind === 'color' && spellings.includes(one.said.toLowerCase())
  for (const [file, all] of Map.groupBy(whole(held(draft, work)).filter(isIts), (one) => one.file)) draft.edit(file, all.map(({ start, end }) => ({ start, end, text: `var(${token})` })))
}
