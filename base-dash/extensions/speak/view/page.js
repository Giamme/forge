// page.js: the page of a script, which reads like a screenplay: who speaks stands once above what they say, a line is a
// paragraph one writes in, and under it is how it sounds. A document that is read aloud is the same page, only to read.
import { chord } from '../~kit/controls.js'
import { html, nothing, render, repeat } from '../~kit/html.js'
import { people } from '../doc/cast.js'
import { NAME } from '../doc/doc.js'
import { above, below, carry, itemOf, join, move, paste, remove, split, typed, write } from '../doc/edit.js'
import { length, lines, voiceOfName } from '../doc/script.js'
import { sign } from './sign.js'
import { soon } from './soon.js'
import { changed, light, mark, marked, markNear, put, rowsAt, shown, wordOf } from './text.js'
import { clock, many } from './words.js'
import './wave.js'

const SECOND = 40 // px of a line's sound
const FAR = 5 // px from which on a press is a drag
const STILL = 4000 // ms after somebody scrolled that the page does not follow what is heard

export class Page {
  // on: {menu(at, id, word), voice(anchor, id)}
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.anchor = null // the line that was picked, or written in, last
    this.last = new Map() // id -> the sound that a line had: it stays, dimmer, while the next one is made
    this.over = null // where lines that are dragged would go: {before: id or null}
    this.scrolled = 0
    this.look = soon(() => this.see(), 120)
    const text = (event) => event.target.closest?.('.text')
    const to = (work) => (event) => text(event) && !studio.readOnly && work.call(this, event, text(event))
    el.addEventListener('beforeinput', to(this.before))
    el.addEventListener('input', to(this.input))
    el.addEventListener('keydown', to(this.keys))
    el.addEventListener('paste', to(this.pasted))
    el.addEventListener('focusin', (event) => this.focused(text(event)))
    el.addEventListener('focusout', (event) => {
      if (event.target.closest?.('.title')) this.titled()
      // Whoever goes elsewhere may close the page with it, or pick another project: what they typed is written at once.
      studio.doc?.rest()
    })
    el.addEventListener('pointerdown', (event) => this.press(event))
    el.addEventListener('contextmenu', (event) => this.menu(event))
    el.addEventListener('scroll', this.look, { passive: true })
    for (const type of ['wheel', 'touchmove']) el.addEventListener(type, () => (this.scrolled = Date.now()), { passive: true })
  }

  // ---- what it shows

  draw() {
    const { studio } = this
    const { script, readOnly } = studio
    if (!script) return render(nothing, this.el)
    render(
      html`<article class="paper" ?data-reading=${!studio.doc} aria-label=${script.title || 'Script'}>
        <header>
          <h1 class="text title" contenteditable=${readOnly ? nothing : 'plaintext-only'} role=${readOnly ? nothing : 'textbox'} aria-label=${readOnly ? nothing : 'The script’s name'} data-hint="Name it" spellcheck="false"></h1>
          <p class="facts">${this.facts()}</p>
        </header>
        <div class="items">${repeat(script.items, ({ id }) => id, (item, i) => this.item(item, i))}</div>
        ${readOnly ? nothing : html`<button type="button" class="under" tabindex="-1" aria-label="Write on at the end" @click=${() => this.end()}></button>`}
      </article>`,
      this.el,
    )
    for (const el of this.el.querySelectorAll('.text')) put(el, this.words(el))
    this.guesses()
    if (studio.hands) this.toHands()
    this.look()
    return undefined
  }

  words(el) {
    const { script } = this.studio
    if (el.classList.contains('title')) return script.title
    const { text = '', added } = itemOf(script, idOf(el)) ?? {}
    return shown(added ? text.slice(0, -1) : text)
  }

  facts() {
    const { studio } = this
    const { script, timeline, reading } = studio
    const [n, end] = [lines(script).filter(({ text }) => text.trim()).length, timeline.at(-1)]
    const known = timeline.every(({ sound }) => sound?.done)
    const long = end ? end.from + end.seconds : length(script)
    return [reading?.path, reading ? null : many(n, 'line'), n ? `${known ? '' : 'about '}${clock(long)}` : null].filter(Boolean).join(', ')
  }

  item(item, i) {
    const { studio } = this
    const { items } = studio.script
    const picked = studio.picked.has(item.id)
    const state = { picked, joined: picked && studio.picked.has(items[i + 1]?.id), theirs: studio.marks.has(item.id), before: this.over?.before === item.id, last: this.over && this.over.before === null && i === items.length - 1, carried: this.over?.ids.includes(item.id) }
    const at = Object.entries(state).filter(([, on]) => on).map(([name]) => name).join(' ')
    if (item.kind === 'line') return this.line(item, i, at)
    const heading = item.kind === 'part'
    return html`<div class="item" data-id=${item.id} data-kind=${item.kind} data-is=${at || nothing}>
      ${studio.doc ? this.gutter(item, i) : nothing}
      ${heading ? nothing : html`<fd-icon class="mute" name="eye-off" size="14" data-tip="Nobody hears this"></fd-icon>`}
      ${this.text(item, heading ? 'The name of a part' : 'A note that nobody hears', heading ? 'Name of the part' : 'Note')}
    </div>`
  }

  line(item, i, at) {
    const { studio } = this
    const { script, speaker: heard } = studio
    const before = script.items.slice(0, i).findLast(({ kind }) => kind !== 'note')
    const first = !!studio.doc && !(before?.kind === 'line' && before.who === item.who)
    const here = heard.now?.line.id === item.id
    return html`<div class="item" data-id=${item.id} data-kind="line" data-look=${item.look ?? nothing} data-is=${at || nothing} ?data-first=${first} ?data-heard=${here}>
      ${first ? this.who(item) : nothing}
      ${this.gutter(item, i, here)}
      ${this.text(item, `Line ${i + 1}, ${item.who}`, this.hint(item, i))}
      ${studio.doc && item.text.trim() ? this.sound(item) : nothing}
      ${studio.doc && item.pause !== null ? html`<button type="button" class="pause" ?disabled=${studio.readOnly} data-tip="How long it is silent here" @click=${(event) => this.on.pause(event.currentTarget, item.id)}><fd-icon name="timer" size="13"></fd-icon>${item.pause ? `${Number(item.pause.toFixed(2))} s of silence` : 'No silence'}</button>` : nothing}
      ${studio.readOnly ? nothing : html`<button type="button" class="fd-tool more" aria-label=${`More for line ${i + 1}`} @click=${(event) => this.on.menu(event, item.id)}><fd-icon name="ellipsis" size="16"></fd-icon></button>`}
    </div>`
  }

  text(item, label, hint) {
    const { readOnly } = this.studio
    return html`<div class="text" contenteditable=${readOnly ? nothing : 'plaintext-only'} role=${readOnly ? nothing : 'textbox'} aria-multiline=${readOnly ? nothing : 'true'} aria-label=${readOnly ? nothing : label} data-hint=${hint} spellcheck="false" @click=${readOnly ? (event) => this.from(event, item) : nothing}></div>`
  }

  hint(item, i) {
    if (item.text) return nothing
    const { script } = this.studio
    if (lines(script).length === 1) return 'Write what is said, or paste a dialogue'
    const other = next(script, item.who)
    return `What ${item.who} says${other && i ? `. Enter for ${other}` : ''}`
  }

  who(item) {
    const { studio } = this
    const voice = voiceOfName(studio.script, item.who)
    return html`<button type="button" class="who" aria-haspopup="dialog" ?disabled=${studio.readOnly} aria-label=${`${item.who}${voice.name === item.who ? '' : ` ${voice.name}`}: change who speaks`} @click=${(event) => this.on.voice(event.currentTarget, item.id)}>
      ${sign(voice, 14)}<b>${item.who}</b>${voice.name === item.who ? nothing : html` <span>${voice.name}</span>`}
    </button>`
  }

  gutter(item, i, here = false) {
    const { studio } = this
    const { speaker: heard, model } = studio
    const runs = here && heard.runs
    const press = () => (here ? studio.toggle() : studio.play(item.id))
    if (!studio.doc) return item.look === 'item' ? html`<span class="dot" aria-hidden="true"></span>` : nothing
    return html`<button type="button" class="gutter" ?data-on=${here} ?data-can=${model.ready} data-tip=${model.ready ? (runs ? 'Pause' : 'Play from here. Drag to move it') : 'Drag to move it'} aria-label=${runs ? 'Pause' : `Play from line ${i + 1}`} @click=${press}>
      <span>${i + 1}</span><fd-icon name=${runs ? 'pause' : 'play'} size="14"></fd-icon>
    </button>`
  }

  sound(item) {
    const { studio } = this
    if (!studio.model.ready) return nothing
    const one = studio.heard.find(({ id }) => id === item.id)
    const now = one && studio.sounds.of(one)
    if (now?.wrong) return html`<p class="wrong"><fd-lamp state="red" label="It failed"></fd-lamp>${now.wrong}<button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${() => studio.sounds.again()}>Try again</button></p>`
    if (now?.seconds) this.last.set(item.id, now)
    const sound = now?.seconds ? now : this.last.get(item.id)
    const old = sound !== now
    const seconds = sound?.seconds ?? Math.max(1, item.text.length / 14)
    return html`<div class="sound">
      <speak-wave .shape=${sound?.shape ?? []} ?data-old=${old} style=${`width: ${Math.round(seconds * SECOND)}px`} @seek=${({ detail }) => studio.play(item.id, { at: detail.at * seconds })}></speak-wave>
      <span ?data-old=${old}>${clock(seconds)}</span>
    </div>`
  }

  // ---- what is heard

  // tick is what changes with every frame while something is heard: the word that is said, and how far its line is.
  tick() {
    const { studio } = this
    const { place, word } = studio.speaker
    const item = place && this.itemEl(place.id)
    if (this.heard && this.heard !== item) this.wave(this.heard, 0)
    if (item && this.heard !== item) this.follow(item)
    this.heard = item
    const el = item?.querySelector('.text')
    light('said', el && word ? [wordOf(el, word)] : [])
    if (!item) return
    const row = studio.timeline.find(({ id }) => id === place.id)
    if (row) this.wave(item, place.at / row.seconds)
  }

  wave(item, share) {
    const wave = item.querySelector('speak-wave')
    if (wave) wave.share = Math.min(1, share)
  }

  // follow keeps the line that is heard before the eyes, unless they went to look at something else.
  follow(item) {
    if (Date.now() - this.scrolled < STILL) return
    const [box, all] = [item.getBoundingClientRect(), this.el.getBoundingClientRect()]
    if (box.top < all.top + 60 || box.bottom > all.bottom - 60) item.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  // see says which lines show, for their sounds to be made.
  see() {
    const { studio } = this
    if (!studio.script || studio.place !== 'script') return
    const all = this.el.getBoundingClientRect()
    if (!all.height) return
    const ids = []
    for (const item of this.el.querySelectorAll('.item[data-kind="line"]')) {
      const box = item.getBoundingClientRect()
      if (box.bottom < all.top - 80) continue
      if (box.top > all.bottom + 240) break
      ids.push(idOf(item))
    }
    if (ids.join() !== studio.seen.map(({ id }) => id).join()) studio.see(ids)
  }

  // guesses marks the words whose sound the voices did not know.
  guesses() {
    const { studio } = this
    if (!studio.doc) return light('guessed', [])
    const ranges = studio.seen.flatMap((one) => {
      const el = this.textEl(one.id)
      const marks = (studio.sounds.of(one)?.pieces ?? []).flatMap(({ marks: words }) => words.filter(({ guess }) => guess))
      return el ? marks.map((word) => wordOf(el, word)) : []
    })
    return light('guessed', ranges)
  }

  // from begins at the word that was pressed in a document.
  from(event, item) {
    const { studio } = this
    if (item.kind !== 'line' || !getSelection().isCollapsed) return
    studio.play(item.id, { at: studio.second(item.id, letterAt(event.currentTarget, event)) })
  }

  // ---- writing

  itemEl = (id) => this.el.querySelector(`.item[data-id="${id}"]`)
  textEl = (id) => this.itemEl(id)?.querySelector('.text') ?? null

  toHands() {
    const { id, at } = this.studio.hands
    this.studio.hands = null
    const el = id === 'title' ? this.el.querySelector('.title') : this.textEl(id)
    if (!el) return
    mark(el, Math.min(at, el.textContent.length), id === 'title' ? el.textContent.length : undefined)
    el.scrollIntoView({ block: 'nearest' })
  }

  go = (id, at = 0) => {
    this.studio.hands = { id, at }
    this.studio.now()
  }

  focused(el) {
    const { studio } = this
    if (!el) return
    if (el.classList.contains('title')) {
      this.was = studio.script.title // the name that it has until now
      return
    }
    studio.at = this.anchor = idOf(el)
    if (studio.picked.size) studio.picked.clear()
    studio.draw()
  }

  // titled is told that the name is written.
  titled() {
    const { studio, was } = this
    if (studio.doc && was !== undefined && was !== studio.script.title) studio.attempt(() => studio.named(was))
    this.was = undefined
  }

  end() {
    const { studio } = this
    const last = studio.script.items.at(-1)
    if (last.kind === 'line' && !last.text.trim()) return this.go(last.id)
    return this.change('Add a line', (script) => split(script, last.id, last.text.length))
  }

  change(title, work) {
    this.studio.edit(title, work)
    this.studio.now()
  }

  before(event, el) {
    const { inputType } = event
    if (/^insert(Paragraph|LineBreak)$/.test(inputType)) {
      event.preventDefault()
      this.enter(el)
    } else if (/^history(Undo|Redo)$/.test(inputType)) {
      event.preventDefault()
      this.studio.attempt(() => this.studio.back(inputType === 'historyUndo'))
    } else if (inputType.startsWith('format')) event.preventDefault()
  }

  enter(el) {
    const { script } = this.studio
    if (el.classList.contains('title')) return this.go(lines(script)[0].id)
    const [item, at] = [itemOf(script, idOf(el)), marked(el)]
    // In an empty line it is the turn of whoever speaks next.
    if (item.kind === 'line' && !item.text.trim()) {
      const other = next(script, item.who)
      if (other) this.change(`${other} speaks`, (now) => ({ id: Object.assign(itemOf(now, item.id), { who: other }).id, at: 0 }))
      return undefined
    }
    return this.change(at.from < item.text.length ? 'Split a line' : 'Add a line', (now) => split(now, item.id, at.from, at.to))
  }

  input(event, el) {
    const { studio } = this
    const words = el.textContent.replace(/[\r\n]+/g, ' ')
    if (el.classList.contains('title')) return studio.type('Name the script', NAME, (script) => void (script.title = words))
    const [id, at] = [idOf(el), marked(el)]
    const { from, to, text } = changed(shown(itemOf(studio.script, id).text), words)
    studio.type('Write', id, (script) => {
      write(script, id, from, to, text)
      const gone = event.isComposing ? null : typed(script, id)
      return gone === null ? null : { id, at: Math.max(0, (at?.from ?? 0) - gone) }
    })
    return studio.hands && studio.now()
  }

  pasted(event, el) {
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    if (!text.trim()) return
    const [id, { from, to }] = [idOf(el), marked(el)]
    if (el.classList.contains('title')) {
      const { title } = this.studio.script
      const words = text.trim().split('\n')[0]
      this.change('Name the script', (script) => {
        script.title = title.slice(0, from) + words + title.slice(to)
        return { id: 'title', at: from + words.length }
      })
    } else this.change('Paste', (script) => paste(script, id, from, to, text))
  }

  keys(event, el) {
    const { studio } = this
    const { script } = studio
    const [keys, at, id] = [chord(event), marked(el), idOf(el)]
    if (event.isComposing || !at) return
    const [size, title, caret] = [el.textContent.length, el.classList.contains('title'), at.from === at.to]
    const go = (to, last) => {
      const next = to && this.textEl(to.id)
      if (!next) return false
      markNear(next, rowsAt(el).x, last)
      next.scrollIntoView({ block: 'nearest' })
      return true
    }
    const done = {
      ArrowUp: () => !title && rowsAt(el).first && (go(above(script, id), true) || mark(this.el.querySelector('.title'), script.title.length) || true),
      ArrowDown: () => rowsAt(el).last && go(title ? script.items[0] : below(script, id), false),
      ArrowLeft: () => !title && caret && at.from === 0 && above(script, id) && (this.go(above(script, id).id, Infinity), true),
      ArrowRight: () => !title && caret && at.to === size && below(script, id) && (this.go(below(script, id).id, 0), true),
      Backspace: () => !title && caret && at.from === 0 && (this.change('Join two lines', (now) => join(now, id)), true),
      Delete: () => !title && caret && at.to === size && below(script, id)?.kind === 'line' && (this.change('Join two lines', (now) => (join(now, below(now, id).id), { id, at: size })), true),
      'Ctrl A': () => !title && at.from === 0 && at.to === size && (this.pick(script.items.map((item) => item.id)), true),
      Escape: () => (studio.speaker.runs ? studio.speaker.pause() : title ? el.blur() : this.pick([id]), true),
      'Ctrl Enter': () => (studio.speaker.runs ? studio.speaker.pause() : title ? studio.play() : studio.play(id, { at: at.from ? studio.second(id, at.from) : 0 }), true),
      'Alt ArrowUp': () => !title && (this.shift([id], -1, at.from), true),
      'Alt ArrowDown': () => !title && (this.shift([id], 1, at.from), true),
    }[keys]?.()
    if (done) event.preventDefault()
  }

  shift(ids, by, at = null) {
    if (this.studio.readOnly) return
    this.change('Move', (script) => {
      move(script, ids, by)
      return at === null ? null : { id: ids[0], at }
    })
    this.itemEl(ids.at(by < 0 ? 0 : -1))?.scrollIntoView({ block: 'nearest' })
  }

  // ---- whole lines

  pick(ids) {
    const { studio } = this
    studio.picked = new Set(ids)
    studio.at = ids.at(-1) ?? studio.at
    if (ids.length === 1) [this.anchor] = ids // from which Shift goes on
    if (this.el.contains(document.activeElement)) document.activeElement.blur()
    getSelection().removeAllRanges()
    studio.draw()
  }

  // range are the ids of all from one to another.
  range(from, to) {
    const ids = this.studio.script.items.map(({ id }) => id)
    const [a, b] = [ids.indexOf(from), ids.indexOf(to)].sort((x, y) => x - y)
    return ids.slice(Math.max(0, a), b + 1)
  }

  // press is a hand on the page: over several lines it picks them, from a line's number it moves it.
  press(event) {
    const { studio } = this
    const item = event.target.closest('.item')
    if (event.button || !item || !studio.doc) {
      if (studio.picked.size && !event.button) this.pick([])
      return
    }
    const id = idOf(item)
    const text = event.target.closest('.text')
    if (event.ctrlKey || event.metaKey || (event.shiftKey && text !== document.activeElement)) {
      event.preventDefault()
      const { picked } = studio
      if (event.shiftKey) this.pick(this.range(this.anchor ?? id, id))
      else this.pick(picked.has(id) ? [...picked].filter((one) => one !== id) : [...picked, id])
      return
    }
    if (event.target.closest('.gutter')) return void (studio.readOnly || this.drag(event, id))
    if (studio.picked.size) this.pick([])
    if (!text) return
    let several = false
    const over = (next) => {
      if (!(next.buttons & 1)) return off()
      const other = document.elementFromPoint(next.clientX, next.clientY)?.closest('.item')
      if (!other || !this.el.contains(other) || (idOf(other) === id && !several)) return undefined
      several = true
      next.preventDefault()
      return this.pick(this.range(id, idOf(other)))
    }
    const off = () => {
      removeEventListener('pointermove', over)
      removeEventListener('pointerup', off)
    }
    addEventListener('pointermove', over)
    addEventListener('pointerup', off)
  }

  // drag moves a line, or all that are picked with it, to where the hand lets go.
  drag(event, id) {
    const { studio } = this
    const key = event.target.closest('.gutter')
    const ids = studio.picked.has(id) ? [...studio.picked] : [id]
    const { clientY: from } = event
    key.setPointerCapture(event.pointerId) // a quick hand is off the key before it has moved far
    const moved = (next) => {
      if (!this.over && Math.abs(next.clientY - from) < FAR) return
      const rest = [...this.el.querySelectorAll('.item')].filter((one) => !ids.includes(idOf(one)))
      const before = rest.find((one) => {
        const { top, height } = one.getBoundingClientRect()
        return next.clientY < top + height / 2
      })
      this.over = { ids, before: before ? idOf(before) : null }
      studio.draw()
    }
    const off = ({ type }) => {
      key.removeEventListener('pointermove', moved)
      for (const end of ['pointerup', 'pointercancel']) key.removeEventListener(end, off)
      const { over } = this
      this.over = null
      if (!over) return
      // The press that ends a drag is no press of the key, where one comes of it.
      const none = (click) => click.stopImmediatePropagation()
      key.addEventListener('click', none, { capture: true })
      setTimeout(() => {
        key.removeEventListener('click', none, { capture: true })
        studio.draw()
      })
      if (type === 'pointerup') this.change('Move', (script) => carry(script, ids, over.before))
    }
    key.addEventListener('pointermove', moved)
    for (const end of ['pointerup', 'pointercancel']) key.addEventListener(end, off)
  }

  menu(event) {
    const { studio } = this
    const item = event.target.closest('.item')
    if (!item || !studio.doc) return
    event.preventDefault()
    const id = idOf(item)
    const text = event.target.closest('.text')
    this.on.menu(event, id, text ? wordAt(text, event) : null)
  }

  // key is a key that is pressed while nobody writes.
  key(keys) {
    const { studio } = this
    const { script, picked } = studio
    if (!script) return false
    const ids = script.items.map(({ id }) => id)
    const some = ids.filter((id) => picked.has(id))
    const to = (by, more) => {
      const at = ids.indexOf(studio.at)
      const next = ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? 0 : at + by))]
      this.pick(more ? this.range(this.anchor ?? next, next) : [next])
      studio.at = next
      this.itemEl(next)?.scrollIntoView({ block: 'nearest' })
    }
    const own = {
      ' ': () => studio.toggle(),
      'Ctrl Enter': () => studio.toggle(),
      Escape: () => (picked.size ? this.pick([]) : studio.speaker.stop()),
      ...(studio.doc && {
        ArrowUp: () => to(-1),
        ArrowDown: () => to(1),
        'Shift ArrowUp': () => to(-1, true),
        'Shift ArrowDown': () => to(1, true),
        'Ctrl A': () => this.pick(ids),
      }),
      ...(some.length && !studio.readOnly && {
        Enter: () => this.go(some[0], Infinity),
        Delete: () => this.remove(some),
        Backspace: () => this.remove(some),
        'Alt ArrowUp': () => this.shift(some, -1),
        'Alt ArrowDown': () => this.shift(some, 1),
      }),
    }[keys]
    own?.()
    return !!own
  }

  remove(ids) {
    const { studio } = this
    let next = null
    studio.edit(ids.length > 1 ? `Delete ${ids.length} lines` : 'Delete a line', (script) => void (next = remove(script, ids)))
    this.pick([next.id])
  }
}

