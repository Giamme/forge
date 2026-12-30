// chosen.js: the bar over some of the words that are written on the canvas (words.js), once a person has chosen them: in
// bold and the like, in a colour, as a link to a frame. A colour and a link are changes of the page, each a step. The
// writing ends for them, what was chosen stays marked, and the writing goes on from there.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { addressOf, within } from '../doc/edit.js'
import { apartWords, colorWords, faceOf, lineLink, linkWords, plainWords, wordsAt } from '../doc/faces.js'
import { isHome } from '../doc/framing.js'
import { resolve } from '../doc/tokens.js'
import { hexed } from './fields.js'
import { holderOf, partIn, placeIn, rangeIn, rangeOf } from './letters.js'
import { among, stop } from './tiles.js'
import { editWords, isRow } from './words.js'

const FACES = [
  { id: 'bold', title: 'Bold', icon: 'bold', keys: 'Ctrl B' },
  { id: 'italic', title: 'Italic', icon: 'italic', keys: 'Ctrl I' },
  { id: 'underline', title: 'Underline', icon: 'underline', keys: 'Ctrl U' },
  { id: 'strikeThrough', title: 'Strike through', icon: 'strikethrough', keys: 'Ctrl Shift X' },
]
const GAP = 8 // px between the words and what stands beside them
const HIGH = 38 // px of the bar
const HALF = 124 // and half of how wide it is

const clamp = (n, least, most) => Math.max(least, Math.min(n, most))

// inkOf is the colour of a part as it is drawn, and as its page says it: null for the element's own.
function inkOf(el, range) {
  let said = holderOf(range.startContainer)
  const { color: shown } = getComputedStyle(said)
  while (said !== el && (!said.style.color || said.style.color === 'inherit')) said = said.parentElement
  return { shown, said: said === el ? null : said.style.color }
}

// linkOf is the link among an element's words that all of a part is in.
function linkOf(el, range) {
  const link = holderOf(range.startContainer).closest('a')
  return link && link !== el && el.contains(link) && link.contains(range.endContainer) ? link : null
}

// isPlain says that a page gives no colour to a link among an element's words.
function isPlain(el) {
  const link = Object.assign(document.createElement('a'), { href: '#', textContent: 'a' })
  el.append(link)
  const own = getComputedStyle(link).color
  link.style.color = 'revert'
  const isSame = getComputedStyle(link).color === own
  link.remove()
  return isSame
}

// ---- the bar

export class Chosen {
  constructor(canvas) {
    this.canvas = canvas
    this.studio = canvas.studio
    this.at = null // the words that a colour or a link is chosen for: {frame, key, file, part, stay, faces, steps, isRow, left}
    this.waits = false // a step is being taken back, and the writing goes on once it is
    this.find = ''
  }

  // now is what the bar is about: what is held for a colour or a link, or else what is chosen in the words being written.
  get now() {
    if (this.at) return this.at
    const { editing } = this.studio
    const view = editing && this.canvas.viewOf(editing.frame)
    const el = view?.el(editing.key)
    const part = el && partIn(el)
    if (!part) return null
    const { file } = this.studio.board.frame(editing.frame)
    return { ...editing, file, part, faces: new Set(FACES.map(({ id }) => id).filter((id) => document.queryCommandState?.(id))) }
  }

