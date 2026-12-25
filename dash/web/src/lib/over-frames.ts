// What of the app's is open over an extension's page keeps the keys: a question, a menu, the palette. Nobody presses in
// a page that is covered, but for some seconds after a press in it a browser lets a page take the keys by itself. What
// one types then would go there: the rest of a name, or of a secret. So they go back to what had them.
import { isElement, isFrame } from './elements'
import { tabbables } from './tabbables'

const OPEN = ['dialog', 'alertdialog', 'menu'].map((role) => `[data-base-ui-portal] [role=${role}][data-open]`).join()

const had = new WeakMap<Document, HTMLElement>() // what has the keys on the app's page, or had them last

// rememberKeys keeps in mind what has the keys in doc.
export function rememberKeys(doc: Document) {
  doc.addEventListener('focusin', ({ target }) => isElement(target) && !isFrame(target) && had.set(doc, target), true)
}

// tookBack is for a frame that has the keys: it gives them back where something open lies over all of it, and says
// whether that was so.
export function tookBack(frame: HTMLIFrameElement): boolean {
  const doc = frame.ownerDocument
  const open = [...doc.querySelectorAll<HTMLElement>(OPEN)].at(-1)
  if (!open || !covered(frame)) return false
  const last = had.get(doc)
  focusAgain(last && open.contains(last) ? last : (tabbables(open)[0] ?? open))
  return true
}

// focusAgain gives something of the app's page the keys that it had until now.
export function focusAgain(to: HTMLElement) {
  const field = 'setSelectionRange' in to ? (to as HTMLInputElement) : null
  const [start, end] = [field?.selectionStart ?? null, field?.selectionEnd ?? null]
  to.focus({ preventScroll: true })
  // A field that marks its words as it gets the keys would lose them to the next letter.
  if (start !== null) field?.setSelectionRange(start, end)
}

const PLACES = [0.1, 0.5, 0.9] // of what shows of a frame, along each side

// covered says that a frame cannot be pressed: something else lies at each of nine places in it.
function covered(frame: HTMLIFrameElement): boolean {
  const doc = frame.ownerDocument
  const { innerWidth = 0, innerHeight = 0 } = doc.defaultView ?? {}
  const box = frame.getBoundingClientRect()
  const [left, top] = [Math.max(box.left, 0), Math.max(box.top, 0)]
  const [width, height] = [Math.min(box.right, innerWidth) - left, Math.min(box.bottom, innerHeight) - top]
  return PLACES.every((x) => PLACES.every((y) => doc.elementFromPoint(left + width * x, top + height * y) !== frame))
}
