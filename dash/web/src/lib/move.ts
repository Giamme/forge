// A change of the page with its way drawn: what has a name on the page that goes and on the one that comes (data-moves) goes
// from where it stood to where it stands, what leaves goes away, and what is new fades in. The app draws it by itself, from
// pictures: copies of both, on a layer over the page, which is what it will be all the while. The browser has a way of its own
// for this (view transitions), but on Linux it takes the whole window with it: WebKit ends there as soon as one starts where it
// draws as it does on Nvidia's cards. Where somebody wants less motion the page just changes.
import { flushSync } from 'react-dom'

// Move names what happens: Home clears for a chat (start) and comes back (back), the chat's own page takes its place (arrive),
// widgets open and close (fold), a chat and the page of an extension come together (join) and part again (part).
export type Move = 'start' | 'back' | 'arrive' | 'fold' | 'join' | 'part'

// PAGES are what is there before and after, by its data-slot: the first of each that is to be seen.
const PAGES: Record<Move, [before: string[], after: string[]]> = {
  start: [['home'], ['home']],
  back: [['home'], ['home']],
  fold: [['home'], ['home']],
  arrive: [['home'], ['chat']],
  join: [['home', 'chat'], ['extension-chat']],
  part: [['extension-chat'], ['chat']],
}

const MOST = 600 // ms that the picture of what was waits for what comes
const FADES = 200
const GOES = { duration: 340, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)', fill: 'both' } as const
// Home clears: what stands around the composer goes away, each a moment after the one before.
const AFTER: Record<string, number> = { 'widget-work': 30, 'widget-chats': 60, 'widget-results': 90, 'widget-projects': 120, 'widget-harnesses': 120 }

export const lessMotion = () => document.documentElement.dataset.motion === 'less' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

// Thing is one that has a name: where it stands, and its picture.
interface Thing {
  real: HTMLElement
  drawn: HTMLElement
  at: DOMRect
}

// Layer is where the pictures are, over the desk and in its size (the interface size is a zoom).
interface Layer {
  box: HTMLElement
  scale: number
  at: DOMRect
  ways: Animation[]
  end: () => void
}

function newLayer(): Layer {
  const box = document.createElement('div')
  box.dataset.slot = 'moves'
  box.inert = true
  box.setAttribute('aria-hidden', 'true')
  ;(document.getElementById('root') ?? document.body).append(box)
  const at = box.getBoundingClientRect()
  return { box, at, scale: box.offsetWidth ? at.width / box.offsetWidth : 1, ways: [], end: () => {} }
}

// LIT is what the pointer and the keys do to a thing, which its copy has to be told.
const LIT = ['boxShadow', 'outline', 'borderColor', 'backgroundColor', 'color', 'opacity'] as const

