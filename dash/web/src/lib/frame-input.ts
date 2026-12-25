// Where the user's last click or key went: an extension's frame, or the app's page. The click gate
// (frame-bridge.ts, clickedIn) lets a frame open links, copy or open a terminal only from the user's
// own click or key in that frame.
//
// The page sees no event inside a frame. It sees the focus go there: its window blurs and its
// activeElement becomes the frame. The page's own clicks and keys it sees. Reading activeElement alone
// is not enough: a menu or the palette that closes as the user clicks into a frame gives the focus
// back to the page a moment later, and the frame's click then read as no click at all. So the page
// remembers the frame the focus went to last, and trusts it until the page has a click or key of its
// own, or another frame has the focus.
//
// A press on the page can be the frame's all the same: the user picked an entry of the frame's menu, its
// key in the page's header or its command in the palette, all of which the page draws for it (inputFor).
//
// And the app gives a frame the focus itself: who goes to an extension's page has its keys at once
// (frame-focus.ts). That is no press in it (givenTo), and one that follows moves no focus any more. The kit
// tells of each press (pressedIn), but so could a page that nobody touched. Chrome says of a message whether
// somebody pressed in the page that sent it.
//
// Chrome lets a page take the focus by itself only for some seconds after a press in it. So there the focus is
// a press in the frame that it goes to, unless the app gave it. In Firefox and WebKit a page may take it at any
// time, and it counts for nothing there, and neither does what is typed in a page that took it: the app's own
// script at the head of each page tells of the presses in it (frame-heads.ts).
//
// Nobody presses in a page that is out of sight, or beneath a question of the app's. One that was pressed in may take the
// focus by itself for as long as that press counts, also from there (out-of-sight.ts and over-frames.ts give it back).
import { isFrame } from './elements'
import { rememberKeys, tookBack } from './over-frames'

const LASTS = 5000 // ms that a press keeps a page active, in every browser

let counter = 0
let frameInput: { frame: HTMLIFrameElement; at: number } | null = null
let picked: { frame: HTMLIFrameElement; at: number; until: number } | null = null
let giving: HTMLIFrameElement | null = null // gets the focus from the app
let givenTime = -LASTS
const pressed = new WeakMap<HTMLIFrameElement, boolean>() // whether a press in it is known, since the app gave it the keys
const wentTo = new WeakMap<Document, HTMLIFrameElement>() // which has the keys because the user pressed there, or the app gave it them
let pageInput = 0
let pageInputTime = -LASTS
const watched = new WeakSet<Window>()

// inChrome says that the browser says of a message whether somebody pressed in the page that sent it: Chrome and Edge.
export const inChrome = () => 'userActivation' in MessageEvent.prototype

// inSight says whether a frame shows: its panel is in front, and it was not left (last-moment.ts).
export const inSight = (frame: HTMLIFrameElement) => frame.checkVisibility?.({ visibilityProperty: true }) ?? true

// pressNoted says that the user pressed something in a frame, or typed there.
export function pressNoted(frame: HTMLIFrameElement) {
  frameInput = { frame, at: ++counter }
  pressed.set(frame, true)
  wentTo.set(frame.ownerDocument, frame)
}

// frameAt is the frame of a window that the user is at, as far as the keys go, and isAt says whether it is this one. A page
// that took the keys by itself has them too, and what is typed there is not meant for it.
export const frameAt = (doc: Document) => wentTo.get(doc)
export const isAt = (frame: HTMLIFrameElement) => frameAt(frame.ownerDocument) === frame

// hasKeys says that a frame has the keys, and that the user is there. Chrome gives no page the keys by itself.
export const hasKeys = (frame: HTMLIFrameElement) => frame.ownerDocument.activeElement === frame && (inChrome() || isAt(frame))

function noteFrame(doc: Document) {
  const active = doc.activeElement
  if (inChrome() && isFrame(active) && active !== giving && inSight(active) && !tookBack(active)) pressNoted(active)
}

