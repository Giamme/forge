// markup.js: a page's HTML with the place of everything in it, so that a change is written where it belongs
// and the rest of the file stays as its author left it. parse reads the text into a tree whose nodes know
// where they start and end; the functions below it say what to replace for a change (edits); Page keeps a
// text, its tree and a key per element, which an element keeps through every change of the file.

import { apply, ordered } from '../~kit/css.js'

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
// Their content is text up to their end tag, whatever is in it.
const RAW = new Set(['script', 'style', 'textarea', 'title'])
// The start of a tag ends an open one of these, up to a tag they cannot leave.
const ENDS = {
  li: [['li'], ['ul', 'ol', 'menu']],
  dt: [['dt', 'dd'], ['dl']],
  dd: [['dt', 'dd'], ['dl']],
  option: [['option'], ['select', 'datalist']],
  optgroup: [['option', 'optgroup'], ['select']],
  td: [['td', 'th'], ['table']],
  th: [['td', 'th'], ['table']],
  tr: [['tr'], ['table']],
  tbody: [['thead', 'tbody', 'tfoot'], ['table']],
  thead: [['thead', 'tbody', 'tfoot'], ['table']],
  tfoot: [['thead', 'tbody', 'tfoot'], ['table']],
}
// The start of one of these ends an open paragraph.
const BLOCKS = 'address article aside blockquote details dialog div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre section table ul'
for (const tag of BLOCKS.split(' ')) ENDS[tag] ??= [['p'], ['button', 'td', 'th', 'caption', 'object', 'template']]

const START = /<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/y
const END = /<\/([a-zA-Z][^\s/>]*)[^>]*>/y
const ATTR = /([^\s"'<>/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

let area = null

// decode turns &amp; and the rest of a text into the characters they stand for.
export function decode(text) {
  if (!text.includes('&')) return text
  area ??= document.createElement('textarea')
  area.innerHTML = text.replace(/</g, '&lt;')
  return area.value
}

export const escapeText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export const escapeAttr = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;')

function attributes(text, from) {
  const list = []
  for (const m of text.matchAll(ATTR)) {
    const start = from + m.index
    const quoted = m[3] ?? m[4]
    const raw = quoted ?? m[5] ?? ''
    const at = m[2] === undefined ? start + m[0].length : start + m[1].length + m[2].length + (quoted === undefined ? 0 : 1)
    list.push({ name: m[1].toLowerCase(), source: m[1], value: decode(raw), start, end: start + m[0].length, from: at, to: at + raw.length, bare: m[2] === undefined })
  }
  return list
}

// parse reads HTML into a tree. An element is {type: 'element', tag, attrs, children, parent, start, open,
// close, end}: open is where its content starts, close where its end tag does (its end when it has none).
// Text and comments are {type, start, end, parent}. Every place counts from the text's start.
export function parse(text) {
  const root = { type: 'root', tag: '', attrs: [], children: [], parent: null, start: 0, open: 0, close: text.length, end: text.length }
  let at = root
  let i = 0
  const add = (node) => {
    node.parent = at
    at.children.push(node)
    return node
  }
  // shut ends node, and what is open in it, at a place where no end tag is.
  const shut = (node, where) => {
    while (at !== node.parent) {
      at.close = at.end = where
      at = at.parent
    }
  }
  const open = (tags, within) => {
    for (let node = at; node !== root; node = node.parent) {
      if (tags.includes(node.tag)) return node
      if (within.includes(node.tag)) return null
    }
    return null
  }
  const words = (end) => {
    if (end > i) add({ type: 'text', start: i, end })
    i = end
  }
  while (i < text.length) {
    let lt = text.indexOf('<', i)
    while (lt >= 0 && !/[a-zA-Z/!?]/.test(text[lt + 1] ?? '')) lt = text.indexOf('<', lt + 1)
    if (lt < 0) {
      words(text.length)
      break
    }
    words(lt)
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4)
      const stop = end < 0 ? text.length : end + 3
      add({ type: 'comment', start: i, end: stop })
      i = stop
      continue
    }
    if (text[i + 1] === '!' || text[i + 1] === '?') {
      const end = text.indexOf('>', i)
      const stop = end < 0 ? text.length : end + 1
      add({ type: 'doctype', start: i, end: stop })
      i = stop
      continue
    }
    if (text[i + 1] === '/') {
      END.lastIndex = i
      const m = END.exec(text)
      const stop = m ? END.lastIndex : (text.indexOf('>', i) + 1 || text.length)
      // In a drawing a tag keeps its capitals: </linearGradient>.
      const node = m && open([m[1].toLowerCase(), m[1]], [])
      if (node) {
        // What is still open inside it ends with it.
        if (at !== node) shut(outermost(node, at), i)
        node.close = i
        node.end = stop
        at = node.parent
      }
      i = stop
      continue
    }
    START.lastIndex = i
    const m = START.exec(text)
    if (!m) {
      // A tag that never ends: the rest is text, as a browser that is still loading would have it.
      words(text.length)
      break
    }
    const stop = START.lastIndex
    const inSvg = at.svg || /^svg$/i.test(m[1])
    const tag = inSvg ? m[1] : m[1].toLowerCase()
    const rule = !inSvg && ENDS[tag]
    if (rule) {
      const node = open(...rule)
      if (node) shut(node, i)
    }
    const node = add({
      type: 'element',
      tag,
      svg: inSvg && at.tag !== 'foreignObject',
      attrs: attributes(m[2], i + 1 + m[1].length),
      children: [],
      start: i,
      open: stop,
      close: stop,
      end: stop,
    })
    i = stop
    const alone = VOID.has(tag) || (inSvg && /\/\s*$/.test(m[2]))
    if (alone) {
      node.alone = true
      continue
    }
    if (RAW.has(tag) && !inSvg) {
      const close = new RegExp(`</${tag}[\\s/>]`, 'i').exec(text.slice(stop))
      const end = close ? stop + close.index : text.length
      if (end > stop) node.children.push({ type: 'text', raw: true, start: stop, end, parent: node })
      node.close = end
      node.end = close ? text.indexOf('>', end) + 1 || text.length : end
      i = node.end
      continue
    }
    at = node
  }
  while (at !== root) {
    at.close = at.end = text.length
    at = at.parent
  }
  return root
}

