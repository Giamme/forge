// drawing.js: one version of a drawing: its text, its elements by key, and what a change makes of it. A key stays with
// its element from one version to the next, also when the file was changed elsewhere; the file knows nothing of it.
import { attr, isElement, namesIn, parse, quoted, spelled, walk } from './xml.js'

let last = 0
const fresh = () => `e${(++last).toString(36)}`

export class Drawing {
  // keyed gives the elements their keys, from the version before.
  constructor(text, keyed) {
    this.text = text
    const { root, top, problem } = parse(text)
    this.root = root
    this.top = top
    this.problem = problem
    this.elements = new Map()
    if (!root) return
    keyed?.(this)
    walk(root, (node) => {
      if (!node.key || this.elements.has(node.key)) node.key = fresh()
      this.elements.set(node.key, node)
    })
  }

  get(key) {
    return this.elements.get(key)
  }

  // source is an element as the file writes it, and elsewhere the same as another file can have it.
  source(node) {
    return this.text.slice(node.from, node.to)
  }
  elsewhere(node) {
    this.names ??= namesIn(this.text.slice(0, this.root.from))
    return spelled(this.source(node), this.names)
  }

  byId(id) {
    if (!this.ids) {
      this.ids = new Map()
      for (const node of this.elements.values()) {
        const own = attr(node, 'id')
        if (own && !this.ids.has(own)) this.ids.set(own, node)
      }
    }
    return this.ids.get(id)
  }

  // follow is the drawing as another text has it, which somebody else may have written: an element that is still there
  // keeps its key.
  follow(text) {
    return text === this.text ? this : new Drawing(text, (next) => this.root && match(this, this.root, next, next.root))
  }

  // edit is the drawing after some replacements in its text: [{from, to, text, carry}], none over another; carry says
  // which keys stand in the new text: [[key, at]].
  edit(pieces) {
    if (!pieces.length) return this
    const all = [...pieces].sort((a, b) => a.from - b.from || a.to - b.to)
    let [text, at] = ['', 0]
    const moved = new Map() // where an element starts now -> its key
    const shifts = [] // [from here on, by how much]
    const gone = []
    for (const piece of all) {
      if (piece.from < at) throw new Error('two changes of the same place')
      text += this.text.slice(at, piece.from)
      for (const [key, offset] of piece.carry ?? []) moved.set(text.length + offset, key)
      text += piece.text
      at = piece.to
      gone.push([piece.from, piece.to])
      shifts.push([piece.to, text.length - at])
    }
    text += this.text.slice(at)
    const carried = new Set(moved.values())
    let [i, by] = [0, 0]
    for (const node of [...this.elements.values()].sort((a, b) => a.from - b.from)) {
      while (i < shifts.length && shifts[i][0] <= node.from) by = shifts[i++][1]
      const within = gone[i] && node.from >= gone[i][0] && node.from < gone[i][1]
      if (!within && !carried.has(node.key)) moved.set(node.from + by, node.key)
    }
    return new Drawing(text, (next) => next.root && walk(next.root, (node) => void (node.key = moved.get(node.from))))
  }
}

// ---- the same element in another text

const said = (drawing, node) => drawing.text.slice(node.from, node.head)

// match gives the elements of next the keys of those of old that they are: first the ones written alike, in order, then
// those with the same id, then the same kind of element between two that are known.
function match(before, old, after, next) {
  if (old.name !== next.name) return
  next.key = old.key
  const [a, b] = [old.kids.filter(isElement), next.kids.filter(isElement)]
  if (!a.length || !b.length) return
  const pair = new Map() // index in b -> index in a
  const used = new Set()
  const join = (i, j) => {
    pair.set(j, i)
    used.add(i)
  }
  const alike = (write) => {
    const where = new Map()
    a.forEach((node, i) => {
      if (used.has(i)) return
      const text = write(before, node)
      if (text) where.set(text, [...(where.get(text) ?? []), i])
    })
    b.forEach((node, j) => {
      if (pair.has(j)) return
      const text = write(after, node)
      const i = text && where.get(text)?.shift()
      if (i !== undefined && i !== '') join(i, j)
    })
  }
  alike((drawing, node) => drawing.source(node))
  alike((_, node) => attr(node, 'id') && `${node.name}#${attr(node, 'id')}`)
  alike(said)
  // What is left, by its place among those of its kind.
  b.forEach((node, j) => {
    if (pair.has(j)) return
    let from = -1
    for (let k = j - 1; k >= 0 && from < 0; k--) if (pair.has(k)) from = pair.get(k)
    const i = a.findIndex((one, n) => n > from && !used.has(n) && one.name === node.name)
    if (i >= 0) join(i, j)
  })
  for (const [j, i] of pair) match(before, a[i], after, b[j])
}

