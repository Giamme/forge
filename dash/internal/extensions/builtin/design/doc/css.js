// css.js: what a stylesheet says to a frame on the canvas, which is not a window of its own, and what its values
// are made of. Reading a sheet and changing it in place are the kit's.
import { parse, split, walk } from '../~kit/css.js'
import { masked, unmasked } from './selector.js'

export * from '../~kit/css.js'

// ---- what a sheet says to a frame

// lengthOf is a length in px, also one that is worked out: calc(40rem - 1px). em is what one em is, rem what one rem is: in a
// condition both are the browser's 16 px. NaN for one that hangs on something else, such as a part of a box or a token.
const WORKED = /\s*(?:(-?\d*\.?\d+(?:e[-+]?\d+)?)(px|r?em)?(?![\w%])|(infinity)|(calc|min|max|clamp)?(\()|([-+*/,)]))\s*/iy
export function lengthOf(text, { em = 16, rem = 16 } = {}) {
  let i = 0
  const next = () => {
    WORKED.lastIndex = i
    const found = WORKED.exec(text)
    return found && { n: found[1] && parseFloat(found[1]) * { px: 1, em, rem }[found[2]?.toLowerCase() ?? 'px'], endless: !!found[3], work: found[4]?.toLowerCase(), sign: found[5] ?? found[6], end: WORKED.lastIndex }
  }
  const take = (signs) => {
    const one = next()
    if (!one?.sign || !signs.includes(one.sign)) return null
    i = one.end
    return one
  }
  const single = () => {
    const one = next()
    if (one?.sign === '-' || one?.sign === '+') {
      i = one.end
      return one.sign === '-' ? -single() : single()
    }
    if (!one || (one.sign && one.sign !== '(')) return NaN
    i = one.end
    if (one.endless) return Infinity
    if (one.sign !== '(') return one.n
    const list = [added()]
    while (take(',')) list.push(added())
    if (!take(')')) return NaN
    if (one.work === 'clamp') return Math.max(list[0], Math.min(list[1], list[2]))
    return one.work === 'min' || one.work === 'max' ? Math[one.work](...list) : list.length > 1 ? NaN : list[0]
  }
  const times = () => {
    let sum = single()
    for (let one = take('*/'); one; one = take('*/')) sum = one.sign === '*' ? sum * single() : sum / single()
    return sum
  }
  const added = () => {
    let sum = times()
    for (let one = take('+-'); one; one = take('+-')) sum = one.sign === '+' ? sum + times() : sum - times()
    return sum
  }
  const sum = added()
  return i === text.length && text.trim() ? sum : NaN
}

const ratio = (text) => {
  const [a, b = 1] = text.split('/').map(Number)
  return a / b
}

// queryOf reads a media query: {any: [...]} for a list, {all: [...]} and {not: …} of others, {type: 'screen'}, and for one thing
// that it asks {name, from, to, text}: from and to are what a size may be at least and at most, each {is, open}, with open for
// one that it may not be itself.
const read = new Map()
export function queryOf(query) {
  const text = query.trim().toLowerCase()
  let tree = read.get(text)
  if (!tree) {
    const any = split(text.replace(/\)(?=[a-z])/g, ') ')).map(oneQuery)
    tree = any.length === 1 ? any[0] : any.length ? { any } : { all: [] }
    if (read.size > 500) read.clear()
    read.set(text, tree)
  }
  return tree
}

