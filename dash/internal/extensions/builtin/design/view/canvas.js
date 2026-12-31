// canvas.js: the board as a surface: every frame where it stands, and over them what a person sees of what
// they do: what the pointer is on, what is picked, the guides of a drag. The frames are pictures (frame.js);
// one surface over them all takes every press and says what is under it.
import { html, keyed, nothing, render, repeat, svg } from '../~kit/html.js'
import { sizing, turning } from '../~kit/cursor.js'
import { distances, inside as holds, middle, touch, union } from '../~kit/snap.js'
import { stage } from '../~kit/stage.js'
import { calledFrame } from '../doc/components.js'
import { isLocked, linksOf, nameOf } from '../doc/edit.js'
import { isHome } from '../doc/framing.js'
import { calledGuise } from '../doc/guise.js'
import { ownOf, turned } from '../doc/lean.js'
import { elements, inside, isText } from '../doc/markup.js'
import { notesOf } from '../doc/notes.js'
import { grounds, names } from './areas.js'
import { cells } from './cells.js'
import { Chosen } from './chosen.js'
import { columns } from './columns.js'
import { hug } from './commands.js'
import { callFrame } from './copies.js'
import { leadsTo } from './frame.js'
import { draw, link, marquee, move, moveFrames, pinNote, resize, resizeFrames, resizeSection } from './gestures.js'
import { insides, isOver } from './insides.js'
import { Kept, SMALL } from './kept.js'
import { pins } from './pins.js'
import { guides, point, rulers } from './rulers.js'
import { slots } from './slots.js'
import { sameItem, tops } from './studio.js'
import { canTurn, turn } from './turning.js'
import { editWords } from './words.js'

const FAR = 4 // px a press moves before it is a drag
const EDGE = 28 // px from the edge of the view where a drag pans it
const SIDES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']
const CORNERS = SIDES.slice(4)
const NAME = 22 // px that a frame's name is high over it
const LEAST = 12 // px in which a name can still be read
const SHORT = 120 // px that the name of a small frame may take, where nothing is beside it
const APART = 100 // px of the board: names no further up or down than this may stand beside each other

const make = (name) => Object.assign(document.createElement('div'), { className: name })
const onBoard = (frame, box) => box && { ...box, x: box.x + frame.x, y: box.y + frame.y }
const round = (n) => Math.round(n * 10) / 10
// titled is a name at the corner of an outline. It reads straight, however that leans.
const titled = (words, { turn: by }) => html`<span class="name" style=${by ? `transform: rotate(${-by}deg)` : nothing}>${words}</span>`
const css = ({ x, y, width, height, turn: by }) => `transform: translate(${x}px, ${y}px)${by ? ` rotate(${by}deg)` : ''}; width: ${width}px; height: ${height}px`

const rooms = new WeakMap() // a board's frames -> Map(a frame's id -> what is free over it)
// roomOver is how much of the board is free over a frame, up to the next one there or to the edge of the section it stands in: the
// room its name has.
export function roomOver(frames, { id }, areas = []) {
  if (!rooms.has(frames)) {
    const edge = (one) => areas.filter((area) => holds(area, middle(one)) && area.y <= one.y).map((area) => one.y - area.y)
    const free = (one) => edge(one).concat(frames.filter((other) => other.y < one.y && other.x < one.x + one.width && other.x + other.width > one.x).map((other) => Math.max(0, one.y - other.y - other.height)))
    rooms.set(frames, new Map(frames.map((one) => [one.id, Math.min(...free(one))])))
  }
  return rooms.get(frames).get(id)
}

const lengths = new WeakMap() // as rooms: how far a name may go on beside a frame
// roomBeside is how far it is from the left of a frame to that of the next one beside it, or beside its name: the room that the
// name of a small frame has.
export function roomBeside(frames, { id }) {
  if (!lengths.has(frames)) {
    const next = (one) => frames.filter((other) => other.x > one.x && other.y < one.y + APART && other.y + other.height > one.y - APART).map((other) => other.x - one.x)
    lengths.set(frames, new Map(frames.map((one) => [one.id, Math.min(...next(one))])))
  }
  return lengths.get(frames).get(id)
}

// named is the place of a frame with the name over it, and with what stands beside that: about as long as the
// words are, however far out the board is seen from.
export function named(frame, zoom, beside = '') {
  const long = (calledFrame(frame).length + beside.length) * 7 + 40
  return { x: frame.x, y: frame.y - NAME / zoom, width: Math.max(frame.width, long / zoom), height: frame.height + NAME / zoom }
}

