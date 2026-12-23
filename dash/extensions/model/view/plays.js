// plays.js: on the first page a model plays its movements while the pointer rests on its small picture, or the keyboard is
// on it: one after the other, seen from where the picture was taken.
import { placeIn, poseAt } from '../anim/clip.js'
import { HIGH, WIDE, staged } from './small.js'

const RESTS = 160 // ms on a picture before it plays
const LASTS = 20_000 // ms after which it stops: the pointer may lie there for hours
const HOLDS = 0.9 // seconds for which the end of a movement that plays once is seen
const PACE = 30 // pictures a second at most
const LIGHT = 9 // ms in which a graphics card may make a picture softer
const FADES = 160 // ms, as wall.css has it

// longOf is for how many ms a clip plays before the next one does.
const longOf = ({ length, play }) => 1000 * (play === 'swing' ? 2 * length : play === 'once' ? length + HOLDS : length)

export class Plays {
  // find says of an element of the page which picture there moves: { at, key, read }, or null (wall.js). tools() is what
  // small.js draws with, null where nothing can, and ratio() how many dots a px of the page has.
  constructor(el, { find, tools, ratio = () => 1 }) {
    Object.assign(this, { find, tools, ratio })
    this.pointed = null // the elements that the pointer and the keyboard are on
    this.focused = null
    this.now = null // what plays: { at, key, frame, world, canvas }
    this.timer = 0
    el.addEventListener('pointerover', ({ target, pointerType }) => pointerType !== 'touch' && this.look({ pointed: target }))
    el.addEventListener('pointerleave', () => this.look({ pointed: null }))
    el.addEventListener('focusin', ({ target }) => this.look({ focused: target.matches(':focus-visible') ? target : null }))
    el.addEventListener('focusout', () => this.look({ focused: null }))
  }

  // look sees to it that the right one plays: when the pointer or the keyboard went somewhere, and when the page is another.
  look(on) {
    Object.assign(this, on)
    const there = (el) => (el?.isConnected ? this.find(el) : null)
    const one = there(this.pointed) ?? there(this.focused)
    if (one?.at === this.now?.at && one?.key === this.now?.key) return
    this.end(this.now)
    this.now = null
    clearTimeout(this.timer)
    if (!one || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const now = (this.now = { ...one, frame: 0, world: null, canvas: null })
    this.timer = setTimeout(() => this.begin(now).catch(() => {}), RESTS) // what does not read says so on its card
  }

  end(now) {
    if (!now?.canvas) return
    const { canvas, world, frame } = now
    cancelAnimationFrame(frame)
    world.dispose()
    now.canvas = null
    canvas.toggleAttribute('data-gone', true)
    setTimeout(() => canvas.remove(), FADES)
  }

  async begin(now) {
    const tools = this.tools()
    if (!tools) return
    const clips = Object.values((now.scene = await now.read()).clips)
    if (!clips.length || now !== this.now) return
    const { world, eye } = await staged(tools, now.scene)
    if (now !== this.now) return world.dispose()
    const { painter } = tools
    // The small picture fills its place, and so does this.
    const { clientWidth, clientHeight } = now.at
    const height = Math.round(Math.max(clientHeight, (clientWidth * HIGH) / WIDE) * Math.min(this.ratio(), 2)) || HIGH
    const canvas = Object.assign(document.createElement('canvas'), { className: 'plays', width: Math.round((height * WIDE) / HIGH), height })
    Object.assign(now, { world, canvas })
    const size = { width: canvas.width, height, ...(painter.soft ? { samples: 1 } : { samples: 24, within: LIGHT }) }
    let [i, count, best, since, free, until] = [0, 0, 0, null, 0, 0]
    const tick = (time) => {
      if (since === null) [since, until] = [time, time + LASTS]
      if (!now.at.isConnected || this.find(now.at)?.key !== now.key) return this.look() // it is gone, or was changed
      if (time > until) return this.end(now)
      now.frame = requestAnimationFrame(tick)
      if (time < free) return undefined
      if (time - since >= longOf(clips[i])) [i, since] = [(i + 1) % clips.length, time]
      const began = performance.now()
      world.pose(poseAt(clips[i], placeIn(clips[i], (time - since) / 1000)))
      canvas.getContext('2d').putImageData(painter.shoot(world, eye, size), 0, 0)
      if (!canvas.isConnected) now.at.append(canvas)
      // The first ones find out how soft the light can be here. Then it stays so, or the shadows would flicker.
      best = Math.max(best, painter.many)
      if (++count === 6 && size.within) Object.assign(size, { samples: Math.ceil(best * 0.7), within: Infinity })
      // A slow machine has twice as long for the page as for this.
      free = time + Math.max(1000 / PACE - 4, 3 * (performance.now() - began))
      return undefined
    }
    now.frame = requestAnimationFrame(tick)
    return undefined
  }
}
