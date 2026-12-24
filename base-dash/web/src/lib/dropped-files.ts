// What is dragged onto the app from elsewhere: files, links and words.
import { getPanelData } from 'dockview-react'
import type { DragEvent as ReactDragEvent } from 'react'

// What is let go of where nothing takes it stays where it was: the browser would open a file or a link in the page's place, and
// what was being written there would be gone. What takes files says so first (useFileDrop), or is a field for files; a link
// goes where words go, into a field.
const guarded = new WeakSet<Window>()

// taken are the drags over what takes their files. That one was answered says nothing: dockview answers for every drag over a
// panel, and the pointer would promise a place to what goes nowhere.
const taken = new WeakSet<Event>()

// bringsFiles says whether a drag brings files, by the types that a page is told of it. WebKit on Linux gives no page a dropped
// file and does not call it one: it tells of its address then, as an address and as a link, and never as words.
export function bringsFiles(types: readonly string[]): boolean {
  return types.includes('Files') || (types.includes('text/uri-list') && types.includes('text/html') && !types.includes('text/plain'))
}

// takeFiles is what a place that takes files does with every event of a drag of them (useFileDrop): the pointer says that they
// are copied.
export function takeFiles(event: ReactDragEvent) {
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
  taken.add(event.nativeEvent)
}

// overField says whether a drag is over a field that a browser puts it in by itself. The target in a panel's own window is of
// that window's own classes: instanceof would not know it.
const overField = ({ target }: DragEvent, files: boolean) =>
  !!target && 'closest' in target && !!(target as Element).closest(files ? 'input[type=file]' : ':read-write')

// ofTheApp says whether the app itself has something in a drag: a panel's tab, a terminal, a tile of the bar.
const ofTheApp = (types: readonly string[]) => types.some((type) => type.startsWith('application/x-forge')) || !!getPanelData()

function guard(event: DragEvent) {
  const types = event.dataTransfer?.types ?? []
  if (!types.length || taken.has(event) || ofTheApp(types) || overField(event, bringsFiles(types))) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'none'
}

// letIn keeps dockview's answers from a drag over a field in a panel, and from its drop. A browser leaves an answered one to the
// page, so that words and links that were let go of in a field there went nowhere.
function letIn(event: DragEvent) {
  const types = event.dataTransfer?.types ?? []
  if (!ofTheApp(types) && overField(event, bringsFiles(types))) event.preventDefault = () => undefined
}

// guardDroppedFiles guards a window, once: the app's, or one a panel has to itself.
export function guardDroppedFiles(win: Window = window) {
  if (guarded.has(win)) return
  guarded.add(win)
  for (const type of ['dragover', 'drop'] as const) win.addEventListener(type, letIn, true)
  // WebKit goes by the answer to dragenter until the pointer moves on, and opened a file that was let go of right then.
  for (const type of ['dragenter', 'dragover', 'drop'] as const) win.addEventListener(type, guard)
}
