// write.js: where a person writes: a field for Markdown with its keys, a look at how it will read, and the names
// of people and issues as they type @ or #.
import { html, live, nothing, render } from '../~kit/html.js'
import { facets, spaced, termAt, VALUES } from '../hub/filter.js'
import { suggestionOf } from '../hub/suggest.js'
import { icon, label as paper, mark, who } from './bits.js'
import { prose } from './prose.js'

// writer is one such field. id names it. keys are the keys below it. on answers the lines that a comment is about: it can
// suggest others for them then. leave puts the field away: Escape does it too, as long as it says what it did before
// (was). Somebody can look at how a text reads (page.look) until another one stands there.
export function writer(page, { id, value, label, placeholder = '', keys = nothing, note = nothing, typed, send, leave, was = '', small = false, on = null }) {
  const looks = page.look?.id === id && page.look.value === value
  const marks = on ? [['file-diff', 'Suggest a change', suggest(on)], ...MARKS] : MARKS
  return html`<div class="write" ?data-small=${small}>
    <div class="write-head">
      <fd-segmented label="Write it, or see how it reads" .options=${[{ value: 'write', title: 'Write' }, { value: 'look', title: 'Preview' }]} .value=${live(looks ? 'look' : 'write')} @change=${({ detail }) => page.choose({ look: detail.value === 'look' ? { id, value } : null })}></fd-segmented>
      <span class="fd-spacer"></span>
      <div class="fd-tools" role="toolbar" aria-label="Formatting" ?hidden=${looks}>${marks.map(([name, title, does, keyOf]) => html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} data-keys=${keyOf ?? nothing} @pointerdown=${(event) => event.preventDefault()} @click=${(event) => does(fieldOf(event.currentTarget))}>${icon(name, 14)}</button>`)}</div>
    </div>
    ${looks
      ? html`<div class="look">${value.trim() ? prose(page, value, { on }) : html`<p class="fd-caption">Nothing is written yet.</p>`}</div>`
      : html`<textarea class="fd-words" id=${id} aria-label=${label} placeholder=${placeholder} rows=${small ? 2 : 3} .value=${live(value)} @input=${(event) => {
          typed(event.target.value)
          page.names.look(event.target)
        }} @keydown=${(event) => pressed(event, page, send, value.trim() === was.trim() && leave)} @blur=${() => page.names.close()}></textarea>`}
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

