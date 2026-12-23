// A file let go of where nothing takes it stays where it was: the browser would open it in the page's place, and
// what was being written there would be gone. What takes files (a chat's message box, a workspace's file, a file
// field) answers for them first, by calling preventDefault or by being one.
const guarded = new WeakSet<Window>()

function guard(event: DragEvent) {
  if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
  const { target } = event
  // The target of a panel's own window is of that window's own classes: instanceof would not know it.
  if (target && 'closest' in target && (target as Element).closest('input[type=file]')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'none'
}

// guardDroppedFiles guards a window, once: the app's, or one a panel has to itself.
export function guardDroppedFiles(win: Window = window) {
  if (guarded.has(win)) return
  guarded.add(win)
  win.addEventListener('dragover', guard)
  win.addEventListener('drop', guard)
}
