// log.js: a job's log on the page: its steps and groups fold, only the lines in sight are drawn however long it is, and
// what is looked for is lit. Lines are picked by their numbers, to copy them or to ask about them.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { find, finderOf, mainPart, paint, placesOf } from '../hub/log.js'
import { brokeAt, spanOf } from '../hub/shapes.js'
import { into, lasted } from '../hub/words.js'
import { icon, lamp } from './bits.js'

const LINE = 20 // px, as log.css has it
const HEAD = 34
const BEYOND = 500 // px drawn above and below what shows
const PROBE = 200 // letters measured to know how wide one is
const HELD = 1500 // lines that stay drawn while words are selected across them
const [BESIDE, TIME] = [74, 56] // px of a line that its number, its end and its time take

const TABS = (text) => (text.includes('\t') ? text.replace(/\t/g, '    ') : text)
const WIDE = /[^\u0020-\u007e]/

// look gives a painted piece its classes. The backgrounds are light, so plain and white words on one are dark; black
// words on none would not show.
const PLAIN = /^(?:bright-)?(?:white|black)$/
function look(one) {
  if (!one) return ''
  const { fg, bg } = one
  const on = bg && bg !== 'black' && (!fg || PLAIN.test(fg))
  return [!on && fg && `fg-${fg === 'black' && !bg ? 'bright-black' : fg}`, bg && `bg-${bg}`, one.bold && 'bold', one.dim && 'dim', one.slant && 'slant', one.under && 'under', on && 'on'].filter(Boolean).join(' ')
}

// painted draws a line: its colours, the places it names as keys, and what is looked for. lit are [from, to] in the
// text without colours.
export function painted(line, { lit = [], places = [], go } = {}) {
  const cuts = new Set([...lit.flat(), ...places.flatMap(({ from, to }) => [from, to])])
  const pieces = []
  let at = 0
  for (const [text, style] of paint(line.raw)) {
    let rest = text
    while (rest) {
      const next = [...cuts].filter((cut) => cut > at && cut < at + rest.length).sort((a, b) => a - b)[0]
      const own = next === undefined ? rest : rest.slice(0, next - at)
      pieces.push({ text: own, at, style })
      at += own.length
      rest = rest.slice(own.length)
    }
  }
  const draw = ({ text, at: from, style }) => {
    const words = html`<span class=${look(style) || nothing}>${TABS(text)}</span>`
    return lit.some(([a, b]) => from >= a && from < b) ? html`<mark>${words}</mark>` : words
  }
  const out = []
  for (let i = 0; i < pieces.length; i++) {
    const place = go && places.find(({ from }) => from === pieces[i].at)
    if (!place) {
      out.push(draw(pieces[i]))
      continue
    }
    const own = []
    while (i < pieces.length && pieces[i].at < place.to) own.push(draw(pieces[i++]))
    i--
    out.push(html`<button type="button" class="place" tabindex="-1" data-tip="Open it on GitHub" @click=${() => go(place)}>${own}</button>`)
  }
  return out
}

const POINTS = /^\s*(?:\d*\s*[|│]\s*)?[\s~^]*\^[\s~^]*$/ // a line that only points at the one above

// glass is a few lines of a log as they stand, with their numbers. Where one points at another they do not break, or
// it would point at something else.
export const glass = (lines, from, to, { go, label = 'What it wrote' } = {}) => html`<div class="glass" role="group" ?data-points=${lines.slice(from, to).some(({ text }) => POINTS.test(text))} aria-label=${label} tabindex="0">${lines.slice(from, to).map((line, i) => (line.kind === 'end' ? nothing : html`<div class="log-line" data-kind=${line.kind}><span class="log-no">${from + i + 1}</span><code>${painted(line, { places: go ? placesOf(line.text) : [], go })}</code></div>`))}</div>`

class Log extends HTMLElement {
  // given is what there is to draw, as show takes it. A page that is drawn again gives the same once more.
  set given(next) {
    const before = this.had
    this.had = next
    const same = before && Object.keys(next).every((key) => next[key] === before[key] || /^(?:toCode|want|memory)$/.test(key))
    if (this.sheet && !same) this.show(next)
  }