function pressed(event, page, send, leave) {
  const field = event.target
  if (page.names.pressed(event)) return
  const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
  if (event.key === 'Escape' && leave && !event.isComposing) {
    event.preventDefault()
    leave()
  } else if (ctrl && event.key === 'Enter') {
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
const PAUSE = 250 // ms after a letter before GitHub is asked

// Names offers what fits what is being typed, beside the caret: in a text the people after @, and the issues and pull
// requests after #; in the field that finds, what a term such as author: or label: can be.
export class Names {
  constructor(page, el) {
    Object.assign(this, { page, el, field: null, found: [], at: 0, from: 0 })
  }

  get isOpen() {
    return !this.el.hidden
  }

  look(field) {
    const text = field.selectionStart === field.selectionEnd ? field.value.slice(0, field.selectionStart) : ''
    const { found = [], from = 0 } = (field.tagName === 'INPUT' ? this.term(text, field) : this.named(text, field)) ?? {}
    if (!found.length) return this.close()
    Object.assign(this, { field, found: found.slice(0, SHOWN), at: 0, from })
    this.draw()
    const { left, top, height } = caretOf(field, this.from)
    this.el.hidden = false
    const box = this.el.getBoundingClientRect()
    const under = top + height + 4
    this.el.style.left = `${Math.max(6, Math.min(left, innerWidth - box.width - 6))}px`
    this.el.style.top = `${under + box.height > innerHeight - 6 ? top - box.height - 4 : under}px`
    return undefined
  }

  named(text, field) {
    const typed = TYPED.exec(text)
    if (!typed) return null
    const [, , sign, words] = typed
    return { found: sign === '@' ? this.people(words, field) : this.numbers(words), from: text.length - words.length - 1 }
  }

  // choices are the repository's labels, people and milestones. It looks again once they are read, and once GitHub said
  // which others have the words, where the repository has more than were read.
  choices(field, words) {
    const { desk } = this.page
    const again = () => field === document.activeElement && this.look(field)
    if (!desk.choices) desk.choose().then(again, () => {})
    else if (words.length > 1 && words !== this.asked && Object.values(desk.choices.more).some(Boolean)) {
      this.asked = words
      clearTimeout(this.timer)
      this.timer = setTimeout(() => desk.findChoices(words).then(again, () => {}), PAUSE)
    }
    return desk.choices
  }

  // term offers what the term at the end of a text can be. One that is whole already needs no offer.
  term(text, field) {
    const typed = termAt(text)
    if (!typed) return null
    const { key, value, from } = typed
    const { desk } = this.page
    const wanted = value.toLowerCase()
    const plain = (words) => ({ value: words, shows: html`<b>${words.replace('_', ' ')}</b>` })
    const person = ({ login, name = '' }) => ({ value: login, name, shows: html`${who(login, { small: true })}<b>${login}</b><span>${name}</span>` })
    const all = VALUES[key]?.map(plain) ?? (/^(head|base)$/.test(key) ? [...new Set(desk.openOf('pr').map((pull) => pull[key]))].map(plain) : null)
    if (all) return offer(all)
    const { labels = [], people = [], milestones = [] } = this.choices(field, value) ?? {}
    if (key === 'label') return offer(labels.map((one) => ({ value: one.name, name: one.about, shows: html`${paper(one)}<span>${one.about}</span>` })))
    if (key === 'milestone') return offer(milestones.map(({ title }) => plain(title)))
    const others = key === 'author' ? facets(desk.openOf(desk.section), 'author').filter((one) => !people.some(({ login }) => login === one.value)).map((one) => ({ login: one.value })) : []
    const rest = [...people, ...others].filter(({ login }) => wanted || login !== desk.me)
    return offer([{ value: '@me', name: 'me', shows: html`<b>@me</b><span>${desk.me ?? 'you'}</span>` }, ...rest.map(person)])

    function offer(options) {
      const fit = options.filter((one) => `${one.value} ${one.name ?? ''}`.toLowerCase().includes(wanted))
      const first = (one) => !one.value.toLowerCase().startsWith(wanted)
      const whole = fit.some((one) => one.value.toLowerCase() === wanted)
      return { from, found: whole ? [] : fit.sort((a, b) => first(a) - first(b)).map((one) => ({ text: spaced(one.value), shows: one.shows })) }
    }
  }

  people(words, field) {
    const choices = this.choices(field, words)
    const wanted = words.toLowerCase()
    return (choices?.people ?? []).filter(({ login, name }) => `${login} ${name}`.toLowerCase().split(/[\s-]+/).some((part) => part.startsWith(wanted)) || login.toLowerCase().startsWith(wanted)).map(({ login, name }) => ({ text: `@${login}`, shows: html`${who(login, { small: true })}<b>${login}</b><span>${name}</span>` }))
  }

  numbers(words) {
    const wanted = words.toLowerCase()
    return [...this.page.desk.known.values()].filter(({ kind }) => kind !== 'milestone').filter(({ number, title }) => String(number).startsWith(wanted) || title.toLowerCase().includes(wanted)).sort((a, b) => b.number - a.number).map((item) => ({ text: `#${item.number}`, shows: html`${mark(item, 13)}<b>#${item.number}</b><span>${item.title}</span>` }))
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
    if (!this.isOpen || this.field !== event.target) return false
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
  const oneLine = field.tagName === 'INPUT'
  Object.assign(twin.style, { position: 'fixed', visibility: 'hidden', whiteSpace: oneLine ? 'pre' : 'pre-wrap', overflowWrap: 'anywhere', width: `${field.clientWidth}px` })
  const spot = document.createElement('span')
  spot.textContent = '\u200b'
  twin.append(field.value.slice(0, at), spot)
  document.body.append(twin)
  const [box, own, inner] = [field.getBoundingClientRect(), twin.getBoundingClientRect(), spot.getBoundingClientRect()]
  twin.remove()
  return { left: box.left + inner.left - own.left - field.scrollLeft, top: oneLine ? box.top : box.top + inner.top - own.top - field.scrollTop, height: oneLine ? box.height : inner.height }
}
