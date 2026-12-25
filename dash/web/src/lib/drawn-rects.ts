// Where a thing is on the page, as every browser says it today: where it is drawn, in the pixels that the pointer counts in too.
// An older WebKit (that of macOS 15, and WebKitGTK before 2.52) says it in the thing's own pixels. The interface size is a zoom, so
// at 90% a key that is drawn 90 pixels from the edge is "at 100" there, with the pointer over it at 90. What measures the page
// is not made for that (dockview, Base UI, xterm, this app): menus opened beside their keys, an extension's panel stood beside
// its place, and what was dragged landed elsewhere. So such a WebKit is taught to say what the others say.
export function sayWhereDrawn(): void {
  if (saysWhereDrawn()) return
  for (const kind of [Element, Range]) {
    const { getBoundingClientRect, getClientRects } = kind.prototype
    kind.prototype.getBoundingClientRect = function (this: Element | Range) {
      return drawn(getBoundingClientRect.call(this as Element & Range), zoomOf(this))
    }
    kind.prototype.getClientRects = function (this: Element | Range) {
      const zoom = zoomOf(this)
      const rects = [...getClientRects.call(this as Element & Range)].map((rect) => drawn(rect, zoom))
      return Object.assign(rects, { item: (i: number) => rects[i] ?? null }) as unknown as DOMRectList
    }
  }
}

// saysWhereDrawn asks for the place of something at half its size, which nobody sees. A test lays nothing out, and says 0.
function saysWhereDrawn(): boolean {
  const probe = document.createElement('div')
  probe.style.cssText = 'position: absolute; width: 100px; height: 1px; visibility: hidden; zoom: 0.5'
  document.body.append(probe)
  const { width } = probe.getBoundingClientRect()
  probe.remove()
  return width < 75
}

const drawn = (rect: DOMRect, zoom: number) => (zoom === 1 ? rect : new DOMRect(rect.x * zoom, rect.y * zoom, rect.width * zoom, rect.height * zoom))

// zoomOf is how much larger than its own pixels a thing is drawn: its zoom, times that of all it is in.
function zoomOf(of: Element | Range): number {
  const at = of instanceof Range ? of.startContainer : of
  let zoom = 1
  for (let el = at instanceof Element ? at : at.parentElement; el; el = el.parentElement ?? hostOf(el)) zoom *= Number(getComputedStyle(el).zoom) || 1
  return Math.abs(zoom - 1) < 1e-6 ? 1 : zoom
}

function hostOf(el: Element): Element | null {
  const root = el.getRootNode()
  return root instanceof ShadowRoot ? root.host : null
}