// ---- changes

// indentOf is what stands before an element on its line, with the line's end: '\n    '; '' in a file with no lines.
function indentOf(drawing, node) {
  const before = drawing.text.slice(0, node.from)
  const blank = /\r?\n[ \t]*$/.exec(before)
  return blank ? blank[0] : ''
}

// laid is an element's text as it stands at another indentation, and where its elements start in it.
function laid(drawing, node, indent) {
  const source = drawing.source(node)
  const own = indentOf(drawing, node)
  const starts = []
  walk(node, (one) => void starts.push([one.key, one.from - node.from]))
  if (!own || !indent || own === indent) return { text: source, carry: starts }
  const carry = []
  let [text, at] = ['', 0]
  const take = (to) => {
    while (starts.length && starts[0][1] < to) carry.push([starts[0][0], text.length + starts.shift()[1] - at])
    text += source.slice(at, to)
    at = to
  }
  for (let next = source.indexOf(own); next >= 0; next = source.indexOf(own, at)) {
    take(next)
    text += indent
    at += own.length
  }
  take(source.length)
  return { text, carry }
}

// lay writes parts one below the other at an indentation. A part is a text, an element of the drawing, or
// {open, close, parts}: an element made around others.
function lay(drawing, parts, indent) {
  let text = ''
  const carry = []
  const add = (more) => {
    for (const [key, at] of more.carry) carry.push([key, text.length + at])
    text += more.text
  }
  for (const part of parts) {
    text += indent
    if (typeof part === 'string') text += part.replace(/\n/g, indent || '\n')
    else if (part.parts) {
      text += part.open
      add(lay(drawing, part.parts, indent && indent + unitOf(drawing)))
      text += indent + part.close
    } else add(laid(drawing, part, indent))
  }
  return { text, carry }
}

// Change collects what is to be done to a drawing, and done() is the drawing after it. What is set on an element that
// the same change moves is lost: that takes two changes, one on the other's drawing.
export class Change {
  constructor(drawing) {
    this.drawing = drawing
    this.values = new Map() // element -> Map(attribute -> value or null)
    this.names = new Map()
    this.pieces = []
  }

  // set gives an attribute a value; null takes it away.
  set(node, name, value) {
    if (!this.values.has(node)) this.values.set(node, new Map())
    this.values.get(node).set(name, value === null || value === undefined ? null : String(value))
    return this
  }

  sets(node, values) {
    for (const [name, value] of Object.entries(values)) this.set(node, name, value)
    return this
  }

  // now is what an attribute will be.
  now(node, name) {
    const said = this.values.get(node)
    return said?.has(name) ? (said.get(name) ?? undefined) : attr(node, name)
  }

  // name makes an element another kind of element: a rect becomes a path.
  name(node, name) {
    this.names.set(node, name)
    return this
  }

  // remove takes elements out, each with its line.
  remove(...nodes) {
    for (const node of nodes) this.pieces.push({ from: node.from - indentOf(this.drawing, node).length, to: node.to, text: '' })
    return this
  }

  replace(node, markup, carry = []) {
    this.pieces.push({ from: node.from, to: node.to, text: markup, carry })
    return this
  }

  // swap puts a text in the place of another, by where it stands in the file: a value in a <style>.
  swap(from, to, text) {
    this.pieces.push({ from, to, text })
    return this
  }

  // words puts text inside an element, in place of all that it holds.
  words(node, markup) {
    if (node.bare) {
      const slash = /\s*\/>$/.exec(this.drawing.text.slice(node.from, node.to))
      this.pieces.push({ from: node.to - slash[0].length, to: node.to, text: `>${markup}</${node.name}>` })
    } else this.pieces.push({ from: node.head, to: node.tail, text: markup })
    return this
  }

  // insert puts parts (lay) in a parent before its element at that index, or as its last when there is none, laid out
  // as its neighbours are.
  insert(parent, index, parts) {
    const { drawing } = this
    const kids = parent.kids.filter(isElement)
    const beside = kids[index] ?? kids.at(-1)
    const lines = drawing.text.includes('\n')
    const own = indentOf(drawing, parent)
    const indent = beside ? indentOf(drawing, beside) : lines ? `${own || '\n'}${unitOf(drawing)}` : ''
    const { text, carry } = lay(drawing, [parts].flat(), indent)
    if (parent.bare) {
      const slash = /\s*\/>$/.exec(drawing.text.slice(parent.from, parent.to))[0].length
      const close = `${lines ? own || '\n' : ''}</${parent.name}>`
      this.pieces.push({ from: parent.to - slash, to: parent.to, text: `>${text}${close}`, carry: carry.map(([key, at]) => [key, at + 1]) })
      return this
    }
    const at = kids[index] ? kids[index].from - indentOf(drawing, kids[index]).length : beside ? beside.to : null
    if (at !== null) this.pieces.push({ from: at, to: at, text, carry })
    else {
      // The parent holds no element yet: what blanks it holds go.
      const blank = !drawing.text.slice(parent.head, parent.tail).trim()
      this.pieces.push({ from: blank ? parent.head : parent.tail, to: parent.tail, text: `${text}${lines ? own || '\n' : ''}`, carry })
    }
    return this
  }

