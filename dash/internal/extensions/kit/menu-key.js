// The menu key, or Shift F10, opens the menu of what has the keyboard, and so does Control Return on a Mac since macOS 15. Other
// browsers say so by the event of a right press on that. WebKit, which draws the app's own window on macOS and Linux, does not:
// on a Mac it tells whatever lies at the lower left corner of what has the keyboard, and on Linux nobody. There the right one is
// told here. The app's pages have this file too (web/src/lib/menu-key.ts).
import { keepsFiles } from './drops.js'

const KEY = { key: 'ContextMenu', code: 'ContextMenu' }

// mendMenuKey does so in the page of a window, until what it returns is called. pressed says whether the last thing that the
// person did there was a press.
export function mendMenuKey(win, pressed) {
  const { document: page, navigator } = win
  const mac = navigator.platform.startsWith('Mac')
  const silent = keepsFiles(win)
  const all = { bubbles: true, cancelable: true, composed: true }
  let asks = false

  // at is what has the keyboard, in a shadow root too.
  const at = () => {
    let holder = page.activeElement ?? page.body
    while (holder.shadowRoot?.activeElement) holder = holder.shadowRoot.activeElement
    return holder
  }
  // A text has a menu of the system's, and a terminal of the app's has the key for its program.
  const inText = (holder) => holder.matches(':read-write')
  const inTerminal = (holder) => holder.closest('.xterm') !== null
  const ask = (holder) => {
    const { left, bottom } = holder.getBoundingClientRect()
    asks = true
    holder.dispatchEvent(new win.MouseEvent('contextmenu', { ...all, clientX: left + 1, clientY: bottom - 1 }))
    asks = false
  }
  // Some lists hear the key itself, as those of the kit do (controls.js).
  const askByKey = (holder) => holder.dispatchEvent(new win.KeyboardEvent('keydown', { ...KEY, ...all })) && ask(holder)

  // Before anybody takes it for Return: a message would be sent that way before it is written. In a text it is left to the system,
  // which brings its menu there. (Not in a field of one line in the app's own window: WebKit itself takes it for Return in one.)
  const onReturn = (event) => {
    const { key, ctrlKey, shiftKey, altKey, metaKey } = event
    if (!mac || key !== 'Enter' || !ctrlKey || shiftKey || altKey || metaKey) return
    const holder = at()
    if (inTerminal(holder)) return
    event.stopImmediatePropagation()
    if (inText(holder)) return
    event.preventDefault()
    if (!event.repeat) askByKey(holder)
  }
  const onKey = (event) => {
    if (event.defaultPrevented || event.repeat || !silent) return
    if (event.key === KEY.key || (event.key === 'F10' && event.shiftKey)) ask(at())
  }
  // The system's key can be another one on a Mac, by its settings.
  const onMenu = (event) => {
    const holder = at()
    if (asks || event.button !== 2 || pressed() || holder === page.body || inText(holder) || event.composedPath()[0] === holder) return
    event.preventDefault()
    event.stopImmediatePropagation()
    askByKey(holder)
  }
  win.addEventListener('keydown', onReturn, true)
  win.addEventListener('keydown', onKey)
  win.addEventListener('contextmenu', onMenu, true)
  return () => {
    win.removeEventListener('keydown', onReturn, true)
    win.removeEventListener('keydown', onKey)
    win.removeEventListener('contextmenu', onMenu, true)
  }
}
