// The page header is one row. Where its things have no room for all their words, the words give way in a fixed order: the
// field to search is its icon, then the quiet keys are theirs, then the main key of an extension. Where even that is too
// wide, or leaves nothing to read of the page's own name, there is a second row: an extension's keys, with their words, and
// the keys for the whole page at its end. How far it went stands on the row itself, in data-short, where the styles of its
// parts read it: nothing is drawn again for it, and no frame shows a header that is too wide.
// The names of where one is give way to the keys by themselves: they are shortened, and where nothing would be left to read
// of one, they go from the front (data-gone). The area goes first, since the bar says it too.
// What comes and goes by itself, as the word of an AI that is at work does, shows only where there is room to spare
// (data-spare). So nothing else moves for it, and the bar has a lamp for that too.
import { useLayoutEffect, useRef } from 'react'

// search: the field to search is its icon. keys: the header's own keys are theirs. guests: an extension's quiet keys are.
// main: its main key is, and so is its name. rows: there is a second row.
const MAIN = 'search keys guests main'
const ROWS = 'search keys rows'
const STEPS = ['', 'search', 'search keys guests', MAIN, ROWS]

// A key of the header's own with an icon and words, and its words.
export const SHORT = 'relative in-[[data-short~=keys]]:px-2'
export const WORDS = 'in-[[data-short~=keys]]:sr-only'

// A row is too wide when a part of it runs over its edge, or past the end of line, which is as long as the row's own room:
// after it stand the window's keys in the app's own window, and scrollWidth does not count what is in a padding.
function tooWide(row: HTMLElement, line: HTMLElement): boolean {
  const inRow = ([...row.children] as HTMLElement[]).filter((part) => getComputedStyle(part).position !== 'absolute')
  const end = Math.max(0, ...inRow.map((part) => part.offsetLeft + part.offsetWidth))
  return row.scrollWidth > row.clientWidth + 1 || end > line.offsetLeft + line.offsetWidth + 1 // a zoomed page rounds
}

const isCut = (name: Element) => name.scrollWidth > name.clientWidth + 1

// The names of where one is, in trail, come before the words of the keys, as long as they have less than names pixels.
function isRoomy(row: HTMLElement, line: HTMLElement, trail: HTMLElement, names: number): boolean {
  if (tooWide(row, line)) return false
  return trail.clientWidth >= names || ![...trail.querySelectorAll('.truncate')].some(isCut)
}

// How much of a shortened name is enough to know it by, in pixels: of one on the way, and of the page's own.
const ENOUGH = { way: 48, page: 120 }

// The names can be read where each is whole or shows enough of itself. One that is there only for a screen reader does not
// count, and neither does one that has gone.
function canRead(trail: HTMLElement): boolean {
  const enough = (name: Element) => name.clientWidth >= (name.hasAttribute('aria-current') ? ENOUGH.page : ENOUGH.way)
  const names = [...trail.querySelectorAll('.truncate')]
  return !isCut(trail) && names.every((name) => !isCut(name) || enough(name) || getComputedStyle(name).position === 'absolute')
}

// What can go says how, in data-goes: a name whole, with the arrow after it, or the words alone, beside an icon that stays.
function shorten(trail: HTMLElement) {
  for (const name of trail.querySelectorAll<HTMLElement>('[data-goes]')) {
    if (canRead(trail)) return
    name.dataset.gone = name.dataset.goes
  }
}

function lengthen(trail: HTMLElement) {
  for (const name of trail.querySelectorAll<HTMLElement>('[data-gone]')) delete name.dataset.gone
}

function isLost(trail: HTMLElement): boolean {
  const own = trail.querySelector('[aria-current]')
  return !!own && isCut(own) && own.clientWidth < ENOUGH.way
}

// What needs room to spare has all its words, or is without the last of them, or is there only for a screen reader. In two
// rows it could push what stands after it into a third.
function spare(guest: HTMLElement, row: HTMLElement, line: HTMLElement, trail: HTMLElement) {
  const height = row.offsetHeight
  const short = () => row.offsetHeight > height || tooWide(row, line) || [...trail.querySelectorAll('.truncate')].some(isCut)
  if (!trail.querySelector('[data-gone]')) {
    for (const gone of ['', 'words']) {
      guest.dataset.gone = gone
      if (!short()) return
    }
  }
  guest.dataset.gone = 'whole'
}

export function useHeadRoom(names: number) {
  const row = useRef<HTMLDivElement>(null)
  const width = useRef<HTMLSpanElement>(null) // a line of no height across the row's room, which the second row does not change
  useLayoutEffect(() => {
    const head = row.current
    const line = width.current
    const trail = head?.querySelector('nav')
    if (!head || !line || !trail) return
    const hasRoom = (step: string) => {
      if (step === ROWS) return true
      if (step !== MAIN) return isRoomy(head, line, trail, names)
      shorten(trail) // before there is a second row, the names give way as far as they can
      return !tooWide(head, line) && !isLost(trail)
    }
    const settle = () => {
      const guest = head.querySelector<HTMLElement>('[data-spare]')
      if (guest) guest.dataset.gone = 'whole'
      for (const step of STEPS) {
        head.dataset.short = step
        lengthen(trail)
        if (hasRoom(step)) break
      }
      shorten(trail)
      if (guest) spare(guest, head, line, trail)
    }
    settle()
    void document.fonts?.ready.then(settle)
    const sizes = new ResizeObserver(settle)
    sizes.observe(line)
    const parts = new MutationObserver(settle)
    parts.observe(head, { childList: true, characterData: true, subtree: true })
    return () => {
      sizes.disconnect()
      parts.disconnect()
    }
  }, [names])
  return { row, width }
}
