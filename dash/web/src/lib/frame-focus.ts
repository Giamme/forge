// An extension's frame has the keys back through its window. Base UI gives focus back to the element that had it, which
// for a frame is iframe.focus(): after that, Chrome leaves the page's document.activeElement on that frame even once
// the user clicks into another frame. The click gate (frame-bridge.ts, clickedIn) reads activeElement, so it then
// refused the frame clicked and accepted the one no longer in use. Focusing the frame's window instead keeps
// activeElement true.

// returnFocus answers Base UI's finalFocus: false once it has put the focus back into a frame itself.
export function returnFocus(opener: Element | null): boolean {
  if (!(opener instanceof HTMLIFrameElement) || !opener.isConnected || !opener.contentWindow) return true
  opener.contentWindow.focus()
  return false
}
