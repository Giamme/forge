// An extension's page stands in a frame, and the interface size is a zoom of what is around it (theme.ts). Chrome and
// WebView2 hand that zoom on to the page. WebKit, which draws the app's own window on macOS and Linux, does half of it: it
// draws the page smaller, and lays it out as if the frame were smaller too, so at 90% a tenth of every extension's panel
// stayed white. An older one hands on nothing. There the app takes the zoom off the frame and scales it itself (index.css,
// frame-scaled).
let follows: boolean | undefined

// framesFollowZoom says which kind of browser this is. It asks once, with a frame nobody sees: at half the size, its page
// has to find all of the frame's hundred pixels.
export function framesFollowZoom(): boolean {
  if (follows === undefined) {
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position: absolute; width: 100px; height: 100px; border: 0; visibility: hidden; zoom: 0.5'
    document.body.append(frame)
    const width = frame.contentDocument?.documentElement.clientWidth ?? 0
    frame.remove()
    follows = width === 0 || width === 100 // none: nothing is laid out here, as in a test
  }
  return follows
}

// The classes of a frame that fills the box it is in, and of one with a size of its own.
export const frameThatFills = () => (framesFollowZoom() ? 'h-full w-full' : 'frame-scaled')
export const frameOfItsSize = () => (framesFollowZoom() ? '' : 'frame-unzoomed')
