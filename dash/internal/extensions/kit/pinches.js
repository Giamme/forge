// Two fingers that pinch on a trackpad. A browser tells a page of it as of a wheel with Ctrl held, and that is what the app's
// canvases go nearer and farther by (stage.js). The web view that draws the app's own window on Linux has no word for it, and
// makes the whole page larger. There the window keeps the pinch from it and tells the app's page (window/pinch_linux.go), which
// hands it on to the page that lies beneath, and here it becomes that wheel. The app's pages have this file too
// (web/src/lib/pinches.ts).

// How far the wheel turns, in px, for what becomes smaller by the factor e, in every browser.
const TURN = 100

// pinchAt is for a pinch that the window tells of: times is how much farther the fingers are apart than when it last told of
// them. x and y are where the pointer is, as parts of the page's own width and height, which a page beneath may count otherwise.
export function pinchAt(win, { times, x, y }) {
  if (!(times > 0)) return
  const [clientX, clientY] = [x * win.innerWidth, y * win.innerHeight]
  let thing = win.document.elementFromPoint(clientX, clientY)
  for (let inner; (inner = thing?.shadowRoot?.elementFromPoint(clientX, clientY)); ) thing = inner
  if (thing?.localName === 'iframe') {
    const box = thing.getBoundingClientRect()
    const there = { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height }
    return void thing.contentWindow?.postMessage({ forge: 'pinch', times, ...there }, '*')
  }
  const how = { clientX, clientY, ctrlKey: true, bubbles: true, cancelable: true, composed: true }
  thing?.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -TURN * Math.log(times), ...how }))
}

// mendPinches has the page of a window hear of such a pinch from the page around it, until what it returns is called.
export function mendPinches(win) {
  const told = ({ source, data }) => data?.forge === 'pinch' && source === win.parent && source !== win && pinchAt(win, data)
  const hears = { message: told }
  // The app's own window is no browser: two fingers that nobody takes are not to make the whole page larger there, with its
  // title bar. On a Mac they do not, and on Linux the window sees to that. On Windows the page does: on a trackpad they do
  // nothing then, and on a screen that hears fingers they only scroll.
  if (win.chrome?.webview) {
    hears.wheel = (event) => event.ctrlKey && event.preventDefault()
    win.document.documentElement.style.touchAction = 'pan-x pan-y'
  }
  // Before anybody else, who may keep an event from the others.
  for (const [type, heard] of Object.entries(hears)) win.addEventListener(type, heard, { capture: true, passive: false })
  return () => {
    for (const [type, heard] of Object.entries(hears)) win.removeEventListener(type, heard, true)
  }
}
