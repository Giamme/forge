// The keys into an extension's frame. After iframe.focus(), Chrome leaves the page's document.activeElement on that
// frame even once the user clicks into another one, and the click gate reads it (frame-input.ts): there the frame's
// window is given the focus. WebKit does nothing at the focus() of a window that nobody has pressed in yet: there it is
// the element's.
import { toPage } from './active-frame'
import { isFrame } from './elements'
import { givenTo, hasKeys, inChrome } from './frame-input'

// intoFrame gives an extension's page the keys. It answers false where the browser gave none: other than Chrome's, it does
// not to a frame that is not drawn yet, as in a tab that was behind until now.
export function intoFrame(frame: HTMLIFrameElement | null | undefined): boolean {
  if (!frame) return false
  if (hasKeys(frame)) return true
  givenTo(frame)
  focus(frame)
  return inChrome() || hasKeys(frame)
}

// backInto gives them back to a frame that had them before a menu or a dialog of the app's took them.
export function backInto(frame: HTMLIFrameElement) {
  givenTo(frame, true)
  focus(frame)
}

// outOf takes the keys from a frame: they are the app's page's then. WebKit keeps them there at its blur().
export function outOf(frame: HTMLIFrameElement) {
  const doc = frame.ownerDocument
  if (inChrome() || !doc.hasFocus()) frame.blur()
  else toPage(doc)
}

function focus(frame: HTMLIFrameElement) {
  if (inChrome()) frame.contentWindow?.focus()
  else frame.focus()
}

// returnFocus answers Base UI's finalFocus, which gives the focus back to the element that had it: false once it has
// put the focus back into a frame itself.
export function returnFocus(opener: Element | null): boolean {
  if (!isFrame(opener) || !opener.isConnected || !opener.contentWindow) return true
  backInto(opener)
  return false
}