const idOf = (el) => el.closest('.item')?.dataset.id ?? null

// next is whose turn it is after somebody, where more than one speaks.
function next(script, who) {
  const all = people(script)
  return all.length > 1 ? all[(all.indexOf(who) + 1) % all.length] : null
}

// letterAt is the letter of a text at a point of the page.
function letterAt(el, { clientX, clientY }) {
  const found = document.caretPositionFromPoint?.(clientX, clientY)
  if (!found || !el.contains(found.offsetNode)) return 0
  const range = document.createRange()
  range.selectNodeContents(el)
  range.setEnd(found.offsetNode, found.offset)
  return range.toString().length
}

// wordAt is the word at a point of a text, or what is marked in it: {text, at, end}.
function wordAt(el, point) {
  const text = el.textContent
  const own = marked(el)
  const at = letterAt(el, point)
  if (own && own.from < own.to && own.from <= at && at <= own.to) return { text: text.slice(own.from, own.to).trim(), at: own.from, end: own.to }
  const found = [...text.matchAll(/[\p{L}\p{N}_](?:[\p{L}\p{N}_.'’/+#-]*[\p{L}\p{N}_+#])?/gu)].find(({ 0: word, index }) => index <= at && at <= index + word.length)
  return found ? { text: found[0], at: found.index, end: found.index + found[0].length } : null
}
