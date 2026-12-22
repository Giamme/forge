// Where the keys go when a panel takes the focus by a key (Alt Shift arrows) or opens for typing: its
// tab, unless the panel says otherwise. A terminal tile sends them into its terminal.
const handlers = new Map<string, () => void>()
let wanted: string | null = null

// onPanelFocus says how a panel takes the keys; a panel asked for before it could is given them then.
export function onPanelFocus(panel: string, focus: () => void): () => void {
  handlers.set(panel, focus)
  if (wanted === panel) {
    wanted = null
    queueMicrotask(focus)
  }
  return () => {
    if (handlers.get(panel) === focus) handlers.delete(panel)
  }
}

// focusPanel gives a panel the keys, now or once it says how; false when it has not said yet.
export function focusPanel(panel: string): boolean {
  const focus = handlers.get(panel)
  if (focus) {
    focus()
    return true
  }
  wanted = panel
  return false
}

// keepFocus makes a change of the page's layout that is not the user's, and leaves the keys where they
// were: splitting a tile moves it in the page, and a field that is moved loses the keys and its caret.
export function keepFocus<T>(change: () => T): T {
  const field = document.activeElement
  const text = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null
  const caret = text && ([text.selectionStart, text.selectionEnd, text.selectionDirection ?? undefined] as const)
  try {
    return change()
  } finally {
    if (field instanceof HTMLElement && field.isConnected && document.activeElement !== field) {
      field.focus({ preventScroll: true })
      // A number or a date field has no caret to say (null).
      if (caret && caret[0] !== null) text.setSelectionRange(...caret)
    }
  }
}

// takesFocus says whether a panel takes the keys its own way.
export function takesFocus(panel: string): boolean {
  return handlers.has(panel)
}
