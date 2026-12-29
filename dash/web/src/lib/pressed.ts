// Whether the last thing a person did by hand was a press. In WebKit, which draws the app's own window on a Mac, a press
// on a link or a key gives it no focus. Where the page then puts the focus on something itself, as on the tab of a page
// that opens, WebKit takes that for the keyboard's doing and draws its ring there, and as the app starts so does every
// browser. So <html> has a mark from a press until the next key, and from the start on (index.html), and the ring stays
// away meanwhile (index.css), but for a field to write in.

// The pages that lost the mark by the last key.
const lost = new WeakSet<Document>()

// keysAgain says that a key was pressed: also one that the page heard of in another way than from the browser.
export function keysAgain(doc: Document) {
  if (doc.documentElement.dataset.pressed === undefined) lost.delete(doc)
  else lost.add(doc)
  delete doc.documentElement.dataset.pressed
}

// onlyRead says that the last key scrolled the page (lib/page-keys.ts): it asks nothing about where the keys are, so the
// mark is there again before the page is drawn.
export function onlyRead(doc: Document) {
  if (lost.has(doc)) doc.documentElement.dataset.pressed = ''
}

// heedPresses keeps the mark of a window. It hears of a press or a key before anything that moves the focus for it.
export function heedPresses(win: Window): () => void {
  const down = () => (win.document.documentElement.dataset.pressed = '')
  const key = () => keysAgain(win.document)
  win.addEventListener('pointerdown', down, true)
  win.addEventListener('keydown', key, true)
  return () => {
    win.removeEventListener('pointerdown', down, true)
    win.removeEventListener('keydown', key, true)
  }
}