  // move puts elements of the drawing in a parent, before its element at that index.
  move(nodes, parent, index) {
    return this.remove(...nodes).insert(parent, index, nodes)
  }

  // group puts elements into a new one, which stands where the last of them stood: over all that they were over.
  group(nodes, open, close = `</${/^<([^\s/>]+)/.exec(open)[1]}>`) {
    const all = [...nodes].sort((a, b) => a.from - b.from)
    const last = all.pop()
    const { text, carry } = lay(this.drawing, [{ open, close, parts: [...all, last] }], indentOf(this.drawing, last))
    this.pieces.push({ from: last.from - indentOf(this.drawing, last).length, to: last.to, text, carry })
    return this.remove(...all)
  }

  // ungroup puts what an element holds in its place, but for the words that say what it is. What it said of them is the
  // caller's to give them first.
  ungroup(node) {
    const { drawing } = this
    const indent = indentOf(drawing, node)
    const parts = node.kids.filter((kid) => (isElement(kid) ? !/^(title|desc|metadata)$/.test(kid.name) : kid.kind === 'comment')).map((kid) => (isElement(kid) ? kid : drawing.text.slice(kid.from, kid.to)))
    const { text, carry } = lay(drawing, parts, indent)
    this.pieces.push({ from: node.from - indent.length, to: node.to, text, carry })
    return this
  }

  done() {
    const { drawing } = this
    const inside = (node) => this.pieces.some((p) => p.from <= node.from && p.to >= node.head && p.to > p.from)
    for (const node of new Set([...this.values.keys(), ...this.names.keys()])) {
      if (inside(node)) continue
      const name = this.names.get(node)
      if (name && name !== node.name) {
        this.pieces.push({ from: node.from, to: node.from + 1 + node.name.length, text: `<${name}`, carry: [[node.key, 0]] })
        if (!node.bare) this.pieces.push({ from: node.tail, to: node.to, text: `</${name}>` })
      }
      let added = ''
      for (const [key, value] of this.values.get(node) ?? []) {
        const there = node.attrs.find((a) => a.name === key)
        if (value === null) {
          if (there) this.pieces.push({ from: there.from - /\s*$/.exec(drawing.text.slice(node.from, there.from))[0].length, to: there.to, text: '' })
        } else if (!there) added += ` ${key}="${quoted(value)}"`
        else if (there.value !== value) {
          const single = drawing.text[there.valueTo] === "'"
          this.pieces.push({ from: there.valueFrom, to: there.valueTo, text: single ? quoted(value).replace(/'/g, '&#39;') : quoted(value) })
        }
      }
      if (!added) continue
      const at = node.attrs.at(-1)?.to ?? node.from + 1 + node.name.length
      this.pieces.push({ from: at, to: at, text: added })
    }
    return drawing.edit(this.pieces)
  }
}

// Draft is a drawing being changed: one change after the other, each on what the one before made. Elements are named by
// their keys, which outlive them all.
export class Draft {
  constructor(drawing) {
    this.base = drawing // as it was when the draft was begun
    this.drawing = drawing
  }

  get(key) {
    return this.drawing.get(key)
  }

  // nodes are the elements of some keys that are there, in the order they are drawn.
  nodes(keys) {
    return keys.map((key) => this.get(key)).filter(Boolean).sort((a, b) => a.from - b.from)
  }

  // do makes one change: work(change, drawing) says it. It answers what work does.
  do(work) {
    const change = new Change(this.drawing)
    const answer = work(change, this.drawing)
    this.drawing = change.done()
    return answer
  }
}

// unitOf is one step of a file's indentation.
export function unitOf(drawing) {
  const first = drawing.root?.kids.find(isElement)
  const deep = first && /\n([ \t]+)$/.exec(drawing.text.slice(0, first.from))?.[1]
  return deep ? (deep.startsWith('\t') ? '\t' : deep.slice(0, 8)) : '  '
}
