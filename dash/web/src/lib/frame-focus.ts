// Focus back into an extension's frame after a dialog, menu or popover closes. Base UI gives focus back
// to the element that had it, which for a frame is iframe.focus(): after that, Chrome leaves the page's
// document.activeElement on that frame even once the user clicks into another frame. The click gate
// (ExtensionFrame's activated) reads activeElement, so it then refused the frame clicked and accepted
// the one no longer in use. Focusing the frame's window instead keeps activeElement true.

import { useState } from 'react'

type FinalFocus<T> = boolean | React.RefObject<HTMLElement | null> | ((closeType: T) => boolean | HTMLElement | null | void) | undefined

// useFrameSafeFinalFocus wraps a popup's finalFocus: when nothing else was asked for and a frame had the
// focus when the popup opened, the focus goes back through the frame's window.
export function useFrameSafeFinalFocus<T>(given: FinalFocus<T>): FinalFocus<T> {
  // The popup's content mounts when it opens: what had the focus then is where it goes back to.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))
  if (given !== undefined) return given
  return () => returnFocus(opener)
}

// returnFocus answers Base UI's finalFocus: false once it has put the focus back into a frame itself.
export function returnFocus(opener: Element | null): boolean {
  if (!(opener instanceof HTMLIFrameElement) || !opener.isConnected || !opener.contentWindow) return true
  opener.contentWindow.focus()
  return false
}
