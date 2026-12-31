// spare.js: a frame that is drawn where nobody sees it: to look a page over in the scheme that the canvas does not show
// (pane.js), or to measure it at another size (framing.js).
import { FrameView } from './frame.js'

export function spareView() {
  const host = document.body.appendChild(document.createElement('div'))
  host.className = 'spare'
  return new FrameView(host.appendChild(document.createElement('div')))
}

// away ends such a frame.
export function away(view) {
  view.stop()
  view.root.host.closest('.spare')?.remove()
}
