// kept.js: which frames of a board are drawn. The elements of a page take memory and time, whoever looks at them. So on a board
// with many frames only those near to what a person sees are kept, and the ones used last. In the place of one that is seen
// from so far that nothing in it can be told apart stands a picture of it. Whoever measures a frame asks for its view (viewOf),
// which draws it wherever it is; it goes again by itself.
import { pictureOf } from '../~kit/picture.js'
import { touch } from '../~kit/snap.js'
import { FrameView } from './frame.js'
import { shownIn } from '../doc/modes.js'
import { idle } from './soon.js'

const MOST = 24 // frames that are drawn at least, however far away: a board of no more has all of them
export const SMALL = 160 // px that a frame is long at least for a press to find what is in it
const REST = 3000 // ms that a frame stays drawn after somebody asked for it
const BIT = 10 // ms of a picture that drawing frames may take while the view moves
const TRIES = 12 // times that a frame with a picture that does not come is waited for

const make = (name) => Object.assign(document.createElement('div'), { className: name })
const far = (frame, seen) => Math.hypot(...['x', 'y'].map((at, i) => Math.max(0, seen[at] - frame[at] - frame[['width', 'height'][i]], frame[at] - seen[at] - seen[['width', 'height'][i]])))

export class Kept {
  // world is what the frames stand in. aside is where those of the board's other pages are measured, and nobody sees them.
  constructor(studio, world) {
    this.studio = studio
    this.world = world
    this.aside = world.parentNode.insertBefore(make('spare'), world)
    this.all = new Map() // frame id -> {host, view, frame, spot, used, still, tries}
    this.order = [] // the frames out of sight, the nearest first, and those that are to have a picture
    this.near = new Set()
    this.crowded = false // whether the page has more than are drawn at least: then those far away are pictures
    this.waiting = false // whether some of what shows is still to be drawn
  }

  // draw puts the frames where they stand. seen is what the view shows of the board and zoom how near; while it moves, what is
  // not drawn yet comes a few at a time, and it answers whether some are left.
  draw(frames, { seen, zoom, moves = false }) {
    const { board } = this.studio
    for (const [id, one] of this.all) {
      if (board?.frame(id)) continue
      one.view.stop()
      one.host.remove()
      one.still?.remove()
      this.all.delete(id)
    }
    const crowded = (this.crowded = frames.length > MOST)
    const until = performance.now() + BIT
    let left = false
    this.near = new Set()
    this.pictured = []
    const away = []
    const shown = new Set(frames)
    for (const one of this.all.values()) if (!shown.has(board.frame(one.frame.id))) this.put(one, null)
    frames.forEach((frame, i) => {
      const one = this.meet(frame)
      this.put(one, `left: ${frame.x}px; top: ${frame.y}px; width: ${frame.width}px; height: ${frame.height}px; z-index: ${i + 1}`)
      if (!touch(frame, seen)) return void (board.page(frame.file) && away.push(frame))
      const isTiny = crowded && !!board.page(frame.file) && Math.max(frame.width, frame.height) * zoom < SMALL
      if (!isTiny) {
        this.near.add(frame.id)
        if (this.isDrawn(one) || !moves || performance.now() < until) this.viewOf(frame.id)
        else left = true
      } else if (!this.hasStill(one)) this.pictured.push(frame.id)
      else if (this.isDrawn(one)) one.view.clear()
      if (one.still) one.still.hidden = !isTiny && this.isDrawn(one)
      return undefined
    })
    this.order = away.map((frame) => [far(frame, seen), frame.id]).sort(([a], [b]) => a - b).slice(0, MOST).map(([, id]) => id)
    this.goOn()
    return left
  }

  meet(frame) {
    let one = this.all.get(frame.id)
    if (!one) {
      const host = make('frame')
      host.setAttribute('aria-hidden', 'true')
      one = { host, view: new FrameView(host), used: 0, tries: 0, still: null }
      one.view.reaches = () => this.studio.reachOf(frame.id)
      one.view.moves = () => this.studio.draw()
      this.all.set(frame.id, one)
    }
    one.frame = frame
    return one
  }

  // put has a frame stand at its place, or aside where it is on another page of the board.
  put(one, spot) {
    const { host, still } = one
    const to = spot === null ? this.aside : this.world
    if (host.parentNode !== to) to.append(host)
    if (one.spot === spot && host.style.cssText) return
    one.spot = spot
    host.style.cssText = spot ?? `width: ${one.frame.width}px; height: ${one.frame.height}px`
    if (still && spot) still.style.cssText = spot
    if (still && !spot) this.drop(one)
  }

