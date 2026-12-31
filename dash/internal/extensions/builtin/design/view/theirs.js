// theirs.js: what an AI does on the open board while a person looks on (background.js says it on the bus). A line
// over the canvas tells it, marks show where, and the view goes along when that is out of sight. It does not while
// the person has a hand on the canvas: what they just went to stays before them. What an AI asks to have shown comes
// before them at once. A board that it makes opens where the wall of boards is, and over another board a line tells of it until
// somebody goes there or closes that.
import { isWriting } from '../~kit/controls.js'
import { html, nothing } from '../~kit/html.js'
import { union } from '../~kit/snap.js'
import { named } from './canvas.js'
import { command } from './commands.js'

const STAYS = 9000 // ms that a line and its marks are there
const HANDS = 4000 // ms after a person last touched the canvas in which the view is theirs
const MOST = 24 // marks at once

// isPast says of a line about a new board that there is nothing left to say: they have that before them, or the list of all of them, or
// they are in another project.
const isPast = (line, { project, board }) => !!line?.other && (line.of !== project?.id || !board || board.name === line.other)

export class Theirs {
  // open(name) goes to a board, and wall is where all of them are.
  constructor(studio, { open, wall = null } = {}) {
    this.studio = studio
    this.open = open
    this.told = null // {by, title, items, other, of}: what was done last. other names a board that is not the open one, of its project.
    this.left = null // such a line about a board that an AI made and nobody has opened since
    this.turn = 0
    this.touched = -Infinity // when the person last touched the canvas, or the wall
    for (const el of [studio.canvas.el, wall]) {
      for (const type of ['pointerdown', 'wheel', 'keydown']) el?.addEventListener(type, () => (this.touched = performance.now()), { capture: true, passive: true })
    }
  }

  // take is told of a change that an AI made to a board. all is for one of the whole board, and fresh for a board that
  // it just made.
  async take({ project, board: name, by, title, marks = [], all = false, fresh = false }) {
    const { studio } = this
    if (project !== studio.project?.id) return
    if (fresh && !studio.board && !studio.opening && !studio.alone && this.goes) await this.open(name) // they see how it comes to be
    if (name !== studio.board?.name) {
      if (!fresh || !studio.board) return
      this.told = this.left = { by, title, items: [], other: name, of: project }
      studio.marks = []
      return void this.stay()
    }
    await studio.follow()
    if (studio.past) return // they look at an earlier version: the board is as it says when they are back
    studio.now() // a frame it just made is there to be looked at
    const { board, canvas } = studio
    const items = marks.filter(({ frame }) => board.frame(frame)).flatMap(({ frame, refs = [] }) => {
      const keys = refs.flatMap((ref) => canvas.viewOf(frame).find(ref).slice(0, 1))
      return keys.length ? keys.map((key) => ({ frame, key })) : [{ frame, key: null }]
    })
    this.turn += 1
    this.told = { by, title, items }
    studio.marks = items.slice(0, MOST).map((item, i) => ({ ...item, by, id: `${this.turn} ${i}` }))
    if (this.goes) this.go(items, all)
    this.stay()
  }

  // goes says that the page may go along with what an AI does.
  get goes() {
    return this.studio.follows && !this.busy && performance.now() - this.touched > HANDS
  }

  // busy says that the person is in the middle of something.
  get busy() {
    const { gesture, editing } = this.studio
    return !!(gesture || editing || isWriting() || document.querySelector('dialog[open]'))
  }

  // show brings before the person what an AI wants them to see: a board, a frame of it, or an element of that.
  async show({ board: name, by, title, frame = null, element = null }) {
    const { studio } = this
    if (studio.past) studio.lookAt(null)
    await (studio.board?.name === name ? studio.follow() : this.open(name))
    const { board, canvas } = studio
    if (board?.name !== name) return
    studio.now() // a frame it just made is there to be looked at
    if (board.frame(frame)) {
      const keys = element ? canvas.viewOf(frame).find(element) : []
      studio.pick((keys.length ? keys : [null]).map((key) => ({ frame, key })))
      canvas.look(studio.picked[0])
    } else canvas.fit()
    this.told = { by, title, items: [] }
    studio.marks = []
    this.stay()
  }

  // stay has the line and the marks be there for a while.
  stay() {
    this.studio.draw()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.done(), STAYS)
  }

  // go brings what was changed into view, no further than it must: a frame along with its name and who changed it.
  go(items, all) {
    const { board, canvas } = this.studio
    if (all) return canvas.fit()
    const placeOf = (item) => (item.key ? canvas.boxOf(item) : named(board.frame(item.frame), canvas.stage.at.zoom, this.told.by))
    const box = union(items.map(placeOf))
    return box && canvas.stage.show(box, { near: true })
  }

  // done has the line go. One about a new board comes back once what was told after it is gone, unless the person closed it.
  done({ closed = false } = {}) {
    clearTimeout(this.timer)
    if (closed && this.told?.other) this.left = null
    if (isPast(this.left, this.studio)) this.left = null
    this.told = this.left
    this.studio.marks = []
    this.studio.draw()
  }

  line() {
    const { studio } = this
    if (isPast(this.told, studio)) this.told = this.left = null
    const { told } = this
    if (!told) return nothing
    const { title, icon, run } = command('follow')
    const { other, items } = told
    const key = (name, press) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${press}>${name}</button>`
    return html`<div class="strip" role="status">
      <fd-icon name="sparkles" size="14"></fd-icon><span><b>${told.by}</b> ${told.title}</span>
      ${other ? key('Open it', () => studio.attempt(() => this.open(other))) : items.length ? key('Show it', () => studio.pick(items, { show: true })) : nothing}
      <button type="button" class="fd-tool" aria-label=${title} data-tip=${title} aria-pressed=${studio.follows} @click=${() => run(studio)}><fd-icon name=${icon} size="14"></fd-icon></button>
      <button type="button" class="fd-tool" aria-label="Close" @click=${() => this.done({ closed: true })}><fd-icon name="x" size="14"></fd-icon></button>
    </div>`
  }
}
