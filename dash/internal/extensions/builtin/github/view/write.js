// write.js: where a person writes: a field for Markdown with its keys, a look at how it will read, and the names
// of people and issues as they type @ or #.
import { html, live, nothing, render } from '../~kit/html.js'
import { suggestionOf } from '../hub/suggest.js'
import { icon, mark, who } from './bits.js'
import { prose } from './prose.js'

// writer is one such field. id names it: the page keeps what is typed under it. keys are the keys below it. on answers
// the lines that a comment is about: it can suggest others for them then.
export function writer(page, { id, value, label, placeholder = '', keys = nothing, note = nothing, typed, send, small = false, on = null }) {
  const looks = page.on(`look ${id}`)
  const marks = on ? [['file-diff', 'Suggest a change', suggest(on)], ...MARKS] : MARKS
  return html`<div class="write" ?data-small=${small}>
    <div class="write-head">
      <fd-segmented label="Write it, or see how it reads" .options=${[{ value: 'write', title: 'Write' }, { value: 'look', title: 'Preview' }]} .value=${live(looks ? 'look' : 'write')} @change=${({ detail }) => page.flag(`look ${id}`, detail.value === 'look')}></fd-segmented>
      <span class="fd-spacer"></span>
      <div class="fd-tools" role="toolbar" aria-label="Formatting" ?hidden=${looks}>${marks.map(([name, title, does, keyOf]) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keyOf ?? nothing} @pointerdown=${(event) => event.preventDefault()} @click=${(event) => does(fieldOf(event.currentTarget))}>${icon(name, 14)}</button>`)}</div>
    </div>
    ${looks
      ? html`<div class="look">${value.trim() ? prose(page, value, { on }) : html`<p class="fd-caption">Nothing is written yet.</p>`}</div>`
      : html`<textarea id=${id} aria-label=${label} placeholder=${placeholder} rows=${small ? 3 : 5} .value=${live(value)} @input=${(event) => {
          typed(event.target.value)
          page.names.look(event.target)
        }} @keydown=${(event) => pressed(event, page, send)} @blur=${() => page.names.close()}></textarea>`}
    <div class="write-foot">${note}<div>${keys}</div></div>
  </div>`
}

const fieldOf = (key) => key.closest('.write').querySelector('textarea')

// put types text into a field as the person would, so that Ctrl Z takes it back.
export function put(field, text, from = field.selectionStart, to = field.selectionEnd) {
  field.focus()
  field.setSelectionRange(from, to)
  if (document.execCommand('insertText', false, text)) return
  field.setRangeText(text, from, to, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

// around puts a sign on both sides of what is picked, or takes it away again.
const around = (sign, word) => (field) => {
  const { selectionStart: from, selectionEnd: to, value } = field
  const picked = value.slice(from, to)
  const there = value.slice(from - sign.length, from) === sign && value.slice(to, to + sign.length) === sign
  if (there) {
    put(field, picked, from - sign.length, to + sign.length)
    field.setSelectionRange(from - sign.length, to - sign.length)
  } else {
    put(field, `${sign}${picked || word}${sign}`)
    field.setSelectionRange(from + sign.length, from + sign.length + (picked || word).length)
  }
}

// before puts a sign before each line that is picked, or takes it away from all of them.
const before = (sign) => (field) => {
  const { value } = field
  const from = value.lastIndexOf('\n', field.selectionStart - 1) + 1
  const end = value.indexOf('\n', field.selectionEnd)
  const lines = value.slice(from, end < 0 ? undefined : end).split('\n')
  const signs = lines.map((_line, i) => (sign === '1. ' ? `${i + 1}. ` : sign))
  const there = lines.every((line, i) => line.startsWith(signs[i]))
  put(field, lines.map((line, i) => (there ? line.slice(signs[i].length) : `${signs[i]}${line}`)).join('\n'), from, end < 0 ? value.length : end)
}

const code = (field) => {
  const picked = field.value.slice(field.selectionStart, field.selectionEnd)
  if (!picked.includes('\n')) return around('`', 'code')(field)
  return put(field, `\`\`\`\n${picked}\n\`\`\``)
}

const link = (field) => {
  const { selectionStart: from } = field
  const picked = field.value.slice(from, field.selectionEnd)
  put(field, `[${picked || 'words'}](https://)`)
  field.setSelectionRange(from + (picked || 'words').length + 3, from + (picked || 'words').length + 11)
}

// suggest writes the lines a comment is about into it, picked, to be changed.
const suggest = (on) => (field) => {
  const { text, from, to } = suggestionOf(on().lines ?? [])
  const { selectionEnd: at, value } = field
  const lead = at && value[at - 1] !== '\n' ? '\n' : ''
  put(field, `${lead}${text}`, at, at)
  field.setSelectionRange(at + lead.length + from, at + lead.length + to)
}

const MARKS = [
  ['heading', 'A heading', before('### ')],
  ['bold', 'Bold', around('**', 'bold'), 'Ctrl B'],
  ['italic', 'Slanted', around('_', 'slanted'), 'Ctrl I'],
  ['text-search', 'Quote', before('> ')],
  ['code', 'Code', code, 'Ctrl E'],
  ['link', 'A link', link],
  ['list', 'A list', before('- ')],
  ['list-ordered', 'A numbered list', before('1. ')],
  ['list-checks', 'Things to do', before('- [ ] ')],
]
const CTRL = { b: around('**', 'bold'), i: around('_', 'slanted'), e: code }

