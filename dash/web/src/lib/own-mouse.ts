// The mouse in the app's own window, which is a program and no web page: a right click brings no Back and no Reload, and a
// press on the ground marks no words. The page of an extension does the same in its frame, by a script that the app puts at
// its head (internal/server/watch.js); own-mouse.test.ts holds the two together. The pointer itself is in index.css.

let marked: Range | null = null // the words that were marked when a button went down
let marks = true // whether a marking may begin where it did

// watchMouse is for the window alone: in a browser the page is one, and the mouse does as on every other.
export function watchMouse(): () => void {
  const options = { capture: true }
  window.addEventListener('mousedown', onMouseDown, options)
  window.addEventListener('mousemove', onMouseMove, options)
  window.addEventListener('mouseup', onMouseUp, options)
  window.addEventListener('selectstart', onSelectStart)
  window.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('auxclick', onAuxClick)
  return () => {
    window.removeEventListener('mousedown', onMouseDown, options)
    window.removeEventListener('mousemove', onMouseMove, options)
    window.removeEventListener('mouseup', onMouseUp, options)
    window.removeEventListener('selectstart', onSelectStart)
    window.removeEventListener('contextmenu', onContextMenu)
    window.removeEventListener('auxclick', onAuxClick)
  }
}

function onMouseDown(event: MouseEvent) {
  marked = markedNow()
  marks = mayMark(event)
}

// The keyboard marks all there is (Ctrl A), wherever the last press was.
function onMouseUp() {
  marks = true
}

function onMouseMove(event: MouseEvent) {
  if (!(event.buttons & 1)) marks = true // the release went to something else
}

// In a web page a press on the ground beside words marks a whole line when the pointer moves a little, and one on a row some
// of its letters. Here a marking begins on words or right beside them, and never in a row or on a key. A written text, and what
// is shown as it was written (code, a transcript), can be marked from anywhere in it.
function onSelectStart(event: Event) {
  if (marks) return
  event.preventDefault()
  if (markedNow()) window.getSelection()?.removeAllRanges() // as any press does
}

function mayMark({ target, shiftKey, clientX, clientY }: MouseEvent): boolean {
  if (shiftKey || !(target instanceof Element) || target.matches('input, textarea, :read-write')) return true
  if (target.closest('a, button, label, summary, [role="option"], [data-row]')) return false
  if (target.closest('[data-slot="markdown"]') || /pre|break/.test(getComputedStyle(target).whiteSpace)) return true
  const words = document.caretRangeFromPoint(clientX, clientY)
  if (!(words?.startContainer instanceof Text)) return false
  words.selectNodeContents(words.startContainer)
  return lies(words, clientX, clientY, 6)
}

// lies says whether a point is on words, or that many pixels beside them.
const lies = (words: Range, x: number, y: number, beside = 0) =>
  [...words.getClientRects()].some((line) => x >= line.left - beside && x <= line.right + beside && y >= line.top - beside && y <= line.bottom + beside)

// A menu of the app's own has taken the event already. The webview's (Back, Reload) comes only where it has words to cut, copy
// or paste.
function onContextMenu(event: MouseEvent) {
  if (!event.defaultPrevented && !hasWords(event)) event.preventDefault()
  if (event.defaultPrevented) unmark()
}

// Where no menu came, WebKit takes the right click on a label for a press on what it names: a box would be ticked, or a file
// asked for.
function onAuxClick(event: MouseEvent) {
  if (event.button === 2) event.preventDefault()
}

// hasWords: in a field, or on words that are marked. On a Mac the press has marked the word under the pointer by now, for the
// menu to look it up: that counts where words are there to be read and the pointer is a text cursor, and not in a row or on a
// key, where it is an arrow.
function hasWords({ target, clientX, clientY }: MouseEvent): boolean {
  if (!(target instanceof Element)) return false
  if (target.matches(':read-write')) return true
  if (target instanceof HTMLTextAreaElement) return target.selectionStart !== target.selectionEnd // to read, not to write
  const words = /auto|text/.test(getComputedStyle(target).cursor) ? markedNow() : marked
  return !!words && lies(words, clientX, clientY)
}

function markedNow(): Range | null {
  const selection = window.getSelection()
  return selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null
}

// unmark takes back the word that a Mac marked at a right press, when nothing is to be done with it.
function unmark() {
  const now = markedNow()
  if (!now || (marked && !now.compareBoundaryPoints(Range.START_TO_START, marked) && !now.compareBoundaryPoints(Range.END_TO_END, marked))) return
  window.getSelection()?.removeAllRanges()
  if (marked) window.getSelection()?.addRange(marked)
}
