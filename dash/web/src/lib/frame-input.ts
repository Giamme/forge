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
// somebody pressed in the page that sent it. The other browsers do not: there the app's own script tells, which
// the server puts at the head of each page (internal/server/watch.js), on a channel that no script of the page
// can reach (hearHead). Where even that is not known, for a page that came again in its frame, and for one in
// a window of its own, a press shows by the time: it makes the app's page active too, for five seconds, so once
// those of any press from before are over, it was one in the frame.
//
// Nobody presses in a page that is out of sight, or beneath a question of the app's. One that was pressed in may take the
// focus by itself for as long as that press counts, also from there (out-of-sight.ts and over-frames.ts give it back).
import { isHere } from './bridge'
import { rememberKeys, tookBack } from './over-frames'

const LASTS = 5000 // ms that a press keeps a page active, in every browser

let counter = 0
let frameInput: { frame: HTMLIFrameElement; at: number } | null = null
let picked: { frame: HTMLIFrameElement; at: number; until: number } | null = null
let giving: HTMLIFrameElement | null = null // gets the focus from the app
let givenTime = -LASTS
const unpressed = new WeakSet<HTMLIFrameElement>() // was given the keys, and no press in it is known since
const heads = new WeakMap<MessageEventSource, MessagePort | null>() // where the head of a page tells of presses, by the page's window
let pageInput = 0
let pageInputTime = -LASTS
const watched = new WeakSet<Window>()

// inChrome says that the browser says of a message whether somebody pressed in the page that sent it: Chrome and Edge.
export const inChrome = () => 'userActivation' in MessageEvent.prototype

// inSight says whether a frame shows: its panel is in front, and it was not left (last-moment.ts).
export const inSight = (frame: HTMLIFrameElement) => frame.checkVisibility?.({ visibilityProperty: true }) ?? true

function pressNoted(frame: HTMLIFrameElement) {
  frameInput = { frame, at: ++counter }
  unpressed.delete(frame)
}

// noteHead takes the channel that comes with the first word of a page. A page could bring one of its own, but only after
// the app's script, which runs before any of its: so a second word is that of a page that came again, or none to believe.
function noteHead({ source, data, ports }: MessageEvent) {
  if (!source || !isHere(data)) return
  heads.get(source)?.close()
  heads.set(source, heads.has(source) ? null : (ports?.[0] ?? null))
}

const headOf = (frame: HTMLIFrameElement) => (inChrome() || !frame.contentWindow ? null : heads.get(frame.contentWindow))

function noteFrame(doc: Document) {
  const active = doc.activeElement
  if (active instanceof HTMLIFrameElement && active !== giving && inSight(active) && !tookBack(active)) pressNoted(active)
}

// watchInput starts watching win: once per window.
export function watchInput(win: Window = window) {
  if (watched.has(win)) return
  watched.add(win)
  const doc = win.document
  rememberKeys(doc)
  // A window of a panel's own (a popout) has its frame before anybody listens there: the first word heard need not be the first.
  if (win === window) win.addEventListener('message', noteHead)
  // The focus leaves the page for a frame; activeElement says which once the event is over.
  win.addEventListener('blur', () => win.setTimeout(() => noteFrame(doc), 0))
  // The page has it again, unless the browser just passes it through: as a window opens or comes to the front, the
  // window gets it for a moment, and then the frame that had it, though nobody pressed there.
  win.addEventListener('focus', () => {
    const active = doc.activeElement
    if (active instanceof HTMLIFrameElement && unpressed.has(active)) giving = active
    else if (pageInputTime > givenTime) giving = null
  })
  doc.addEventListener('focusin', (event) => (event.target instanceof HTMLIFrameElement ? noteFrame(doc) : (giving = null)), true)
  const page = () => {
    pageInput = ++counter
    pageInputTime = performance.now()
  }
  win.addEventListener('pointerdown', page, true)
  win.addEventListener('keydown', page, true)
  win.addEventListener('pointerup', () => (pageInputTime = performance.now()), true) // a finger's press counts as it ends
}

// inputFor says that the user just picked something of a frame's on the page.
export function inputFor(frame: HTMLIFrameElement | null | undefined) {
  if (frame) picked = { frame, at: ++counter, until: performance.now() + LASTS }
}

// givenTo says that the app is about to give a frame the focus. back: it had it before something of the app's took it,
// so whether the user had pressed in it stays as it was.
export function givenTo(frame: HTMLIFrameElement, back = false) {
  if (!back) unpressed.add(frame)
  giving = unpressed.has(frame) ? frame : null
  givenTime = performance.now()
}

type Told = MessageEvent & { userActivation?: UserActivation | null }

// isPressed says whether what a page tells of a press in it may be so: in Chrome the browser says it. Elsewhere nobody does,
// and the page's word is not needed where the head of it tells of presses.
export const isPressed = (frame: HTMLIFrameElement, event: Told): boolean => (inChrome() ? !!event.userActivation?.isActive : !headOf(frame))

// pressedIn hears a page say that the user pressed something in it.
export function pressedIn(frame: HTMLIFrameElement, event: Told) {
  if (inChrome() && event.userActivation?.isActive) pressIn(frame)
}

function pressIn(frame: HTMLIFrameElement) {
  if (unpressed.has(frame) && frame.ownerDocument.activeElement === frame) pressNoted(frame)
}

// hearHead has heard called for each press that the head of the frame's page tells of, and whether it was a key's.
export function hearHead(frame: HTMLIFrameElement, heard: (key: boolean) => void) {
  const head = headOf(frame)
  if (!head) return
  head.onmessage = ({ data }) => {
    pressIn(frame)
    heard(data === true)
  }
}

// activated says whether the user just pressed something in the frame's window, or in a frame there.
export const activated = (frame: HTMLIFrameElement) => !!frame.ownerDocument.defaultView?.navigator.userActivation?.isActive

// isWith says whether the person is at the extension whose page frame is: their last click or key went to one of its
// pages, or they picked something of one's on the app's page, however long ago, and did nothing elsewhere since.
export function isWith(frame: HTMLIFrameElement): boolean {
  const its = (other: HTMLIFrameElement) => other === frame || (!!frame.dataset.extension && other.dataset.extension === frame.dataset.extension)
  if (picked && its(picked.frame) && picked.at > Math.max(pageInput, frameInput?.at ?? 0)) return true
  const active = frame.ownerDocument.activeElement
  const at = active instanceof HTMLIFrameElement ? active : frameInput?.frame
  return !!at && its(at) && lastInputIn(at) === true
}

// lastInputIn says whether the user's last click or key went to frame; 'soon': it is not known yet, and will be soon.
export function lastInputIn(frame: HTMLIFrameElement): boolean | 'soon' {
  if (picked?.frame === frame && picked.at > pageInput && performance.now() < picked.until) return true
  const active = frame.ownerDocument.activeElement
  if (active instanceof HTMLIFrameElement && active !== frame) return false // another frame has the focus
  if (active === frame && unpressed.has(frame)) {
    if (!activated(frame)) return false
    if (performance.now() - Math.max(givenTime, pageInputTime) <= LASTS) return !inChrome() && !headOf(frame) && 'soon'
    pressNoted(frame)
  }
  return (active === frame && inSight(frame)) || (frameInput?.frame === frame && frameInput.at > pageInput)
}
