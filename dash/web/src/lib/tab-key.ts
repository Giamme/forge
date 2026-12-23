// WebKit on Linux, which draws the app's own window there, does not know the name of Tab when Shift is held with it: the
// event says key 'Unidentified', and only its code says Tab. nameTab gives such a key its name before anything hears of
// it, so what waits for Tab (a menu, a dialog, frame-tab.ts) need not know of this. An extension's page has its own
// listener for it, in the kit.
export function nameTab(win: Window): () => void {
  const name = (event: KeyboardEvent) => {
    if (event.key === 'Unidentified' && event.code === 'Tab') Object.defineProperty(event, 'key', { value: 'Tab' })
  }
  win.addEventListener('keydown', name, true)
  return () => win.removeEventListener('keydown', name, true)
}
