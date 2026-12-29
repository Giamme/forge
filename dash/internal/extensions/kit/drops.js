// Files that are dropped on a page, where WebKit on Linux keeps them from it. It draws the app's own window there, and tells a
// page of a file that is let go of over it only what it tells of a link, and not where it leads
// (https://webkit.org/b/271957). A field for files has them, though. So as long as files are held over the page, such a field
// lies over it, unseen, and what is beneath hears of them as in every other browser: `dragenter`, `dragover` and `dragleave`
// with the kind "Files", and a `drop` that has them. The app's pages have this file too (web/src/lib/dropped-files.ts).

// keepsFiles says whether WebKit on Linux draws the pages of a window. How it does this can only be seen at a drop, which is
// too late.
export const keepsFiles = ({ navigator }) => navigator.vendor.startsWith('Apple') && navigator.platform.startsWith('Linux')

// bringsFiles says whether a drag brings files, by the kinds that a page hears of it. WebKit on Linux does not call a file one:
// it tells of an address and of a link then, and never of words.
export const bringsFiles = (types) =>
  types.includes('Files') || (types.includes('text/uri-list') && types.includes('text/html') && !types.includes('text/plain'))

// What has its files by itself: a field of the page's own, and a frame, whose page does as this one.
const BY_ITSELF = 'iframe, input[type=file]'
// While a drag goes on, the pointer tells the page nothing but a stray move. So many moves in a row say that it is over.
const MOVES = 3

// mendDrops gives the page of a window the files that are dropped on it, until what it returns is called.
export function mendDrops(win) {
  if (!keepsFiles(win)) return () => undefined
  const { document } = win
  let field = null // what lies over the page
  let reached = false // whether the browser has them over the field, and no longer over what they came to first
  let beneath = null // what they are held over
  let dropped = null // the drop whose files the field is about to have
  let moves = 0 // of the pointer, since the drag was last heard of

  // tell has a thing hear of the files, and says whether it takes them.
  const tell = (type, to, { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey }, files = []) => {
    const dataTransfer = new win.DataTransfer()
    for (const file of files) dataTransfer.items.add(file)
    // One that a page makes has no word of files that are only held, and forgets the answer.
    Object.defineProperties(dataTransfer, { types: { value: ['Files'] }, dropEffect: { value: 'copy', writable: true } })
    const place = { clientX, clientY, screenX, screenY, ctrlKey, shiftKey, altKey, metaKey }
    const event = new win.DragEvent(type, { ...place, dataTransfer, bubbles: true, cancelable: type !== 'dragleave', composed: true })
    to.dispatchEvent(event)
    return event.defaultPrevented && dataTransfer.dropEffect !== 'none'
  }

  // under is what lies beneath the field at the pointer, in a shadow root too.
  const under = ({ clientX, clientY }) => {
    const top = (root) => root.elementsFromPoint(clientX, clientY).find((one) => one !== field && one.getRootNode() === root)
    let found = top(document)
    for (let inner; found?.shadowRoot && (inner = top(found.shadowRoot)); ) found = inner
    return found ?? document.documentElement
  }

  // lay puts the field over all there is. While a dialog is open, nothing outside of it is there for the pointer.
  const lay = () => {
    field = document.createElement('input')
    Object.assign(field, { type: 'file', multiple: true, tabIndex: -1, ariaHidden: 'true', popover: 'manual' })
    field.style.cssText = 'position: fixed; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0'
    const dialog = [...document.querySelectorAll('dialog:modal')].at(-1)
    ;(dialog ?? document.documentElement).append(field)
    field.showPopover()
  }
  const clear = (event) => {
    const last = beneath
    field?.remove()
    field = beneath = dropped = null
    reached = false
    if (last) tell('dragleave', last, event)
  }

  // hold has what lies at the pointer hear of the files, and says whether it takes them.
  const hold = (event) => {
    const now = under(event)
    if (now !== beneath) {
      const last = beneath
      beneath = now
      tell('dragenter', now, event)
      if (last) tell('dragleave', last, event)
    }
    return tell('dragover', now, event)
  }

  const held = (event) => {
    const { isTrusted, dataTransfer } = event
    if (!isTrusted || dataTransfer.types.includes('Files') || !bringsFiles(dataTransfer.types)) return
    moves = 0
    const [at] = event.composedPath()
    if (!field && at.closest?.(BY_ITSELF)) return
    event.stopImmediatePropagation()
    // Of files that come into the window WebKit does not say where they are, but 0, 0. The next event has the place.
    if (!field) return lay()
    reached ||= at === field
    if (under(event).closest(BY_ITSELF)) return clear(event)
    if (hold(event)) return // and the field takes them for it
    event.preventDefault()
    dataTransfer.dropEffect = 'none'
  }
  // They leave what they came to first for the field, once it is there. Any other leave is one from the page.
  const left = (event) => {
    if (!event.isTrusted || !field) return
    event.stopImmediatePropagation()
    if (event.composedPath()[0] === field || !reached) clear(event)
  }
  // A quick hand lets go of them before they were held there.
  const letGo = (event) => {
    if (!event.isTrusted || !field) return
    event.stopImmediatePropagation()
    if (!under(event).closest(BY_ITSELF) && hold(event)) return void (dropped = event)
    event.preventDefault()
    clear(event)
  }
  const given = (event) => {
    if (!field || event.target !== field) return
    event.stopImmediatePropagation()
    if (event.type !== 'change' || !dropped) return
    const [to, where, files] = [beneath, dropped, [...field.files]]
    beneath = null
    clear()
    tell('drop', to, where, files)
  }
  // The drag is over, and nobody said so, or what was let go of were no files.
  const over = (event) => {
    if (field && event.isTrusted && (event.type !== 'pointermove' || dropped || ++moves >= MOVES)) clear(event)
  }

  const early = { dragenter: held, dragover: held, dragleave: left, drop: letGo, input: given, change: given, pointermove: over, pointerdown: over, keydown: over }
  for (const [type, heard] of Object.entries(early)) win.addEventListener(type, heard, true)
  return () => {
    for (const [type, heard] of Object.entries(early)) win.removeEventListener(type, heard, true)
  }
}