// draw puts a copy of a page on the layer, of which only what has a name is to be seen, and hides that on the page. A copy has
// no keys, no ids and no frames, and stands scrolled as the page is.
function draw(layer: Layer, slots: string[], hide: (el: HTMLElement) => void): Map<string, Thing> {
  const things = new Map<string, Thing>()
  const page = slots.flatMap((slot) => [...document.querySelectorAll<HTMLElement>(`[data-slot='${slot}']`)]).find((el) => el.getBoundingClientRect().width > 0)
  if (!page) return things
  const at = page.getBoundingClientRect()
  const copy = page.cloneNode(true) as HTMLElement
  const reals = [page, ...page.querySelectorAll<HTMLElement>('*')]
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${(at.left - layer.at.left) / layer.scale}px`,
    top: `${(at.top - layer.at.top) / layer.scale}px`,
    width: `${at.width / layer.scale}px`,
    height: `${at.height / layer.scale}px`,
    visibility: 'hidden',
  })
  // Home is scrolled and cut at its edges; a chat goes beyond those of its page.
  if (page.dataset.slot !== 'home') copy.style.overflow = 'visible'
  const scrolled = reals.flatMap((el, i) => (el.scrollTop || el.scrollLeft ? [{ el: copies[i], top: el.scrollTop, left: el.scrollLeft }] : []))
  reals.forEach((real, i) => {
    const drawn = copies[i]
    if (real.matches(':hover, :focus-within')) {
      const now = getComputedStyle(real)
      for (const part of LIT) drawn.style[part] = now[part]
    }
    if (real.dataset?.moves) {
      drawn.style.visibility = 'visible'
      drawn.style.opacity = ''
      things.set(real.dataset.moves, { real, drawn, at: real.getBoundingClientRect() })
    }
    drawn.removeAttribute('id')
  })
  delete copy.dataset.slot
  copy.querySelectorAll('iframe, video, audio').forEach((el) => el.remove())
  layer.box.append(copy)
  for (const { el, top, left } of scrolled) el.scrollTo({ top, left, behavior: 'instant' })
  for (const { real } of things.values()) hide(real)
  return things
}

// drawWays lets each thing go its way.
function drawWays({ scale, ways }: Layer, kind: Move, was: Map<string, Thing>, is: Map<string, Thing>) {
  const go = (thing: Thing, frames: Keyframe[], timing: KeyframeAnimationOptions) => ways.push(thing.drawn.animate(frames, { fill: 'both', ...timing }))
  for (const [name, now] of is) {
    const old = was.get(name)
    if (!old) {
      go(now, [{ opacity: 0 }, { opacity: 1 }], { duration: FADES })
      continue
    }
    // A widget's name stands at its left, open and closed; the rest keeps its middle.
    const x = (old.at.left - now.at.left + (name.startsWith('widget-') ? 0 : (old.at.width - now.at.width) / 2)) / scale
    const y = (old.at.top - now.at.top) / scale
    go(now, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], GOES)
    // A widget opens out of its tile, and its neighbours take the new width as they go.
    const more = [now.at.width - old.at.width, now.at.height - old.at.height].map((by) => Math.max(0, by / scale))
    if (kind === 'fold' && (more[0] > 1 || more[1] > 1)) go(now, [{ clipPath: `inset(0 ${more[0]}px ${more[1]}px 0 round 12px)` }, { clipPath: 'inset(0 0 0 0 round 12px)' }], GOES)
    // What it was goes at once where it looks the same but for its height (the composer), or its words would stand there twice.
    if (old.real === now.real || name === 'composer') {
      old.drawn.style.visibility = 'hidden'
      continue
    }
    // The chat's own page is drawn as Home was left: nothing is to be seen of the change but the name in the head.
    if (kind !== 'arrive') go(now, [{ opacity: 0 }, { opacity: 1 }], { duration: FADES })
    go(old, [{ transform: 'none' }, { transform: `translate(${-x}px, ${-y}px)` }], GOES)
    go(old, [{ opacity: 1 }, { opacity: 0 }], { duration: name === 'talk' ? 120 : FADES })
  }
  for (const [name, old] of was) {
    if (is.has(name)) continue
    if (kind !== 'start' && kind !== 'join') go(old, [{ opacity: 1 }, { opacity: 0 }], { duration: FADES })
    else if (name === 'hero') go(old, [{}, { opacity: 0, transform: 'translateY(-26px)' }], { duration: 220, easing: 'ease-in' })
    else go(old, [{}, { opacity: 0, transform: 'translateY(70px) scale(0.985)' }], { duration: 260, delay: AFTER[name] ?? 0, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' })
  }
}

let going: Promise<void> = Promise.resolve() // the way that is being drawn
let end = () => {} // and what ends it

// move does a change, and is done once it was drawn. shows tells when what comes is on the page, where that takes a moment.
// What the page does by itself after a message went out waits for the way that is being drawn, and does not cut it short;
// what somebody does comes at once.
export async function move(kind: Move, change: () => void, shows?: () => boolean): Promise<void> {
  const now = () => flushSync(change)
  if (!document.body.animate || document.hidden || lessMotion()) return now()
  if (kind === 'arrive' || kind === 'back') await going
  end()
  const way = drawn(kind, now, shows)
  going = way.catch(() => {})
  await way
}

async function drawn(kind: Move, now: () => void, shows?: () => boolean) {
  const root = document.documentElement
  const [before, after] = PAGES[kind]
  const layer = newLayer()
  const hidden = new Set<HTMLElement>()
  const hide = (el: HTMLElement) => {
    hidden.add(el)
    el.style.opacity = '0'
  }
  const ended = new Promise<void>((done) => {
    end = () => {
      end = () => {}
      layer.ways.forEach((way) => way.cancel())
      layer.box.remove()
      hidden.forEach((el) => el.style.removeProperty('opacity'))
      delete root.dataset.move
      done()
    }
  })
  const mine = end
  root.dataset.move = kind
  try {
    const was = draw(layer, before, hide)
    now()
    if (shows) {
      const until = Date.now() + MOST
      while (!shows() && Date.now() < until && end === mine) await wait(8)
      if (end !== mine) return
    }
    drawWays(layer, kind, was, draw(layer, after, hide))
    // A window that draws slowly, or that was hidden meanwhile, does not hold up what comes.
    const all = Promise.all(layer.ways.map((way) => way.finished)).then(() => {}, () => {})
    await Promise.race([all, ended, wait(GOES.duration + 400)])
  } finally {
    if (end === mine) end()
  }
}