// outermost is the open child of node on the way down to at.
function outermost(node, at) {
  let child = at
  while (child.parent !== node) child = child.parent
  return child
}

// ---- reading the tree

export const elements = (node) => node.children?.filter((child) => child.type === 'element') ?? []

export function* walk(node) {
  yield node
  for (const child of node.children ?? []) yield* walk(child)
}

export function find(node, test) {
  for (const n of walk(node)) if (n.type === 'element' && test(n)) return n
  return null
}

export const attr = (node, name) => node.attrs.find((a) => a.name === name)
export const value = (node, name) => attr(node, name)?.value ?? null
export const classes = (node) => (value(node, 'class') ?? '').split(/\s+/).filter(Boolean)

export const inside = (node, outer) => {
  for (let n = node; n; n = n.parent) if (n === outer) return true
  return false
}

// texts is what an element says, with its spaces as a reader sees them.
export function texts(text, node) {
  let said = ''
  for (const n of walk(node)) if (n.type === 'text' && !n.raw) said += `${decode(text.slice(n.start, n.end))} `
  return said.replace(/\s+/g, ' ').trim()
}

// isText says that an element holds words and nothing else but words in other faces: what a person edits by
// typing. An element with nothing in it is not one. One that has no words of its own is one only by its tag, such as
// a heading around a <b>; else it is a box, and each link or label in it a text of its own.
// isInline says so of one thing that stands in it: words, or words in another face. What has a class, or a style that
// says more than how its letters look, is a thing of its own.
const SAYS = new Set('h1 h2 h3 h4 h5 h6 p blockquote pre figcaption caption legend summary dt'.split(' '))
const INLINE = new Set('a abbr b bdi bdo br cite code del dfn em i ins kbd mark q s samp small span strong sub sup time u var wbr'.split(' '))
const FACES = /^\s*((color|font-(weight|style)|text-decoration(-(line|color|style|thickness))?)\s*:.*)?$/i
export const isInline = (node) => node.type !== 'element' || (INLINE.has(node.tag) && !value(node, 'class') && (value(node, 'style') ?? '').split(';').every((one) => FACES.test(one)) && node.children.every(isInline))
export function isText(text, node) {
  if (node.type !== 'element' || node.svg || RAW.has(node.tag) || VOID.has(node.tag)) return false
  if (!node.children.length || !node.children.every(isInline) || !/\S/.test(text.slice(node.open, node.close))) return false
  const says = SAYS.has(node.tag) || (INLINE.has(node.tag) && !/^(a|span)$/.test(node.tag))
  return wordsOf(text, node).length > 0 || (says && !node.children.some((kid) => kid.tag === 'a'))
}

