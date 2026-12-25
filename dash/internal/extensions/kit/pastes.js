// A picture that is pasted, where WebKit on Linux says nothing of it: the event has no file, and tells of none. It draws the
// app's own window there. While a paste is handled it gives the page what is on the clipboard, as the person has just asked
// for it, and at no other time. So a paste with nothing in it to insert is held, and comes once more with the picture. The
// app's pages have this file too (web/src/lib/pastes.ts).
import { keepsFiles } from './drops.js'

const PICTURE = 'image/png' // what WebKit makes of any picture on the clipboard

// mendPastes gives the page of a window the pictures that are pasted into it, until what it returns is called.
export function mendPastes(win) {
  if (!keepsFiles(win)) return () => undefined
  const pasted = async (event) => {
    const { isTrusted, clipboardData: brought } = event
    if (!isTrusted || !brought || brought.files.length) return
    const markup = brought.getData('text/html')
    if (brought.types.some((type) => type !== 'Files' && (type !== 'text/html' || hasWords(win, markup)))) return
    event.stopImmediatePropagation()
    event.preventDefault()
    const [to] = event.composedPath()
    const clipboardData = new win.DataTransfer()
    if (markup) clipboardData.setData('text/html', markup)
    for (const one of await win.navigator.clipboard.read().catch(() => [])) {
      if (one.types.includes(PICTURE)) clipboardData.items.add(new win.File([await one.getType(PICTURE)], 'image.png', { type: PICTURE }))
    }
    to.dispatchEvent(new win.ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true, composed: true }))
  }
  win.addEventListener('paste', pasted, true)
  return () => win.removeEventListener('paste', pasted, true)
}

// hasWords: a picture that was copied in a browser brings its markup along, which has none.
export const hasWords = (win, markup) => new win.DOMParser().parseFromString(markup, 'text/html').body.textContent.trim() !== ''
