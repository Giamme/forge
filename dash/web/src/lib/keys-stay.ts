// What has the keys can go by its own press, or be off for a while: Reset goes once a setting is as the app comes, a row
// leaves its list, a key that scans is off while it does. Nothing has the keys then: the same press does nothing a second
// time, and a screen reader falls silent. So they come back: to the same key once it is there again, else to what stands
// beside it in what is left around it. A dialog or a menu whose opener went gives them there too, before the panel in
// front has them (lib/keys-home.ts).
import { keysHome, pageNow, type Home } from './keys-home'
import { tabbables } from './tabbables'

const PANEL = '.dv-content-container > *, [data-slot="setup"] main'
const POPUP = '[data-base-ui-portal]'
const DIALOG = '[role="dialog"]' // one that is worked in: the one that asks first (alertdialog) says itself who has them
const OWN = 'iframe, .xterm *' // these keep their keys their own way

const LOOKS = [30, 90, 200, 400, 800, 1500, 3000] // ms after a press; an answer of forge can come between any two
const BESIDE = 200 // before that the same key may only be drawn anew
const LONGEST = 120_000 // how long a key that is off is waited for

const PRESSES = ['Enter', ' ', 'Escape', 'Delete', 'Backspace']
const HELD = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']
const WRITES = 'textarea, [contenteditable], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'

// One press too many must not take something away: the keys go to such a key only from one with the same word.
const TAKES = /^(clear|close|delete|discard|forget|remove|reset|stop|undo|uninstall|unset)\b/i

interface Press {
  at: HTMLElement
  name: string
  place: HTMLElement // the panel or the dialog it is in
  page: string | undefined
  keys: HTMLElement[] // what Tab stopped on in that place
  around: { box: HTMLElement; index: number; like: number }[] // what it stood in, from the inside out: which it was there
}

const nameOf = (key: Element) => key.getAttribute('aria-label') ?? key.textContent.trim()
const isLike = (key: Element, { at, name }: Pick<Press, 'at' | 'name'>) => key.tagName === at.tagName && nameOf(key) === name
const takes = (name: string) => TAKES.exec(name)?.[0].toLowerCase()
const isOff = (key: Element) => key.isConnected && (key.matches(':disabled') || !!key.closest('[inert]'))

function pressOf(at: HTMLElement, place: HTMLElement): Press {
  const name = nameOf(at)
  const keys = tabbables(place)
  const likes = keys.filter((key) => isLike(key, { at, name }))
  const around: Press['around'] = []
  for (let box = at.parentElement; box && place.contains(box); box = box.parentElement) {
    const which = (of: HTMLElement[]) => of.filter((key) => box!.contains(key)).indexOf(at)
    around.push({ box, index: which(keys), like: which(likes) })
  }
  return { at, name, place, page: pageNow(), keys, around }
}

// again is the key as it is drawn now, or the one of its name in the row that took the place of its own.
function again(press: Press, now: HTMLElement[]): HTMLElement | undefined {
  if (now.includes(press.at)) return press.at
  const left = press.around.find(({ box }) => box.isConnected)
  if (!left) return undefined
  const likes = now.filter((key) => left.box.contains(key) && isLike(key, press))
  return likes[Math.min(left.like, likes.length - 1)]
}

// chosen is, of a row of choices, the one that is on: a press too many changes nothing there.
function chosen(key: HTMLElement | undefined): HTMLElement | undefined {
  return (key?.hasAttribute('aria-pressed') && key.closest('[role="group"]')?.querySelector<HTMLElement>('[aria-pressed="true"]')) || key
}

// beside is what stands in its place by now, else the nearest of what stood around it: the next one, or the last before.
function beside({ at, name, keys, around }: Press, now: HTMLElement[]): HTMLElement | undefined {
  const here = keys.indexOf(at)
  const nearest = [...keys.slice(here + 1), ...keys.slice(0, Math.max(0, here)).reverse()]
  const may = now.filter((key) => [undefined, takes(name)].includes(takes(nameOf(key))))
  for (const { box, index } of around) {
    const there = now.filter((key) => box.contains(key))[index]
    if (there && may.includes(there) && !keys.includes(there)) return there
    const inside = may.filter((key) => box.contains(key))
    if (inside.length) return chosen(nearest.find((key) => inside.includes(key)) ?? inside.at(-1))
  }
  return undefined
}

