// ask.js: a person points at things on the canvas, or draws a rough line around some, writes a line to each, and sends that to the
// Designer: one at a time, or all together. With the words go what the thing is, what component it is a copy of, how it looks, and
// a picture of its frame with the marks on it.
import { html, nothing, render, repeat, svg } from '../~kit/html.js'
import { pictureOf } from '../~kit/picture.js'
import { union } from '../~kit/snap.js'
import { ROOM } from '../ai/context.js'
import { lightBlob } from '../ai/look.js'
import { nameOf, outerOf, refOf } from '../doc/edit.js'
import { componentOf } from '../doc/home.js'
import { value, walk } from '../doc/markup.js'
import { tellComponent } from '../doc/telling.js'
import { clip } from '../doc/text.js'

const MOST = 12 // marks at a time
const PICTURES = 4 // frames of which a message has a picture
const INK = '#e2007a'
const AROUND = 80 // px of its frame that a picture shows around the marks

const LOOKS = ['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'line-height', 'padding', 'margin', 'gap', 'border-radius', 'border-top-width', 'box-shadow', 'display']
const PLAIN = /^(none|normal|auto|0px|rgba\(0, 0, 0, 0\)|0px 0px 0px 0px|block)$/
const isShown = (node) => node.type === 'element' && (!node.svg || node.tag === 'svg')

export class Asks {
  // sends gives the chat what goes with the next message, and answers once it has it.
  constructor(studio, popover, { sends = async () => {} } = {}) {
    this.studio = studio
    this.popover = popover
    this.sends = sends
    this.list = [] // {n, frame, key, path, words}: key for a thing on the frame, path for a line in the pixels of it
    this.at = null // the mark whose words are being written
    this.pen = null // the line that is being drawn: {frame, points}
    this.sent = null // the items of a message that the Designer has not begun to answer
    this.n = 0
    this.name = null // the board that they are on
    popover.addEventListener('close', () => {
      const { at } = this
      this.at = null
      if (at && !at.words.trim()) this.drop(at)
      this.studio.draw()
    })
  }

  // about is told which board is open: marks are of the one that they were made on.
  about(board) {
    const name = board?.name ?? null
    if (this.name === name) return
    Object.assign(this, { name, list: [], pen: null, sent: null, n: 0 })
    if (this.at) this.popover.close()
  }

  // begun is when the Designer begins to answer: what went with the message is there.
  begun() {
    this.sent = null
  }

  // ---- marking

  // down is a press on the canvas with this tool in hand: a click marks what is there, and a drag draws around it.
  down(canvas, event) {
    const spot = canvas.at(event)
    const { frame } = spot
    if (!frame) return canvas.drag(event, {})
    const local = ({ x, y }) => ({ x: Math.round(Math.min(Math.max(x - frame.x, 0), frame.width)), y: Math.round(Math.min(Math.max(y - frame.y, 0), frame.height)) })
    // The browser closes what floats when a press ends outside it: the card opens after that.
    const soon = (one) => setTimeout(() => this.studio.attempt(() => this.mark(one)))
    const done = () => {
      const path = this.pen?.points
      this.pen = null
      return path
    }
    return canvas.drag(event, {
      move: ({ start, to }) => {
        this.pen = { frame: frame.id, points: [...(this.pen?.points ?? [local(start)]), local(to)] }
        this.studio.draw('canvas')
      },
      drop: () => soon({ frame: frame.id, path: done() }),
      click: () => soon(canvas.item(spot)),
      cancel: done,
      pans: false,
    })
  }

  // mark adds one, or goes on with that which is there: of a thing, {frame, key}, or of what a line goes around, {frame, path}.
  mark({ frame, key = null, path = null }) {
    if (this.studio.covered) this.studio.reveal({ frame, key }) // a page lies over the canvas that it is to be on
    const had = !path && this.list.find((one) => one.frame === frame && one.key === key && !one.path)
    if (had) return this.open(had)
    if (this.list.length >= MOST) throw new Error(`Send these ${MOST} marks first`)
    this.n += 1
    const one = { n: this.n, frame, key, path, words: '' }
    this.list = [...this.list, one]
    return this.open(one)
  }

  drop(one) {
    this.list = this.list.filter((other) => other !== one)
    if (this.at === one) this.popover.close()
    if (!this.list.length) this.n = 0
    this.studio.draw()
  }

  clear() {
    Object.assign(this, { list: [], n: 0 })
    if (this.at) this.popover.close()
    this.studio.draw()
  }

  // boxOf is where a mark is on its frame, in the pixels of that; null where that is gone.
  boxOf({ frame: id, key, path }) {
    const { board, canvas } = this.studio
    const frame = board?.frame(id)
    if (!frame) return null
    if (path) return union(path.map(({ x, y }) => ({ x, y, width: 1, height: 1 })))
    return key ? (canvas.viewOf(id)?.box(key) ?? null) : { x: 0, y: 0, width: frame.width, height: frame.height }
  }

  nodeOf({ frame: id, key }) {
    const { board } = this.studio
    const page = board.page(board.frame(id).file)
    const node = key ? page?.node(key) : null
    return { page, node }
  }

  called(one) {
    const frame = this.studio.board.frame(one.frame)
    const title = frame.title || frame.id
    if (one.path) return `A part of ${title}`
    const { page, node } = this.nodeOf(one)
    return node ? `${nameOf(page, node)}, on ${title}` : title
  }

  // ---- the words

  open(one) {
    const box = this.boxOf(one)
    if (!box) return this.drop(one)
    if (this.at && this.at !== one && !this.at.words.trim()) this.list = this.list.filter((other) => other !== this.at)
    this.at = one
    this.studio.draw()
    this.card()
    const { canvas, board } = this.studio
    const frame = board.frame(one.frame)
    const { left, top } = canvas.el.getBoundingClientRect()
    const spot = canvas.stage.view(frame.x + box.x + box.width, frame.y + box.y)
    this.popover.open({ x: left + spot.x + 10, y: top + Math.max(spot.y, 8) }, { side: 'right', gap: 0 })
    return this.popover.querySelector('textarea')?.focus()
  }

  card() {
    const { at: one } = this
    const words = one.words.trim()
    const others = this.list.filter((other) => other !== one && other.words.trim()).length
    render(
      html`<textarea
          class="note fd-words"
          rows="1"
          maxlength="2000"
          aria-label=${`About ${this.called(one)}`}
          placeholder="What should change here?"
          .value=${one.words}
          @input=${(event) => ((one.words = event.target.value), this.card())}
          @keydown=${(event) => this.key(event)}
        ></textarea>
        <footer>
          <small>${one.n}. ${this.called(one)}</small>
          <span class="fd-spacer"></span>
          <button type="button" class="fd-tool" aria-label="Take the mark away" data-tip="Take the mark away" @click=${() => this.drop(one)}><fd-icon name="trash" size="14"></fd-icon></button>
          <button type="button" class="fd-key" data-size="small" data-variant=${others ? 'ghost' : 'primary'} ?disabled=${!words} data-tip="Send this one" @click=${() => this.send([one])}>Ask</button>
          ${others ? html`<button type="button" class="fd-key" data-size="small" data-variant="primary" ?disabled=${!words} data-keys="Ctrl Enter" @click=${() => this.send(this.list)}>Ask all ${others + 1}</button>` : nothing}
        </footer>`,
      this.popover,
    )
  }

  // key is one in the field: Enter keeps the words and goes on to the next mark, with Ctrl it sends them all.
  key(event) {
    event.stopPropagation()
    if (event.key === 'Escape') return this.popover.close()
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return undefined
    event.preventDefault()
    return event.metaKey || event.ctrlKey ? this.send(this.list) : this.popover.close()
  }

  // ---- over the canvas

  // draw is what lies over the frames: around each thing that is marked a line, or the one that was drawn, and its number.
  draw(canvas) {
    const { board } = this.studio
    if (!this.list.length && !this.pen) return nothing
    const lines = [...this.list, ...(this.pen ? [{ ...this.pen, path: this.pen.points }] : [])].filter(({ path, frame }) => path && board.frame(frame))
    const way = ({ frame: id, path }) => {
      const frame = board.frame(id)
      return path
        .map(({ x, y }, i) => {
          const at = canvas.stage.view(frame.x + x, frame.y + y)
          return `${i ? 'L' : 'M'}${at.x} ${at.y}`
        })
        .join('')
    }
    return html`${lines.length ? svg`<svg class="lines ask-lines">${lines.map((one) => svg`<path data-on d=${way(one)} />`)}</svg>` : nothing}${repeat(this.list, ({ n }) => n, (one) => this.sign(canvas, one))}`
  }

  sign(canvas, one) {
    const [frame, box] = [this.studio.board.frame(one.frame), this.boxOf(one)]
    if (!box) return nothing
    const spot = canvas.screen({ x: frame.x + box.x, y: frame.y + box.y, width: box.width, height: box.height })
    return html`${one.path ? nothing : html`<div class="ask-box" style=${`transform: translate(${spot.x}px, ${spot.y}px); width: ${spot.width}px; height: ${spot.height}px`}></div>`}
      <button type="button" class="ask-mark" aria-pressed=${this.at === one} aria-label=${`Mark ${one.n}: ${one.words.trim() || 'no words yet'}`} data-tip=${one.words.trim() || nothing} style=${`transform: translate(${spot.x - 11}px, ${spot.y - 11}px)`} @pointerdown=${(event) => event.stopPropagation()} @click=${() => this.studio.attempt(() => this.open(one))}>${one.n}</button>`
  }

  // bar says how many there are, with the key that sends them; null where there are none, or one is being written.
  bar() {
    const n = this.list.filter(({ words }) => words.trim()).length
    if (!n || this.at) return null
    return html`<div class="strip" role="status">
      <b class="ask-mark">${n}</b><span>${n === 1 ? 'Marked for the Designer' : 'Marks for the Designer'}</span>
      <button type="button" class="fd-key" data-size="small" data-variant="primary" @click=${() => this.send(this.list)}>${n === 1 ? 'Ask' : 'Ask all'}</button>
      <button type="button" class="fd-tool" aria-label="Take the marks away" data-tip="Take the marks away" @click=${() => this.clear()}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }

  // ---- sending

  // wordsOf is a mark as the message says it, so that it is understood also where nothing else goes along.
  wordsOf(one) {
    const { page, node } = this.nodeOf(one)
    const box = this.boxOf(one)
    const part = one.path ? `The part of ${one.frame} at ${Math.round(box.x)},${Math.round(box.y)}, ${Math.round(box.width)}×${Math.round(box.height)}` : null
    return `${part ?? (node ? `${refOf(page, node)} on ${one.frame}` : `The frame ${one.frame}`)}: ${one.words.trim()}`
  }

  // tellOf is what there is to know of a mark, in so many characters: what stands in it, or its component, its looks and its HTML.
  tellOf(one, room) {
    const { board, canvas } = this.studio
    const view = canvas.viewOf(one.frame)
    const { page, node } = this.nodeOf(one)
    if (!page || !view) return ''
    if (one.path) return clip(this.within(view, page, this.boxOf(one)), room)
    const of = node ?? page.body
    const [own, style, box] = [value(of, 'data-component'), view.style(of.key), view.box(of.key)]
    const looks = style ? LOOKS.map((name) => [name, style.getPropertyValue(name)]).filter(([, to]) => to && !PLAIN.test(to)).map(([name, to]) => `${name}: ${clip(to, 60)}`).join('; ') : ''
    const lines = [box && `${Math.round(box.width)}×${Math.round(box.height)} at ${Math.round(box.x)},${Math.round(box.y)}.`, looks, own && componentOf(board, own) && `A copy of the component ${clip(tellComponent(board, own), Math.floor(room / 2))}`, node && outerOf(page, node)]
    return clip(lines.filter(Boolean).join('\n'), room)
  }

  // within says what a line goes around: the outermost things whose middle is in it, or the smallest that its own middle is on, for a line
  // is drawn roughly.
  within(view, page, { x, y, width, height }) {
    const tell = (nodes) => nodes.slice(0, 8).map((node) => `${refOf(page, node)} (${nameOf(page, node)})`).join(', ')
    const seen = [...walk(page.body)].filter((node) => node !== page.body && isShown(node)).map((node) => ({ node, at: view.box(node.key) })).filter(({ at }) => at)
    const has = (box, mx, my) => mx >= box.x && mx <= box.x + box.width && my >= box.y && my <= box.y + box.height
    const all = seen.filter(({ at }) => has({ x, y, width, height }, at.x + at.width / 2, at.y + at.height / 2)).map(({ node }) => node)
    const tops = all.filter((node) => !all.includes(node.parent))
    if (tops.length) return `In it: ${tell(tops)}`
    const under = seen.filter(({ at }) => has(at, x + width / 2, y + height / 2)).at(-1)
    return under ? `It lies over ${tell([under.node])}` : 'Nothing stands in it.'
  }

  // shot is a picture of the part of a frame that has the marks, with them on it.
  async shot(id, marks) {
    const { board, canvas } = this.studio
    const frame = board.frame(id)
    const boxes = marks.map((one) => this.boxOf(one))
    const all = union(boxes)
    const [x, y] = [all.x, all.y].map((n) => Math.max(0, Math.floor(n - AROUND)))
    const box = { x, y, width: Math.min(frame.width, all.x + all.width + AROUND) - x, height: Math.min(frame.height, all.y + all.height + AROUND) - y }
    const picture = await pictureOf(canvas.viewOf(id).view, { box, scale: Math.min(2, 1560 / Math.max(box.width, box.height)) })
    const by = picture.width / box.width
    const to = (point) => [(point.x - x) * by, (point.y - y) * by]
    const pen = picture.getContext('2d')
    pen.setTransform(1, 0, 0, 1, 0, 0) // it was drawn in the pixels of the frame
    Object.assign(pen, { strokeStyle: INK, lineWidth: 3, lineJoin: 'round', font: '600 18px system-ui, sans-serif', textAlign: 'center', textBaseline: 'middle' })
    marks.forEach(({ path, turn }, i) => {
      pen.beginPath()
      if (path) path.forEach((point, n) => (n ? pen.lineTo(...to(point)) : pen.moveTo(...to(point))))
      else pen.rect(...to(boxes[i]), boxes[i].width * by, boxes[i].height * by)
      pen.stroke()
      const [left, top] = to(boxes[i]).map((n) => Math.max(15, n))
      pen.beginPath()
      pen.arc(left, top, 14, 0, Math.PI * 2)
      pen.fillStyle = INK
      pen.fill()
      pen.fillStyle = '#ffffff'
      pen.fillText(String(turn), left, top + 1)
    })
    return lightBlob(picture)
  }

  // itemsOf is what goes along, a thing for each frame: what is known of its marks, and the picture.
  itemsOf(marks) {
    const room = Math.floor(ROOM / marks.length) - 60
    return Promise.all(
      [...Map.groupBy(marks, ({ frame }) => frame)].slice(0, 7).map(async ([id, all], i) => {
        const frame = this.studio.board.frame(id)
        const image = i < PICTURES ? await this.shot(id, all).catch(() => null) : null // one that is out of sight has none
        const text = `Marked on ${id} (${frame.file}, ${frame.width}×${frame.height})${image ? ', by their numbers on the picture' : ''}:\n${all.map((one) => `${one.turn}. ${this.tellOf(one, room)}`).join('\n')}`
        return { id: `asked ${id}`.slice(0, 120), title: all.length === 1 ? clip(this.called(all[0]), 60) : `${all.length} marks on ${clip(frame.title || id, 40)}`, icon: 'sparkles', text, ...(image && { image }) }
      }),
    )
  }

  // send hands marks to the Designer, in the person's name. While it still answers, the words wait in its composer.
  send(marks) {
    const { studio } = this
    const chosen = marks.filter((one) => one.words.trim() && this.boxOf(one))
    if (!chosen.length) return undefined
    const list = chosen.map((one, i) => ({ ...one, turn: i + 1 }))
    const text = list.length === 1 ? this.wordsOf(list[0]) : `On the board ${studio.board.name}:\n${list.map((one) => `${one.turn}. ${this.wordsOf(one)}`).join('\n')}`
    return studio.attempt(async () => {
      this.sent = await this.itemsOf(list)
      await this.sends()
      await studio.bridge.chat.send({ chat: 'designer', text })
      // A mark goes once its words are on their way.
      this.list = this.list.filter((one) => !chosen.includes(one))
      if (!this.list.length) this.n = 0
      if (this.at) this.popover.close()
      studio.draw()
    })
  }
}
