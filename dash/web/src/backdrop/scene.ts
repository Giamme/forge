// The scene behind Home: one effect, what it has to know of the page, and when it draws. It follows the pointer, and lies
// still where somebody wants less motion. What it costs is held down, for with each picture some windows draw all that they
// show anew (WebKit on Linux does): about eleven a second while nobody moves, fewer where one takes long, none while the window
// is behind another or hidden, and after a while without a hand on it. Where a picture takes so long that one would feel it
// in the page, it asks for less, and then lies still.
import { watchTheme } from '@/lib/bridge-theme'
import { lessMotion } from '@/lib/move'
import { parts, seen } from '@/theme/colour'
import type { Box, Effect, Look, Place, Quiet, Rgb } from './effect'
import { SHINE_SIZE } from './cast'
import { molten } from './molten'
import { effectOf, type EffectName } from './season'
import { snow } from './snow'

export interface Scene {
  show(on: boolean, covered?: boolean): void // it fades in and away; covered by the frame, it is gone at once
  strike(at: Place): void // as a press at a place of the window does, or with the next picture where there is none yet
  end(): void
}

const IDLE = 2000 // ms without the pointer, after which it draws less often
const ASLEEP = 120_000 // ms without a hand, after which it does not draw
const LATE = 6 // how late pictures are in all, before it asks for less
const AGAIN = 600_000 // ms that it lies still where that was not enough: the computer may have been busy
const FADE = 480 // ms, a little more than the fade itself (Backdrop.tsx)
const REST = 60_000 // ms out of sight, before it gives back what it holds
const LOOK = 250 // ms from one look at what stands on Home to the next

const SHELVES = '[data-slot=home] :is([data-slot=composer], [data-moves=ways], [data-moves^=widget])'
const NOT_BARE = `button, a, input, textarea, select, label, [role], [contenteditable], ${SHELVES}`

// What is written on the bare ground says so itself: data-quiet="60 .3" is how softly the effect draws back there, and how much
// of it is left.
const quietOf = (el: Element, box: Box): Quiet => {
  const [soft = 40, least = 0.3] = (el.getAttribute('data-quiet') ?? '').split(' ').filter(Boolean).map(Number)
  return { ...box, soft, least }
}

const colour = (style: CSSStyleDeclaration, name: string, or: Rgb): Rgb => parts(style.getPropertyValue(name)) ?? or

