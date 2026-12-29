// The words one marks with the pointer stay those of one panel, the one where the press was. Left to the browser, a
// pointer that goes on past the panel's edge marks every word of the panels on its way, and Ctrl C copies those too. And
// a press on what is no text to mark, as on the frame around the panels (dock.css), marks nothing, wherever the pointer
// goes on to: WebKit, which draws the app's own window on a Mac, starts at the first words it comes to.

const BOX = '.dv-content-container, .dv-render-overlay, .dv-watermark-container'
const FIELD = 'input, textarea, [contenteditable=""], [contenteditable="true"]'

// markWithin sees to it in a window, until it is let go.
export function markWithin(win: Window): () => void {
  const page = win.document
  let pressed: Element | null = null // what a held button was pressed on
  let box: Element | null = null // the panel whose words are marked
  let others: Element[] = [] // the panels that are passed over meanwhile

  const press = (event: PointerEvent) => {
    pressed = event.target as Element
  }
  const start = (event: Event) => {
    if (!pressed || pressed.closest(FIELD)) return
    const style = win.getComputedStyle(pressed)
    if ((style.userSelect || style.webkitUserSelect) === 'none') return event.preventDefault()
    box = pressed.closest(BOX)
    if (box) win.addEventListener('pointermove', move, true)
  }
  const move = (event: PointerEvent) => {
    if (others.length || (event.target as Element).closest(BOX) === box) return
    others = [...page.querySelectorAll(BOX)].filter((each) => each !== box)
    for (const other of others) other.setAttribute('data-not-marked', '')
  }
  const end = () => {
    win.removeEventListener('pointermove', move, true)
    // What is marked ends with the panel too, and not where the pointer was let go.
    const marked = page.getSelection()
    if (box && marked?.focusNode && box.contains(marked.anchorNode) && !box.contains(marked.focusNode)) {
      const below = box.compareDocumentPosition(marked.focusNode) & Node.DOCUMENT_POSITION_FOLLOWING
      marked.extend(box, below ? box.childNodes.length : 0)
    }
    for (const other of others) other.removeAttribute('data-not-marked')
    others = []
    pressed = box = null
  }
  win.addEventListener('pointerdown', press, true)
  win.addEventListener('pointerup', end, true)
  win.addEventListener('pointercancel', end, true)
  page.addEventListener('selectstart', start)
  return () => {
    end()
    win.removeEventListener('pointerdown', press, true)
    win.removeEventListener('pointerup', end, true)
    win.removeEventListener('pointercancel', end, true)
    page.removeEventListener('selectstart', start)
  }
}
