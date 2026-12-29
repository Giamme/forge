// The place each panel was scrolled to. Showing another page builds its panels anew, and a tab behind
// another is out of the page: their boxes come back at their top. This puts each one back where the user
// left it, by page, item (the run, the project, the workspace) and panel, as long as the window lives.
// Panels do nothing for it, but for a box that holds one item of several, which names it in
// data-scroll-key (the diff of one task). A log that follows its end goes there itself: it says so with
// data-follows (lib/follow-end.ts) and is left alone.

interface Place {
  top: number
  left: number
}

// Which box of a panel: what it looks like, and which one of those that look the same.
interface Name {
  tag: string
  look: string | null
  label: string | null
  key: string | null
  n: number
}

interface Kept extends Place {
  name: Name
}

const MOST = 200 // panels whose places are kept: the last ones scrolled
const PATIENCE = 10_000 // ms: how long what a box holds may take to come

const kept = new Map<string, Map<string, Kept>>()

function keep(key: string, id: string, place: Kept) {
  const places = kept.get(key) ?? new Map<string, Kept>()
  places.set(id, place)
  kept.delete(key)
  kept.set(key, places)
  if (kept.size > MOST) for (const oldest of kept.keys()) return void kept.delete(oldest)
}

const looks = (box: Element, name: Omit<Name, 'n'>) =>
  box.getAttribute('class') === name.look && box.getAttribute('aria-label') === name.label && box.getAttribute('data-scroll-key') === name.key

const alike = (root: HTMLElement, name: Omit<Name, 'n'>) => [...root.getElementsByTagName(name.tag)].filter((box) => looks(box, name))

export interface ScrollKeeper {
  // show puts the panel's boxes where they were for key: the page and the item it shows now, and the panel.
  show(key: string): void
  // check puts back the boxes the dock moved in the page, or took out of it for a while.
  check(): void
  stop(): void
}

// keepScroll keeps the places of the boxes in root, a panel's whole content.
export function keepScroll(root: HTMLElement): ScrollKeeper {
  let key: string | null = null
  // The boxes scrolled here, and the places to put back: at is where this left the box so far.
  const boxes = new Map<string, { box: HTMLElement; name: Name }>()
  const wanted = new Map<string, { place: Kept; at: number; box?: HTMLElement }>()
  const names = new WeakMap<Element, Name>()
  let patience = 0
  let frame = 0

  const nameOf = (box: HTMLElement): Name => {
    const known = names.get(box)
    if (known && looks(box, known)) return known
    const name = { tag: box.tagName, look: box.getAttribute('class'), label: box.getAttribute('aria-label'), key: box.getAttribute('data-scroll-key') }
    const full = { ...name, n: alike(root, name).indexOf(box) }
    names.set(box, full)
    return full
  }
  const idOf = (name: Name) => JSON.stringify(name)

  // put scrolls each box to the place wanted, as far as what it holds goes: the rest may still be read.
  const put = () => {
    for (const [id, want] of wanted) {
      const { place } = want
      const box = want.box ?? (alike(root, place.name)[place.name.n] as HTMLElement | undefined)
      if (!box?.clientHeight) continue
      // It follows its end, or the panel has taken it somewhere itself.
      if (box.hasAttribute('data-follows') || Math.abs(box.scrollTop - want.at) > 1) {
        wanted.delete(id)
        continue
      }
      box.scrollTop = place.top
      box.scrollLeft = place.left
      boxes.set(id, { box, name: place.name })
      want.at = box.scrollTop
      if (Math.abs(box.scrollTop - place.top) <= 1) wanted.delete(id)
    }
    if (!wanted.size) rest()
  }
  const changes = new MutationObserver(put)
  const rest = () => {
    wanted.clear()
    changes.disconnect()
    window.clearTimeout(patience)
  }
  const start = () => {
    if (!wanted.size) return
    changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-label', 'data-scroll-key'] })
    window.clearTimeout(patience)
    patience = window.setTimeout(rest, PATIENCE)
    put()
  }

  const onScroll = (event: Event) => {
    const box = event.target as HTMLElement
    // A field keeps its own place, and a terminal its own.
    if (key === null || box.nodeType !== 1 || !box.clientHeight || box.closest('input, textarea, .xterm')) return
    const name = nameOf(box)
    const id = idOf(name)
    const want = wanted.get(id)
    if (want && Math.abs(box.scrollTop - want.at) <= 1) return // on its way back
    wanted.delete(id)
    keep(key, id, { name, top: box.scrollTop, left: box.scrollLeft })
    boxes.set(id, { box, name })
  }
  // The user has taken over.
  const onInput = () => {
    if (wanted.size) rest()
  }
  root.addEventListener('scroll', onScroll, true)
  const inputs = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const
  for (const type of inputs) root.addEventListener(type, onInput, { capture: true, passive: true })

  return {
    show(next) {
      if (next === key) return
      const places = kept.get(next)
      const here = new Map<string, number>()
      // The same boxes for another item: one with no place of its own starts at its top.
      for (const { box } of boxes.values()) {
        const id = idOf(nameOf(box))
        if (!places?.has(id) && !box.hasAttribute('data-follows')) box.scrollTop = box.scrollLeft = 0
        here.set(id, box.scrollTop)
      }
      key = next
      boxes.clear()
      rest()
      for (const [id, place] of places ?? []) if (place.top || place.left) wanted.set(id, { place, at: here.get(id) ?? 0 })
      start()
    },
    check() {
      // In the next frame: a scroll the user just made has told its place by then.
      frame ||= requestAnimationFrame(() => {
        frame = 0
        const places = key === null ? undefined : kept.get(key)
        for (const [id, { box }] of boxes) {
          const place = places?.get(id)
          if (place && (place.top || place.left) && box.isConnected && !box.scrollTop && !box.scrollLeft && !wanted.has(id)) wanted.set(id, { place, at: 0, box })
        }
        start()
      })
    },
    stop() {
      rest()
      cancelAnimationFrame(frame)
      root.removeEventListener('scroll', onScroll, true)
      for (const type of inputs) root.removeEventListener(type, onInput, true)
    },
  }
}

// forgetScroll forgets every place (the tests, between two of them).
export function forgetScroll() {
  kept.clear()
}
