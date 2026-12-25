// The menu key, or Shift F10, opens the menu of what has the keyboard, and so does Control Return on a Mac since macOS 15. The
// browser says it by the event of a right press on that. WebKit does not say it so: on a Mac it tells whatever lies at the lower
// left corner of what has the keyboard, and in Forge's own window on Linux it tells nobody. There it is told here to the right one.
import { desktop } from './desktop'

export function heedMenuKey(win: Window): () => void {
  const doc = win.document
  let asks = false
  const ask = () => {
    const holder = doc.activeElement ?? doc.body
    const { left, bottom } = holder.getBoundingClientRect()
    asks = true
    holder.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: left + 1, clientY: bottom - 1 }))
    asks = false
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || desktop()?.os !== 'linux') return
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) ask()
  }
  const onMenu = (event: MouseEvent) => {
    // A press before it is a press on what it names (pressed.ts), and a field is always told of its own.
    const byKey = !asks && event.button === 2 && doc.documentElement.dataset.pressed === undefined
    if (!byKey || event.target === doc.activeElement || !doc.activeElement || doc.activeElement.matches('body, :read-write')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    ask()
  }
  win.addEventListener('keydown', onKey)
  win.addEventListener('contextmenu', onMenu, true)
  return () => {
    win.removeEventListener('keydown', onKey)
    win.removeEventListener('contextmenu', onMenu, true)
  }
}