export class Canvas {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.floor = make('floor') // the sections, under the frames
    this.world = make('world')
    this.surface = make('surface')
    this.layer = make('over')
    el.replaceChildren(this.floor, this.world, this.surface, this.layer)
    this.kept = new Kept(studio, this.world) // the frames that are drawn
    // The frames' names stand over them.
    this.stage = stage(el, this.world, { least: 0.02, most: 32, padding: 64, head: NAME, about: () => this.around(), changed: (_, glides) => this.moved(glides) })
    this.surface.addEventListener('pointerdown', (event) => this.down(event))
    this.surface.addEventListener('pointermove', (event) => this.hover(event))
    this.surface.addEventListener('pointerleave', () => this.over(null))
    this.chosen = new Chosen(this) // the bar over words that are chosen while they are written
    this.pointed = null // where the pointer is, in the pixels of the view
    this.asked = null // what a handle inside what is picked is asked the value of (insides.js)
    el.addEventListener('pointermove', (event) => this.goes(event))
    el.addEventListener('pointerleave', () => this.goes(null))
    el.addEventListener('dblclick', (event) => this.twice(event))
    el.addEventListener('contextmenu', (event) => this.menu(event))
    el.addEventListener('scroll', (event) => this.scrolled(event.target), true)
    new ResizeObserver(() => studio.draw()).observe(el)
  }

  // scrolled is told that the browser scrolled the canvas, or what lies over it, to something that has the focus now, such as a note
  // out of sight. Only one of them would be elsewhere then: all of it goes there instead.
  scrolled(el) {
    const { scrollLeft: left, scrollTop: top } = el
    if ((el !== this.el && el !== this.layer) || (!left && !top)) return
    Object.assign(el, { scrollLeft: 0, scrollTop: 0 })
    this.stage.set({ x: this.stage.at.x - left, y: this.stage.at.y - top })
  }

  // moved is told that the surface panned or zoomed. While it does, the frames move as pictures; at rest they
  // are drawn sharp. Where it goes somewhere by itself (glides) their names and outlines go along, picture by picture.
  moved(glides) {
    this.world.style.willChange = 'transform'
    clearTimeout(this.resting)
    this.resting = setTimeout(() => {
      this.resting = 0
      this.world.style.willChange = ''
      this.studio.draw('canvas') // what was not drawn on the way
    }, 160)
    if (glides) this.studio.now()
    else this.studio.draw('canvas')
    this.onmoved?.(this.stage.at)
  }

  // ---- the frames

  draw() {
    const { board, placed, covered } = this.studio
    // Under another page (book.js) nobody sees them: who measures one asks for its view, which draws it.
    if (covered) return
    this.kept.draw(board ? placed : [], { seen: this.stage.seen(), zoom: this.stage.at.zoom, moves: !!this.resting })
    this.drawOver()
  }

  // waiting says that some of the frames are still to be drawn. viewOf, usesOf and hostOf are those of kept.js.
  get waiting() {
    return this.kept.waiting
  }
  viewOf(id, guise = undefined) {
    return this.kept.viewOf(id, guise)
  }
  usesOf(id) {
    return this.kept.usesOf(id)
  }
  hostOf(id) {
    return this.kept.hostOf(id)
  }

  // ---- where things are

  frameAt(p) {
    return this.studio.placed.findLast((frame) => holds(frame, p)) ?? null
  }

  // areaAt is the section whose ground is at a point: the smallest, for one may stand in another.
  areaAt(p) {
    const all = this.studio.areas.filter((one) => holds(one, p))
    return all.sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
  }

  // isSmall says that a frame is drawn too small to point at something in it. Far out it is the frames that a
  // person picks and moves.
  isSmall({ width, height }) {
    return Math.max(width, height) * this.stage.at.zoom < SMALL
  }

  // at says what is under the pointer: the place on the board, the frame, and the keys of its elements, the
  // one in front first.
  at(event) {
    const p = this.stage.world(event)
    const frame = this.frameAt(p)
    const viewOf = (id) => this.viewOf(id)
    const isNear = !!frame && !this.isSmall(frame)
    return {
      p,
      frame,
      area: frame ? null : this.areaAt(p),
      // One that is too small to point into is drawn only for who asks.
      get view() {
        return frame && viewOf(frame.id)
      },
      keys: isNear && this.studio.board.page(frame.file) ? this.viewOf(frame.id).under(event.clientX, event.clientY) : [],
    }
  }

  // item is what a press on a spot picks: the innermost element there that is not locked, a text or a drawing
  // whole; the frame itself on its bare ground, and a section on its own; null beside them.
  item(spot) {
    const { frame, area, keys } = spot
    if (!frame) return area && { frame: null, key: null, section: area.id }
    const none = { frame: frame.id, key: null }
    if (!keys.length) return none
    const { page } = spot.view
    const node = keys.map((key) => page.node(key)).find((one) => one && !isLocked(one))
    if (!node || node === page.root || /^(html|body)$/.test(node.tag)) return none
    let whole = node
    for (let up = node; up?.type === 'element'; up = up.parent) if (up.tag === 'svg' || (isText(page.text, up) && !/^(html|body)$/.test(up.tag))) whole = up
    return { frame: frame.id, key: whole.key }
  }

  // screen is a box of the board in the pixels of the view. One that leans is turned about its middle.
  screen({ x, y, width, height, turn: by }) {
    const { zoom } = this.stage.at
    const size = { width: width * zoom, height: height * zoom }
    if (!by) return { ...this.stage.view(x, y), ...size }
    const at = this.stage.view(x + width / 2, y + height / 2)
    return { x: at.x - size.width / 2, y: at.y - size.height / 2, ...size, turn: by }
  }

  // boxOf is where an item is on the board: a frame, or an element of one, with the box around it. ownOf is its own box, which
  // leans as it does (doc/lean.js): what is drawn around it.
  boxOf({ frame: id, key, section }) {
    if (section) return this.studio.areas.find((one) => one.id === section) ?? null
    const frame = this.studio.board?.frame(id)
    return frame && key ? onBoard(frame, this.viewOf(id)?.box(key)) : frame
  }

  ownOf({ frame: id, key, section }) {
    if (section) return this.boxOf({ section })
    const frame = this.studio.board?.frame(id)
    const view = frame && key ? this.viewOf(id) : null
    return frame && key ? onBoard(frame, view && ownOf(view, key)) : frame
  }

  // around is the box around all that is picked.
  around() {
    return union(this.studio.picked.map((item) => this.boxOf(item)))
  }

  // show brings something into view. What was made just now, fresh, comes in whole, but no view changes its size for it where
  // it shows already.
  show(item, { fresh = false, ...options } = {}) {
    this.studio.toPage(this.studio.pageOfItem(item), { back: false, lets: false })
    const box = this.boxOf(item)
    if (!box) return
    const seen = this.stage.seen()
    if (fresh && (box.width > seen.width || box.height > seen.height) && holds(seen, { x: box.x + box.width / 2, y: box.y + box.height / 2 })) return
    this.stage.show(box, fresh ? { near: true } : options)
  }

  // look goes to something to work on it: at its own size, or whole where it is larger than the view, unless it is seen as near.
  look(item) {
    this.studio.toPage(this.studio.pageOfItem(item), { back: false, lets: false })
    const box = this.boxOf(item)
    if (!box) return
    const { width, height } = this.stage.seen()
    if (this.stage.at.zoom < 1 && width > box.width * 2 && height > box.height * 2) this.fit([box])
    else this.show(item)
  }

  fit(boxes = [...this.studio.placed, ...this.studio.areas], options) {
    this.stage.fit(union(boxes), options)
  }

  // back takes the view to a place that was kept, or else shows the whole board.
  back(place) {
    if (!this.stage.back(place, { all: union([...this.studio.placed, ...this.studio.areas]) })) this.fit(undefined, { smooth: false })
  }

  // ---- the pointer

  hover(event) {
    const { studio } = this
    if (event.buttons || studio.gesture || studio.editing) return
    this.alt = event.altKey
    this.pointer = event
    this.looking ||= requestAnimationFrame(() => {
      this.looking = 0
      if (this.pointer && !studio.gesture) this.over(this.item(this.at(this.pointer)))
    })
  }

  // goes is told wherever the pointer goes on the canvas, over what lies on the frames as well; null when it leaves.
  goes(event) {
    point(this, event)
    const { left, top } = this.el.getBoundingClientRect()
    this.pointed = event && { x: event.clientX - left, y: event.clientY - top }
    if (isOver(this) !== this.within) this.studio.draw('canvas')
  }

  over(item) {
    if (!item) this.pointer = null
    const { studio } = this
    if (sameItem(item, studio.over) && this.alt === this.said) return
    this.said = this.alt
    studio.over = item
    studio.draw('all')
  }

  down(event) {
    const { studio, stage: surface } = this
    this.pressed = null
    this.el.focus({ preventScroll: true })
    if (event.button === 2 && studio.board) {
      const item = this.item(this.at(event))
      const within = item && studio.picked.some((p) => this.contains(p, item))
      if (!within) studio.pick(item ? [item] : [])
      return
    }
    if (event.button !== 0 || !studio.board) return
    const { tool } = studio
    if (tool === 'hand') return surface.drag(event)
    if (studio.readOnly && tool !== 'move') return
    if (tool === 'note') return pinNote(this, event)
    if (tool === 'ask') return studio.asks.down(this, event)
    if (tool !== 'move') return draw(this, event, tool)

    const spot = this.at(event)
    const item = this.item(spot)
    const held = !!item && studio.picked.some((p) => this.contains(p, item))
    // With Shift a click adds to what is picked or takes from it. A drag on what is picked keeps to one side then, and
    // any other adds what it goes over. With Ctrl a drag picks what it goes over from wherever it begins.
    const click = event.shiftKey ? () => item && studio.toggle(item) : () => studio.pick(item ? [item] : [])
    if (item?.section && held && !event.ctrlKey && !event.metaKey) return moveFrames(this, event, { click })
    if (event.ctrlKey || event.metaKey || !item || item.section || (event.shiftKey && !held)) return marquee(this, event, item, { ...(event.shiftKey && { had: studio.picked }), click })
    if (!item.key) {
      const small = this.isSmall(spot.frame)
      if (small && !held) studio.pick([item])
      return held || small ? moveFrames(this, event, { click }) : marquee(this, event, item, { click })
    }
    if (!held) studio.pick([item])
    // The frame is picked and the press is on something in it: that is what moves.
    else if (studio.picked.some((p) => p.frame === item.frame && !p.key)) return moveFrames(this, event, { click })
    return move(this, event, { click })
  }

  // contains says that one item is, or holds, another.
  contains(outer, item) {
    if (outer.section || item.section) return outer.section === item.section
    if (outer.frame !== item.frame) return false
    if (!outer.key || !item.key) return !outer.key
    const page = this.studio.board.page(this.studio.board.frame(item.frame).file)
    const [a, b] = [page.node(item.key), page.node(outer.key)]
    return !!a && !!b && inside(a, b)
  }

  // twice is a double click. A press has the canvas take the pointer, so this comes to it from wherever it was, also from a
  // tile of the assets and from a guide; pressed says on what. Two quick presses of those are two presses.
  twice(event) {
    const { studio, pressed } = this
    if (studio.tool !== 'move' || (event.target !== this.el && event.target !== this.surface)) return undefined
    const frame = pressed ? null : this.frameAt(this.stage.world(event))
    if (frame && this.isSmall(frame)) return this.fit([frame])
    if (studio.readOnly) return undefined
    if (pressed?.label) return this.rename(pressed.label)
    if (pressed?.side) return studio.attempt(() => hug(studio, pressed.side))
    if (pressed) return undefined
    const { one } = studio
    return one && this.into(one, event)
  }

  // into goes into what is picked: another picture or icon in its place, or its words.
  into(item, event = null, options) {
    if (item.node.tag === 'img') return this.onpicture?.(item)
    if (item.node.tag === 'svg') return this.onswap?.()
    return this.words(item, event, options)
  }

  words(item, event = null, options) {
    editWords(this, item, event, options)
  }

  menu(event) {
    event.preventDefault()
    this.onmenu?.(event)
  }

  // drag follows the pointer from a press: move is called once a picture with how far it went on the board,
  // drop when it is let go, click when it never moved, cancel on Escape. At the edge of the view it pans it.
  drag(event, { begin, move: go, drop, click, cancel, cursor = '', pans: atEdge = true }) {
    event.preventDefault()
    const { board } = this.studio
    if (board) board.hand = true
    const start = this.stage.world(event)
    const keys = { shift: event.shiftKey, alt: event.altKey, free: event.ctrlKey || event.metaKey }
    const listening = new AbortController()
    const { signal } = listening
    let last = event
    let far = false
    let frame = 0
    const step = () => {
      frame = 0
      const pans = atEdge && this.reach(last)
      const to = this.stage.world(last)
      go?.({ x: to.x - start.x, y: to.y - start.y, start, to, event: last, ...keys })
      this.studio.now()
      if (pans) frame = requestAnimationFrame(step)
    }
    const soon = () => (frame ||= requestAnimationFrame(step))
    const end = () => {
      listening.abort()
      cancelAnimationFrame(frame)
      this.el.style.cursor = ''
      if (board) board.hand = false
      this.studio.gesture = null
      this.studio.draw()
    }
    const stop = () => {
      end()
      cancel?.()
      this.studio.board?.show(null)
    }
    const mods = (e) => Object.assign(keys, { shift: e.shiftKey, alt: e.altKey, free: e.ctrlKey || e.metaKey })
    this.el.setPointerCapture(event.pointerId)
    if (cursor) this.el.style.cursor = cursor
    this.el.addEventListener('pointermove', (e) => {
      last = e
      mods(e)
      if (!far && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < FAR) return
      if (!far) {
        far = true
        this.studio.over = null
        this.studio.now() // the panes show the thing as it is, not as it looks while it is carried
        begin?.()
      }
      soon()
    }, { signal })
    this.el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== event.pointerId) return
      if (!far) {
        end()
        return click?.(e)
      }
      last = e
      // The frame it still waits for would go on after the end.
      const waits = frame
      cancelAnimationFrame(frame)
      try {
        if (waits) step()
      } finally {
        end()
      }
      this.studio.attempt(() => drop?.())
    }, { signal })
    this.el.addEventListener('pointercancel', stop, { signal })
    window.addEventListener('keydown', (e) => {
      mods(e)
      if (e.key === 'Escape') stop()
      else if (far) soon()
      e.preventDefault()
      e.stopPropagation()
    }, { signal, capture: true })
    window.addEventListener('keyup', (e) => {
      mods(e)
      if (far) soon()
    }, { signal, capture: true })
  }

  // covers says that the pointer is over the canvas, not over a pane.
  covers({ clientX, clientY }) {
    const { left, right, top, bottom } = this.el.getBoundingClientRect()
    return clientX > left && clientX < right && clientY > top && clientY < bottom
  }

  // reach pans the view while a drag is at its edge, and says whether it did.
  reach({ clientX, clientY }) {
    const box = this.el.getBoundingClientRect()
    const by = (at, from, to) => (at < from + EDGE ? Math.min(EDGE, from + EDGE - at) : at > to - EDGE ? -Math.min(EDGE, at - to + EDGE) : 0) / 2
    const [x, y] = [by(clientX, box.left, box.right), by(clientY, box.top, box.bottom)]
    if (!x && !y) return false
    const { at } = this.stage
    this.stage.set({ x: at.x + x, y: at.y + y })
    return true
  }

  // ---- what lies over the frames

  drawOver() {
    const { studio } = this
    const { board, gesture, editing, tool } = studio
    this.el.dataset.tool = tool
    this.el.toggleAttribute('data-editing', !!editing)
    if (!board) {
      for (const layer of [this.floor, this.layer]) render(nothing, layer)
      return
    }
    this.within = isOver(this)
    const seen = this.stage.seen()
    if (this.floor) render(grounds(this), this.floor)
    const frames = studio.placed.filter((frame) => touch({ ...frame, y: frame.y - 40 / this.stage.at.zoom, height: frame.height + 40 / this.stage.at.zoom }, seen))
    render(
      html`
        ${studio.grids ? columns(this, frames) : nothing}
        ${names(this)}
        ${repeat(frames, (frame) => frame.id, (frame) => this.label(frame))}
        ${studio.links ? this.links(frames) : nothing}
        ${studio.rulers ? guides(this, frames) : nothing}
        ${gesture || editing || !studio.over || studio.over.section || studio.isPicked(studio.over) ? nothing : this.outline(studio.over, 'hover')}
        ${repeat(studio.marks, (mark) => mark.id, (mark) => this.mark(mark))}
        ${editing || this.chosen.at ? this.outline(editing ?? this.chosen.at, 'words') : this.picks()}
        ${slots(this)}
        ${editing ? nothing : cells(this)}
        ${gesture ? this.guides(gesture) : this.alt ? this.distances() : nothing}
        ${this.notes(frames)}
        ${studio.asks?.draw(this) ?? nothing}
        ${gesture || editing ? nothing : frames.map((frame) => this.hint(frame))}
        ${studio.rulers ? rulers(this) : nothing}
        ${this.chosen.draw()}
      `,
      this.layer,
    )
  }

  // marksOf is what else stands beside a frame's name. The page sets it (source.js).
  marksOf() {
    return nothing
  }

  // hint says over an empty frame how to begin, and over one without its page which that is.
  hint(frame) {
    const page = this.studio.board.page(frame.file)
    const spot = this.screen(frame)
    if (page ? elements(page.body).length || spot.width < 150 || spot.height < 120 : spot.width < 110 || spot.height < 40) return nothing
    const words = page ? html`Nothing here yet. Draw with <kbd>R</kbd> or <kbd>T</kbd>, bring in a part from Assets, or ask the Designer.` : `${frame.file} is not there`
    return html`<div class="hint" style=${css(spot)}><p>${words}</p></div>`
  }

  // label is a frame's name over it. Far out, where the next frame is close above, it gets smaller and then
  // goes; the one of a frame that is picked, under the pointer or just changed by an AI is always read whole, over
  // all else.
  label(frame) {
    const { studio } = this
    const { x, y, width, height } = this.screen(frame)
    const item = { frame: frame.id, key: null }
    const on = studio.isPicked(item)
    const mark = studio.marks.find((one) => sameItem(one, item))
    const title = calledFrame(frame)
    const guise = studio.guiseOf(frame.file)
    if (this.renaming === frame.id) {
      const end = (keep) => (event) => {
        if (this.renaming !== frame.id) return
        this.renaming = null
        if (keep) studio.attempt(() => callFrame(studio, frame, event.target.value))
        studio.draw()
        this.el.focus({ preventScroll: true })
      }
      return html`<div class="label" style="transform: translate(${x}px, ${y - 26}px)">
        <input aria-label="The frame's name" maxlength="80" .value=${title} style="width: ${Math.max(120, title.length * 8)}px" @blur=${end(true)} @keydown=${(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') end(true)(event)
          if (event.key === 'Escape') end(false)(event)
        }} />
      </div>`
    }
    const over = sameItem(studio.over, item) || !!mark
    const room = roomOver(studio.placed, frame, studio.areas) * this.stage.at.zoom
    if (!on && !over && room < LEAST) return nothing
    const high = on || over || room > NAME + 2 ? NAME : Math.min(NAME, Math.floor(room))
    // The size of what is picked stands at its foot (picks): of one whose foot is out of sight, here.
    const sized = on && studio.picked.length === 1 && y + height + NAME > this.el.clientHeight
    return html`<div class="label" ?data-on=${on} ?data-over=${over} ?data-tight=${high < 16} style="transform: translate(${x}px, ${y - high - (room > NAME + 2 ? 2 : 0)}px); height: ${high}px; max-width: ${on || over || guise ? 'none' : `${Math.max(width, 28, Math.min(SHORT, roomBeside(studio.placed, frame) * this.stage.at.zoom - 8))}px`}">
      <button
        type="button"
        aria-pressed=${on}
        @pointerdown=${(event) => this.pressLabel(event, frame)}
        @click=${(event) => event.detail === 0 && studio.pick([item], { show: true })}
        @pointerenter=${() => this.over(item)}
        @pointerleave=${() => this.over(null)}
      >
        ${studio.board.start?.id === frame.id ? html`<fd-icon name="play" size="11"></fd-icon>` : isHome(frame) ? html`<fd-icon name="component" size="12"></fd-icon>` : nothing}
        <span>${title}</span>
        ${guise ? html`<small>${calledGuise(guise)}</small>` : nothing}
        ${sized ? html`<small>${frame.width} × ${frame.height}</small>` : nothing}
      </button>
      ${this.marksOf(frame)}
      ${mark ? keyed(mark.id, html`<b class="by">${mark.by}</b>`) : nothing}
    </div>`
  }

  rename(id) {
    if (this.studio.readOnly) return
    this.renaming = id
    this.studio.now()
    const input = this.layer.querySelector('.label > input')
    input?.focus()
    input?.select()
  }

  // pressArea is a press on the name of a section, and pressLabel on that of a frame.
  pressArea(event, { id }) {
    this.pressName(event, { frame: null, key: null, section: id }, `section ${id}`)
  }

  pressLabel(event, { id }) {
    this.pressName(event, { frame: id, key: null }, id)
  }

  pressName(event, item, label) {
    if (event.button !== 0) return
    const { studio } = this
    this.pressed = { label }
    this.el.focus({ preventScroll: true })
    if (event.shiftKey) return studio.toggle(item)
    if (!studio.isPicked(item)) studio.pick([item])
    moveFrames(this, event, { click: () => studio.pick([item]) })
  }

  outline(item, kind) {
    const box = this.ownOf(item)
    if (!box) return nothing
    const page = kind === 'hover' && item.key ? this.studio.board.page(this.studio.board.frame(item.frame).file) : null
    const node = page?.node(item.key)
    return html`<div class="outline" data-kind=${kind} style=${css(this.screen(box))}>${page ? titled(node ? nameOf(page, node) : '', box) : nothing}</div>`
  }

  // picks draws the outlines of what is picked, and the handles that change its size.
  picks() {
    const { studio } = this
    const { picked, gesture } = studio
    if (!picked.length) return nothing
    const boxes = picked.map((item) => this.ownOf(item))
    const around = this.around()
    if (!around) return nothing
    // The handles of one thing lean as it does.
    const alone = picked.length === 1
    const all = alone ? boxes[0] : around
    const [spot, below] = [this.screen(all), this.screen(around)]
    const locked = studio.items.some(({ node }) => isLocked(node))
    // Frames are sized together, and so are the things of one page.
    const together = (alone && studio.sections.length === 1) || studio.frames.length === picked.length || (studio.items.length === picked.length && picked.every(({ frame }) => frame === picked[0].frame))
    const sized = together && !locked && !studio.readOnly && studio.tool === 'move' && !gesture?.carries
    const small = { x: spot.width < 26, y: spot.height < 26 }
    const [centre, out] = [middle(spot), turned({ x: spot.width / 2, y: 0 }, spot.turn ?? 0)]
    const right = { x: centre.x + out.x, y: centre.y + out.y }
    return html`
      ${boxes.map((box, i) => (box ? html`<div class="outline" data-kind=${picked[i].key ? 'picked' : 'frame'} style=${css(this.screen(box))}></div>` : nothing))}
      ${alone ? nothing : html`<div class="outline" data-kind="all" style=${css(spot)}></div>`}
      ${pins(this)}
      ${insides(this)}
      ${sized && Math.max(spot.width, spot.height) >= 8
        ? html`<div class="handles" ?data-low=${small.y} ?data-narrow=${small.x} style=${css(spot)}>
            ${canTurn(studio) ? CORNERS.map((side) => html`<i data-turn=${side} style="cursor: ${turning(side, all.turn)}" @pointerdown=${(event) => this.press(event, { turn: side }, () => turn(this, event, side))}></i>`) : nothing}
            ${SIDES.map((side) => html`<i data-side=${side} style=${all.turn ? `cursor: ${sizing(side, all.turn)}` : nothing} @pointerdown=${(event) => this.press(event, { side }, () => this.size(event, side))}></i>`)}
          </div>`
        : nothing}
      ${sized && alone && studio.links && picked[0].key ? html`<i class="link-from" style="transform: translate(${right.x}px, ${right.y}px)" data-tip="Drag to a frame to link it" @pointerdown=${(event) => link(this, event, studio.one)}></i>` : nothing}
      ${gesture?.carries ? nothing : html`<div class="size" style="transform: translate(${below.x + below.width / 2}px, ${below.y + below.height + (sized && small.y ? 13 : 7)}px)"><span>${locked ? html`<fd-icon name="lock" size="10"></fd-icon>` : nothing}${gesture?.turns === undefined ? `${round(all.width)} × ${round(all.height)}` : `${gesture.turns}°`}</span></div>`}
    `
  }

  // through is a press on an edge of what is picked that did not pull it: it means what lies there, when that is another
  // thing. Right at the line it may be the first of two presses, which fit the thing to what it holds.
  through(event) {
    const { studio } = this
    const item = this.item(this.at(event))
    if (!item?.key || studio.picked.some((p) => this.contains(item, p))) return undefined
    if (event.shiftKey) return studio.toggle(item)
    if (event.ctrlKey || event.metaKey) return studio.pick([item])
    const box = studio.picked.length === 1 ? this.ownOf(studio.picked[0]) : this.around()
    const [p, centre] = [this.stage.world(event), middle(box)]
    const { x, y } = turned({ x: p.x - centre.x, y: p.y - centre.y }, -(box.turn ?? 0))
    const off = Math.max(Math.abs(x) - box.width / 2, Math.abs(y) - box.height / 2) * this.stage.at.zoom
    return off > 2 && studio.pick([item])
  }

  // press is one on a handle of what is picked: work is what it begins.
  press(event, on, work) {
    if (event.button !== 0) return
    event.stopPropagation()
    this.pressed = on
    this.el.focus({ preventScroll: true })
    work()
  }

  size(event, side) {
    const { studio } = this
    if (studio.sections.length) resizeSection(this, event, studio.sections[0], side)
    else if (studio.items.length) resize(this, event, tops(studio.items), side)
    else resizeFrames(this, event, studio.frames, side)
  }

  // guides draws what a drag shows: {lines, gaps, box, line, into, words, from, tag}.
  guides({ lines = [], gaps = [], box, line, into, words, from, tag }) {
    const bar = ({ axis, at, from: a, to: b }) => {
      const one = this.stage.view(axis === 'x' ? at : a, axis === 'x' ? a : at)
      const { zoom } = this.stage.at
      return html`<div class="guide" style=${css({ ...one, width: axis === 'x' ? 1 : (b - a) * zoom, height: axis === 'x' ? (b - a) * zoom : 1 })}></div>`
    }
    return html`
      ${into ? html`<div class="outline" data-kind="into" style=${css(this.screen(into))}></div>` : nothing}
      ${line ? html`<div class="insert" style=${css(this.thick(this.screen(line)))}></div>` : nothing}
      ${lines.map(bar)}
      ${gaps.map((gap) => this.distance(gap))}
      ${box ? html`<div class="rubber" data-kind=${box.kind ?? ''} style=${css(this.screen(box))}></div>` : nothing}
      ${box && words ? html`<div class="size" style="transform: translate(${this.screen(box).x + this.screen(box).width / 2}px, ${this.screen(box).y + this.screen(box).height + 7}px)"><span>${words}</span></div>` : nothing}
      ${from ? svg`<svg class="lines"><path d=${curve(this.point(from.a), this.point(from.b))} /></svg>` : nothing}
      ${tag ? html`<div class="tag" ?data-off=${tag.off} style="transform: translate(${this.point(tag.at).x + 12}px, ${this.point(tag.at).y + 14}px)">${tag.words}</div>` : nothing}
    `
  }

  thick = (spot) => ({ x: spot.x - (spot.width ? 0 : 1), y: spot.y - (spot.height ? 0 : 1), width: spot.width || 2, height: spot.height || 2 })
  point = (p) => this.stage.view(p.x, p.y)

  // distance is a measure between two things, along one axis, with its length.
  distance({ axis, from, to, at }) {
    const { zoom } = this.stage.at
    const one = this.stage.view(axis === 'x' ? from : at, axis === 'x' ? at : from)
    const far = (to - from) * zoom
    return html`<div class="measure" data-axis=${axis} style=${css({ ...one, width: axis === 'x' ? far : 1, height: axis === 'x' ? 1 : far })}><span>${round(to - from)}</span></div>`
  }

  // distances measures, with Alt held, from what is picked to what the pointer is on.
  distances() {
    const { studio } = this
    const box = this.around()
    const other = studio.over && !studio.isPicked(studio.over) ? this.boxOf(studio.over) : null
    if (!box || !other) return nothing
    return distances(box, other).map((d) => this.distance(d))
  }

  // linked is the line from a box to the frame that it leads to. Where that is on another page of the board, it is named where the
  // line begins.
  linked(box, to, isOn) {
    if (!this.studio.placed.includes(to)) {
      const from = this.stage.view(box.x + box.width, box.y + box.height / 2)
      return svg`<path d="M${from.x} ${from.y}h28" marker-end="url(#arrow)" ?data-on=${isOn} /><text x=${from.x + 34} y=${from.y + 4}>${calledFrame(to)}</text>`
    }
    const right = to.x + to.width / 2 > box.x + box.width / 2
    const a = this.stage.view(right ? box.x + box.width : box.x, box.y + box.height / 2)
    const b = this.stage.view(right ? to.x : to.x + to.width, Math.min(Math.max(box.y + box.height / 2, to.y + 24), to.y + to.height - 24))
    return svg`<path d=${curve(a, b)} marker-end="url(#arrow)" ?data-on=${isOn} />`
  }

  // links draws a line from each element that leads to a frame of the board.
  links(frames) {
    const { board } = this.studio
    const paths = []
    for (const frame of frames) {
      const page = board.page(frame.file)
      if (!page) continue
      for (const { key, address } of linksOf(page)) {
        const to = leadsTo(board, frame, address)
        const box = to && (this.kept.crowded && this.isSmall(frame) ? frame : this.boxOf({ frame: frame.id, key }))
        if (box) paths.push(this.linked(box, to, this.studio.isPicked({ frame: frame.id, key })))
      }
    }
    return svg`<svg class="lines"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M1 1 7 4 1 7" /></marker></defs>${paths}</svg>`
  }

  // mark shows what an AI just changed, and who it was: a frame's name says that.
  mark({ frame, key, by }) {
    const box = this.ownOf({ frame, key })
    return box ? html`<div class="outline" data-kind="mark" style=${css(this.screen(box))}>${key ? titled(by, box) : nothing}</div>` : nothing
  }

  notes(frames) {
    const { studio } = this
    if (studio.quiet) return nothing
    return notesOf(studio.board).map((note, i) => {
      const frame = frames.find((f) => f.id === note.frame)
      if (!frame) return nothing
      const spot = this.stage.view(frame.x + Math.min(note.x, frame.width), frame.y + Math.min(note.y, frame.height))
      if (note.done && studio.note !== note.id && studio.tab !== 'notes') return nothing
      return html`<button
        type="button"
        class="pin"
        ?data-done=${!!note.done}
        aria-pressed=${studio.note === note.id}
        aria-label=${`Note ${i + 1}${note.done ? ', done' : ''}: ${note.text.slice(0, 80)}`}
        style="transform: translate(${spot.x}px, ${spot.y}px)"
        @click=${() => this.onnote?.(note.id)}
      ><b>${i + 1}</b></button>`
    })
  }
}

// curve is a line that leaves a point sideways and comes to the other sideways.
function curve(a, b) {
  const bend = Math.max(24, Math.abs(b.x - a.x) / 2)
  const way = b.x >= a.x ? 1 : -1
  return `M${a.x} ${a.y} C${a.x + bend * way} ${a.y} ${b.x - bend * way} ${b.y} ${b.x} ${b.y}`
}
