// xml.js: a drawing's text as a tree whose every part knows its place in the text, so that a change touches what
// it changes and leaves the rest of the file as somebody wrote it.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const NAME = /[A-Za-z_:\u00c0-\uffff][\w:.\u00b7-\uffff-]*/y
const ATTRIBUTE = /\s+([A-Za-z_:\u00c0-\uffff][\w:.\u00b7-\uffff-]*)\s*=\s*("([^"]*)"|'([^']*)')/y
const ENTITY = /<!ENTITY\s+([A-Za-z_][\w.-]*)\s+(?:"([^"<&%]*)"|'([^'<&%]*)')\s*>/g

// decode reads the references in a text: &amp;, &#38; and what the file itself declares.
export const decode = (text, own = {}) =>
  text.includes('&')
    ? text.replace(/&(?:#x([\da-f]+)|#(\d+)|([\w.-]+));/gi, (all, hex, ten, name) => {
        if (name) return NAMED[name] ?? own[name] ?? all
        const code = hex ? parseInt(hex, 16) : Number(ten)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
      })
    : text

// quoted is a text as an attribute's value between double quotes, and escaped as what stands between two tags.
export const quoted = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/[\n\t]/g, (c) => `&#${c.charCodeAt(0)};`)
export const escaped = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// namesIn are the texts that a file gives names of its own before its drawing, as old drawing programs do with addresses
// and styles; spelled has the texts in the place of their names, for what goes to where nobody knows them.
export const namesIn = (text) => Object.fromEntries([...text.matchAll(ENTITY)].map(([, name, a, b]) => [name, a ?? b]))
export const spelled = (text, names) => text.replace(/&([A-Za-z_][\w.-]*);/g, (all, name) => (!NAMED[name] && Object.hasOwn(names, name) ? quoted(names[name]) : all))

// plainly is a file without such names.
export function plainly(text) {
  const names = namesIn(text)
  return Object.keys(names).length ? spelled(text.replace(/<!DOCTYPE[^[>]*\[[^\]]*\]\s*>[ \t]*\r?\n?/i, ''), names) : text
}

// lineOf is the line and the column of a place in a text, from 1.
export function lineOf(text, at) {
  const before = text.slice(0, at).split('\n')
  return { line: before.length, column: before.at(-1).length + 1 }
}

// An element: {kind, name, attrs: [{name, value, from, to, valueFrom, valueTo}], kids, parent, from, to, head (where its
// first tag ends), tail (where its last tag starts), bare (it is one tag)}. The rest: {kind: 'text' | 'cdata' |
// 'comment' | 'doctype' | 'instruction', text, from, to}.