const ITEM = /^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)([.)]) |> )(.*)$/

function pressed(event, page, send) {
  const field = event.target
  if (page.names.pressed(event)) return
  const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
  if (ctrl && event.key === 'Enter') {
    event.preventDefault()
    send?.()
  } else if (ctrl && CTRL[event.key]) {
    event.preventDefault()
    CTRL[event.key](field)
  } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.isComposing && field.selectionStart === field.selectionEnd) {
    // A list goes on with its next line, and ends with an empty one.
    const at = field.selectionStart
    const from = field.value.lastIndexOf('\n', at - 1) + 1
    const m = ITEM.exec(field.value.slice(from, at))
    if (!m) return
    event.preventDefault()
    const [, space, sign, number, dot, words] = m
    if (!words.trim()) put(field, '', from, at)
    else put(field, `\n${space}${number ? `${Number(number) + 1}${dot} ` : sign.replace(/\[[xX]\]/, '[ ]')}`)
  }
}

// ---- names, as they are typed

const TYPED = /(^|[\s(])([@#])([\w-]{0,30})$/
const SHOWN = 7

// Names offers the people after @ and the issues and pull requests after #, beside the caret.
export class Names {
  constructor(page, el) {
    Object.assign(this, { page, el, field: null, found: [], at: 0, from: 0 })
  }

  look(field) {
    const typed = field.selectionStart === field.selectionEnd && TYPED.exec(field.value.slice(0, field.selectionStart))
    if (!typed) return this.close()
    const [, , sign, words] = typed
    this.found = (sign === '@' ? this.people(words, field) : this.numbers(words)).slice(0, SHOWN)
    if (!this.found.length) return this.close()
    Object.assign(this, { field, at: 0, from: field.selectionStart - words.length - 1 })
    this.draw()
    const { left, top, height } = caretOf(field, this.from)
    this.el.hidden = false
    const box = this.el.getBoundingClientRect()
    const under = top + height + 4
    this.el.style.left = `${Math.max(6, Math.min(left, innerWidth - box.width - 6))}px`
    this.el.style.top = `${under + box.height > innerHeight - 6 ? top - box.height - 4 : under}px`
    return undefined
  }

  people(words, field) {
    const { choices } = this.page.desk
    if (!choices) this.page.desk.choose().then(() => field === document.activeElement && this.look(field), () => {})
    const wanted = words.toLowerCase()
    return (choices?.people ?? []).filter(({ login, name }) => `${login} ${name}`.toLowerCase().split(/[\s-]+/).some((part) => part.startsWith(wanted)) || login.toLowerCase().startsWith(wanted)).map(({ login, name }) => ({ text: `@${login}`, shows: html`${who(login, { small: true })}<b>${login}</b><span>${name}</span>` }))
  }

  numbers(words) {
    const { lists } = this.page.desk
    const all = [lists.issue, lists.pr].flatMap(({ open, closed }) => [...(open?.items ?? []), ...(closed?.items ?? [])])
    const wanted = words.toLowerCase()
    return all.filter(({ number, title }) => String(number).startsWith(wanted) || title.toLowerCase().includes(wanted)).sort((a, b) => b.number - a.number).map((item) => ({ text: `#${item.number}`, shows: html`${mark(item, 13)}<b>#${item.number}</b><span>${item.title}</span>` }))
  }

  draw() {
    this.el.id = 'names'
    render(this.found.map((one, i) => html`<div role="option" id=${`name-${i}`} aria-selected=${i === this.at} @pointerdown=${(event) => {
      event.preventDefault()
      this.take(i)
    }}>${one.shows}</div>`), this.el)
    this.field.setAttribute('aria-controls', 'names')
    this.field.setAttribute('aria-activedescendant', `name-${this.at}`)
  }

  // pressed takes the keys that are meant for the list while it shows.
  pressed(event) {
    if (this.el.hidden || this.field !== event.target) return false
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) this.at = (this.at + step + this.found.length) % this.found.length
    else if (event.key === 'Enter' || event.key === 'Tab') this.take(this.at)
    else if (event.key === 'Escape') this.close()
    else return false
    event.preventDefault()
    event.stopPropagation()
    if (step) this.draw()
    return true
  }

  take(i) {
    const { field, from, found } = this
    this.close()
    put(field, `${found[i].text} `, from, field.selectionStart)
  }

  close() {
    this.el.hidden = true
    this.field?.removeAttribute('aria-activedescendant')
    this.field?.removeAttribute('aria-controls')
  }
}

// caretOf is where a place in a field is in the window: the same text is laid out in an element beside it.
function caretOf(field, at) {
  const look = getComputedStyle(field)
  const twin = document.createElement('div')
  for (const name of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'tabSize']) twin.style[name] = look[name]
  Object.assign(twin.style, { position: 'fixed', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', width: `${field.clientWidth}px` })
  const spot = document.createElement('span')
  spot.textContent = '\u200b'
  twin.append(field.value.slice(0, at), spot)
  document.body.append(twin)
  const [box, own, inner] = [field.getBoundingClientRect(), twin.getBoundingClientRect(), spot.getBoundingClientRect()]
  twin.remove()
  return { left: box.left + inner.left - own.left, top: box.top + inner.top - own.top - field.scrollTop, height: inner.height }
}