// keysStay watches over the keys of a page. home says who has them when nothing is left of where they were.
export function keysStay(home: Home): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last: Press | undefined // what had them last in the page: a menu or a dialog that it opened is gone sooner
  let mouse = false // who points takes them where they go next
  let held = false // a key that is held presses again and again, and must not press its way down a list
  const stop = () => clearTimeout(timer)

  const watch = (press: Press) => {
    const { at, place } = press
    const pressed = performance.now()
    let began = pressed
    const look = () => {
      const time = performance.now()
      const has = document.activeElement
      if (has && has !== document.body && has !== at) return // something else has them
      if (held && time - pressed < LONGEST) {
        began = time
        timer = setTimeout(look, LOOKS[0])
        return
      }
      const past = time - began
      const waits = has !== at && isOff(at)
      if (has !== at && !waits && place.isConnected) {
        const now = tabbables(place)
        const to = again(press, now) ?? (past >= BESIDE ? beside(press, now) : undefined)
        if (to) return to.focus({ preventScroll: true })
      }
      const next = LOOKS.find((ms) => ms > past) ?? (waits && past < LONGEST ? past + 1000 : undefined)
      if (next !== undefined) timer = setTimeout(look, next - past)
    }
    timer = setTimeout(look, LOOKS[0])
  }

  // take remembers what has the keys, and watches over it for a while.
  const take = (at: Element | null) => {
    if (!(at instanceof HTMLElement) || at === document.body) return
    stop()
    const popup = !!at.closest(POPUP)
    const place = at.matches(OWN) ? null : at.closest<HTMLElement>(popup ? DIALOG : PANEL)
    const press = place ? pressOf(at, place) : undefined
    if (!popup) last = press
    if (press && !mouse) watch(press)
  }

  const onKey = ({ key, repeat }: KeyboardEvent) => {
    mouse = false
    if (repeat || HELD.includes(key)) return
    const at = document.activeElement
    const presses = PRESSES.includes(key) && !((key === ' ' || key === 'Backspace' || key === 'Delete') && at?.matches(WRITES))
    held = presses
    if (presses) take(at)
    else stop() // they go where the person takes them
  }
  const onUp = () => {
    held = false
  }
  // A screen reader presses without a key: a click that no pointer made.
  const onClick = ({ detail, target }: MouseEvent) => {
    const at = document.activeElement
    if (detail === 0 && at && target instanceof Node && at.contains(target)) take(at)
  }
  const onFocus = ({ target }: FocusEvent) => take(target as Element)
  const onPointer = ({ target }: PointerEvent) => {
    mouse = true
    stop()
    if (!(target instanceof Element && target.closest(POPUP))) last = undefined
  }
  // back gives them to what had them last in the page, or to what is beside it, for a menu or a dialog that closed.
  const back = () => {
    if (!last?.place.isConnected || last.page !== pageNow() || isOff(last.at)) return false
    const now = tabbables(last.place)
    const to = again(last, now) ?? beside(last, now)
    to?.focus({ preventScroll: true })
    return !!to
  }
  const leave = keysHome({ ...home, give: () => void (back() || home.give()), last: () => last?.at })
  const ends = new AbortController()
  const early = { capture: true, signal: ends.signal }
  document.addEventListener('keydown', onKey, early)
  document.addEventListener('keyup', onUp, early)
  document.addEventListener('click', onClick, early)
  document.addEventListener('focusin', onFocus, early)
  document.addEventListener('pointerdown', onPointer, early)
  window.addEventListener('blur', onUp, { signal: ends.signal })
  return () => {
    stop()
    leave()
    ends.abort()
  }
}
