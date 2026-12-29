// A box that scrolls must take the keyboard's focus, or a keyboard cannot scroll it (WCAG 2.1.1, axe's
// scrollable-region-focusable). useScrollFocus makes a box a Tab stop only while it scrolls and holds
// nothing that takes the focus itself: a box that fits, or one whose links and buttons a Tab reaches,
// stays out of the Tab order. Give the box a name (role="region" and an aria-label): it is what a
// screen reader says when the focus lands on it.
import { useCallback, type RefCallback, type RefObject } from 'react'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// scrolls: the box holds more than it shows. One pixel of slack: zoom rounds sizes.
export function scrolls(box: HTMLElement): boolean {
  return box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1
}

function update(box: HTMLElement) {
  if (scrolls(box) && box.querySelector(FOCUSABLE) === null) {
    if (box.tabIndex !== 0) box.tabIndex = 0
  } else if (box.hasAttribute('tabindex') && box !== document.activeElement) {
    box.removeAttribute('tabindex')
  }
}

// useScrollFocus is the box's ref. alsoRef is a ref the box fills too, for a component that reads it.
export function useScrollFocus<T extends HTMLElement>(alsoRef?: RefObject<T | null>): RefCallback<T> {
  return useCallback(
    (box: T | null) => {
      if (alsoRef) alsoRef.current = box
      if (!box) return
      update(box)
      // Its size changes with the panel; what it holds changes with the page.
      const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => update(box))
      sizes?.observe(box)
      const changes = new MutationObserver(() => update(box))
      changes.observe(box, { childList: true, subtree: true, characterData: true })
      return () => {
        sizes?.disconnect()
        changes.disconnect()
        if (alsoRef) alsoRef.current = null
      }
    },
    [alsoRef],
  )
}