// wordsOf are the texts that stand in an element itself and say something.
export const wordsOf = (text, node) => node.children.filter((kid) => kid.type === 'text' && /\S/.test(text.slice(kid.start, kid.end)))

// runsIn are the children of an element by what is one text: words go together with those in another face beside them, and
// anything else stands by itself.
export function runsIn(node) {
  const runs = []
  for (const child of node.children) {
    if (!isInline(child) || !runs.at(-1)?.every(isInline)) runs.push([])
    runs.at(-1).push(child)
  }
  return runs
}

// takes says that other elements can go into this one.
export const takes = (text, node) =>
  node.type === 'root' ||
  (node.type === 'element' && !node.svg && !node.alone && !RAW.has(node.tag) && !['head', 'select', 'iframe', 'video', 'audio', 'picture'].includes(node.tag) && !isText(text, node))

// ---- changing the text

const lineOf = (text, at) => text.lastIndexOf('\n', at - 1) + 1
const indentAt = (text, at) => /^[ \t]*/.exec(text.slice(lineOf(text, at)))[0]
// first says that nothing but spaces is before a place on its line.
const first = (text, at) => /^[ \t]*$/.test(text.slice(lineOf(text, at), at))

// unit is what one level of indentation is in a text: its smallest step.
export function unit(text) {
  let last = 0
  let least = 0
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    if (line.startsWith('\t')) return '\t'
    const depth = /^ */.exec(line)[0].length
    if (depth > last && (!least || depth - last < least)) least = depth - last
    last = depth
  }
  return ' '.repeat(least || 2)
}

// indented gives a piece of HTML the indentation of the place it goes to. What keeps its spaces (pre) stays.
export function indented(html, indent) {
  const lines = html.replace(/^\s*\n/, '').trimEnd().split('\n')
  if (lines.length === 1 || /<(pre|textarea)\b/i.test(html)) return lines.join('\n').trimStart()
  // The first line often starts in the middle of its own: the others say how deep it was.
  const depths = lines.slice(1).filter((line) => line.trim()).map((line) => /^[ \t]*/.exec(line)[0].length)
  const least = Math.min(...depths)
  return [lines[0].trimStart(), ...lines.slice(1).map((line) => (line.trim() ? indent + line.slice(Math.min(least, /^[ \t]*/.exec(line)[0].length)) : ''))].join('\n')
}

// An edit replaces text[start..end] by its text. moved names the node whose HTML it brings, so that the
// node and what is in it keep their keys.
export function setAttr(text, node, name, to) {
  const has = attr(node, name)
  if (to === null || to === undefined || to === false) {
    if (!has) return []
    const from = /\s*$/.exec(text.slice(0, has.start))[0].length
    return [{ start: has.start - from, end: has.end, text: '' }]
  }
  const word = to === true ? name : `${name}="${escapeAttr(to)}"`
  if (has) return has.value === to && !has.bare ? [] : [{ start: has.start, end: has.end, text: to === true ? has.source : `${has.source}="${escapeAttr(to)}"` }]
  const last = node.attrs.at(-1)
  const at = last ? last.end : node.start + 1 + node.tag.length
  return [{ start: at, end: at, text: ` ${word}` }]
}

export const setInner = (_text, node, html) => (node.alone ? [] : [{ start: node.open, end: node.close, text: html }])

export const setTag = (text, node, tag) => [
  { start: node.start + 1, end: node.start + 1 + node.tag.length, text: tag },
  ...(node.end > node.close ? [{ start: node.close + 2, end: node.close + 2 + node.tag.length, text: tag }] : []),
]