// watchInput starts watching win: once per window.
export function watchInput(win: Window = window) {
  if (watched.has(win)) return
  watched.add(win)
  const doc = win.document
  rememberKeys(doc)
  // The focus leaves the page for a frame; activeElement says which once the event is over.
  win.addEventListener('blur', () => win.setTimeout(() => noteFrame(doc), 0))
  // The page has it again, unless the browser just passes it through: as a window opens or comes to the front, the
  // window gets it for a moment, and then the frame that had it, though nobody pressed there.
  win.addEventListener('focus', () => {
    const active = doc.activeElement
    if (isFrame(active) && pressed.get(active) === false) giving = active
    else if (pageInputTime > givenTime) giving = null
    // After a press on nothing in particular of the page's.
    win.setTimeout(() => performance.now() - pageInputTime < 1000 && !isFrame(doc.activeElement) && wentTo.delete(doc))
  })
  const page = () => {
    pageInput = ++counter
    pageInputTime = performance.now()
  }
  // A key that a frame has no use for comes to its element (ui.key).
  const pageItself = ({ target }: Event) => {
    if (isFrame(target)) return
    giving = null
    wentTo.delete(doc)
  }
  doc.addEventListener('focusin', (event) => (isFrame(event.target) ? noteFrame(doc) : pageItself(event)), true)
  win.addEventListener('pointerdown', page, true)
  win.addEventListener('keydown', page, true)
  win.addEventListener('keydown', pageItself, true)
  win.addEventListener('pointerup', () => (pageInputTime = performance.now()), true) // a finger's press counts as it ends
}

// inputFor says that the user just picked something of a frame's on the page.
export function inputFor(frame: HTMLIFrameElement | null | undefined) {
  if (frame) picked = { frame, at: ++counter, until: performance.now() + LASTS }
}

// givenTo says that the app is about to give a frame the focus. back: it had it before something of the app's took it,
// so whether the user had pressed in it stays as it was.
export function givenTo(frame: HTMLIFrameElement, back = false) {
  if (!back) pressed.set(frame, false)
  giving = pressed.get(frame) === false ? frame : null
  givenTime = performance.now()
  wentTo.set(frame.ownerDocument, frame)
}

// pressedIn hears a page say that the user pressed something in it, and answers whether that is so: Chrome knows.
export function pressedIn(frame: HTMLIFrameElement, event: MessageEvent & { userActivation?: UserActivation | null }): boolean {
  if (!event.userActivation?.isActive) return false
  if (pressed.get(frame) === false && frame.ownerDocument.activeElement === frame) pressNoted(frame)
  return true
}

// activated says whether the user just pressed something in the frame's window, or in a frame there.
export const activated = (frame: HTMLIFrameElement) => !!frame.ownerDocument.defaultView?.navigator.userActivation?.isActive

// isWith says whether the person is at the extension whose page frame is: their last click or key went to one of its
// pages, or they picked something of one's on the app's page, however long ago, and did nothing elsewhere since.
export function isWith(frame: HTMLIFrameElement): boolean {
  const its = (other: HTMLIFrameElement) => other === frame || (!!frame.dataset.extension && other.dataset.extension === frame.dataset.extension)
  if (picked && its(picked.frame) && picked.at > Math.max(pageInput, frameInput?.at ?? 0)) return true
  const active = frame.ownerDocument.activeElement
  const at = isFrame(active) ? active : frameInput?.frame
  return !!at && its(at) && lastInputIn(at)
}

// lastInputIn says whether the user's last click or key went to frame.
export function lastInputIn(frame: HTMLIFrameElement): boolean {
  if (picked?.frame === frame && picked.at > pageInput && performance.now() < picked.until) return true
  const active = frame.ownerDocument.activeElement
  if (isFrame(active) && active !== frame) return false // another frame has the focus
  if (active === frame && !isPressed(frame)) return false
  return (active === frame && inSight(frame)) || (frameInput?.frame === frame && frameInput.at > pageInput)
}

// isPressed says of the frame that has the keys whether it has them with a press in it.
function isPressed(frame: HTMLIFrameElement): boolean {
  if (!inChrome()) return isAt(frame) && pressed.get(frame) === true
  if (pressed.get(frame) !== false) return true
  // A press makes the app's page active too, for five seconds: once those of any press from before are over, it was one there.
  if (!activated(frame) || performance.now() - Math.max(givenTime, pageInputTime) <= LASTS) return false
  pressNoted(frame)
  return true
}
