// A file or a link let go of where nothing takes it stays where it was: the browser would open it in the page's place, and
// what was being written there would be gone. What takes files (a chat's message box, a workspace's file, a file field)
// answers for them first, by calling preventDefault or by being one; a link goes where words go.
const guarded = new WeakSet<Window>()

// bringsFiles says whether a drag brings files, by the types that a page is told of it. WebKit on Linux gives no page a dropped
// file and does not call it one: it tells of addresses then, without the words that go with a link.
export function bringsFiles(types: readonly string[]): boolean {
  return types.includes('Files') || (types.includes('text/uri-list') && !types.includes('text/plain'))
}

function guard(event: DragEvent) {
  const types = event.dataTransfer?.types ?? []
  const files = bringsFiles(types)
  if (event.defaultPrevented || !(files || types.includes('text/uri-list'))) return
  const { target } = event
  // The target of a panel's own window is of that window's own classes: instanceof would not know it.
  if (target && 'closest' in target && (target as Element).closest(files ? 'input[type=file]' : ':read-write')) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'none'
}

// guardDroppedFiles guards a window, once: the app's, or one a panel has to itself.
export function guardDroppedFiles(win: Window = window) {
  if (guarded.has(win)) return
  guarded.add(win)
  win.addEventListener('dragover', guard)
  win.addEventListener('drop', guard)
}
