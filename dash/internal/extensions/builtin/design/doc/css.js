// css.js: a stylesheet with the place of everything in it. parse reads the text into rules and declarations
// that know where they are; setDecl, dropDecl and addRule say what to replace for a change (edits, as
// markup.js has them); scoped writes the sheet for a frame on the canvas, which is not a window of its own.

// closing is where a string, a comment or an address that starts at i ends; i itself when none starts there.
function skip(text, i, end) {
  const c = text[i]
  if (c === '/' && text[i + 1] === '*') {
    const to = text.indexOf('*/', i + 2)
    return to < 0 ? end : to + 2
  }
  if (c === '"' || c === "'") {
    for (let j = i + 1; j < end; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === c || text[j] === '\n') return j + 1
    }
    return end
  }
  if (c === '\\') return i + 2
  if (c === '(' && /url$/i.test(text.slice(Math.max(0, i - 3), i)) && !/^\(\s*["']/.test(text.slice(i, i + 20))) {
    const to = text.indexOf(')', i)
    return to < 0 ? end : to + 1
  }
  return i
}

// scan finds the first of some characters outside strings, comments and brackets; end when there is none.
function scan(text, i, end, stops) {
  let depth = 0
  while (i < end) {
    const past = skip(text, i, end)
    if (past !== i) {
      i = past
      continue
    }
    const c = text[i]
    if (!depth && stops.includes(c)) return i
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1)
    i++
  }
  return end
}

// closed is where the block that is open at i ends: the place of its closing brace.
function closed(text, i, end) {
  let depth = 1
  while (i < end) {
    i = scan(text, i, end, '{}')
    if (i >= end) return end
    depth += text[i] === '{' ? 1 : -1
    if (!depth) return i
    i++
  }
  return end
}

function past(text, i, end) {
  for (;;) {
    while (i < end && /\s/.test(text[i])) i++
    if (text[i] !== '/' || text[i + 1] !== '*' || i >= end) return i
    i = skip(text, i, end)
  }
}

function declaration(text, start, stop) {
  const colon = text.indexOf(':', start)
  if (colon < 0 || colon >= stop) return null
  const name = text.slice(start, colon).trim()
  if (!/^-{0,2}[a-zA-Z_][\w-]*$|^--[\w-]+$/.test(name)) return null
  let from = colon + 1
  while (from < stop && /\s/.test(text[from])) from++
  let to = stop
  while (to > from && /\s/.test(text[to - 1])) to--
  const ended = text[stop] === ';'
  const end = ended ? stop : to
  const important = /\s*!\s*important$/i.exec(text.slice(from, to))
  if (important) to = from + important.index
  return { kind: 'decl', name: name.startsWith('--') ? name : name.toLowerCase(), value: text.slice(from, to), important: !!important, start, from, to, end, ended }
}

function block(text, i, end, parent) {
  const items = []
  const add = (item) => {
    item.parent = parent
    items.push(item)
  }
  for (;;) {
    i = past(text, i, end)
    if (i >= end) return items
    if (text[i] === '}' || text[i] === ';') {
      i++
      continue
    }
    const stop = scan(text, i, end, ';{}')
    const head = text.slice(i, stop)
    if (text[i] === '@') {
      const name = /^@([\w-]+)/.exec(head)?.[1].toLowerCase() ?? ''
      const item = { kind: 'at', name, prelude: head.slice(name.length + 1).trim(), start: i, end: Math.min(stop + 1, end), items: null }
      if (text[stop] === '{') {
        item.open = stop + 1
        item.close = closed(text, stop + 1, end)
        item.end = Math.min(item.close + 1, end)
        item.items = block(text, item.open, item.close, item)
      }
      add(item)
      i = item.end
    } else if (text[stop] === '{' && !/^--[\w-]+\s*:/.test(head)) {
      const item = { kind: 'rule', selector: head.trim(), start: i, to: i + head.trimEnd().length, open: stop + 1 }
      item.close = closed(text, stop + 1, end)
      item.end = Math.min(item.close + 1, end)
      item.items = block(text, item.open, item.close, item)
      add(item)
      i = item.end
    } else {
      const to = text[stop] === '{' ? scan(text, closed(text, stop + 1, end) + 1, end, ';}') : stop
      const item = declaration(text, i, to)
      if (item) add(item)
      i = to + 1
    }
  }
}