  // viewOf is a frame as it is drawn now, from wherever: a component's as the variant that is looked at, or as another (null
  // for none).
  viewOf(id, guise = undefined) {
    const { board } = this.studio
    const frame = board?.frame(id) // one that waits to be drawn may find the board closed
    if (!frame) return null
    const one = this.all.get(id) ?? this.meet(frame)
    one.frame = frame
    if (!one.host.parentNode) this.put(one, null)
    one.used = performance.now()
    one.view.draw(board, frame.file, this.as(frame, guise))
    return one.view
  }

  as = (frame, guise = undefined) => ({ width: frame.width, height: frame.height, ...shownIn(frame, this.studio), guise: guise === undefined ? this.studio.guiseOf(frame.file) : guise })
  isAs = ({ view, frame }) => view.isAs(this.studio.board, frame.file, this.as(frame))
  isDrawn = (one) => !one.view.isClear && this.isAs(one)
  hasStill = (one) => !!one.still && one.stillOf === one.view.drawn && this.isAs(one)

  // usesOf are the files that a frame was drawn from, null for one that never was. hostOf is the element it stands in.
  usesOf = (id) => this.all.get(id)?.view.uses?.map(([path]) => path) ?? null
  hostOf = (id) => this.all.get(id)?.host

  // ---- what is done when there is nothing else to do

  // task is the next thing to do: a picture of a frame that is far away, a frame out of sight that comes next, or one to let go.
  // With no board open there is nothing: one may have closed while a picture was made.
  task() {
    if (!this.studio.board) return null
    const picture = this.pictured.find((id) => this.all.has(id) && !this.hasStill(this.all.get(id)))
    if (picture) return () => this.picture(this.all.get(picture))
    const drawn = [...this.all.values()].filter((one) => !one.view.isClear && one.view.drawn)
    const next = drawn.length < MOST && this.order.find((id) => this.all.has(id) && !this.isDrawn(this.all.get(id)))
    if (next) return () => this.viewOf(next)
    return null
  }

  goOn() {
    this.waiting = !!this.task()
    if (this.working) return
    if (!this.waiting) return void this.rest()
    this.working = true
    idle(async () => {
      try {
        const { gesture } = this.studio
        if (!gesture && this.studio.board) await this.task()?.()
        else await new Promise((done) => setTimeout(done, 100))
      } catch (error) {
        reportError(error)
        this.pictured = []
      } finally {
        this.working = false
      }
      this.goOn()
    })
  }

  // picture has a picture of a frame stand in its place, once all that it shows has come.
  async picture(one) {
    const { id } = one.frame
    const view = this.viewOf(id)
    const { drawn } = view
    const comes = [...view.view.querySelectorAll('img')].some((image) => !image.complete)
    if ((comes || document.fonts?.status === 'loading') && one.tries++ < TRIES) return void (await new Promise((done) => setTimeout(done, 80)))
    one.tries = 0
    const { width, height } = one.frame
    let still
    try {
      still = await pictureOf(view.view, { scale: Math.min(1, (SMALL * window.devicePixelRatio) / Math.max(width, height)) })
    } catch {
      still = document.createElement('canvas') // what cannot be drawn as a picture is an empty frame from afar
    }
    if (this.all.get(id) !== one || view.drawn !== drawn || !one.spot) return undefined
    this.drop(one)
    still.className = 'still'
    still.style.cssText = one.spot
    one.host.after(still)
    Object.assign(one, { still, stillOf: drawn })
    if (this.near.has(id)) still.hidden = true
    else view.clear()
    return undefined
  }
  drop(one) {
    one.still?.remove()
    one.still = null
  }

  // rest lets go of the frames that nobody sees or has asked for lately, the oldest first, where there are many.
  rest() {
    clearTimeout(this.resting)
    const drawn = [...this.all.values()].filter(({ view }) => view.drawn && !view.isClear && !view.isHeld).sort((a, b) => a.used - b.used)
    if (drawn.length <= MOST) return
    const { picked, editing } = this.studio
    const stays = new Set([...this.near, ...this.order.slice(0, MOST / 2), ...picked.map(({ frame }) => frame), editing?.frame])
    const now = performance.now()
    let n = drawn.length - MOST
    let later = false
    for (const one of drawn) {
      if (n <= 0 || stays.has(one.frame.id)) continue
      if (now - one.used < REST) later = true
      else one.view.clear()
      n--
    }
    if (later) this.resting = setTimeout(() => this.rest(), REST)
  }
}
