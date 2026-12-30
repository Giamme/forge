// css.js: what a stylesheet says to a frame on the canvas, which is not a window of its own, and what its values
// are made of. Reading a sheet and changing it in place are the kit's.
import { parse, split, walk } from '../~kit/css.js'

export * from '../~kit/css.js'

// ---- what a sheet says to a frame

const px = (text) => {
  const m = /^(-?[\d.]+)(px|em|rem)?$/.exec(text.trim())
  return m ? parseFloat(m[1]) * (m[2] && m[2] !== 'px' ? 16 : 1) : NaN
}
const ratio = (text) => {
  const [a, b = 1] = text.split('/').map(Number)
  return a / b
}

function feature(text, env) {
  const range = /^(?:(.+?)\s*(<=|>=|<|>|=)\s*)?(width|height|aspect-ratio)\s*(?:(<=|>=|<|>|=)\s*(.+))?$/.exec(text)
  const sizes = { width: env.width, height: env.height, 'aspect-ratio': env.width / env.height }
  if (range && (range[2] || range[4])) {
    const it = sizes[range[3]]
    const read = range[3] === 'aspect-ratio' ? ratio : px
    const holds = (a, op, b) => ({ '<=': a <= b, '>=': a >= b, '<': a < b, '>': a > b, '=': a === b })[op]
    return (!range[2] || holds(read(range[1]), range[2], it)) && (!range[4] || holds(it, range[4], read(range[5])))
  }
  const [, name, said] = /^([\w-]+)\s*(?::\s*(.+))?$/.exec(text) ?? []
  const size = /^(min-|max-)?(width|height|aspect-ratio)$/.exec(name ?? '')
  if (size) {
    if (!said) return true
    const to = size[2] === 'aspect-ratio' ? ratio(said) : px(said)
    return size[1] === 'min-' ? sizes[size[2]] >= to : size[1] === 'max-' ? sizes[size[2]] <= to : sizes[size[2]] === to
  }
  if (name === 'orientation') return said === (env.width > env.height ? 'landscape' : 'portrait')
  if (name === 'prefers-color-scheme') return said === (env.scheme ?? 'light')
  if (name === 'prefers-contrast' && env.modes?.contrast) return said ? said === env.modes.contrast : env.modes.contrast !== 'no-preference'
  if (name === 'prefers-reduced-motion') return said === 'no-preference'
  return typeof matchMedia === 'function' && matchMedia(`(${text})`).matches
}

// media says whether a media query holds in a frame: env is {width, height, scheme, modes}, modes as doc/modes.js has them.
export function media(query, env) {
  const text = query.trim().toLowerCase()
  if (!text) return true
  const any = split(text)
  if (any.length > 1) return any.some((part) => media(part, env))
  return condition(text.replace(/^only\s+/, ''), env)
}

function condition(text, env) {
  const words = split(text, ' ')
  for (const [word, all] of [['or', false], ['and', true]]) {
    if (!words.includes(word)) continue
    const parts = [[]]
    for (const w of words) if (w === word) parts.push([])
      else parts.at(-1).push(w)
    const holds = (part) => condition(part.join(' '), env)
    return all ? parts.every(holds) : parts.some(holds)
  }
  if (words[0] === 'not') return !condition(words.slice(1).join(' '), env)
  if (/^(all|screen)$/.test(text)) return true
  if (/^[a-z]+$/.test(text)) return false
  const inner = /^\((.*)\)$/s.exec(text)?.[1].trim()
  if (inner === undefined) return true
  return /^(\(|not\b)/.test(inner) ? condition(inner, env) : feature(inner, env)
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
  selector.replace(/"[^"]*"|'[^']*'|:root\b|:(focus-visible|focus-within|focus|hover|active|target)(?![\w-])/g, (whole, state) => {
    if (whole === ':root') return ':is(html, .design-root)'
    if (!state) return whole
    return STATES[state] ? `[data-design~="${STATES[state]}"]` : ':not(*)'
  })

// scopedDecl writes a declaration for a frame: env is {width, height, scheme}, url makes an address whole.
export function scopedDecl({ name, value, important = false }, env, url = (u) => u) {
  // A page that takes both schemes has the frame's.
  const said = name === 'color-scheme' && /\blight\b/.test(value) && /\bdark\b/.test(value) ? (env.scheme ?? 'light') : scopedValue(value, url)
  return `${name}: ${said}${important ? ' !important' : ''};`
}

