// keys.js: where the keyboard is on the page. A press often takes away the very key that was pressed, and the browser
// forgets where the person was then: what stands in its place has the keyboard, so that Tab and the arrows go on.

const STOPS = 'a[href], button, input, select, textarea, [tabindex]'
const TICKS = /^(checkbox|radio|button|range)$/

// isTyping says whether letters go into an element. A box to tick takes none.
export const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !TICKS.test(el.type)))

// The browser forgets a press in the page after five seconds. A menu of the app can stand open for longer than that, and
// what somebody picks in it is a press of theirs all the same: picked says so.
const REMEMBERED = 5000 // ms
let pickedAt = -Infinity
export const picked = () => void (pickedAt = performance.now())
const isTheirs = () => navigator.userActivation?.isActive !== false || performance.now() < pickedAt + REMEMBERED

// focusOn gives an element the keyboard after the person's own press. What an AI opens must not take it from them.
export const focusOn = (el) => isTheirs() && el?.focus()

const canStop = (el) => el.matches(STOPS) && el.tabIndex >= 0 && !el.disabled && (el.checkVisibility?.() ?? true)
const give = (el, ring) => el?.focus({ preventScroll: !ring, focusVisible: ring })

// firstIn is where Tab stops first in an element, which can be the element itself.
export const firstIn = (el) => (!el ? null : canStop(el) ? el : ([...el.querySelectorAll(STOPS)].find(canStop) ?? null))

// Place knows what had the keyboard last, and where that stood.
export class Place {
  constructor() {
    this.had = null
    this.at = document.createRange() // the browser moves it along with what comes and goes before it
    document.addEventListener('focusin', ({ target }) => {
      this.had = { el: target, ring: target.matches(':focus-visible') }
      this.at.setStartBefore(target)
      this.at.collapse(true)
    })
    // Who presses beside it, or leaves it, lets go of it.
    addEventListener('pointerdown', ({ target }) => (this.had = this.had?.el.contains(target) ? this.had : null), { capture: true })
    document.addEventListener('focusout', () => setTimeout(() => {
      if (document.hasFocus() && document.activeElement === document.body && this.had?.el.isConnected && canStop(this.had.el)) this.had = null
    }))
  }

  // within is the element that what had it stood in.
  get within() {
    return this.at.startContainer
  }

  // mend gives the keyboard to what had it, where that lost it only for a while: to a menu of the app, or as long as the
  // key could not be used. Where it is gone, the same one in another place has it, or the next one after it, or with
  // anew, once something else is open, the pane itself. A pane that is still being read has it once it stands.
  mend(pane, now = false) {
    const { had } = this
    const { activeElement: here, body } = document
    // The browser takes it from a key that cannot be used any more only with its next picture.
    const isLost = here === body || (here === had?.el && here.disabled)
    if (!had || !isLost || !document.hasFocus()) return
    const anew = (had.anew ||= now)
    if (had.el.isConnected && !anew) {
      if (canStop(had.el)) give(had.el, had.ring)
      return
    }
    const moved = !anew && had.el.id ? document.getElementById(had.el.id) : null
    if (moved && canStop(moved)) {
      const { selectionStart: from, selectionEnd: to } = had.el
      give(moved, had.ring)
      if (typeof from === 'number') moved.setSelectionRange(from, to)
      return
    }
    if (!pane) return
    this.had = null
    give((!anew && this.next(pane)) || pane, had.ring)
  }

  // next is the first stop of a pane after the place.
  next(pane) {
    const { within } = this
    if (!pane?.contains(within)) return null
    let from = within.childNodes[this.at.startOffset]
    for (let up = within; !from && up !== pane; up = up.parentNode) from = up.nextSibling
    if (!from) return null
    const all = document.createTreeWalker(pane, NodeFilter.SHOW_ELEMENT)
    all.currentNode = from
    for (let one = from.nodeType === Node.ELEMENT_NODE ? from : all.nextNode(); one; one = all.nextNode()) if (canStop(one)) return one
    return null
  }
}

// unfold is for the key at the end of a list that shows the rest of it. The first that came has the keyboard then: the
// key itself stands far below now, or is gone.
export function unfold({ currentTarget: key }, draw, does) {
  const row = key.closest('[data-rest]') ?? key
  const before = row.previousElementSibling
  const apart = !!before?.matches('ul, ol, [data-rows]') // the list is an element of its own
  const all = apart ? before : row.parentElement
  const n = apart ? all.children.length : [...all.children].indexOf(row)
  const ring = key.matches(':focus-visible')
  does()
  draw(() => {
    const first = all.isConnected ? firstIn(all.children[n]) : null
    if (first && first !== key) give(first, ring)
    else if (key.isConnected) key.scrollIntoView({ block: 'nearest' })
  })
}

// along is for keys that stand in a row and are one stop of Tab: the arrows go from one to the next.
export function along(event) {
  const by = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[event.key]
  if (!by) return
  event.preventDefault()
  const all = [...event.currentTarget.querySelectorAll('button')]
  const to = all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + by))]
  for (const one of all) one.tabIndex = one === to ? 0 : -1
  to.focus()
}
