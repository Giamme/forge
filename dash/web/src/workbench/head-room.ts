// The page header is one row. Where its things have no room for all their words, the words give way in a fixed order: the
// field to search is its icon, then the quiet keys are theirs, then the main key of an extension. Where even that is too
// wide, an extension's keys stand in a second row, with their words. How far it went stands on the row itself, in
// data-short, where the styles of its parts read it: nothing is drawn again for it, and no frame shows a header that is
// too wide.
import { useLayoutEffect, useRef } from 'react'

// search: the field to search is its icon. keys: the header's own keys are theirs. guests: an extension's quiet keys are.
// main: its main key is, and so is its name. rows: its keys have a row of their own.
const STEPS = ['', 'search', 'search keys guests', 'search keys guests main', 'search keys rows']

// A key of the header's own with an icon and words, and its words.
export const SHORT = 'relative in-[[data-short~=keys]]:px-2'
export const WORDS = 'in-[[data-short~=keys]]:sr-only'

const tooWide = (row: HTMLElement) => row.scrollWidth > row.clientWidth + 1 // a zoomed page rounds

// The names of where one is come before the words of the keys, as long as they have less than names pixels.
function isRoomy(row: HTMLElement, names: number): boolean {
  if (tooWide(row)) return false
  const trail = row.querySelector('nav')
  if (!trail || trail.clientWidth >= names) return true
  return [...trail.querySelectorAll('.truncate')].every((name) => name.scrollWidth <= name.clientWidth + 1)
}

export function useHeadRoom(names: number) {
  const row = useRef<HTMLDivElement>(null)
  const width = useRef<HTMLSpanElement>(null) // a line of no height across the row, which the second row does not change
  useLayoutEffect(() => {
    const head = row.current
    if (!head || !width.current) return
    const settle = () => {
      for (const step of STEPS) {
        const last = step === STEPS.at(-1)
        if (last && !tooWide(head)) return // only the names are short of room, and a second row has none for them
        head.dataset.short = step
        if (last || isRoomy(head, names)) return
      }
    }
    settle()
    void document.fonts?.ready.then(settle)
    const sizes = new ResizeObserver(settle)
    sizes.observe(width.current)
    const parts = new MutationObserver(settle)
    parts.observe(head, { childList: true, characterData: true, subtree: true })
    return () => {
      sizes.disconnect()
      parts.disconnect()
    }
  }, [names])
  return { row, width }
}