function oneQuery(text) {
  // not before a kind of screen is about all that comes after it: not all and (min-width: 600px).
  const [, how, rest] = /^(?:(not|only)\s+(?!\())?(.*)$/s.exec(text)
  return how === 'not' ? { not: condition(rest) } : condition(rest)
}

function condition(text) {
  const words = split(text, ' ')
  for (const [word, how] of [['or', 'any'], ['and', 'all']]) {
    if (!words.includes(word)) continue
    const parts = [[]]
    for (const w of words) if (w === word) parts.push([])
      else parts.at(-1).push(w)
    return { [how]: parts.map((part) => condition(part.join(' '))) }
  }
  if (words[0] === 'not') return { not: condition(words.slice(1).join(' ')) }
  if (/^[a-z]+$/.test(text)) return { type: text }
  const inner = /^\((.*)\)$/s.exec(text)?.[1].trim()
  if (inner === undefined) return { all: [] }
  return /^(\(|not\b)/.test(inner) ? condition(inner) : feature(inner)
}

const SIZE = 'width|height|aspect-ratio'
const RANGE = new RegExp(`^(?:(.+?)\\s*([<>]=?|=)\\s*)?(${SIZE})\\s*(?:([<>]=?|=)\\s*(.+))?$`)
const LIMITS = new RegExp(`^(min-|max-)?(${SIZE})\\s*:\\s*(.+)$`)
function feature(text) {
  const sizeOf = (name, said) => (name === 'aspect-ratio' ? ratio(said) : lengthOf(said))
  const range = RANGE.exec(text)
  if (range?.[2] || range?.[4]) {
    const [, before, first, name, second, after] = range
    const sides = {}
    const say = (sign, said) => {
      const end = { is: sizeOf(name, said), open: sign.length === 1 && sign !== '=' }
      if (sign !== '<' && sign !== '<=') sides.from = end
      if (sign !== '>' && sign !== '>=') sides.to = end
    }
    if (first) say({ '<': '>', '<=': '>=', '>': '<', '>=': '<=' }[first] ?? first, before)
    if (second) say(second, after)
    return { name, ...sides, text }
  }
  const [, side, name, said] = LIMITS.exec(text) ?? []
  if (!name) return { name: /^[\w-]+/.exec(text)?.[0] ?? '', text }
  const end = { is: sizeOf(name, said), open: false }
  return { name, ...(side !== 'max-' && { from: end }), ...(side !== 'min-' && { to: end }), text }
}

function meets({ name, from, to, text }, env) {
  if (from || to) {
    const is = name === 'aspect-ratio' ? env.width / env.height : env[name]
    return (!from || (from.open ? is > from.is : is >= from.is)) && (!to || (to.open ? is < to.is : is <= to.is))
  }
  if (/^(width|height|aspect-ratio)$/.test(name)) return true
  const said = /:\s*(.+)$/.exec(text)?.[1]
  if (name === 'orientation') return said === (env.width > env.height ? 'landscape' : 'portrait')
  if (name === 'prefers-color-scheme') return said === undefined || said === (env.scheme ?? 'light')
  if (name === 'prefers-contrast' && env.modes?.contrast) return said ? said === env.modes.contrast : env.modes.contrast !== 'no-preference'
  if (name === 'prefers-reduced-motion') return said === 'no-preference'
  return typeof matchMedia === 'function' && matchMedia(`(${text})`).matches
}

const isMet = (tree, env) => {
  if (tree.any) return tree.any.some((one) => isMet(one, env))
  if (tree.all) return tree.all.every((one) => isMet(one, env))
  if (tree.not) return !isMet(tree.not, env)
  return tree.type ? /^(all|screen)$/.test(tree.type) : meets(tree, env)
}

// media says whether a media query holds in a frame: env is {width, height, scheme, modes}, modes as doc/modes.js has them.
export const media = (query, env) => isMet(queryOf(query), env)

// supports says whether this browser knows what a condition of @supports asks for, or what an @import does, which may leave out
// the brackets of one declaration.
export function supports(condition) {
  try {
    return CSS.supports(condition) || (/^[\w-]+\s*:/.test(condition) && CSS.supports(`(${condition})`))
  } catch {
    return false
  }
}

// What a value has that means something else on a canvas than in a window: addresses, and lengths that count
// from the window or the page's own type size.
const MEANS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<![\w.-])(-?\d*\.?\d+)(rem|[sld]?v(?:w|h|min|max|i|b))\b/gi

const scopedValue = (value, url) =>
  value.replace(MEANS, (whole, a, b, c, number, unit) => {
    if (unit) return `calc(${number} * var(--design-${unit.toLowerCase().replace(/^[sld]v/, 'v').replace('vi', 'vw').replace('vb', 'vh')}))`
    const to = a ?? b ?? c
    return to === undefined ? whole : `url("${url(to).replace(/["\\\n]/g, encodeURIComponent)}")`
  })

// A frame's html and body are elements of the canvas, so html and body select them; :root does not, and it
// weighs as a class. What the pointer does to the page is shown when a person asks for that state.
const STATES = { hover: 'hover', active: 'active', focus: 'focus', 'focus-visible': 'focus' }
export const scopedSelector = (selector) =>
  unmasked(masked(selector).replace(/"[^"]*"|'[^']*'|:root(?![\w\u0080-\uffff-])|:(focus-visible|focus-within|focus|hover|active|target)(?![\w\u0080-\uffff-])/g, (whole, state) => {
    if (whole === ':root') return ':is(html, .design-root)'
    if (!state) return whole
    return STATES[state] ? `[data-design~="${STATES[state]}"]` : ':not(*)'
  }))