// scoped writes a sheet for a frame of a size: media queries are answered, addresses made whole, and what
// belongs to a window (its fonts) is given apart. url makes an address whole, sheet gives an imported
// sheet as {text, url}, or null.
export function scoped(text, env, { url = (u) => u, sheet = () => null } = {}, depth = 0) {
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
          const [, a, b, c, rest] = /^(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)?\s*(.*)$/s.exec(item.prelude) ?? []
          const other = depth < 5 && media(rest?.replace(/^(layer(\([^)]*\))?|supports\([^)]*\))\s*/, '') ?? '', env) ? sheet(a ?? b ?? c ?? '') : null
          if (!other) return ''
          const inner = scoped(other.text, env, other, depth + 1)
          fonts.push(...inner.fonts)
          return inner.css
        }
        return item.items ? `@${item.name} ${item.prelude} { ${write(item.items)} }` : item.name === 'layer' ? `@layer ${item.prelude};` : ''
      })
      .join('\n')
  return { css: write(parse(text).items), fonts }
}

// queries are the media queries of a sheet: what its text for a frame depends on.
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

// expand gives what a declaration says of each longhand it sets: padding: 4px 8px says four things. isPicture says
// whether a lone var() is a gradient or a picture.
export function expand(name, value, isPicture) {
  const parts = split(value, ' ')
  const sides = (make) => Object.fromEntries(SIDES.map((side, i) => [make(side), four(parts)[i]]))
  const box = /^(padding|margin)(?:-(block|inline))?$/.exec(name)
  if (box && !box[2]) return sides((side) => `${box[1]}-${side}`)
  if (box) {
    const [a, b] = box[2] === 'block' ? ['top', 'bottom'] : ['left', 'right']
    return { [`${box[1]}-${a}`]: parts[0], [`${box[1]}-${b}`]: parts[1] ?? parts[0] }
  }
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
  if (name === 'font') {
    const m = /^(.*?)\s*((?:[\d.]+[a-z%]+)|var\([^)]*\)|calc\(.*?\)|small|medium|large)(?:\s*\/\s*([^\s]+))?\s+([^/].*)$/s.exec(value)
    if (!m) return { font: value }
    const weightOf = split(m[1], ' ').find((p) => /^(\d{3}|bold|bolder|lighter)$/.test(p))
    return { 'font-size': m[2], 'line-height': m[3] ?? 'normal', 'font-family': m[4], 'font-weight': weightOf ?? '400', 'font-style': /\bitalic\b/.test(m[1]) ? 'italic' : 'normal' }
  }
  return { [name]: value }
}

// covers are the shorthands that set a longhand, the nearest first.
export function covers(name) {
  const m = /^(padding|margin)-(top|right|bottom|left)$/.exec(name)
  if (m) return [`${m[1]}-${/top|bottom/.test(m[2]) ? 'block' : 'inline'}`, m[1]]
  if (SIDES.includes(name)) return ['inset']
  if (/^border-.*-radius$/.test(name)) return ['border-radius']
  const b = /^border-(top|right|bottom|left)-(width|style|color)$/.exec(name)
  if (b) return [`border-${b[2]}`, `border-${b[1]}`, 'border']
  if (name === 'row-gap' || name === 'column-gap') return ['gap', 'grid-gap']
  if (name in FIRST) return ['background']
  const p = /^(?:align|justify)-(items|content|self)$/.exec(name)
  if (p) return [`place-${p[1]}`]
  if (/^flex-(direction|wrap)$/.test(name)) return ['flex-flow']
  if (/^flex-(grow|shrink|basis)$/.test(name)) return ['flex']
  if (/^overflow-[xy]$/.test(name)) return ['overflow']
  if (/^(font-(size|family|weight|style)|line-height)$/.test(name)) return ['font']
  return []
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
  const all = expand(name, value, isPicture)
  delete all[gone]
  if (name !== 'font' || !/^font-(style|weight)$/.test(gone)) return all
  // The size and the typeface stay in one word, with the rest that stands before them.
  const word = gone === 'font-style' ? /(^|\s)(italic|oblique)(?=\s)/ : /(^|\s)(\d{3}|bold|bolder|lighter)(?=\s)/
  return { [name]: value.replace(word, '').trim() }
}
