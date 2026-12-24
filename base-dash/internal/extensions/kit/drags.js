// What WebKit leaves out around a drag of the browser's own: of a tab on its way to another place, a link, a selected text.
// WebKit draws the app's own window on macOS and Linux. The app's pages have this file too (web/src/lib/drags.ts).
//
// Once a drag is over it takes the button of the mouse for held. The next press is then a mere move of the pointer to it:
// `pointerdown` does not come, and what waits for that one hears nothing, as the edge between two panels or a canvas
// (https://bugs.webkit.org/show_bug.cgi?id=223594).
//
// On Linux nobody hears that a drag is over which nothing took: `dragend` does not come. What was faded for it stays so, and
// the dock keeps the pointer out of the extensions' pages until then.

// HELD is what `buttons` is while only one button is held, by the number that it has as `button`.
const HELD = [1, 4, 2, 8, 16]
// While a drag goes on, the pointer tells the page nothing but a stray move as it starts. So many moves in a row say that
// it is over.
const MOVES = 3

// mendDrags gives a window what is left out, until what it returns is called.
export function mendDrags(win) {
  let dragged = null // what is on its way, from its `dragstart` to its `dragend`
  let moves = 0 // of the pointer, since the drag was last heard of
  let quiet = false // whether the press at hand has no events of the mouse

  const begins = (event) => {
    if (!event.isTrusted) return
    dragged = event.defaultPrevented ? null : { from: event.composedPath()[0], dataTransfer: event.dataTransfer }
    moves = 0
  }
  const goesOn = () => (moves = 0)
  const ends = () => (dragged = null)
  const over = () => {
    if (!dragged) return
    const { from, dataTransfer } = dragged
    dragged = null
    from.dispatchEvent(new win.DragEvent('dragend', { bubbles: true, composed: true, dataTransfer }))
  }

  const moved = (event) => {
    if (!event.isTrusted || event.pointerType !== 'mouse') return
    // A move that comes with a button, the only one that is held, is that button going down.
    if (event.buttons !== HELD[event.button]) {
      if (dragged && ++moves >= MOVES) over()
      return
    }
    over()
    event.stopImmediatePropagation()
    const [pressed] = event.composedPath() // also what lies in a shadow root, as a board's frames do
    quiet = !pressed.dispatchEvent(new win.PointerEvent('pointerdown', event))
  }
  // Who prevents a pointerdown has no mousedown and no mouseup after it, and the keyboard stays where it is.
  const hold = (event) => {
    if (!quiet || !event.isTrusted) return
    event.stopImmediatePropagation()
    event.preventDefault()
    if (event.type === 'mouseup') quiet = false
  }

  const early = { pointerdown: (event) => event.isTrusted && over(), pointermove: moved, mousedown: hold, mouseup: hold, drag: goesOn, dragenter: goesOn, dragover: goesOn, dragend: ends }
  for (const [type, heard] of Object.entries(early)) win.addEventListener(type, heard, true)
  win.addEventListener('dragstart', begins) // after whoever may prevent it
  return () => {
    for (const [type, heard] of Object.entries(early)) win.removeEventListener(type, heard, true)
    win.removeEventListener('dragstart', begins)
  }
}