// parse reads a stylesheet into items: {kind: 'rule', selector, items}, {kind: 'at', name, prelude, items}
// and {kind: 'decl', name, value, important}, with start and end, open and close of a block, from and to of
// a value.
export const parse = (text) => ({ kind: 'sheet', open: 0, close: text.length, items: block(text, 0, text.length, null) })

export function* walk(items) {
  for (const item of items ?? []) {
    yield item
    yield* walk(item.items)
  }
}

// split cuts a text at a character outside strings and brackets; at spaces for ' '.
export function split(text, at = ',') {
  const parts = []
  let i = 0
  while (i <= text.length) {
    const stop = scan(text, i, text.length, at === ' ' ? ' \t\n' : at)
    const part = text.slice(i, stop).trim()
    if (part) parts.push(part)
    i = stop + 1
  }
  return parts
}

// ---- changes

export const indentAt = (text, at) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))[0]

export const declOf = (rule, name) => rule.items.findLast((item) => item.kind === 'decl' && item.name === name)

export function setDecl(text, rule, name, value, { important = false } = {}) {
  const written = `${value}${important ? ' !important' : ''}`
  const has = declOf(rule, name)
  if (has) {
    const to = has.important ? has.end : has.to
    return text.slice(has.from, to).trim() === written ? [] : [{ start: has.from, end: to, text: written }]
  }
  const last = rule.items.findLast((item) => item.kind === 'decl')
  const lines = text.slice(rule.open, rule.close).includes('\n')
  if (last) {
    const at = last.ended ? last.end + 1 : last.end
    const own = lines && /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', last.start - 1) + 1, last.start))
    return [{ start: at, end: at, text: `${last.ended ? '' : ';'}${own ? `\n${indentAt(text, last.start)}` : ' '}${name}: ${written}${last.ended || own ? ';' : ''}` }]
  }
  if (rule.kind === 'style') return [{ start: rule.open, end: rule.close, text: `${name}: ${written}` }]
  const outer = indentAt(text, rule.start)
  const rest = text.slice(rule.open, rule.close).trimStart()
  return [{ start: rule.open, end: rule.close - rest.length, text: `\n${outer}${step(text)}${name}: ${written};\n${outer}${rest && step(text)}` }]
}

export function dropDecl(text, rule, name) {
  return rule.items
    .filter((item) => item.kind === 'decl' && item.name === name)
    .map((has) => {
      const line = text.lastIndexOf('\n', has.start - 1) + 1
      const end = has.ended ? has.end + 1 : has.end
      const alone = line > rule.open && /^[ \t]*$/.test(text.slice(line, has.start)) && /^[ \t]*(\n|$)/.test(text.slice(end))
      if (alone) return { start: line - 1, end: end + /^[ \t]*/.exec(text.slice(end))[0].length, text: '' }
      const spaces = /^[ \t]*/.exec(text.slice(end, rule.close))[0].length
      // The last of a line: the space before it goes.
      const before = end + spaces >= rule.close ? /[ \t]*$/.exec(text.slice(rule.open, has.start))[0].length : 0
      return { start: has.start - before, end: end + (before ? 0 : spaces), text: '' }
    })
}