  connectedCallback() {
    if (this.sheet) return
    this.innerHTML = '<div class="log-now"></div><div class="log-scroll" tabindex="0" role="region"><div class="log-sheet"></div></div><div class="log-map" aria-hidden="true"></div><code class="log-probe" aria-hidden="true"></code>'
    ;[this.now, this.pane, this.map, this.probe] = this.children
    this.sheet = this.pane.firstElementChild
    this.probe.textContent = 'm'.repeat(PROBE)
    this.pane.addEventListener('scroll', () => this.paint(), { passive: true })
    this.pane.addEventListener('keydown', (event) => this.pressed(event))
    this.sheet.addEventListener('pointerdown', (event) => this.pick(event))
    this.map.addEventListener('click', (event) => this.jump(event))
    this.sized = new ResizeObserver(() => this.fit())
    this.sized.observe(this.pane)
    if (this.had) this.show(this.had)
  }

  disconnectedCallback() {
    this.leave()
    this.sized?.disconnect()
    render(nothing, this.sheet)
    this.sheet = this.key = null
    this.replaceChildren()
  }

  // leave notes where the person was in a log, for when they come back to it.
  leave() {
    if (this.key) this.memory?.set(this.key, { open: this.open, folded: this.folded, picked: this.picked, top: this.pane.scrollTop })
  }

  // show takes what there is to draw: {key, lines, parts, groups, finds, job, wrap, times}, the words to find, and where
  // to go (go: {step} or {line, to}, once). finds are why the job failed, as why.js answers them. Another key is another log: it begins where the person left it, or else with the
  // step that failed open, or the last one that wrote something.
  show(given) {
    const { words = '', go, ...own } = given
    const other = given.key !== this.key
    const more = given.lines !== this.lines
    const asks = words !== this.words
    if (other) this.leave()
    const places = Object.assign(this, own).memory?.get(given.key)
    this.toggleAttribute('wrap', !!this.wrap)
    this.pane.setAttribute('aria-label', `The log of ${this.job.name}`)
    if (other) {
      Object.assign(this, { open: new Set(), folded: new Map(), picked: null, ...places, taller: new Map(), rows: null })
      if (!places) this.begin()
    }
    if (other || more || asks) this.seek(words)
    this.lay()
    if (go && !go.done) {
      go.done = true
      if (go.line) this.goTo(go.line, { to: go.to })
      else this.toStep(go.step)
    } else if (places && other) this.pane.scrollTop = places.top
    else if (asks && !other) this.toHit()
    else if (other) this.start()
    if (other) this.dispatchEvent(new CustomEvent('picked', { detail: this.picked }))
  }

  // begin opens the step where the reading begins: the one that failed, or the last of the job's own.
  begin() {
    this.first = mainPart(this.parts, brokeAt(this.job))
    if (this.first) this.open.add(this.first.step.number)
  }

  // start goes to the first line that went wrong in it, or to its head.
  start() {
    if (!this.first) return
    const { from, to } = this.first
    const bad = this.wrongs.find((one) => one.from >= from && one.from < to)
    if (bad) this.goTo(bad.from + 1, { pick: false })
    else this.toHead(this.first)
  }

  // wrongs are the places where it went wrong, {from, to}: what why.js found, and the other lines GitHub marks.
  get wrongs() {
    const finds = (this.finds ?? []).map(({ at, to }) => ({ from: at, to: to - 1 }))
    const marked = this.lines.flatMap(({ kind }, i) => (kind === 'error' && !finds.some(({ from, to }) => i >= from && i <= to) ? [{ from: i, to: i }] : []))
    return [...finds, ...marked].sort((a, b) => a.from - b.from)
  }

  // ---- what stands where

  get columns() {
    const wide = this.probe.getBoundingClientRect().width / PROBE || 7.2
    const room = this.pane.clientWidth - BESIDE - (this.times ? TIME : 0)
    return this.wrap ? Math.max(20, Math.floor(room / wide)) : Infinity
  }

  isOpen(group) {
    return this.folded.get(group) ?? false
  }

