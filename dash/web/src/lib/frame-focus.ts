// The keys into an extension's frame. After iframe.focus(), Chrome leaves the page's document.activeElement on that
// frame even once the user clicks into another one, and the click gate reads it (frame-input.ts): there the frame's
// window is given the focus. WebKit does nothing at the focus() of a window that nobody has pressed in yet: there it is
// the element's.
import { givenTo, inChrome } from './frame-input'

// intoFrame gives an extension's page the keys.
export function intoFrame(frame: HTMLIFrameElement | null | undefined) {
  if (!frame || frame.ownerDocument.activeElement === frame) return
  givenTo(frame)
  focus(frame)
}

// backInto gives them back to a frame that had them before a menu or a dialog of the app's took them.
export function backInto(frame: HTMLIFrameElement) {
  givenTo(frame, true)
  focus(frame)
}

function focus(frame: HTMLIFrameElement) {
  if (inChrome()) frame.contentWindow?.focus()
  else frame.focus()
}

// returnFocus answers Base UI's finalFocus, which gives the focus back to the element that had it: false once it has
// put the focus back into a frame itself.
export function returnFocus(opener: Element | null): boolean {
  if (!(opener instanceof HTMLIFrameElement) || !opener.isConnected || !opener.contentWindow) return true
  backInto(opener)
  return false
}