// insert puts HTML into parent before its child element number index (at its end when there is none), on
// lines of its own where its neighbours have theirs.
export function insert(text, parent, index, html, moved) {
  const kids = elements(parent)
  const next = kids[index]
  const last = kids.at(-1)
  const near = next ?? last
  if (near) {
    const alone = first(text, near.start)
    const indent = indentAt(text, near.start)
    const at = next ? next.start : last.end
    if (!alone) return [{ start: at, end: at, text: html.trim(), moved }]
    const piece = indented(html, indent)
    return [next ? { start: at, end: at, text: `${piece}\n${indent}`, moved } : { start: at, end: at, text: `\n${indent}${piece}`, moved }]
  }
  if (/\S/.test(text.slice(parent.open, parent.close))) return [{ start: parent.close, end: parent.close, text: html.trim(), moved }]
  const outer = parent.type === 'root' ? '' : indentAt(text, parent.start)
  const inner = parent.type === 'root' ? '' : outer + unit(text)
  return [{ start: parent.open, end: parent.close, text: `\n${inner}${indented(html, inner)}\n${outer}`, moved }]
}

// cut takes an element out, and its line with it when it has one of its own.
export function cut(text, node) {
  const line = lineOf(text, node.start)
  const rest = /^[ \t]*(?=\n|$)/.exec(text.slice(node.end))
  if (first(text, node.start) && rest) return [{ start: Math.max(0, line - 1), end: node.end + rest[0].length, text: '' }]
  return [{ start: node.start, end: node.end, text: '' }]
}

export const replace = (text, node, html) => [{ start: node.start, end: node.end, text: indented(html, indentAt(text, node.start)), over: node }]

export const outer = (text, node) => text.slice(node.start, node.end)

// place moves an element to another place of the same page; null when it is there already or would go into
// itself.
export function place(text, node, parent, index) {
  if (inside(parent, node)) return null
  const kids = elements(parent)
  const now = node.parent === parent ? kids.indexOf(node) : -1
  if (now >= 0 && (index === now || index === now + 1)) return null
  const taken = cut(text, node)
  const put = insert(text, parent, index, outer(text, node), node)
  // The line that goes and the one that comes may touch: they are one change then.
  if (put[0].start > taken[0].start && put[0].start < taken[0].end) put[0].start = put[0].end = taken[0].end
  return [...taken, ...put]
}

// wrap puts the elements, which stand side by side, into a new one: open and close are its tags.
export function wrap(text, nodes, open, close) {
  const start = nodes[0].start
  const end = nodes.at(-1).end
  const indent = indentAt(text, start)
  const step = unit(text)
  if (!first(text, start)) return [{ start, end: start, text: open }, { start: end, end, text: close }]
  const edits = [{ start, end: start, text: `${open}\n${indent}${step}` }]
  if (!/<(pre|textarea)\b/i.test(text.slice(start, end))) {
    for (let at = text.indexOf('\n', start); at >= 0 && at < end; at = text.indexOf('\n', at + 1)) {
      if (text[at + 1] !== '\n') edits.push({ start: at + 1, end: at + 1, text: step })
    }
  }
  return [...edits, { start: end, end, text: `\n${indent}${close}` }]
}

// unwrap takes an element away and leaves what is in it in its place.
export function unwrap(text, node) {
  const indent = indentAt(text, node.start)
  const inner = text.slice(node.open, node.close)
  return [{ start: node.start, end: node.end, text: first(text, node.start) ? indented(inner, indent) : inner.trim(), over: node, kids: true }]
}

// ---- a page and its keys

let made = 0

// Page is a text with its tree. Each element has a key, which it keeps when the page changes: edit gives the
// page after some edits, follow the page after somebody else wrote the file.
export class Page {
  // path is the file of a board that it is the text of, null for a piece of one.
  constructor(text, path = null) {
    this.text = text
    this.path = path
    this.root = parse(text)
    this.keys = new Map()
  }

  static of(text, path) {
    const page = new Page(text, path)
    page.number()
    return page
  }

  // number gives a key to every element that has none.
  number() {
    for (const node of walk(this.root)) {
      if (node.type !== 'element' && node.type !== 'root') continue
      node.key ??= `e${++made}`
      this.keys.set(node.key, node)
    }
    return this
  }

  node(key) {
    return this.keys.get(key) ?? null
  }

  // The tree of a page never changes, and whoever measures on it asks for this at every step.
  get body() {
    this.found ??= find(this.root, (n) => n.tag === 'body') ?? this.root
    return this.found
  }

  get head() {
    return find(this.root, (n) => n.tag === 'head')
  }

