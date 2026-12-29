// code.js: the open drawing as its text, to read and to write in. What is typed shows on the canvas at once; while it
// does not read, the last drawing that did stays, and the line that is wrong says why. The caret picks the element it is
// in, and what is picked on the canvas is marked here.
import { steady } from '../~kit/controls.js'
import { html, render } from '../~kit/html.js'
import { merge } from '../~kit/patch.js'
import { layout } from '../doc/tidy.js'
import { lineOf } from '../doc/xml.js'
import { bytes } from './words.js'

const LINE = 18 // px, as in svg.css
const WAIT = 150 // ms after the last key before what was typed is read
const LONG = 6000 // characters of one line that are coloured: a file may be a single line

const OPENS = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<\/?[^\s/>]*/g
const INSIDE = /\s+|\/?>|"[^"]*"?|'[^']*'?|[^\s=<>"'/]+|[\s\S]/g

// tokens says what each part of an SVG's text is, also of one that does not read: [{kind, from, to}], kind being tag,
// name (of an attribute), value, text or note.
export function tokens(text) {
  const out = []
  const add = (kind, from, to) => to > from && out.push({ kind, from, to })
  let at = 0
  while (at < text.length) {
    OPENS.lastIndex = at
    const found = OPENS.exec(text)
    if (!found) {
      add('text', at, text.length)
      break
    }
    add('text', at, found.index)
    at = OPENS.lastIndex
    if (/^<[!?]/.test(found[0])) {
      add('note', found.index, at)
      continue
    }
    add('tag', found.index, at)
    while (at < text.length) {
      INSIDE.lastIndex = at
      const [word] = INSIDE.exec(text)
      if (word === '<') break // a tag that never ended
      const from = at
      at += word.length
      if (/^\/?>$/.test(word)) {
        add('tag', from, at)
        break
      }
      if (word.trim()) add(/^["']/.test(word) ? 'value' : word === '=' || word === '/' ? 'tag' : 'name', from, at)
    }
  }
  return out
}

// elementAt is the innermost element of a drawing whose text holds a place of it.
export function elementAt(drawing, at) {
  let found = null
  for (let node = drawing.root; node; node = node.kids.find((kid) => kid.kind === 'element' && kid.from < at && at < kid.to)) found = node
  return found
}

export class Code {
  constructor(studio, el) {
    this.studio = studio
    studio.code = this
    this.el = el
    this.text = null // what the field was last given, or what of it was read
    this.from = null // what the drawing said when the field last agreed with it
    this.base = null // what the field was last given: until there, it takes back what was typed by itself
    this.undone = false // whether it can do again what it took back
    this.wrong = null // {line, say}: why what is typed does not read
    this.told = ''
    render(
      html`<div class="source">
          <div class="numbers" aria-hidden="true"></div>
          <div class="lines" aria-hidden="true"><pre></pre></div>
          <textarea aria-label="Its code" wrap="off" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
        </div>
        <div class="fd-status"></div>`,
      el,
    )
    this.field = el.querySelector('textarea')
    this.pre = el.querySelector('pre')
    this.numbers = el.querySelector('.numbers')
    this.foot = el.querySelector('.fd-status')
    this.field.addEventListener('input', ({ inputType }) => this.type(inputType))
    this.field.addEventListener('scroll', () => this.lay())
    this.field.addEventListener('keydown', (event) => this.key(event))
    this.field.addEventListener('blur', () => this.flush())
    // The caret says what is picked, wherever it was put with the pointer or the keys.
    this.field.addEventListener('pointerup', () => this.follow())
    this.field.addEventListener('keyup', (event) => /^(Arrow|Home|End|Page)/.test(event.key) && this.follow())
    new ResizeObserver(() => this.lay()).observe(this.field)
  }

  get writes() {
    return document.activeElement === this.field
  }

  draw() {
    const { studio, field } = this
    const { doc } = studio
    if (this.path !== doc.path) {
      this.path = doc.path
      this.told = ''
      this.wrong = null
      Object.assign(field, { scrollTop: 0, scrollLeft: 0 })
    }
    field.readOnly = studio.locked
    // What stands in the field and is not read yet, or does not read, stays there.
    if (!this.waits && !this.wrong) {
      if (this.text !== doc.text) this.put(doc.text)
      this.from = doc.text
    }
    const { problem } = doc.drawing
    if (problem && this.text === doc.text) this.wrong = { ...lineOf(this.text, problem.at), say: problem.say }
    const picked = studio.picked.join('|')
    if (picked !== this.told) {
      this.told = picked
      if (!this.writes) this.reveal()
    }
    this.lay()
  }

  // put gives the field another text; the caret stays where what is around it did.
  put(text) {
    const { field } = this
    const had = field.value
    const { selectionStart, scrollTop, scrollLeft } = field
    let same = 0
    while (same < had.length && had[same] === text[same]) same++
    field.value = text
    this.read(text)
    this.base = text
    this.undone = false
    const at = selectionStart <= same ? selectionStart : Math.max(same, selectionStart + text.length - had.length)
    if (this.writes) field.setSelectionRange(at, at)
    field.scrollTo(scrollLeft, scrollTop)
  }

  read(text) {
    this.text = text
    this.tokens = tokens(text)
    this.starts = [0]
    for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) this.starts.push(at + 1)
  }

  // ---- what is typed

  type(how) {
    this.undone = how === 'historyUndo' || (how === 'historyRedo' && this.undone)
    clearTimeout(this.waits)
    this.waits = setTimeout(() => this.flush(), WAIT)
    this.read(this.field.value)
    this.lay()
  }

  // flush reads what was typed: it is the drawing now, or says why it cannot be.
  flush() {
    if (!this.waits) return
    clearTimeout(this.waits)
    this.waits = 0
    const { studio } = this
    const { doc } = studio
    if (!doc || this.path !== doc.path) return
    if (doc.text !== this.from) this.take(doc.text)
    const { text } = this
    const next = doc.drawing.follow(text)
    const { problem } = next
    this.wrong = problem ? { ...lineOf(text, problem.at), say: problem.say } : null
    if (!this.wrong && text !== doc.text) studio.attempt(() => studio.commit(next, 'Edit the code', { join: 'code' }))
    else studio.draw()
    if (!this.wrong) this.follow()
  }

  // take brings into the field what somebody else wrote in the drawing while a person typed here. Where that is the same
  // place, what is typed stays.
  take(there) {
    const both = merge(this.from, this.text, there, { wins: true })
    this.from = there
    if (both !== this.text) this.put(both)
  }

  // follow picks the element that the caret is in.
  follow() {
    const { studio, field } = this
    const { drawing } = studio.doc
    if (this.waits || this.wrong || drawing.text !== field.value) return
    let node = elementAt(drawing, field.selectionStart)
    // One that is drawn: of a stop its gradient is none either.
    while (node && node !== drawing.root && !studio.canvas.scene.el(node.key)) node = node.parent
    const keys = node && node !== drawing.root ? [node.key] : []
    this.told = keys.join('|')
    if (this.told !== studio.picked.join('|')) studio.pick(keys)
  }

  key(event) {
    const { studio, field } = this
    const mod = event.ctrlKey || event.metaKey
    const name = event.key.toLowerCase()
    if (event.key === 'Escape') {
      this.flush()
      studio.canvas.el.focus({ preventScroll: true })
    } else if (event.key === 'Enter' && !mod) {
      // The next line begins as far in as this one.
      const from = field.value.lastIndexOf('\n', field.selectionStart - 1) + 1
      const [indent] = /^[ \t]*/.exec(field.value.slice(from, field.selectionStart))
      if (!indent) return
      document.execCommand('insertText', false, `\n${indent}`)
    } else if (mod && (name === 'z' || name === 'y')) {
      // The field takes back what was typed in it; before that come the drawing's own steps.
      const undo = name === 'z' && !event.shiftKey
      if (undo ? field.value !== this.base : this.undone) return
      studio.attempt(() => steady(event, () => studio.back(undo)))
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  // leave forgets what was typed and does not read: the drawing went back a step.
  leave() {
    clearTimeout(this.waits)
    this.waits = 0
    this.wrong = null
  }

  // ---- what shows

  // reveal brings the text of what is picked into view.
  reveal() {
    const { studio, field } = this
    const [node] = studio.nodes
    if (!node || this.text !== studio.doc.text) return
    const { line, column } = lineOf(this.text, node.from)
    const top = (line - 1) * LINE
    const high = field.clientHeight
    if (top < field.scrollTop || top > field.scrollTop + high - 3 * LINE) field.scrollTop = Math.max(0, top - high / 3)
    const left = (column - 1) * this.wide
    if (left < field.scrollLeft || left > field.scrollLeft + field.clientWidth - 60) field.scrollLeft = Math.max(0, left - 40)
  }

  // write puts the caret in the text of an element.
  write(node = null) {
    const { field } = this
    field.focus()
    if (!node) return
    field.setSelectionRange(node.from, node.head ?? node.to)
    this.reveal()
  }

  // wide is how wide one character is.
  get wide() {
    if (!this.known) {
      const probe = Object.assign(document.createElement('span'), { textContent: 'x'.repeat(100) })
      this.pre.append(probe)
      this.known = probe.getBoundingClientRect().width / 100
      probe.remove()
    }
    return this.known || 7
  }

  // lay draws the lines that are in view, under the field.
  lay() {
    const { studio, field, pre, numbers, starts, text, wrong } = this
    if (text === null || !field.clientHeight) return
    const first = Math.max(0, Math.floor(field.scrollTop / LINE) - 2)
    const last = Math.min(starts.length, first + Math.ceil(field.clientHeight / LINE) + 5)
    const same = studio.doc && this.text === studio.doc.text
    const marked = same ? studio.nodes.map((node) => [node.from, node.to]) : []
    const lines = document.createDocumentFragment()
    const count = document.createDocumentFragment()
    let at = lower(this.tokens, starts[first])
    for (let i = first; i < last; i++) {
      const end = i + 1 < starts.length ? starts[i + 1] - 1 : text.length
      const line = document.createElement('div')
      const put = (from, to, kind) => {
        if (to <= from) return
        const span = document.createElement('span')
        span.textContent = text.slice(from, to)
        if (kind) span.dataset.kind = kind
        span.toggleAttribute('data-on', marked.some(([a, b]) => a <= from && to <= b))
        line.append(span)
      }
      let on = starts[i]
      const far = Math.min(end, starts[i] + LONG + field.scrollLeft / 6)
      while (at < this.tokens.length && this.tokens[at].from < far) {
        const { kind, from, to } = this.tokens[at]
        put(on, Math.max(on, from), null)
        put(Math.max(on, from), Math.min(to, end), kind)
        on = Math.min(to, end)
        if (to > end) break // it goes on in the next line
        at++
      }
      put(on, end, null)
      if (end > far) at = lower(this.tokens, end + 1)
      if (wrong?.line === i + 1) line.dataset.wrong = ''
      lines.append(line)
      const number = Object.assign(document.createElement('div'), { textContent: i + 1 })
      if (wrong?.line === i + 1) number.dataset.wrong = ''
      count.append(number)
    }
    pre.replaceChildren(lines)
    numbers.replaceChildren(count)
    pre.style.transform = `translate(${-field.scrollLeft}px, ${first * LINE - field.scrollTop}px)`
    numbers.style.transform = `translateY(${first * LINE - field.scrollTop}px)`
    this.el.style.setProperty('--digits', `${String(starts.length).length}`)
    this.says()
  }

  says() {
    const { studio, wrong, text } = this
    const lays = !wrong && !this.waits && !studio.readOnly && !!studio.doc
    render(
      wrong
        ? html`<fd-lamp state="red" decorative></fd-lamp><button type="button" class="more" @click=${() => this.go(wrong)}>Line ${wrong.line}</button><span class="fd-grow">${wrong.say}</span>`
        : html`<span class="fd-grow">${bytes(text.length)}, ${this.starts.length === 1 ? '1 line' : `${this.starts.length} lines`}</span>
            <button type="button" class="more" ?disabled=${!lays} data-tip=${this.starts.length > 3 ? 'All of it on one line' : 'Each element on its own line'} @click=${() => this.arrange()}>${this.starts.length > 3 ? 'On one line' : 'Lay it out'}</button>`,
      this.foot,
    )
  }

  go({ line, column }) {
    const at = this.starts[line - 1] + column - 1
    this.field.focus()
    this.field.setSelectionRange(at, at)
    this.field.scrollTop = Math.max(0, (line - 1) * LINE - this.field.clientHeight / 3)
  }

  // arrange writes the elements one below the other, or all on one line. Nothing that is drawn changes.
  arrange() {
    const { studio } = this
    this.flush()
    const { drawing } = studio.doc
    const lines = this.starts.length <= 3
    const next = drawing.follow(layout(drawing, { lines }))
    studio.attempt(() => studio.commit(next, lines ? 'Lay the code out' : 'Put the code on one line'))
  }
}

// lower is the first token that ends after a place.
function lower(list, at) {
  let [a, b] = [0, list.length]
  while (a < b) {
    const mid = (a + b) >> 1
    if (list[mid].to <= at) a = mid + 1
    else b = mid
  }
  return a
}
