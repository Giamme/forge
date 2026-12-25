// Two fingers that pinch on a trackpad. A browser tells a page of it as of a wheel with Ctrl held, and that is what the app's
// canvases go nearer and farther by (stage.js). WebKit, which draws the app's own window on macOS and Linux, does not. On a Mac
// it has events of its own for it. On Linux it has none, and makes the whole page larger: there the window keeps the pinch from
// it and tells the app's page (window/pinch_linux.go), which hands it on to the page that lies beneath. Here each becomes that
// wheel. The app's pages have this file too (web/src/lib/pinches.ts).

// How far the wheel turns, in px, for what becomes smaller by the factor e. Chrome and Firefox say the same.
const TURN = 100

// turned hands a pinch on to a thing: times is how much farther the fingers are apart than when the thing last heard of them. It
// says whether the thing takes it.
function turned(win, thing, times, { clientX, clientY, screenX, screenY, shiftKey, altKey, metaKey }) {
  const place = { clientX, clientY, screenX, screenY, shiftKey, altKey, metaKey }
  const how = { ctrlKey: true, bubbles: true, cancelable: true, composed: true }
  const wheel = new win.WheelEvent('wheel', { deltaY: -TURN * Math.log(times), ...place, ...how })
  thing.dispatchEvent(wheel)
  return wheel.defaultPrevented
}

// pinchAt is for a pinch that the window tells of. x and y are where the pointer is, as parts of the page's own width and height,
// which a page beneath may count otherwise.
export function pinchAt(win, { times, x, y }) {
  if (!(times > 0)) return
  const [clientX, clientY] = [x * win.innerWidth, y * win.innerHeight]
  let thing = win.document.elementFromPoint(clientX, clientY)
  for (let inner; (inner = thing?.shadowRoot?.elementFromPoint(clientX, clientY)); ) thing = inner
  if (thing?.localName !== 'iframe') return void (thing && turned(win, thing, times, { clientX, clientY }))
  const box = thing.getBoundingClientRect()
  thing.contentWindow?.postMessage({ forge: 'pinch', times, x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height }, '*')
}

// mendPinches gives the page of a window that wheel, until what it returns is called.
export function mendPinches(win) {
  let apart = 1 // the fingers, as the last event had them
  const goesOn = (event) => {
    const { scale } = event
    // Fingers on the glass of a tablet make these events too, and are heard as the pointers that they are (stage.js).
    if (!(scale > 0) || win.navigator.maxTouchPoints) return
    const [thing] = event.composedPath()
    if (turned(win, thing, scale / apart, event)) event.preventDefault() // the page itself stays as large as it is
    apart = scale
  }
  // A pinch that nobody takes as it begins makes the page larger in Safari, which tells no more of it then.
  const begins = (event) => {
    apart = event.scale
    goesOn(event)
  }
  const told = ({ source, data }) => data?.forge === 'pinch' && source === win.parent && source !== win && pinchAt(win, data)
  const hears = { gesturestart: begins, gesturechange: goesOn, message: told }
  // The app's own window is no browser: two fingers that nobody takes would make the whole page larger there, with its title
  // bar. On a screen that hears fingers they only scroll it, and those on a trackpad do nothing on Windows either. (WebView2
  // can be told so, by IsPinchZoomEnabled. Then no page hears of a trackpad's.)
  if (win.chrome?.webview ?? win.webkit?.messageHandlers) win.document.documentElement.style.touchAction = 'pan-x pan-y'
  if (win.chrome?.webview) hears.wheel = (event) => event.ctrlKey && event.preventDefault()
  // Before anybody else, who may keep an event from the others.
  for (const [type, heard] of Object.entries(hears)) win.addEventListener(type, heard, { capture: true, passive: false })
  return () => {
    for (const [type, heard] of Object.entries(hears)) win.removeEventListener(type, heard, true)
  }
}
