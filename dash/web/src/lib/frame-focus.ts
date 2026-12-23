// Where a dialog gives the keys back to as it closes: to what had them, unless what was done in it has given them to
// something else already (a new terminal, the drawer that a command opened, the field of a dialog that it asks in).
//
// An extension's frame has them back through its window. Base UI gives focus back to the element that had it, which
// for a frame is iframe.focus(): after that, Chrome leaves the page's document.activeElement on that frame even once
// the user clicks into another frame. The click gate (frame-bridge.ts, clickedIn) reads activeElement, so it then
// refused the frame clicked and accepted the one no longer in use. Focusing the frame's window instead keeps
// activeElement true.
import { useState } from 'react'

type FinalFocus<T> = boolean | React.RefObject<HTMLElement | null> | ((closeType: T) => boolean | HTMLElement | null | void) | undefined

export function useFinalFocus<T>(given: FinalFocus<T>): FinalFocus<T> {
  // The popup's content mounts when it opens: what had the focus then is where it goes back to.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))
  if (given !== undefined) return given
  return () => !taken(opener) && returnFocus(opener)
}

// taken says whether something else has the keys by now: something in the page or in a popup that is open, not the one
// that closes, whose they were, nor what opened it.
function taken(opener: Element | null): boolean {
  const at = document.activeElement
  return !!at && at !== document.body && at !== opener && (!at.closest('[data-base-ui-portal]') || !!at.closest('[data-open]'))
}

// returnFocus answers Base UI's finalFocus: false once it has put the focus back into a frame itself.
export function returnFocus(opener: Element | null): boolean {
  if (!(opener instanceof HTMLIFrameElement) || !opener.isConnected || !opener.contentWindow) return true
  opener.contentWindow.focus()
  return false
}