// scopedDecl writes a declaration for a frame: env is {width, height, scheme}, url makes an address whole.
export function scopedDecl({ name, value, important = false }, env, url = (u) => u) {
  // A page that takes both schemes has the frame's.
  const said = name === 'color-scheme' && /\blight\b/.test(value) && /\bdark\b/.test(value) ? (env.scheme ?? 'light') : scopedValue(value, url)
  return `${name}: ${said}${important ? ' !important' : ''};`
}

// importOf reads an @import: {address, layer, supports, media}. layer is null for none, and '' for one without a name.
export function importOf({ prelude }) {
  const [, a, b, c, rest = ''] = /^(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^)\s;]*))\s*\)?\s*(.*)$/s.exec(prelude) ?? []
  const words = split(rest, ' ')
  const layer = /^layer(?:\(([^)]*)\))?$/i.exec(words[0] ?? '')
  if (layer) words.shift()
  const known = /^supports\((.*)\)$/is.exec(words[0] ?? '')
  if (known) words.shift()
  return { address: a ?? b ?? c ?? '', layer: layer ? (layer[1] ?? '').trim() : null, supports: known?.[1].trim() ?? null, media: words.join(' ') }
}

// scopeOf reads what an @scope is for: {start, end}, '' for what it does not say.
export function scopeOf({ prelude }) {
  const words = split(prelude, ' ')
  const inner = (word) => /^\((.*)\)$/s.exec(word ?? '')?.[1].trim() ?? ''
  const to = words.indexOf('to')
  return { start: to === 0 ? '' : inner(words[0]), end: to < 0 ? '' : inner(words[to + 1]) }
}

// What a condition of a container counts from the page's own type size, or from its window, says so in pixels.
const FROM_PAGE = /(-?\d*\.?\d+)(rem|[sld]?v(?:w|h|min|max|i|b))\b/gi
export const asPixels = (text, { width, height, rem = 16 }) =>
  text.replace(FROM_PAGE, (_, n, unit) => {
    const side = { w: width, i: width, h: height, b: height, min: Math.min(width, height), max: Math.max(width, height) }[/v(\w+)$/i.exec(unit)?.[1].toLowerCase()]
    return `${Math.round(parseFloat(n) * (/^rem$/i.test(unit) ? rem : side / 100) * 1000) / 1000}px`
  })

// scoped writes a sheet for a frame of a size: media queries are answered, addresses made whole, and what
// belongs to a window (its fonts) is given apart. url makes an address whole, sheet gives an imported
// sheet as {text, url}, or null, and around is a selector of the element that a <style> stands in: what a scope is that names none.
export function scoped(text, env, { url = (u) => u, sheet = () => null, around = ':root' } = {}, depth = 0) {
  const fonts = []
  const write = (items) =>
    items
      .map((item) => {
        if (item.kind === 'decl') return scopedDecl(item, env, url)
        if (item.kind === 'rule') return `${scopedSelector(item.selector)} { ${write(item.items)} }`
        if (item.name === 'media') return media(item.prelude, env) ? write(item.items ?? []) : ''
        if (item.name === 'font-face' || item.name === 'property') {
          fonts.push(`@${item.name} ${item.prelude} { ${write(item.items ?? [])} }`)
          return ''
        }
        if (item.name === 'import') {
          const said = importOf(item)
          if (!media(said.media, env) || (said.supports !== null && !supports(said.supports))) return ''
          const other = depth < 5 ? sheet(said.address) : null
          // Its layer has its turn from here on, whether the sheet is there or not.
          if (!other) return said.layer ? `@layer ${said.layer};` : ''
          const inner = scoped(other.text, env, other, depth + 1)
          fonts.push(...inner.fonts)
          return said.layer === null ? inner.css : `@layer ${said.layer} { ${inner.css} }`
        }
        if (item.name === 'scope' && item.items) {
          const { start, end } = scopeOf(item)
          return `@scope (${scopedSelector(start || around)})${end ? ` to (${scopedSelector(end)})` : ''} { ${write(item.items)} }`
        }
        if (item.name === 'container' && item.items) return `@container ${asPixels(item.prelude, env)} { ${write(item.items)} }`
        return item.items ? `@${item.name} ${item.prelude} { ${write(item.items)} }` : item.name === 'layer' ? `@layer ${item.prelude};` : ''
      })
      .join('\n')
  return { css: write(parse(text).items), fonts }
}