  draw() {
    const { canvas, studio, now } = this
    if (!now) return nothing
    const view = canvas.viewOf(now.frame)
    const el = view?.el(now.key)
    const range = el && rangeOf(el, now.part)
    if (!range) return nothing
    const { left, top, width } = canvas.el.getBoundingClientRect()
    const box = range.getBoundingClientRect()
    const x = clamp((box.left + box.right) / 2 - left, HALF + GAP, Math.max(HALF + GAP, width - HALF - GAP))
    const y = box.top - top - GAP - HIGH
    const ink = inkOf(el, range)
    const isLink = !!linkOf(el, range)
    // A line under them says which words it is about: a colour is to be seen as it is.
    const held = this.at ? [...range.getClientRects()] : []
    const key = (title, icon, press, { on, off, keys, id } = {}) => html`<button type="button" class="fd-tool" data-key=${id ?? icon} tabindex=${icon === 'bold' ? '0' : '-1'} aria-label=${title} data-tip=${title} data-keys=${keys ?? nothing} aria-pressed=${on === undefined ? nothing : String(on)} ?disabled=${off} @click=${press}><fd-icon name=${icon} size="15"></fd-icon></button>`
    return html`
      ${held.map((line) => html`<i class="held" style="transform: translate(${line.left - left}px, ${line.bottom - top}px); width: ${line.width}px"></i>`)}
      <div class="fd-float wording" role="toolbar" aria-label="The chosen words" data-wording style="transform: translate(${Math.round(x)}px, ${Math.round(y < GAP ? box.bottom - top + GAP : y)}px) translateX(-50%)"
        @pointerdown=${(event) => event.stopPropagation()} @mousedown=${(event) => event.preventDefault()} @dblclick=${(event) => event.stopPropagation()} @keydown=${this.keys}>
        ${FACES.map(({ id, title, icon, keys }) => key(title, icon, () => this.face(id), { id, keys, on: now.faces.has(id), off: !!this.at }))}
        <i class="split"></i>
        <fd-color label="Colour of these words" .resolve=${(said) => resolve(studio.tokens, said, studio.scheme)} .swatches=${this.swatches()} .value=${live(ink.said ?? hexed(ink.shown))}
          @click=${this.color} @input=${({ detail }) => this.ink(detail.value, true)} @change=${({ detail }) => this.ink(detail.value)}></fd-color>
        ${key(isLink ? 'Change the link' : 'Link', 'link', (event) => this.ask(event.currentTarget), { on: isLink, off: !this.links(now), keys: 'Ctrl K' })}
        ${key('Plain words', 'eraser', () => this.plain(), { off: !!this.at })}
      </div>`
  }

  swatches() {
    const { tokens, scheme } = this.studio
    return tokens.list.filter(({ kind }) => kind === 'color').map(({ name }) => ({ value: `var(${name})`, title: name.slice(2), token: name, shows: resolve(tokens, `var(${name})`, scheme) }))
  }

  // links says that these words can be a link: they stand in none, nor in a button.
  links({ file, key }) {
    for (let node = this.studio.board.page(file)?.node(key); node; node = node.parent) if (/^(a|button|label|summary)$/.test(node.tag)) return false
    return true
  }

