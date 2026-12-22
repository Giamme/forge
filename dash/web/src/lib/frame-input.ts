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

const PICKED_FOR = 5000 // ms that a pick counts, as long as a press activates a page

let counter = 0
let frameInput: { frame: HTMLIFrameElement; at: number } | null = null
let picked: { frame: HTMLIFrameElement; at: number; until: number } | null = null
let pageInput = 0
const watched = new WeakSet<Window>()

function noteFrame(doc: Document) {
  const active = doc.activeElement
  if (active instanceof HTMLIFrameElement) frameInput = { frame: active, at: ++counter }
}

// watchInput starts watching win: once per window.
export function watchInput(win: Window = window) {
  if (watched.has(win)) return
  watched.add(win)
  const doc = win.document
  // The focus leaves the page for a frame; activeElement says which once the event is over.
  win.addEventListener('blur', () => win.setTimeout(() => noteFrame(doc), 0))
  doc.addEventListener('focusin', (event) => event.target instanceof HTMLIFrameElement && noteFrame(doc), true)
  const page = () => {
    pageInput = ++counter
  }
  win.addEventListener('pointerdown', page, true)
  win.addEventListener('keydown', page, true)
}

// inputFor says that the user just picked something of a frame's on the page.
export function inputFor(frame: HTMLIFrameElement | null | undefined) {
  if (frame) picked = { frame, at: ++counter, until: performance.now() + PICKED_FOR }
}

// lastInputIn says whether the user's last click or key went to frame.
export function lastInputIn(frame: HTMLIFrameElement): boolean {
  if (picked?.frame === frame && picked.at > pageInput && performance.now() < picked.until) return true
  const active = frame.ownerDocument.activeElement
  if (active === frame) return true
  if (active instanceof HTMLIFrameElement) return false // another frame has the focus
  return frameInput?.frame === frame && frameInput.at > pageInput
}