// parse answers {root, before, problem}: the first element, and what is wrong with the text, {at, say}, or null.
// What stands before the problem is in the tree.
export function parse(text) {
  const top = { kind: 'document', name: '', attrs: [], kids: [], parent: null, from: 0, to: text.length, head: 0, tail: text.length }
  const own = {}
  let [at, open] = [text.charCodeAt(0) === 0xfeff ? 1 : 0, top]
  let problem = null
  const wrong = (say, where = at) => {
    problem ??= { at: where, say }
    return false
  }
  const leaf = (kind, to, from, until) => {
    open.kids.push({ kind, text: text.slice(from, until), from: at, to, parent: open })
    at = to
    return true
  }
  const until = (end, kind, skip) => {
    const to = text.indexOf(end, at + skip)
    return to < 0 ? wrong(`this ${kind} does not end`) : leaf(kind, to + end.length, at + skip, to)
  }
  const step = () => {
    if (text[at] !== '<') {
      const next = text.indexOf('<', at)
      const to = next < 0 ? text.length : next
      const words = text.slice(at, to)
      if (open === top && words.trim()) return wrong(top.kids.some((k) => k.kind === 'element') ? 'there is text after the drawing' : 'there is text before the drawing')
      const stray = /&(?!(?:#x[\da-f]+|#\d+|[\w.-]+);)/i.exec(words)
      if (stray) wrong('an & stands alone: write it as &amp;', at + stray.index)
      open.kids.push({ kind: 'text', text: decode(words, own), from: at, to, parent: open })
      at = to
      return true
    }
    if (text.startsWith('<!--', at)) return until('-->', 'comment', 4)
    if (text.startsWith('<![CDATA[', at)) return until(']]>', 'cdata', 9)
    if (text.startsWith('<?', at)) return until('?>', 'instruction', 2)
    if (/^<!doctype/i.test(text.slice(at, at + 9))) {
      const set = /[[>]/.exec(text.slice(at))
      const end = set?.[0] === '[' ? /\]\s*>/.exec(text.slice(at + set.index)) : null
      const to = !set ? -1 : end ? at + set.index + end.index + end[0].length : set[0] === '>' ? at + set.index + 1 : -1
      if (to < 0) return wrong('this doctype does not end')
      for (const [, name, a, b] of text.slice(at, to).matchAll(ENTITY)) own[name] = a ?? b
      return leaf('doctype', to, at + 2, to - 1)
    }
    if (text[at + 1] === '/') {
      NAME.lastIndex = at + 2
      const name = NAME.exec(text)?.[0]
      const end = text.indexOf('>', at)
      if (!name || end < 0 || text.slice(at + 2 + name.length, end).trim()) return wrong('this is no tag')
      if (open === top) return wrong(`</${name}> closes nothing`)
      if (open.name !== name) return wrong(`</${name}> stands where </${open.name}> should`)
      open.tail = at
      open.to = at = end + 1
      open = open.parent
      return true
    }
    NAME.lastIndex = at + 1
    const name = NAME.exec(text)?.[0]
    if (!name) return wrong('a < stands alone: write it as &lt;')
    if (open === top && top.kids.some((k) => k.kind === 'element')) return wrong('there is a second drawing after the first')
    const one = { kind: 'element', name, attrs: [], kids: [], parent: open, from: at, to: text.length, head: 0, tail: text.length, bare: false }
    let next = at + 1 + name.length
    for (;;) {
      ATTRIBUTE.lastIndex = next
      const found = ATTRIBUTE.exec(text)
      if (!found) break
      const from = next + found[0].search(/\S/)
      const to = ATTRIBUTE.lastIndex
      const value = found[3] ?? found[4]
      if (one.attrs.some((a) => a.name === found[1])) wrong(`${found[1]} is written twice in one tag`, from)
      if (value.includes('<')) wrong('a < stands in a value: write it as &lt;', from)
      one.attrs.push({ name: found[1], value: decode(value.replace(/[\t\r\n]/g, ' '), own), from, to, valueFrom: to - 1 - value.length, valueTo: to - 1 })
      next = to
    }
    const end = /^\s*(\/?)>/.exec(text.slice(next, next + 4000))
    if (!end) return wrong(`the tag <${name}> does not read`, next)
    at = one.head = next + end[0].length
    open.kids.push(one)
    if (end[1]) {
      one.bare = true
      one.to = one.tail = at
    } else open = one
    return true
  }
  while (at < text.length && step());
  if (!problem && open !== top) wrong(`<${open.name}> is not closed`, open.from)
  const root = top.kids.find((k) => k.kind === 'element') ?? null
  if (!root) wrong('there is no drawing in it', 0)
  return { root, top, problem }
}

export const isElement = (node) => node.kind === 'element'
export const attr = (node, name) => node.attrs.find((a) => a.name === name)?.value

// localName is an element's name with no prefix: a file may write <svg:path>.
export const localName = (name) => name.slice(name.indexOf(':') + 1)

// walk goes through an element and all below it, in the order they are drawn; fn answers false to go no deeper.
export function walk(node, fn) {
  if (fn(node) === false) return
  for (const kid of node.kids ?? []) if (kid.kind === 'element') walk(kid, fn)
}