  // keys go from key to key of the bar, and back to the words.
  keys = (event) => {
    if (event.target.closest('fd-popover')) return
    event.stopPropagation()
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      this.studio.editing?.el.focus({ preventScroll: true })
    } else if (by) {
      const all = [...event.currentTarget.querySelectorAll('button:not(:disabled)')]
      event.preventDefault()
      all.at((all.indexOf(event.target.closest('button')) + by) % all.length).focus()
    }
  }

  // enter has the bar take the keys, from the words.
  enter() {
    this.canvas.layer.querySelector('.wording button')?.focus()
  }

  // ---- what its keys do

  // face puts the chosen words in bold and the like, or takes that from them, as the browser does it with Ctrl B.
  face(id) {
    const { editing } = this.studio
    const range = editing && rangeIn(editing.el.getRootNode())
    if (!range) return
    const link = id === 'underline' && this.now ? linkOf(editing.el, range) : null
    // The line under a link is its own: no browser takes it away.
    const isLined = !!link && getComputedStyle(link).textDecorationLine.includes('underline')
    if (isLined || link?.style.textDecorationLine === 'none') return this.line(!isLined)
    const { startContainer, startOffset, endContainer, endOffset } = range
    if (!editing.el.matches(':focus')) {
      editing.el.focus({ preventScroll: true })
      window.getSelection().setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
    }
    document.execCommand(id)
    this.studio.draw('canvas')
  }

  // hold ends the writing, with what is chosen kept: null where nothing is.
  hold() {
    if (this.at) return this.at
    const { now, studio } = this
    if (!now) return null
    // The bar stays while the writing ends: its colour has the picker open.
    this.at = { frame: now.frame, key: now.key, file: now.file, part: now.part, stay: now.stay, faces: now.faces, steps: studio.board.steps.at, isRow: isRow(this.canvas.viewOf(now.frame).el(now.key)), left: false }
    studio.editing.end(true)
    studio.now()
    // What was written may have gone, or an AI took it away meanwhile.
    if (!studio.isThere(this.at)) this.at = null
    else window.addEventListener('pointerdown', this.leave, { capture: true })
    return this.at
  }

  // leave hears of a press elsewhere: the writing does not go on then.
  leave = (event) => {
    if (this.at && !event.composedPath().some((one) => one instanceof Element && (one.matches('fd-popover') || one.hasAttribute('data-wording')))) this.at.left = true
  }

  // go goes on writing where the words were held, with the same ones chosen.
  go() {
    const { at, studio } = this
    if (!at) return
    window.removeEventListener('pointerdown', this.leave, { capture: true })
    this.at = null
    studio.preview(null)
    studio.now()
    const { one } = studio
    if (!at.left && one?.key === at.key && one.frame.id === at.frame) this.on(at.part, { ...at.stay, undone: studio.board.steps.at === at.steps ? at.stay.undone : 0 })
  }

  // on goes on writing the words of what is picked, a part of them chosen, in the element that they stand in now.
  on(part, stay) {
    const { studio, canvas } = this
    const { one } = studio
    const at = wordsAt(one.page, one.node, part, isRow(canvas.viewOf(one.frame.id).el(one.key)))
    if (!at) return
    if (at.key && at.key !== one.key) {
      studio.pick([{ frame: one.frame.id, key: at.key }])
      studio.now()
    }
    editWords(canvas, studio.one, null, { chosen: at.key ? at.part : part, stay })
  }

  // act is one change of the held words, as a step; show shows it alone.
  act(title, work, join = null) {
    const { at, studio } = this
    if (at) studio.attempt(() => studio.act(title, (draft) => this.work(draft, work), { join: join && `${join} ${at.key} ${at.part.from} ${at.part.to}` }))
  }

  work(draft, work) {
    const { file, key, part, isRow: isApart } = this.at
    const own = apartWords(draft, file, key, part, isApart)
    if (own) work(draft, file, own.key, own.part)
  }

  // said is what the held words are, for the name of a step.
  get said() {
    const range = rangeOf(this.canvas.viewOf(this.at.frame).el(this.at.key), this.at.part)
    const words = `${range ?? ''}`.replace(/\s+/g, ' ').trim()
    return `"${words.length > 28 ? `${words.slice(0, 27).trimEnd()}…` : words}"`
  }

  // color follows the press on the colour: the kit has opened its picker, which goes beside the words.
  color = (event) => {
    const { picker } = event.currentTarget
    if (!event.target.closest('.fd-chip') || !picker?.opened) return
    if (!this.hold()) return void picker.close()
    this.beside(picker)
    picker.addEventListener('close', () => this.go())
  }

  ink(color, isLive = false) {
    const { at, studio } = this
    if (!at) return
    if (isLive) studio.preview((draft) => this.work(draft, (...of) => colorWords(...of, color)))
    else this.act(`Colour ${this.said}`, (...of) => colorWords(...of, color), 'colour')
  }

  line(isLined) {
    if (!this.hold()) return
    this.act(isLined ? `Underline ${this.said}` : `No line under ${this.said}`, (...of) => lineLink(...of, isLined))
    this.go()
  }

  plain() {
    const at = this.hold()
    if (!at) return
    const page = this.studio.board.page(at.file)
    if (wordsAt(page, page.node(at.key), at.part, at.isRow)?.key) this.act(`Plain ${this.said}`, plainWords)
    this.go()
  }

  // beside puts an open panel under the words and their bar, or over them, or to a side: they stay in sight.
  beside(panel) {
    const { canvas, at } = this
    const boxes = [rangeOf(canvas.viewOf(at.frame).el(at.key), at.part), canvas.layer.querySelector('.wording')].filter(Boolean).map((one) => one.getBoundingClientRect())
    const [left, top, right, bottom] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top)), Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom))]
    const { width, height } = panel.getBoundingClientRect()
    const [x, y] = [clamp((left + right - width) / 2, 6, innerWidth - width - 6), clamp(top, 6, Math.max(6, innerHeight - height - 6))]
    const fits = (spot) => spot.x >= 6 && spot.y >= 6 && spot.x + width <= innerWidth - 6 && spot.y + height <= innerHeight - 6
    const spot = [{ x, y: bottom + GAP }, { x, y: top - GAP - height }, { x: right + GAP, y }, { x: left - GAP - width, y }].find(fits) ?? { x, y }
    Object.assign(panel.style, { left: `${spot.x}px`, top: `${spot.y}px` })
  }

  // ---- where they lead

  get asking() {
    if (!this.panel) {
      this.panel = Object.assign(document.createElement('fd-popover'), { className: 'leading' })
      this.panel.setAttribute('role', 'dialog')
      this.panel.setAttribute('aria-label', 'Where these words lead')
      this.panel.addEventListener('close', () => this.go())
      this.panel.addEventListener('keydown', among)
      document.body.append(this.panel)
    }
    return this.panel
  }

  // ask shows the frames that the chosen words can lead to, and takes an address. Of a link it is about all of it.
  ask() {
    if (this.asking.opened) return this.asking.close()
    const { studio } = this
    const at = this.now && this.links(this.now) && this.hold()
    if (!at) return undefined
    const page = studio.board.page(at.file)
    const { link } = faceOf(page, page.node(at.key), at.part)
    if (link) at.part = { from: link.from, to: link.to }
    at.link = link?.address ?? null
    this.find = ''
    this.list()
    this.asking.open(this.canvas.layer.querySelector('.wording') ?? { x: 0, y: 0 })
    this.beside(this.asking)
    return this.asking.querySelector('fd-search').focus()
  }

  // lead has the words lead to an address, or nowhere: null.
  lead(address, title) {
    const { at, canvas } = this
    const how = { isPlain: isPlain(canvas.viewOf(at.frame).el(at.key)) }
    if (address !== at.link) this.act(address === null ? `Take the link off ${this.said}` : `Link ${this.said} to ${title}`, (...of) => linkWords(...of, address, how))
    this.asking.close()
  }

  list() {
    const { studio, at, find } = this
    const words = find.trim()
    const now = at.link && within(at.file, at.link)
    const frames = studio.board.frames.filter((frame) => !isHome(frame) && `${frame.title ?? ''} ${frame.id}`.toLowerCase().includes(words.toLowerCase()))
    const to = addressIn(words)
    const row = (i, icon, title, press, on = false) => html`<button type="button" class="row" data-tile tabindex=${stop(i)} aria-pressed=${on} @click=${press}><fd-icon name=${icon} size="14"></fd-icon><span>${title}</span></button>`
    const rows = [
      ...(to ? [{ id: 'to', icon: 'external-link', title: to, press: () => this.lead(to, to.replace(/^\w+:(\/\/)?/, '')) }] : []),
      ...frames.map((frame) => ({ id: frame.id, icon: 'frame', title: frame.title || frame.id, on: now === frame.file, press: () => this.lead(addressOf(at.file, frame.file), frame.title || frame.id) })),
      ...(at.link !== null && !words ? [{ id: 'none', icon: 'unlink', title: 'No link', press: () => this.lead(null) }] : []),
    ]
    render(
      html`<fd-search placeholder="A frame, or an address" .value=${live(find || (at.link && !studio.board.frames.some(({ file }) => file === now) ? at.link : ''))}
          @input=${({ detail }) => ((this.find = detail.value), this.list())} @change=${() => rows[0]?.press()}></fd-search>
        <div class="choices">${rows.length ? repeat(rows, ({ id }) => id, ({ icon, title, press, on }, i) => row(i, icon, title, press, on)) : html`<p class="fd-caption">No frame is called that.</p>`}</div>`,
      this.asking,
    )
  }

  // step takes the last step of these words back, or does it again, and goes on writing: where the step gave them an element
  // of their own, in the one around that.
  async step(back) {
    const { studio, canvas } = this
    const { stay, frame, key, end } = studio.editing
    const view = canvas.viewOf(frame)
    const el = view.el(key)
    const places = new Map([el, el.parentElement].map((one) => [view.keys.get(one), placeIn(one)]))
    end(false)
    this.waits = true
    try {
      await studio.undo(back)
    } finally {
      this.waits = false
    }
    studio.now()
    const { one } = studio
    const place = one?.frame.id === frame ? places.get(one.key) : null
    if (place) this.on(place, { ...stay, undone: stay.undone + (back ? 1 : -1) })
  }
}

// addressIn is the address that somebody means who types words, null for none.
function addressIn(words) {
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(words)) return words
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(words)) return `mailto:${words}`
  return /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(words) ? `https://${words}` : null
}
