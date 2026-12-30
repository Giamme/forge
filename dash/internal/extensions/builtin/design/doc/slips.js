// slips.js: what some CSS says that no browser takes: a property that there is not, a value that it refuses, an at-rule that
// nobody knows, words that are no declaration. A browser passes over all of that without a word. Each slip has its line, and the
// nearest right word where one is near. What is for one browser alone (-webkit-…) and the board's own (--…) pass.
import * as css from './css.js'
import { read } from './hues.js'
import { colourNames } from './shade.js'
import { apart } from './text.js'

// ---- what this browser knows

const takes = (name, value) => typeof CSS === 'undefined' || !CSS.supports || !!CSS.supports(name, value)
const knows = (name) => takes(name, 'initial')
const finds = (selector) => typeof CSS === 'undefined' || !CSS.supports || !!CSS.supports(`selector(${selector})`)

let known = null
// properties are the names of all that this browser knows.
function properties() {
  if (known?.length) return known
  known = []
  const style = typeof document === 'undefined' ? {} : document.documentElement.style
  for (const name in style) {
    const said = name === 'cssFloat' ? 'float' : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    if (typeof style[name] === 'string' && /^[a-z][a-z-]*$/.test(said) && !/^(webkit|moz|ms|css-text)/.test(said)) known.push(said)
  }
  return known
}

const AT = 'media supports container layer keyframes font-face property import charset namespace page scope starting-style counter-style font-feature-values font-palette-values view-transition position-try color-profile function'.split(' ')
const THEIRS = /^(theme|tailwind|apply|utility|variant|custom-variant|source|plugin|config|reference|custom-media|-.*)$/ // for a build to read, or for one browser
// What stands in these is no style of an element.
const DESCRIBES = /^(font-face|property|page|counter-style|font-feature-values|font-palette-values|view-transition|color-profile|function|theme|config|plugin)$/
const PSEUDO = 'hover active focus focus-visible focus-within target visited link any-link checked indeterminate disabled enabled placeholder-shown autofill valid invalid user-valid user-invalid required optional read-only read-write open popover-open modal fullscreen first-child last-child only-child first-of-type last-of-type only-of-type nth-child nth-last-child nth-of-type nth-last-of-type not is where has empty root host lang dir before after first-line first-letter placeholder selection marker backdrop'.split(' ')
const WORDS = 'flex grid block inline inline-block inline-flex inline-grid contents none hidden visible auto scroll clip center start end flex-start flex-end left right top bottom middle baseline stretch space-between space-around space-evenly row column row-reverse column-reverse wrap nowrap wrap-reverse absolute relative fixed sticky static solid dashed dotted double normal bold bolder lighter italic oblique underline line-through uppercase lowercase capitalize pointer default grab text not-allowed border-box content-box padding-box cover contain fill scale-down no-repeat repeat repeat-x repeat-y inherit initial unset revert currentcolor transparent ellipsis break-word anywhere balance pretty pre pre-wrap pre-line max-content min-content fit-content both forwards infinite linear ease ease-in ease-out ease-in-out collapse separate table table-row table-cell list-item isolate multiply screen overlay serif sans-serif monospace system-ui'.split(' ')
const UNITS = ['px', 'rem', 'em', '%', 'vh', 'vw', 'ch', 'fr', 'ms', 's', 'deg', 'dvh', 'svh', 'vmin', 'vmax']

// ---- the nearest right word

const letters = (word) => [...word].sort().join('')
// nearest is the word of a list that somebody meant who wrote another one, or null: a letter or two off, or two of them changed
// about, as a slip is.
export function nearest(word, list) {
  const most = Math.min(2, Math.floor(word.length / 3))
  let [best, least] = [null, most + 0.5]
  for (const one of list) {
    if (Math.abs(one.length - word.length) > most) continue
    // Of two as near, the one that begins as the word does.
    const n = (letters(word) === letters(one) ? Math.min(1, apart(word, one)) : apart(word, one)) - (one[0] === word[0] ? 0.25 : 0) + (one.length === word.length ? 0 : 0.1)
    if (n < least) [best, least] = [one, n]
  }
  return best
}

// Names that others have for a property, or that it had once.
const ALIAS = { colour: 'color', 'background-colour': 'background-color', 'border-colour': 'border-color', bg: 'background', 'text-colour': 'color', 'text-color': 'color', 'font-color': 'color', 'font-colour': 'color', 'text-size': 'font-size', 'corner-radius': 'border-radius', radius: 'border-radius', shadow: 'box-shadow', 'align-content-items': 'align-items', spacing: 'gap', 'padding-x': 'padding-inline', 'padding-y': 'padding-block', 'margin-x': 'margin-inline', 'margin-y': 'margin-block' }
export const nearProperty = (name) => ALIAS[name] ?? nearest(name, properties())