export function scene(behind: HTMLElement, over: HTMLCanvasElement): Scene {
  let name: EffectName | null = null
  let effect: Effect | null = null
  let canvas: HTMLCanvasElement | null = null
  let wanted = false
  let on = false // it runs: a moment longer than it is wanted
  let still = lessMotion()
  let worn = -AGAIN // when even the least was too much here
  let stills = 0 // pictures to draw, where it lies still
  let frames = 0
  let pause = 0 // until the next picture
  let busy = false // one is being made beside the page
  let last = 0
  let late = 0
  let took = 0 // ms of the page from the start of a picture until the window has it
  let makes = 0 // and how long one is made beside it
  let touched = 0
  let strikes: Place[] = []
  let look: Look | null = null
  let told = ''
  let timers: number[] = []
  let looking = 0
  let sized = 0
  let resting = 0
  const hand = { x: -999, y: -999, wasX: -999, wasY: -999, vx: 0, vy: 0, there: 0, want: 0, moved: -1e9 }

  const pane = over.getContext('2d')
  const film = pane?.createImageData(SHINE_SIZE.width, SHINE_SIZE.height)
  const shine = (dots: Uint8ClampedArray | null) => {
    over.style.display = dots ? '' : 'none'
    if (!film || !dots) return
    film.data.set(dots)
    pane!.putImageData(film, 0, 0)
  }

  const after = (ms: number, what: () => void) => timers.push(window.setTimeout(what, ms))

  const drop = () => {
    effect?.end()
    canvas?.remove()
    pane?.clearRect(0, 0, over.width, over.height)
    over.style.display = ''
    effect = canvas = look = name = null
    told = ''
    busy = false
  }

  const make = (next: EffectName) => {
    drop()
    const made = document.createElement('canvas')
    made.className = 'absolute inset-0 size-full'
    effect = next === 'snow' ? snow(made) : molten(made, shine)
    if (!effect) return
    name = next
    canvas = made
    behind.append(made)
  }

  const seenNow = (yes: boolean) => [behind, over].forEach((el) => el.toggleAttribute('data-seen', yes))

  // see looks at the page: its size, its colours and what stands on it. True when anything is another than it was.
  const see = (): boolean => {
    const room = behind.getBoundingClientRect()
    if (!effect || !room.width || !room.height) return false
    const style = getComputedStyle(document.documentElement)
    const place = (el: Element): Box => {
      const box = el.getBoundingClientRect()
      return { left: box.left - room.left, top: box.top - room.top, right: box.right - room.left, bottom: box.bottom - room.top }
    }
    const desk = colour(style, '--fd-desk', [0.04, 0.05, 0.04])
    const next: Look = {
      width: room.width,
      height: room.height,
      desk,
      ink: colour(style, '--fd-ink-strong', [0.9, 0.9, 0.9]),
      hot: colour(style, '--fd-mark', [1, 0.37, 0.12]),
      dark: (seen(style.getPropertyValue('--fd-desk'))?.l ?? 0) < 0.5,
      quiet: [...document.querySelectorAll('[data-quiet]')].map((el) => quietOf(el, place(el))),
      shelves: [...document.querySelectorAll(SHELVES)].map(place),
    }
    const words = JSON.stringify(next)
    if (words === told) return false
    told = words
    look = next
    return true
  }

  // lay tells the effect of it, and where that lies still, it takes a new picture.
  const lay = () => {
    if (!effect || (sized && look) || !see()) return
    effect.lay(look!)
    stills = 1
    soon()
  }

  // A window that is being pulled larger stretches the picture, and gets its own once it holds still.
  const resized = () => {
    clearTimeout(sized)
    sized = window.setTimeout(() => {
      sized = 0
      if (on) lay()
    }, 160)
  }

  const quiet = () => still || performance.now() - worn < AGAIN

  // frame draws the next picture, and there is called once it is on the page.
  const frame = (now: number, there?: () => void) => {
    frames = 0
    if (!on || !effect || !look || document.hidden) return there?.()
    const made = effect
    const dt = last ? Math.max(0.004, Math.min(0.1, (now - last) / 1000)) : 0.016
    last = now
    const near = quiet() ? 0 : hand.want
    hand.there += (near - hand.there) * Math.min(1, dt * 7)
    const began = performance.now()
    const beside = made.draw(dt, hand, strikes)
    hand.wasX = hand.x
    hand.wasY = hand.y
    hand.vx *= Math.exp(-dt * 6)
    hand.vy *= Math.exp(-dt * 6)
    strikes = []
    stills = 0
    if (!beside) {
      there?.()
      if (quiet()) return
      frames = requestAnimationFrame(() => {
        frames = 0
        drawn(performance.now() - began)
        wake()
      })
      return
    }
    busy = true
    void beside.then((ms) => {
      if (effect !== made) return
      busy = false
      makes += (ms - makes) * (makes ? 0.2 : 1)
      there?.()
      // The window draws it after this, and the next one can be made meanwhile.
      frames = requestAnimationFrame((now) => {
        frames = 0
        const from = performance.now()
        if (!quiet()) requestAnimationFrame(() => drawn(performance.now() - from))
        if (on && !quiet() && last + gap() - now < 2) frame(now)
        else wake()
      })
    })
  }
  // drawn is told how long it was until the window had a picture. One may be late for any reason; several in a row are not.
  const drawn = (ms: number) => {
    if (!on || !effect || document.hidden) return
    took += (ms - took) * (took ? 0.2 : 1)
    late = Math.max(0, late + (ms > 300 ? 4 : ms > 120 ? 2 : ms > 60 ? 1 : -1))
    if (late <= LATE) return
    late = took = 0
    if (!effect.ease()) worn = performance.now()
  }
  // gap is the least from one picture to the next. While nobody moves they take a fifth of the time at most, all in all, and
  // under the pointer half of the page's.
  const gap = () => {
    if (!effect || stills) return 0
    return isIdle() ? Math.max(effect.idle, (took + makes) * 5) : Math.max(effect.moving, took * 2, makes * 1.25)
  }
  const isIdle = () => performance.now() - hand.moved > IDLE
  // wake has the next picture come, in its time.
  const wake = () => {
    if (frames || pause || busy || !on || !effect || document.hidden) return
    const now = performance.now()
    if (!stills && (quiet() || (isIdle() && (!document.hasFocus() || now - touched > ASLEEP)))) return
    const left = last + gap() - now - 8 // the frame itself comes a little later
    if (left < 8) frames = requestAnimationFrame((now) => frame(now))
    else {
      pause = window.setTimeout(() => {
        pause = 0
        frames = requestAnimationFrame((now) => frame(now))
      }, left)
    }
  }
  // soon does not wait for a picture that is some way off.
  const soon = () => {
    clearTimeout(pause)
    pause = 0
    wake()
  }

  const begin = () => {
    const today = effectOf(new Date())
    if (name !== today) make(today)
    const made = effect
    if (!made) return
    const start = () => {
      if (!on || effect !== made) return
      try {
        if (!made.ready()) return void after(50, start)
        told = ''
        last = 0
        lay()
        cancelAnimationFrame(frames)
        frame(performance.now(), () => wanted && seenNow(true)) // nothing of it is seen before its first picture is there
      } catch (fault) {
        console.warn(fault)
        drop()
      }
    }
    start()
  }

  const moved = (event: PointerEvent) => {
    if (!on || quiet()) return
    const room = behind.getBoundingClientRect()
    const x = event.clientX - room.left
    const y = event.clientY - room.top
    const now = performance.now()
    if (hand.want) {
      const dt = Math.max(8, now - hand.moved) / 1000
      const held = (v: number) => Math.max(-900, Math.min(900, v / dt))
      hand.vx += (held(x - hand.x) - hand.vx) * 0.3
      hand.vy += (held(y - hand.y) - hand.vy) * 0.3
    } else {
      hand.wasX = x
      hand.wasY = y
    }
    hand.x = x
    hand.y = y
    hand.want = 1
    hand.moved = touched = now
    soon()
  }
  const left = (event: PointerEvent) => {
    if (event.type !== 'pointerout' || !event.relatedTarget) hand.want = 0
  }
  const strike = ({ x, y }: Place) => {
    const room = behind.getBoundingClientRect()
    strikes.push({ x: x - room.left, y: y - room.top })
    hand.moved = touched = performance.now()
    soon()
  }
  // A press on the bare desk of Home strikes it.
  const pressed = (event: PointerEvent) => {
    const at = event.target
    if (on && !quiet() && event.button === 0 && at instanceof Element && at.closest('[data-slot=home]') && !at.closest(NOT_BARE)) strike({ x: event.clientX, y: event.clientY })
  }
  const scrolled = () => {
    if (on) lay()
  }
  const used = () => {
    touched = performance.now()
    wake()
  }
  const back = () => {
    if (!on || document.hidden) return
    last = 0 // the time out of sight is none that a picture took
    lay()
    wake()
  }
  const themed = () =>
    requestAnimationFrame(() => {
      still = lessMotion()
      if (on) lay()
      wake()
    })

  const halt = () => {
    on = false
    cancelAnimationFrame(frames)
    clearTimeout(pause)
    frames = pause = 0
  }

  const gone = new AbortController()
  const listen = { signal: gone.signal, passive: true, capture: true }
  window.addEventListener('pointermove', moved, listen)
  window.addEventListener('pointerout', left, listen)
  window.addEventListener('pointercancel', left, listen)
  window.addEventListener('blur', () => (hand.want = 0), { signal: gone.signal })
  window.addEventListener('focus', used, { signal: gone.signal })
  window.addEventListener('keydown', used, listen)
  window.addEventListener('pointerdown', pressed, listen)
  window.addEventListener('scroll', scrolled, listen)
  document.addEventListener('visibilitychange', back, listen)
  const less = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  less?.addEventListener('change', themed, { signal: gone.signal })
  const unwatch = watchTheme(themed)
  const sizes = new ResizeObserver(resized)
  sizes.observe(behind)

  return {
    show(next, covered = false) {
      if (next === wanted) {
        if (!next && covered) halt()
        return
      }
      wanted = next
      timers.forEach(clearTimeout)
      timers = []
      clearInterval(looking)
      clearTimeout(resting)
      if (wanted) {
        on = true
        late = 0
        touched = performance.now()
        looking = window.setInterval(() => !document.hidden && lay(), LOOK)
        begin()
        return
      }
      hand.want = 0
      hand.there = 0
      seenNow(false)
      // It goes on moving for as long as it can still be seen going.
      if (covered) halt()
      else after(FADE, halt)
      resting = window.setTimeout(() => {
        effect?.rest()
        told = ''
      }, REST)
    },
    // Somebody who turns it on wants to see it, also where it lay still because it took too long.
    strike(at) {
      worn = -AGAIN
      if (!still) strike(at)
    },
    end() {
      gone.abort()
      unwatch()
      sizes.disconnect()
      timers.forEach(clearTimeout)
      clearInterval(looking)
      clearTimeout(resting)
      clearTimeout(sized)
      clearTimeout(pause)
      cancelAnimationFrame(frames)
      on = wanted = false
      drop()
    },
  }
}
