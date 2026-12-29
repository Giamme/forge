// Who has the keys, in WebKit. Once the app gave them to a frame, WebKit goes on naming it as document.activeElement wherever
// they go from there: with a press or a Tab into another extension's page, or with a press on the app's ground to the app's
// page itself. And it does nothing at the focus() of a frame that it names. So a press in the second of two extensions did
// not count, its tab was not the one in use, and a menu gave the keys back to the first.
//
// Each window hears of it as they come and go: the app's, and that of a frame's page, which tells the app (frame-heads.ts).
// So while the browser names a frame, activeElement is here what got them last, for all who ask, the libraries too. Firefox
// names the right one by itself.
import { isElement, isFrame } from './elements'

const got = new WeakMap<Document, Element>() // what got them last: a frame, or the body for the app's page itself

const named = (doc: Document): Element | null => Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')!.get!.call(doc)

// nameRight has a window of the app name the right one.
export function nameRight(win: Window) {
  const doc = win.document
  const hear = (type: 'focus' | 'blur', what: () => void) => win.addEventListener(type, ({ target }) => isElement(target) || what(), true)
  hear('focus', () => got.set(doc, doc.body))
  hear('blur', () => got.delete(doc))
  const get = () => {
    const at = named(doc)
    const last = got.get(doc)
    return isFrame(at) && last?.isConnected ? last : at
  }
  Object.defineProperty(doc, 'activeElement', { configurable: true, get })
}

// gotKeys hears from a frame's page that it got them. While the app's page has them, that is old news.
export function gotKeys(frame: HTMLIFrameElement) {
  const doc = frame.ownerDocument
  if (got.get(doc) !== doc.body) got.set(doc, frame)
}

// lostKeys hears from it that it lost them: to whom, another says, or the browser. With its whole window, it gets them again.
export function lostKeys(frame: HTMLIFrameElement) {
  const doc = frame.ownerDocument
  if (got.get(doc) === frame && doc.hasFocus()) got.delete(doc)
}

// giveKeys gives them to a frame with focus, its own focus().
export function giveKeys(frame: HTMLIFrameElement, focus: () => void) {
  const doc = frame.ownerDocument
  if (named(doc) === frame && doc.activeElement !== frame && doc.hasFocus()) toPage(doc)
  focus()
  if (named(doc) === frame) got.set(doc, frame)
}

// toPage gives them to the app's page itself, and to nothing in particular there.
export function toPage(doc: Document) {
  doc.defaultView?.focus()
  const at = named(doc)
  if (isFrame(at)) at.blur()
}
