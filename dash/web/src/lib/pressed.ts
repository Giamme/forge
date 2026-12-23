// Whether the last thing a person did by hand was a press. In WebKit, which draws the app's own window on a Mac, a press
// on a link or a key gives it no focus. Where the page then puts the focus on something itself, as on the tab of a page
// that opens, WebKit takes that for the keyboard's doing and draws its ring there. So <html> has a mark from a press until
// the next key, and the ring stays away meanwhile (index.css), but for a field to write in.

// keysAgain says that a key was pressed: also one that the page heard of in another way than from the browser.
export function keysAgain(doc: Document) {
  delete doc.documentElement.dataset.pressed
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
    key()
  }
}
