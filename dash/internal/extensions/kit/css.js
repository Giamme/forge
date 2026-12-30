// css.js: a stylesheet with the place of everything in it, for an extension that changes one as a person would. parse
// reads the text into rules and declarations that know where they are; setDecl, dropDecl, addRule and dropBlock say
// what to replace for a change, [{start, end, text}] counted in that text, and apply does it.
//
//   import { apply, parse, setDecl } from './~kit/css.js'
//   const rule = parse(text).items.find((item) => item.selector === '.card')
//   const next = apply(text, setDecl(text, rule, 'color', 'red'))

// skip is where a string, a comment or an address that starts at i ends; i itself when none starts there.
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

// ordered sorts edits, [{start, end, text}], as they stand in their text; two of the same place are a mistake.
export function ordered(edits) {
  const list = edits.map((edit, i) => ({ ...edit, i })).sort((a, b) => a.start - b.start || a.end - b.end || a.i - b.i)
  for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].end) throw new Error('two changes of the same place at once')
  return list
}

// apply is a text after its edits.
export function apply(text, edits) {
  let out = ''
  let at = 0
  for (const edit of ordered(edits)) {
    out += text.slice(at, edit.start) + edit.text
    at = edit.end
  }
  return out + text.slice(at)
}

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

// ---- selectors

// weight is a selector's specificity, as one number to compare.
const WORD = /(::?|[#.])?([\w\u0080-\uffff-]+)(\()?|\[/gy
const LISTS = /^(is|not|has|matches|-webkit-any|-moz-any|host|host-context|slotted)$/i // these weigh what the strongest in them does
export function weight(selector) {
  const parts = split(selector)
  if (parts.length > 1) return Math.max(...parts.map(weight))
  // What is escaped is a letter of a name: .md\:flex is one class.
  const text = selector.replace(/\\(?:[0-9a-f]{1,6}\s?|[^])/gi, '_')
  let total = 0
  for (let i = 0; i < text.length; i++) {
    WORD.lastIndex = i
    const [whole, kind, name, opens] = WORD.exec(text) ?? []
    if (!whole) continue
    i += whole.length
    const end = whole === '[' ? scan(text, i, text.length, ']') : opens ? scan(text, i, text.length, ')') : i - 1
    const inner = opens ? text.slice(i, end) : ''
    if (kind === '#') total += 1000000
    else if (whole === '[' || kind === '.') total += 1000
    else if (kind === '::' || /^:(before|after|first-line|first-letter)$/i.test(whole)) total += 1 + (LISTS.test(name) ? weight(inner) : 0)
    else if (kind !== ':') total += 1
    else if (opens && LISTS.test(name)) total += weight(inner) + (/^host/i.test(name) ? 1000 : 0)
    else if (!/^where$/i.test(name) || !opens) total += 1000 + (/^nth-(last-)?child$/i.test(name) && /\bof\b/.test(inner) ? weight(inner.split(/\bof\b/)[1]) : 0)
    i = end
  }
  return total
}
