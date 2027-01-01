// The scene behind Home: one effect, what it has to know of the page, and when it draws. It follows the pointer, and lies
// still where somebody wants less motion. What it costs is held down: 30 pictures a second while nobody moves, none while
// the window is hidden or another page is open, a coarser picture where pictures come late, and where even that is too much
// a still one.
import { watchTheme } from '@/lib/bridge-theme'
import { lessMotion } from '@/lib/move'
import { parts, seen } from '@/theme/colour'
import type { Box, Effect, Look, Place, Quiet, Rgb } from './effect'
import { cardOf, molten, SHINE_SIZE } from './molten'
import { effectOf, type EffectName } from './season'
import { snow } from './snow'

export interface Scene {
  show(on: boolean): void // it fades in and away
  strike(at: Place): void // as a press at a place of the window does, or with the next picture where there is none yet
  end(): void
}

const IDLE = 1600 // ms without the pointer, after which it draws less often
const IDLE_GAP = 30 // ms from one picture to the next
const MOVING_GAP = 11 // as often as most screens can, and every second time where one can twice that
const LATE = 24 // late pictures, before it asks for less
const FADE = 480 // ms, a little more than the fade itself (Backdrop.tsx)
const REST = 60_000 // ms out of sight, before it gives back what it holds
const LOOK = 250 // ms from one look at what stands on Home to the next
const AGAIN = 3 // times that a graphics card that lost the picture is asked once more

const SHELVES = '[data-slot=home] :is([data-slot=composer], [data-moves=leaves])'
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
  let worn = false // even the coarsest picture is too much here
  let stills = 0 // pictures to draw, where it lies still
  let frames = 0
  let last = 0
  let late = 0
  let quickest = Infinity
  let lost = 0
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
  const shine = (dots: Uint8ClampedArray) => {
    if (!film) return
    film.data.set(dots)
    pane!.putImageData(film, 0, 0)
  }

  const after = (ms: number, what: () => void) => timers.push(window.setTimeout(what, ms))

  const drop = () => {
    effect?.end()
    canvas?.remove()
    pane?.clearRect(0, 0, over.width, over.height)
    effect = canvas = look = name = null
    told = ''
  }

  const make = (next: EffectName) => {
    drop()
    const made = document.createElement('canvas')
    made.className = 'absolute inset-0 size-full'
    if (next === 'snow') effect = snow(made)
    else {
      const gl = cardOf(made)
      effect = gl && molten(gl, shine)
      made.addEventListener('webglcontextlost', () => {
        if (canvas !== made) return
        drop()
        if (on && lost++ < AGAIN) after(2000, () => on && begin())
      })
    }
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

  // lay tells the effect of it. Where it lies still that takes new pictures: the light on the tiles comes two after its own.
  const lay = () => {
    if (!effect || (sized && look) || !see()) return
    effect.lay(look!)
    stills = 3
    wake()
  }

  // A window that is being pulled larger stretches the picture, and gets its own once it holds still.
  const resized = () => {
    clearTimeout(sized)
    sized = window.setTimeout(() => {
      sized = 0
      if (on) lay()
    }, 160)
  }

  const quiet = () => still || worn

  const frame = (now: number) => {
    frames = 0
    if (!on || !effect || !look || document.hidden) return
    const gap = now - last
    const idle = now - hand.moved > IDLE
    if (!quiet() && gap < (idle ? IDLE_GAP : MOVING_GAP)) return wake()
    if (last && !quiet()) {
      if (!idle) quickest = Math.min(quickest, gap)
      const most = idle ? 70 : Math.min(40, Math.max(27, quickest * 1.6)) // a screen that shows no more than 30 is not slow
      late = gap > most * 3 ? late + 4 : gap > most ? late + 1 : Math.max(0, late - 2)
      if (late > LATE) {
        late = 0
        worn = !effect.ease()
      }
    }
    last = now
    const dt = Math.max(0.004, Math.min(0.034, gap / 1000))
    const near = quiet() ? 0 : hand.want
    hand.there += (near - hand.there) * Math.min(1, dt * 7)
    effect.draw(dt, hand, strikes)
    hand.wasX = hand.x
    hand.wasY = hand.y
    hand.vx *= Math.exp(-dt * 6)
    hand.vy *= Math.exp(-dt * 6)
    strikes = []
    if (!quiet() || --stills > 0) wake()
  }
  const wake = () => {
    if (!frames && on && !document.hidden) frames = requestAnimationFrame(frame)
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
        frame(performance.now()) // the first picture is there before anything of it is seen
      } catch (fault) {
        console.warn(fault)
        return drop()
      }
      seenNow(true)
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
    hand.moved = now
    wake()
  }
  const left = (event: PointerEvent) => {
    if (event.type !== 'pointerout' || !event.relatedTarget) hand.want = 0
  }
  const strike = ({ x, y }: Place) => {
    if (quiet()) return
    const room = behind.getBoundingClientRect()
    strikes.push({ x: x - room.left, y: y - room.top })
    hand.moved = performance.now()
    wake()
  }
  // A press on the bare desk of Home strikes it.
  const pressed = (event: PointerEvent) => {
    const at = event.target
    if (on && event.button === 0 && at instanceof Element && at.closest('[data-slot=home]') && !at.closest(NOT_BARE)) strike({ x: event.clientX, y: event.clientY })
  }
  const scrolled = () => {
    if (on) lay()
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

  const gone = new AbortController()
  const listen = { signal: gone.signal, passive: true, capture: true }
  window.addEventListener('pointermove', moved, listen)
  window.addEventListener('pointerout', left, listen)
  window.addEventListener('pointercancel', left, listen)
  window.addEventListener('blur', () => (hand.want = 0), { signal: gone.signal })
  window.addEventListener('pointerdown', pressed, listen)
  window.addEventListener('scroll', scrolled, listen)
  document.addEventListener('visibilitychange', back, listen)
  const less = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  less?.addEventListener('change', themed, { signal: gone.signal })
  const unwatch = watchTheme(themed)
  const sizes = new ResizeObserver(resized)
  sizes.observe(behind)

  return {
    show(next) {
      if (next === wanted) return
      wanted = next
      timers.forEach(clearTimeout)
      timers = []
      clearInterval(looking)
      clearTimeout(resting)
      if (wanted) {
        on = true
        worn = false
        late = 0
        quickest = Infinity
        looking = window.setInterval(() => !document.hidden && lay(), LOOK)
        begin()
        return
      }
      hand.want = 0
      hand.there = 0
      seenNow(false)
      // It goes on moving for as long as it can still be seen going.
      after(FADE, () => {
        on = false
        cancelAnimationFrame(frames)
        frames = 0
      })
      resting = window.setTimeout(() => {
        effect?.rest()
        told = ''
      }, REST)
    },
    strike,
    end() {
      gone.abort()
      unwatch()
      sizes.disconnect()
      timers.forEach(clearTimeout)
      clearInterval(looking)
      clearTimeout(resting)
      clearTimeout(sized)
      cancelAnimationFrame(frames)
      on = wanted = false
      drop()
    },
  }
}