// nearValue is a value like one that a property does not take, which it does.
export function nearValue(name, value) {
  const fits = (to) => (to !== value && takes(name, to) ? to : null)
  const inWords = (work) => fits(css.split(value, ' ').map((word) => css.split(word).map(work).join(', ')).join(' '))
  const inPixels = (word) => (/^-?[\d.]+$/.test(word) && word !== '0' ? `${word}px` : word)
  const inUnits = (word) => {
    const [, n, unit] = /^(-?[\d.]+)([a-z]+)$/i.exec(word) ?? []
    return unit && !UNITS.includes(unit) ? `${n}${nearest(`_${unit}`, UNITS.map((one) => `_${one}`))?.slice(1) ?? unit}` : word
  }
  const inKeywords = (word) => (/^[a-z-]{3,}$/i.test(word) && !takes(name, word) ? (nearest(word.toLowerCase(), WORDS) ?? nearest(word.toLowerCase(), colourNames()) ?? word) : word)
  return fits(value.replace(/([\d.])\s+(px|r?em|%|v[wh]|ms|s|deg|fr)\b/g, '$1$2')) ?? inWords(inUnits) ?? inWords(inPixels) ?? inWords(inKeywords) ?? inWords((word) => inKeywords(inUnits(word)))
}

// ---- finding them