// step is what one level of indentation is in a stylesheet.
export function step(text) {
  const found = /\{[ \t]*\n([ \t]+)/.exec(text)
  if (!found) return '  '
  const outer = indentAt(text, found.index)
  return found[1].startsWith(outer) && found[1].length > outer.length ? found[1].slice(outer.length) : '  '
}

// moved is an item as it is written, brought to the left margin, or to an indent; its first line starts there
// already.
export function moved(text, item, indent = '') {
  const own = indentAt(text, item.start)
  return text
    .slice(item.start, item.end)
    .split('\n')
    .map((line, i) => (i && line.trim() ? indent + (line.startsWith(own) ? line.slice(own.length) : line.trimStart()) : line))
    .join('\n')
}

// addBlock puts a rule, written from the left margin, at the end of a sheet, after one of its rules, or at the
// end of an at-rule (within).
export function addBlock(text, block, { after = null, within = null } = {}) {
  const near = after ?? (within ?? parse(text)).items.at(-1)
  const indent = near ? indentAt(text, near.start) : within ? indentAt(text, within.start) + step(text) : ''
  const lines = indent ? block.replace(/^(?=.)/gm, indent) : block
  // Where the one before it stands after an empty line, so does this one.
  if (near) return [{ start: near.end, end: near.end, text: `${/\n[ \t]*\n[ \t]*$/.test(text.slice(0, near.start)) ? '\n\n' : '\n'}${lines}` }]
  const at = within ? within.open : text.trimEnd().length
  return [{ start: at, end: at, text: `${text.slice(0, at).trim() ? '\n' : ''}${lines}\n` }]
}

// dropBlock takes a rule, or an at-rule, out of a sheet with the line it stands on.
export function dropBlock(text, { start, end }) {
  const from = /[ \t]*$/.exec(text.slice(0, start)).index
  const to = end + /^[ \t]*\n?/.exec(text.slice(end))[0].length
  // The empty line before it goes too, where another follows.
  const empty = /\n[ \t]*\n$/.test(text.slice(0, from)) && /^[ \t]*(\n|$)/.test(text.slice(to))
  return [{ start: empty ? from - 1 : from, end: to, text: '' }]
}

// ruleText writes a rule from the left margin; unit is one level of indentation.
export const ruleText = (selector, decls, unit = '  ') => `${selector} {\n${Object.entries(decls).map(([name, value]) => `${unit}${name}: ${value};\n`).join('')}}`

export const addRule = (text, selector, decls, where) => addBlock(text, ruleText(selector, decls, step(text)), where)

// inline reads a style attribute as a rule, so that the same changes work on it.
export const inline = (text) => ({ kind: 'style', open: 0, close: text.length, items: block(text, 0, text.length, null) })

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
  if (name === 'prefers-reduced-motion') return said === 'no-preference'
  return typeof matchMedia === 'function' && matchMedia(`(${text})`).matches
}

// media says whether a media query holds in a frame: env is {width, height, scheme}.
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
export const queries = (sheet) => [...walk(sheet.items)].filter((item) => item.kind === 'at' && (item.name === 'media' || item.name === 'import')).map((item) => (item.name === 'media' ? item.prelude : ''))

// ---- selectors and values

// weight is a selector's specificity, as one number to compare.
export function weight(selector) {
  const parts = split(selector)
  if (parts.length > 1) return Math.max(...parts.map(weight))
  let total = 0
  const text = selector.replace(/\[[^\]]*\]/g, () => {
    total += 1000
    return ''
  })
  const plain = text.replace(/:(is|not|has|where|nth-child|nth-last-child)\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/gi, (_, name, inner) => {
    if (/^nth/i.test(name)) total += 1000 + (/\bof\b/.test(inner) ? weight(inner.split(/\bof\b/)[1]) : 0)
    else if (!/^where$/i.test(name)) total += weight(inner)
    return ''
  })
  total += (plain.match(/#[\w-]+/g)?.length ?? 0) * 1000000
  total += (plain.match(/\.[\w-]+|(?<!:):(?!:)[\w-]+/g)?.length ?? 0) * 1000
  total += plain.match(/::[\w-]+|(?<![\w.#:-])[a-zA-Z][\w-]*/g)?.length ?? 0
  return total
}

const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const four = ([a, b = a, c = a, d = b]) => [a, b, c, d]
const LINES = /^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/
const isLength = (text) => /^(-?[\d.]+[a-z%]*|thin|medium|thick|calc\(.*\)|min\(.*\)|max\(.*\)|clamp\(.*\))$/i.test(text)

// expand gives what a declaration says of each longhand it sets: padding: 4px 8px says four things.
export function expand(name, value) {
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
  if (name === 'background') {
    const picture = /(^|[\s,])(url|[\w-]*gradient|image-set)\(/i.test(value)
    return picture ? { 'background-image': value, 'background-color': 'transparent' } : { 'background-color': value, 'background-image': 'none' }
  }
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
  if (/^background-(color|image)$/.test(name)) return ['background']
  if (/^flex-(grow|shrink|basis)$/.test(name)) return ['flex']
  if (/^overflow-[xy]$/.test(name)) return ['overflow']
  if (/^(font-(size|family|weight|style)|line-height)$/.test(name)) return ['font']
  return []
}

// merge writes a box shorthand with one or more of its sides changed, as short as it goes.
export function merge(name, value, change) {
  const all = { ...expand(name, value), ...change }
  const list = Object.values(all)
  if (list.length === 2) return list[0] === list[1] ? list[0] : list.join(' ')
  const [a, b, c, d] = list
  if (b !== d) return list.join(' ')
  if (a !== c) return `${a} ${b} ${c}`
  return a === b ? a : `${a} ${b}`
}