  // lay makes the rows: the head of each step, and the lines of those that are open. What the person looks at stays
  // where it is.
  lay() {
    if (!this.sheet || !this.parts) return
    const first = this.rows?.[this.firstRow()]
    const rest = first ? this.pane.scrollTop - this.offsets[this.firstRow()] : 0
    const { columns } = this
    const rows = []
    for (const part of this.parts) {
      const { step, from, to } = part
      rows.push({ id: `s${step.number}`, part, high: HEAD })
      if (from === null || !this.open.has(step.number)) continue
      for (let i = from; i < to; i++) {
        const line = this.lines[i]
        if (line.kind === 'end') continue
        const end = this.groups.get(i)
        const long = columns === Infinity ? 1 : Math.max(1, Math.ceil(TABS(line.text).length / columns))
        rows.push({ id: `l${i}`, i, part, end: end ?? null, high: (this.taller.get(i) ?? long) * LINE })
        if (end !== undefined && !this.isOpen(i)) i = end - 1
      }
    }
    const offsets = new Float64Array(rows.length + 1)
    rows.forEach(({ high }, k) => (offsets[k + 1] = offsets[k] + high))
    Object.assign(this, { rows, offsets })
    this.sheet.style.height = `${offsets[rows.length] + 24}px`
    if (first) {
      const again = rows.findIndex(({ id }) => id === first.id)
      if (again >= 0 && offsets[again] + rest !== this.pane.scrollTop) this.pane.scrollTop = offsets[again] + rest
    }
    this.paint()
    this.mark()
  }