// isValue says that a text can stand as the value of something: its quotes and brackets close, and nothing in it ends the
// rule around it.
export function isValue(text) {
  const open = []
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\\.|[\s\S]/g)) {
    if (/^["'{}]$/.test(token) || (token === ';' && !open.length)) return false
    if (token === '(' || token === '[') open.push(token)
    if ((token === ')' && open.pop() !== '(') || (token === ']' && open.pop() !== '[')) return false
  }
  return !open.length && /\S/.test(text)
}

// queries are the media queries of a sheet: what its text for a frame depends on.
export const queries = (sheet) => [...walk(sheet.items)].filter((item) => item.kind === 'at' && (item.name === 'media' || item.name === 'import')).map((item) => (item.name === 'media' ? item.prelude : ''))

// isRecolored says that a sheet differs from what it was by nothing but colours: all that it dresses takes the room it took. A
// selector can read like a colour, but what comes after that is a block.
const COLORS = /(?:#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\))(?=[^{};]*[;}])/gi
export const isRecolored = (was, now) => !!was && !!now && was.replace(COLORS, '#') === now.replace(COLORS, '#')

// ---- values

const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const four = ([a, b = a, c = a, d = b]) => [a, b, c, d]
const LINES = /^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/
const isLength = (text) => /^(-?[\d.]+[a-z%]*|thin|medium|thick|calc\(.*\)|min\(.*\)|max\(.*\)|clamp\(.*\))$/i.test(text)

// FIRST is what a longhand is where nothing says it, for those that a shorthand sets back.
export const FIRST = {
  'background-color': 'transparent',
  'background-image': 'none',
  'background-position': '0% 0%',
  'background-size': 'auto',
  'background-repeat': 'repeat',
  'background-attachment': 'scroll',
  'background-origin': 'padding-box',
  'background-clip': 'border-box',
}
const LAYERED = Object.keys(FIRST).slice(1).map((name) => name.slice(11)) // image, position, size and so on, of each layer
const ALIAS = /^var\([^()]*\)$/
const WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i // words that mean the same for all that a shorthand sets
// Words that say a side by the way that the text goes, as the frames of a board have it: from the left, and down.
const FLOWS = { 'block-start': 'top', 'block-end': 'bottom', 'inline-start': 'left', 'inline-end': 'right' }
const FLOWN = {
  'inline-size': 'width',
  'block-size': 'height',
  ...Object.fromEntries(['min', 'max'].flatMap((most) => [[`${most}-inline-size`, `${most}-width`], [`${most}-block-size`, `${most}-height`]])),
  ...Object.fromEntries(Object.entries(FLOWS).flatMap(([flow, side]) => [[`padding-${flow}`, `padding-${side}`], [`margin-${flow}`, `margin-${side}`], [`inset-${flow}`, side], ...['width', 'style', 'color'].map((part) => [`border-${flow}-${part}`, `border-${side}-${part}`])])),
  'border-start-start-radius': 'border-top-left-radius',
  'border-start-end-radius': 'border-top-right-radius',
  'border-end-end-radius': 'border-bottom-right-radius',
  'border-end-start-radius': 'border-bottom-left-radius',
}
const FLOWING = Object.fromEntries(Object.entries(FLOWN).map(([flow, name]) => [name, flow]))
const FONT = ['font-size', 'line-height', 'font-family', 'font-weight', 'font-style']
const PICTURE = /^(url|image|image-set|-webkit-image-set|cross-fade|element|paint|[\w-]*gradient)\(/i

// layerOf reads one layer of a background: what each of LAYERED is there, where the layer says it, and its colour. null
// is one with words that could be anything.
function layerOf(text, isPicture) {
  const layer = {}
  const more = (part, word) => (layer[part] = layer[part] ? `${layer[part]} ${word}` : word)
  const [before = '', after = ''] = split(text, '/')
  // Behind the slash one or two words are the size.
  const words = split(after, ' ')
  if (words.length) more('size', words.shift())
  if (isLength(words[0]) || /^auto$/i.test(words[0])) more('size', words.shift())
  for (const word of [...split(before, ' '), ...words]) {
    if (PICTURE.test(word) || /^none$/i.test(word) || (ALIAS.test(word) && isPicture(word))) layer.image = word
    else if (/^(no-repeat|repeat(-[xy])?|space|round)$/i.test(word)) more('repeat', word)
    else if (/^(scroll|fixed|local)$/i.test(word)) layer.attachment = word
    else if (/^(\w+-box|text)$/i.test(word)) {
      layer.origin ??= /^text$/i.test(word) ? FIRST['background-origin'] : word
      layer.clip = word
    } else if (/^(left|right|top|bottom|center)$/i.test(word) || isLength(word)) more('position', word)
    else if (layer.color) return null
    else layer.color = word
  }
  return layer
}

// background reads one into its longhands, or null. What a var() stands for only the tokens know: isPicture says of it that
// it is a gradient or a picture, and else it is a colour.
function background(value, isPicture = () => false) {
  const layers = split(value).map((layer) => layerOf(layer, isPicture))
  if (layers.some((layer, i) => !layer || (layer.color && i < layers.length - 1))) return null
  const all = { 'background-color': layers.at(-1)?.color ?? FIRST['background-color'] }
  for (const part of LAYERED) {
    const list = layers.map((layer) => layer[part] ?? FIRST[`background-${part}`])
    all[`background-${part}`] = new Set(list).size > 1 ? list.join(', ') : list[0]
  }
  return all
}

// backgroundText writes longhands as one background again, as short as it goes; '' when they say nothing.
function backgroundText(all) {
  const said = (part) => split(all[`background-${part}`] ?? FIRST[`background-${part}`])
  const lists = Object.fromEntries(LAYERED.map((part) => [part, said(part)]))
  const layers = lists.image.map((image, i) => {
    if (image === 'none') return ''
    const of = (part) => {
      const word = lists[part][i % lists[part].length]
      return word === FIRST[`background-${part}`] ? '' : word
    }
    const size = of('size')
    const [origin, clip] = [of('origin'), of('clip')]
    const place = `${of('position') || (size && '0 0')}${size && ` / ${size}`}`
    // One box is where the layer begins and where it ends; the word text only says where it ends.
    const boxes = clip === 'text' ? [origin, clip] : origin || clip ? [...new Set([origin || FIRST['background-origin'], clip || FIRST['background-clip']])] : []
    return [image, place, of('repeat'), of('attachment'), ...boxes].filter(Boolean).join(' ')
  })
  const color = all['background-color']
  if (color && color !== FIRST['background-color']) layers.push([layers.pop(), color].filter(Boolean).join(' '))
  const text = layers.map((layer) => layer || 'none').join(', ')
  return text === 'none' ? '' : text
}

// flowing gives what one says that names its sides by the way of the text, padding-inline or border-block-end-color: null for any
// other.
function flowing(name, value, parts) {
  if (name in FLOWN) return { [FLOWN[name]]: value }
  const line = /^border-(block|inline)(?:-(start|end))?(?:-(width|style|color))?$/.exec(name)
  if (line) {
    const flows = line[2] ? [line[2]] : ['start', 'end']
    return Object.assign({}, ...flows.map((flow, i) => expand(`border-${FLOWS[`${line[1]}-${flow}`]}${line[3] ? `-${line[3]}` : ''}`, line[3] ? (parts[i] ?? parts[0]) : value)))
  }
  const box = /^(padding|margin|inset)-(block|inline)$/.exec(name)
  if (!box) return null
  const [a, b] = (box[2] === 'block' ? ['top', 'bottom'] : ['left', 'right']).map((side) => (box[1] === 'inset' ? side : `${box[1]}-${side}`))
  return { [a]: parts[0], [b]: parts[1] ?? parts[0] }
}

// fontIn is what font: says of each of its longhands, and font itself where it is one of the system's.
function fontIn(value) {
  const [before, ...after] = split(value, '/')
  const words = split(before, ' ')
  // The size is the last word before the slash, or where there is none the first that is one.
  const at = after.length ? words.length - 1 : words.findIndex((word) => /^([\d.]+[a-z%]+|var\(.*\)|(calc|min|max|clamp)\(.*\)|(xx?-)?(small|large)|xxx-large|medium|smaller|larger)$/i.test(word))
  const rest = after.length ? split(after.join('/'), ' ') : ['normal', ...words.slice(at + 1)]
  // A text style of the board, font: var(--type-title), says all of them.
  if (at < 0 || rest.length < 2) return ALIAS.test(value) ? Object.fromEntries(FONT.map((one) => [one, value])) : { font: value }
  const lead = words.slice(0, at)
  return { 'font-size': words[at], 'line-height': rest[0], 'font-family': rest.slice(1).join(' '), 'font-weight': lead.find((p) => /^(\d{3}|bold|bolder|lighter)$/.test(p)) ?? '400', 'font-style': lead.includes('italic') ? 'italic' : 'normal' }
}

// expand gives what a declaration says of each longhand it sets: padding: 4px 8px says four things. isPicture says
// whether a lone var() is a gradient or a picture.
export function expand(name, value, isPicture) {
  if (WIDE.test(value) && !WIDE.test(name)) {
    const names = Object.keys(expand(name, name === 'font' ? '1px x' : '0', isPicture))
    return Object.fromEntries(names.map((one) => [one, value]))
  }
  const parts = split(value, ' ')
  const byFlow = flowing(name, value, parts)
  if (byFlow) return byFlow
  const sides = (make) => Object.fromEntries(SIDES.map((side, i) => [make(side), four(parts)[i]]))
  if (name === 'padding' || name === 'margin') return sides((side) => `${name}-${side}`)
  if (name === 'inset') return sides((side) => side)
  if (name === 'border-radius' && !value.includes('/')) return Object.fromEntries(CORNERS.map((corner, i) => [`border-${corner}-radius`, four(parts)[i]]))
  if (name === 'gap' || name === 'grid-gap') return { 'row-gap': parts[0], 'column-gap': parts[1] ?? parts[0] }
  const place = /^place-(items|content|self)$/.exec(name)
  if (place && parts.length < 3 && !/\b(first|last|safe|unsafe)\b/.test(value)) return { [`align-${place[1]}`]: parts[0], [`justify-${place[1]}`]: parts[1] ?? parts[0] }
  if (name === 'flex-flow') return { 'flex-direction': parts.find((p) => !/wrap/.test(p)) ?? 'row', 'flex-wrap': parts.find((p) => /wrap/.test(p)) ?? 'nowrap' }
  if (name === 'overflow') return { 'overflow-x': parts[0], 'overflow-y': parts[1] ?? parts[0] }
  if (/^border-(width|style|color)$/.test(name)) return sides((side) => `border-${side}-${name.slice(7)}`)
  const border = /^border(?:-(top|right|bottom|left))?$/.exec(name)
  if (border) {
    const width = parts.find(isLength) ?? (parts.some((p) => LINES.test(p) && p !== 'none') ? 'medium' : '0')
    const style = parts.find((p) => LINES.test(p)) ?? 'none'
    const colour = parts.find((p) => !isLength(p) && !LINES.test(p)) ?? 'currentcolor'
    // A lone var() may be any of the three: what it holds says.
    const all = {}
    for (const side of border[1] ? [border[1]] : SIDES) Object.assign(all, { [`border-${side}-width`]: width, [`border-${side}-style`]: style, [`border-${side}-color`]: colour })
    return all
  }
  if (name === 'background') return background(value, isPicture) ?? { 'background-image': value, 'background-color': FIRST['background-color'] }
  if (name === 'flex') {
    if (value === 'none') return { 'flex-grow': '0', 'flex-shrink': '0', 'flex-basis': 'auto' }
    if (value === 'auto') return { 'flex-grow': '1', 'flex-shrink': '1', 'flex-basis': 'auto' }
    const numbers = parts.filter((p) => /^[\d.]+$/.test(p))
    return { 'flex-grow': numbers[0] ?? '1', 'flex-shrink': numbers[1] ?? '1', 'flex-basis': parts.find((p) => !/^[\d.]+$/.test(p)) ?? '0%' }
  }
  if (name === 'font') return fontIn(value)
  return { [name]: value }
}

// covers are the shorthands that set a longhand, the nearest first, and before them what says the same by the way of the text.
export function covers(name) {
  return coversSide(name) ?? (FLOWING[name] ? [FLOWING[name]] : (COVERS.find(([is]) => is.test(name))?.[1](name) ?? []))
}
const COVERS = [
  [/^(row|column)-gap$/, () => ['gap', 'grid-gap']],
  [new RegExp(`^(${Object.keys(FIRST).join('|')})$`), () => ['background']],
  [/^(align|justify)-(items|content|self)$/, (name) => [name.replace(/^\w+/, 'place')]],
  [/^flex-(direction|wrap)$/, () => ['flex-flow']],
  [/^flex-(grow|shrink|basis)$/, () => ['flex']],
  [/^overflow-[xy]$/, () => ['overflow']],
  [/^(font-(size|family|weight|style)|line-height)$/, () => ['font']],
]
// coversSide is that of one side or one corner of a box, null for any other.
function coversSide(name) {
  const flow = FLOWING[name]
  const m = /^(padding|margin)-(?:(top|right|bottom|left)|(block|inline)(-start|-end)?)$/.exec(name)
  if (m) return [...(flow ? [flow] : []), ...(m[2] ? [`${m[1]}-${/top|bottom/.test(m[2]) ? 'block' : 'inline'}`] : m[4] ? [`${m[1]}-${m[3]}`] : []), m[1]]
  if (SIDES.includes(name)) return [flow, `inset-${/top|bottom/.test(name) ? 'block' : 'inline'}`, 'inset']
  if (/^inset-(block|inline)(-start|-end)?$/.test(name)) return [...(/(start|end)$/.test(name) ? [name.replace(/-\w+$/, '')] : []), 'inset']
  if (/^border-.*-radius$/.test(name)) return [...(flow ? [flow] : []), 'border-radius']
  const b = /^border-(top|right|bottom|left)-(width|style|color)$/.exec(name)
  if (b) {
    const way = /top|bottom/.test(b[1]) ? 'block' : 'inline'
    return [flow, `border-${way}-${b[2]}`, flow.replace(/-\w+$/, ''), `border-${way}`, `border-${b[2]}`, `border-${b[1]}`, 'border']
  }
  return /^border-(block|inline)(-start|-end)?(-width|-style|-color)?$/.test(name) ? ['border'] : null
}

// merge writes a box shorthand, or a background, with one or more of its longhands changed, as short as it goes; null for a
// background with words that could be anything.
export function merge(name, value, change, isPicture) {
  if (name === 'background') {
    // The word text stands behind it by itself: a browser that does not know it in a background throws all of that away.
    if (/\btext\b/.test(change['background-clip'] ?? '')) return null
    const now = background(value, isPicture)
    return now && (backgroundText({ ...now, ...change }) || 'none')
  }
  const all = { ...expand(name, value), ...change }
  const list = Object.values(all)
  if (list.length === 2) return list[0] === list[1] ? list[0] : list.join(' ')
  const [a, b, c, d] = list
  if (b !== d) return list.join(' ')
  if (a !== c) return `${a} ${b} ${c}`
  return a === b ? a : `${a} ${b}`
}

// without says what is left of a shorthand once one of the longhands it sets is taken out of it: {name: value}, as few as
// they go.
export function without(name, value, gone, isPicture) {
  const text = name === 'background' && merge(name, value, { [gone]: FIRST[gone] }, isPicture)
  if (text) return text === 'none' ? {} : { [name]: text }
  // What a text style of the board says is one word.
  if (name === 'font' && ALIAS.test(value)) return { [name]: value }
  const all = expand(name, value, isPicture)
  delete all[gone]
  if (name !== 'font' || !/^font-(style|weight)$/.test(gone)) return all
  // The size and the typeface stay in one word, with the rest that stands before them.
  const word = gone === 'font-style' ? /(^|\s)(italic|oblique)(?=\s)/ : /(^|\s)(\d{3}|bold|bolder|lighter)(?=\s)/
  return { [name]: value.replace(word, '').trim() }
}