const lineAt = (text, at) => text.slice(0, at).split('\n').length
const isTheirs = (value) => /(^|[\s,(])-(webkit|moz|ms|o)-|\bprogid:|\\\d+$/i.test(value)

function ofDecl(text, { name, value, start, from, end }) {
  if (/^[-_]/.test(name)) return null
  const said = text.slice(start, end).replace(/\s+/g, ' ').trim()
  const one = { said, start, end, name, value }
  // A line that forgets its semicolon takes the next one into its value.
  const [, first, next] = /^([^:;{}]*?)\s*\n\s*([a-z-]+)\s*:/i.exec(value) ?? []
  if (next && knows(next.toLowerCase())) return { ...one, said: `${name}: ${first}`, kind: 'end', near: `a ; after ${first}`, put: { at: from + first.length, text: ';' } }
  if (!knows(name)) {
    const near = nearProperty(name)
    return { ...one, kind: 'property', near }
  }
  if (!value) return { ...one, kind: 'value', near: null }
  return takes(name, value) || isTheirs(value) ? null : { ...one, kind: 'value', near: nearValue(name, value) }
}

// isWithin says that something stands in a rule or in a scope, where a selector may begin with how it goes on: > b.
const isWithin = (up) => !!up && (up.kind === 'rule' || up.name === 'scope' || isWithin(up.parent))
// ofSelector says of a rule that a browser passes over it, for one of its selectors that it does not know.
function ofSelector({ selector, start, end, parent }) {
  const part = css.split(selector).find((one) => !/&|::?-(webkit|moz|ms|o)-/.test(one) && !finds(isWithin(parent) && /^[>+~]/.test(one) ? `:scope ${one}` : one))
  if (!part) return null
  const [, colons, word] = [...part.matchAll(/(::?)([a-z-]+)/gi)].find(([, , one]) => !PSEUDO.includes(one.toLowerCase())) ?? []
  const near = word ? nearest(word.toLowerCase(), PSEUDO) : null
  return { kind: 'selector', said: part.replace(/\s+/g, ' '), start, end, near: near && part.replace(`${colons}${word}`, `${colons}${near}`) }
}

// loose are the words of a block that are nothing in it: no declaration, and no rule.
function loose(text, { open, close, items }) {
  const found = []
  let at = open
  for (const item of [...items, { start: close, end: close }]) {
    const gap = text.slice(at, item.start).replace(/\/\*[\s\S]*?\*\//g, (words) => ' '.repeat(words.length))
    for (const m of gap.matchAll(/[^\s;{}][^;{}]*/g)) found.push({ kind: 'words', said: m[0].replace(/\s+/g, ' ').trim(), start: at + m.index, end: at + m.index + m[0].trimEnd().length, near: null })
    at = Math.max(at, item.end)
  }
  return found.map((one) => {
    const [, name, value] = /^([a-z-]+)[\s=]+(.+)$/i.exec(one.said) ?? []
    return name && knows(name.toLowerCase()) && takes(name.toLowerCase(), value) ? { ...one, near: `${name}: ${value}` } : one
  })
}

// slipsIn lists them in their order: {kind, said, near, line, start, end}, with said what stands there and near what may have been
// meant, null for nothing. isInline is for the words of a style attribute, or of a rule without its braces.
export function slipsIn(text, { isInline = false } = {}) {
  const sheet = isInline ? css.inline(text) : css.parse(text)
  const found = []
  const isOpen = ({ close }) => close >= text.length
  const look = (block, isStyle) => {
    if (isStyle || block.kind === 'sheet') found.push(...loose(text, block))
    for (const item of block.items) {
      if (item.kind === 'decl') {
        const slip = isStyle && ofDecl(text, item)
        if (slip) found.push(slip)
        continue
      }
      if (item.kind === 'at' && !AT.includes(item.name) && !THEIRS.test(item.name)) found.push({ kind: 'at', said: `@${item.name}`, start: item.start, end: item.end, near: nearest(item.name, AT) && `@${nearest(item.name, AT)}` })
      const isMoving = /keyframes$/.test(block.name ?? '')
      const slip = item.kind === 'rule' && !isMoving ? ofSelector(item) : null
      if (slip) found.push(slip)
      if (!item.items) continue
      if (isOpen(item)) found.push({ kind: 'end', said: item.kind === 'at' ? `@${item.name} ${item.prelude}`.trim() : item.selector, start: item.start, end: item.start, near: 'a } at its end', put: { at: text.length, text: '\n}' } })
      if (!DESCRIBES.test(item.name ?? '')) look(item, item.kind === 'rule' || (item.kind === 'at' && isStyle))
    }
  }
  look(sheet, isInline)
  return found.sort((a, b) => a.start - b.start).map((one) => ({ ...one, line: lineAt(text, one.start) }))
}

// goes says of a slip that it is one for sure, and left out: what this browser alone may not know yet stays, for others to read.
// What is missing is put there.
export const goes = ({ kind, near }) => kind === 'value' || kind === 'words' || (!!near && kind !== 'end')

// without is the CSS without those slips.
export function without(text, slips) {
  const puts = slips.filter(({ put }) => put).map(({ put: { at, text: more } }) => ({ start: at, end: at, text: more }))
  const gone = slips.filter(goes).filter((one, _, all) => !all.some((other) => other !== one && other.start <= one.start && other.end >= one.end && other.end - other.start > one.end - one.start))
  return css.apply(text, [
    ...puts,
    ...gone.map(({ start, end }) => {
      const past = end + (/^\s*;/.exec(text.slice(end))?.[0].length ?? 0)
      const line = text.lastIndexOf('\n', start - 1) + 1
      const isAlone = !/\S/.test(text.slice(line, start)) && /^[ \t]*(\n|$)/.test(text.slice(past))
      return isAlone ? { start: line, end: Math.min(text.length, past + /^[ \t]*\n?/.exec(text.slice(past))[0].length), text: '' } : { start, end: past, text: '' }
    }),
  ])
}

// righted is the CSS with the nearest right word in the place of the slips that are meant.
export const righted = (text, isMeant, how) => css.apply(text, slipsIn(text, how).filter((slip) => slip.near && isMeant(slip)).map((slip) => (slip.put ? { start: slip.put.at, end: slip.put.at, text: slip.put.text } : { start: slip.start, end: slip.end, text: rightOf(slip) })))
const rightOf = ({ kind, name, value, near }) => (kind === 'property' ? `${near}: ${value}` : kind === 'value' ? `${name}: ${near}` : near)

const WHY = { property: 'there is no such property', value: 'no browser takes that', at: 'there is no such rule', selector: 'no browser knows that, so all of its rule is passed over', words: 'that is no declaration', end: 'something is missing' }
// saysSlip tells one: line 2, font-siz: 12px: there is no such property; font-size?
export const saysSlip = ({ kind, said, near, line }, { isLined = true } = {}) => `${isLined ? `line ${line}, ` : ''}${said.length > 80 ? `${said.slice(0, 79)}…` : said}: ${WHY[kind]}${near ? `; ${near}?` : ''}`

// tokenSlip is why a value cannot be what a token was meant to be, or null: a colour that no browser reads, or no colour where the
// token was one. was is what it said before, null for one that is new.
export function tokenSlip(name, value, was = null) {
  const said = String(value).trim()
  if (/var\(|env\(|light-dark\(/.test(said) || !said) return null
  const isColour = (text) => !!read(text) || (!text.startsWith('#') && takes('color', text))
  const looksSo = /^(#|(rgb|hsl)a?\(|(hwb|lab|lch|oklab|oklch|color|color-mix)\()/i.test(said)
  if (looksSo ? isColour(said) : !(was && isColour(was)) || isColour(said)) return lengthSlip(name, said)
  const near = read(`#${said}`) ? `#${said}` : /^[a-z]+$/i.test(said) ? nearest(said.toLowerCase(), colourNames()) : null
  return { kind: 'value', said: `${name}: ${said}`, near, line: 1 }
}
function lengthSlip(name, said) {
  const [, n, room, unit] = /^(-?[\d.]+)(\s*)([a-z]+)$/i.exec(said) ?? []
  const isTaken = () => ['width', 'transition-duration', 'rotate', 'grid-template-columns', 'image-resolution'].some((one) => takes(one, `${n.replace('-', '')}${unit}`))
  if (!unit || (!room && isTaken())) return null
  const near = UNITS.includes(unit) ? unit : nearest(`_${unit}`, UNITS.map((one) => `_${one}`))?.slice(1)
  return near ? { kind: 'value', said: `${name}: ${said}`, near: `${n}${near}`, line: 1 } : null
}