  edit(edits) {
    if (!edits?.length) return this
    const list = ordered(edits)
    const next = new Page(apply(this.text, list), this.path)
    // An element that starts outside what changed is where the changes before it moved it.
    const starts = new Map()
    for (const node of walk(next.root)) if (node.type === 'element') starts.set(node.start, node)
    const moved = []
    let shift = 0
    let n = 0
    const places = list.map((edit) => {
      const at = edit.start + shift
      shift += edit.text.length - (edit.end - edit.start)
      return at
    })
    shift = 0
    for (const node of walk(this.root)) {
      if (node.type !== 'element') continue
      while (n < list.length && (list[n].end < node.start || (list[n].end === node.start && list[n].start < node.start) || (list[n].start === list[n].end && list[n].end <= node.start))) {
        shift += list[n].text.length - (list[n].end - list[n].start)
        n++
      }
      const over = list[n]
      if (over && node.start >= over.start && node.start < over.end) continue
      const now = starts.get(node.start + shift)
      if (now && !now.key) now.key = node.key
    }
    list.forEach((edit, i) => {
      if (edit.moved) moved.push([edit.moved, places[i], edit.text.length])
      if (edit.over && !edit.kids) moved.push([edit.over, places[i], edit.text.length])
      if (edit.kids) {
        const kids = [...starts.values()].filter((node) => node.start >= places[i] && node.end <= places[i] + edit.text.length && !(node.parent.start >= places[i] && node.parent.end <= places[i] + edit.text.length))
        elements(edit.over).forEach((old, k) => kids[k] && match(this, old, next, kids[k]))
      }
    })
    for (const [old, at, length] of moved) {
      let now = null
      for (const [start, node] of starts) if (start >= at && start < at + length && (!now || start < now.start)) now = node
      if (now) match(this, old, next, now)
    }
    next.root.key = this.root.key
    return next.number()
  }

  // follow is the page once its file holds another text: what is the same before and after the change keeps
  // its keys, and in between elements are matched by what they are.
  follow(text) {
    if (text === this.text) return this
    const old = this.text
    const most = Math.min(old.length, text.length)
    let a = 0
    while (a < most && old[a] === text[a]) a++
    let b = 0
    while (b < most - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++
    const next = new Page(text, this.path)
    const starts = new Map()
    for (const node of walk(next.root)) if (node.type === 'element') starts.set(node.start, node)
    for (const node of walk(this.root)) {
      if (node.type !== 'element') continue
      const now = node.open <= a ? starts.get(node.start) : node.start >= old.length - b ? starts.get(node.start + text.length - old.length) : null
      if (now && now.tag === node.tag && !now.key) now.key = node.key
    }
    next.root.key = this.root.key
    align(this, this.root, next, next.root)
    return next.number()
  }
}

// match gives an element of a new page, and what is in it, the keys of the one it stands for in the old page.
function match(before, old, after, now) {
  now.key = old.key
  align(before, old, after, now)
}

// align matches the children of two elements that are the same one: first those written the same, in order,
// then those that look alike, then those of the same kind that are left in between.
function align(before, old, after, now) {
  const was = elements(old)
  const is = elements(now)
  const said = (page, nodes) => nodes.map((node) => [outer(page.text, node), `${node.tag} ${value(node, 'id')} ${value(node, 'class')}`, node.tag])
  const [words, others] = [said(before, was), said(after, is)]
  const byKey = new Map(was.map((node, i) => [node.key, i]))
  const taken = new Set(is.map((node) => byKey.get(node.key)))
  for (const how of [0, 1, 2]) {
    // Each looks between the matches on either side of it, so that no two of them cross.
    const upTo = []
    let least = was.length
    for (let k = is.length - 1; k >= 0; k--) {
      upTo[k] = least
      least = Math.min(least, byKey.get(is[k].key) ?? was.length)
    }
    let from = 0
    is.forEach((node, k) => {
      for (let i = from; !node.key && i < upTo[k]; i++) {
        if (taken.has(i) || words[i][how] !== others[k][how]) continue
        node.key = was[i].key
        taken.add(i)
      }
      from = Math.max(from, (byKey.get(node.key) ?? -1) + 1)
    })
  }
  for (const node of is) if (byKey.has(node.key)) align(before, was[byKey.get(node.key)], after, node)
}