  rowAt(y) {
    let [low, high] = [0, this.rows.length - 1]
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (this.offsets[middle] <= y) low = middle
      else high = middle - 1
    }
    return low
  }
  firstRow = () => this.rowAt(this.pane.scrollTop)

  fit() {
    const { columns } = this
    if (this.cols === columns) return this.paint()
    this.cols = columns
    this.taller?.clear()
    return this.lay()
  }

  // ---- drawing

  paint() {
    if (!this.rows?.length || !this.sheet) return
    const { scrollTop, clientHeight } = this.pane
    let from = this.rowAt(Math.max(0, scrollTop - BEYOND))
    let to = this.rowAt(scrollTop + clientHeight + BEYOND) + 1
    // Words that are selected stay in the page, or the selection would be lost.
    const chosen = getSelection()
    if (chosen && !chosen.isCollapsed && this.sheet.contains(chosen.anchorNode)) {
      const ends = [chosen.anchorNode, chosen.focusNode].map((node) => this.rows.findIndex(({ id }) => id === (node.nodeType === 1 ? node : node.parentElement)?.closest?.('[data-row]')?.dataset.row)).filter((k) => k >= 0)
      const [low, high] = [Math.min(from, ...ends), Math.max(to, ...ends.map((k) => k + 1))]
      if (high - low < HELD) [from, to] = [low, high]
    }
    render(repeat(this.rows.slice(from, to), ({ id }) => id, (row, k) => this.row(row, this.offsets[from + k])), this.sheet)
    const at = this.rows[this.firstRow()]
    const head = this.rows.findIndex(({ part, i }) => part === at.part && i === undefined)
    const past = this.offsets[head] < scrollTop - 1
    render(past ? this.head(at.part, { now: true }) : nothing, this.now)
    this.now.toggleAttribute('hidden', !past)
    if (this.wrap) this.measure(from, to)
  }

  // measure looks again at lines with letters of another width than the rest: how high they are is only known once drawn.
  measure(from, to) {
    let other = false
    for (const row of this.rows.slice(from, to)) {
      if (row.i === undefined || !WIDE.test(this.lines[row.i].text)) continue
      const code = this.sheet.querySelector(`[data-row="${row.id}"] > code`)
      const high = code ? Math.max(1, Math.round(code.getBoundingClientRect().height / LINE)) : 1
      if (code && high * LINE !== row.high) {
        this.taller.set(row.i, high)
        other = true
      }
    }
    if (other) this.lay()
  }

  row(row, top) {
    const place = `top:${top}px;height:${row.high}px`
    if (row.i === undefined) return html`<div class="log-step" data-row=${row.id} style=${place}>${this.head(row.part)}</div>`
    const { i, end } = row
    const line = this.lines[i]
    const { picked } = this
    const lit = this.hits.length && this.pattern ? [...line.text.matchAll(this.pattern)].filter(([found]) => found).map((found) => [found.index, found.index + found[0].length]) : []
    const chosen = !!picked && i >= picked.from && i <= picked.to
    const time = line.at && this.job.from ? into(line.at - this.job.from) : ''
    return html`<div class="log-line" data-row=${row.id} data-kind=${line.kind} ?data-picked=${chosen} ?data-hit=${this.hits[this.hit] === i} style=${place}>
      <button type="button" class="log-no" tabindex="-1" data-i=${i} aria-label=${`Line ${i + 1}`}>${i + 1}</button>
      ${this.times ? html`<span class="log-time">${time}</span>` : nothing}
      ${end === null
        ? html`<code>${painted(line, { lit, places: this.toCode ? placesOf(line.text) : [], go: this.toCode })}</code>`
        : html`<code><button type="button" class="log-group" aria-expanded=${this.isOpen(i)} @click=${() => this.foldGroup(i)}>${icon(this.isOpen(i) ? 'chevron-down' : 'chevron-right', 11)}${painted(line, { lit })}</button></code>`}
    </div>`
  }

  head(part, { now = false } = {}) {
    const { step, from, to } = part
    const open = this.open.has(step.number) && from !== null
    const can = from !== null || (this.want && !step.state.live && !step.skipped)
    const bad = from === null ? 0 : this.hitsIn(from, to)
    return html`<button type="button" class="log-head" aria-expanded=${can ? open : nothing} ?disabled=${!can} data-lamp=${step.state.lamp} @click=${() => (now ? this.toHead(part) : this.foldStep(part))}>
      <span class="fold">${can ? icon(open ? 'chevron-down' : 'chevron-right', 14) : nothing}</span>${lamp(step.state)}<b>${step.name}</b>
      ${this.asked?.has(step.number) ? html`<span>reading what it wrote</span>` : this.refused?.has(step.number) ? html`<span>GitHub gives its log once the job has ended</span>` : step.skipped ? html`<span>left out</span>` : nothing}
      ${bad ? html`<span class="log-hits">${bad}</span>` : nothing}<span class="fd-spacer"></span><time>${step.from && !step.skipped ? lasted(spanOf(step)) : ''}</time>
    </button>`
  }
  hitsIn = (from, to) => (this.pattern ? this.hits.filter((i) => i >= from && i < to).length : 0)

  // mark draws the strip at the right edge: where the log went wrong, and where the words were found.
  mark() {
    if (!this.offsets.at(-1)) return
    const all = this.full
    const spots = new Map()
    const put = (i, kind) => {
      const row = this.rows.findIndex(({ i: own, end }) => own === i || (end !== null && own < i && i < end && !this.isOpen(own)))
      if (row >= 0) spots.set(Math.round((this.offsets[row] / all) * 400), kind)
    }
    if (this.lines.length < 20_000) for (const { from } of this.wrongs) put(from, 'error')
    for (const i of this.hits.slice(0, 400)) put(i, 'hit')
    render([...spots].map(([spot, kind]) => html`<i data-kind=${kind} style=${`top:${spot / 4}%`}></i>`), this.map)
  }
  jump(event) {
    const { top, height } = this.map.getBoundingClientRect()
    this.pane.scrollTop = ((event.clientY - top) / height) * this.full - this.pane.clientHeight / 2
  }
  // full is what the strip stands for: all the lines, or the whole pane where they do not fill it.
  get full() {
    return Math.max(this.offsets.at(-1), this.pane.clientHeight)
  }

  // ---- folding

  foldStep(part) {
    const { number } = part.step
    if (part.from === null) {
      this.open.add(number)
      return this.want?.(part.step)
    }
    if (!this.open.delete(number)) this.open.add(number)
    return this.lay()
  }
  foldGroup(i) {
    this.folded.set(i, !this.isOpen(i))
    this.lay()
  }
  foldAll(open) {
    this.open = new Set(open ? this.parts.filter(({ from }) => from !== null).map(({ step }) => step.number) : [])
    this.lay()
  }
  get anyOpen() {
    return this.open?.size > 0
  }
  toHead(part) {
    this.pane.scrollTop = this.offsets[this.rows.findIndex((row) => row.part.step.number === part.step.number)] ?? 0
  }
  toEnd(by) {
    this.pane.scrollTop = by < 0 ? 0 : this.offsets.at(-1)
  }

  // reveal opens what hides a line.
  reveal(i) {
    const part = this.parts.find(({ from, to }) => from !== null && i >= from && i < to)
    if (!part) return false
    this.open.add(part.step.number)
    for (const [from, to] of this.groups) if (i > from && i < to) this.folded.set(from, true)
    this.lay()
    return true
  }

  // goTo shows a line, counted from 1, and picks it.
  goTo(line, { pick = true, to = line } = {}) {
    const i = Math.max(0, Math.min(this.lines.length, line) - 1)
    if (!this.reveal(i)) return
    if (pick) this.choose({ from: i, to: Math.min(this.lines.length, to) - 1 })
    const row = this.rows.findIndex((one) => one.i === i)
    if (row >= 0) this.pane.scrollTop = this.offsets[row] - this.pane.clientHeight / 3
    this.paint()
  }
  toStep(number) {
    const part = this.parts.find(({ step }) => step.number === number)
    if (!part) return
    if (part.from === null) this.want?.(part.step)
    this.open.add(number)
    this.lay()
    this.toHead(part)
  }

  // ---- finding

  // seek looks for words in all of it, folded or not: 'found' says how many lines have them.
  seek(words) {
    this.words = words
    this.pattern = finderOf(words)
    this.hits = find(this.lines, this.pattern)
    // The one that shows first, from where the person is.
    const row = this.rows?.[this.firstRow()]
    const here = row ? (row.i ?? row.part.from ?? 0) : 0
    this.hit = this.hits.length ? Math.max(0, this.hits.findIndex((i) => i >= here)) : -1
    this.tell()
  }
  next(by) {
    if (!this.hits.length) return
    this.hit = (this.hit + by + this.hits.length) % this.hits.length
    this.goTo(this.hits[this.hit] + 1, { pick: false })
    this.tell()
  }
  toHit() {
    if (this.hit >= 0) this.goTo(this.hits[this.hit] + 1, { pick: false })
    else {
      this.paint()
      this.mark()
    }
  }
  tell() {
    this.dispatchEvent(new CustomEvent('found', { detail: { n: this.hits.length, at: this.hit + 1 } }))
  }

  // toWrong goes from one place where it went wrong to the next, and picks its lines.
  toWrong(by) {
    const all = this.wrongs
    if (!all.length) return
    const here = this.picked?.from ?? -1
    const next = by > 0 ? (all.find(({ from }) => from > here) ?? all[0]) : (all.findLast(({ from }) => from < here) ?? all.at(-1))
    this.goTo(next.from + 1, { to: next.to + 1 })
  }

  // ---- picking lines

  choose(picked) {
    this.picked = picked
    this.paint()
    this.dispatchEvent(new CustomEvent('picked', { detail: picked }))
  }

  // pick follows the pointer over the numbers; with Shift the lines from the first one picked are taken.
  pick(event) {
    const button = event.target.closest?.('.log-no')
    if (!button || event.button) return
    event.preventDefault()
    this.pane.focus({ preventScroll: true })
    const at = (el) => Number(el.dataset.i)
    const i = at(button)
    const { picked } = this
    const first = event.shiftKey && picked ? picked.began ?? picked.from : i
    if (picked && !event.shiftKey && picked.from === i && picked.to === i) return this.choose(null)
    const range = (to) => this.choose({ from: Math.min(first, to), to: Math.max(first, to), began: first })
    range(i)
    const moved = (one) => {
      const over = document.elementFromPoint(one.clientX, one.clientY)?.closest('.log-line')?.querySelector('.log-no')
      if (over && this.contains(over)) range(at(over))
    }
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerup', () => document.removeEventListener('pointermove', moved), { once: true })
    return undefined
  }

  // With Shift the arrows take one line more or less; Escape lets go of them.
  pressed(event) {
    if (event.key === 'Escape' && this.picked) {
      event.preventDefault()
      event.stopPropagation()
      return this.choose(null)
    }
    if (!event.shiftKey || !/^Arrow(Up|Down)$/.test(event.key) || !this.picked) return undefined
    event.preventDefault()
    const { from, to, began = from } = this.picked
    const end = (began === from ? to : from) + (event.key === 'ArrowDown' ? 1 : -1)
    if (end < 0 || end >= this.lines.length) return undefined
    return this.choose({ from: Math.min(began, end), to: Math.max(began, end), began })
  }

  // textOf is some of its lines as plain words.
  textOf({ from, to }) {
    return this.lines.slice(from, to + 1).filter(({ kind }) => kind !== 'end').map(({ text }) => text).join('\n')
  }
}
customElements.get('ci-log') ?? customElements.define('ci-log', Log)
