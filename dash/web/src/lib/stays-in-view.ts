// What one was brought to on a page stays in view while the parts above it still come. Chrome sees to that by itself.
// WebKit, which draws the app's own window on a Mac and on Linux, does not: as Forge opened on About, the page of settings
// stood a screen too high.

const ACTS = ['pointerdown', 'wheel', 'keydown'] as const

// bringIntoView brings an element of a page that scrolls into view and keeps it there. It ends with the first thing that the
// person does, from when on the page is theirs to move, or with what it returns. column is what the page holds, all of it;
// moved is told each time that it came into view.
export function bringIntoView(element: HTMLElement, column: Element, block: 'start' | 'center', moved?: () => void): () => void {
  const win = element.ownerDocument.defaultView!
  const bring = () => {
    element.scrollIntoView?.({ block })
    moved?.()
  }
  const stop = () => {
    sizes.disconnect()
    for (const act of ACTS) win.removeEventListener(act, stop, true)
  }
  bring()
  let height = column.clientHeight
  const sizes = new ResizeObserver(() => {
    if (!element.isConnected) return stop()
    if (column.clientHeight === height) return
    height = column.clientHeight
    bring()
  })
  sizes.observe(column)
  for (const act of ACTS) win.addEventListener(act, stop, true)
  return stop
}
