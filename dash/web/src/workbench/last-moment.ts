// A page that is left may be about to write: what a person typed last is written once their hands rest, and one change is a
// reading and two writings. So when an extension's panel closes, or another page of the app comes in its place, its frame
// goes where nobody sees it, and its page lives on until it has written what there is to write. Its kit says how far that
// is. Where a browser cannot move a frame without loading its page again, the page ends at once.
import type { BridgeHost, PageMethods } from '@/lib/bridge-host'
import { someUnsaved } from '@/lib/panel-face'
import { inSteps } from '@/lib/patience'
import { staysOut } from './out-of-sight'

// ms for the page's first word, and then for what it writes. A page runs beside the app: one that is busy with work of its own,
// as with drawing a large board, does not hear before the end of it that it was left.
const MOMENT = 5_000
const UNSAVED = 600_000 // ms for one that says itself that it is not saved: it may try again

const unsaved = new Set<HTMLIFrameElement>() // the frames of those

// lastMoment takes the frame over, just before the place it is in goes, and closes host once its page is done. It answers
// false where the page ends at once. late is called when the page is not saved after a while, and methods are for what it
// had in its place.
export function lastMoment(frame: HTMLIFrameElement, host: BridgeHost, late: () => void, methods?: PageMethods): boolean {
  if (!frame.isConnected || !('moveBefore' in frame)) return false
  const { offsetWidth, offsetHeight } = frame
  roomIn(frame.ownerDocument).moveBefore!(frame, null)
  Object.assign(frame.style, { width: `${offsetWidth}px`, height: `${offsetHeight}px` })
  // Whoever looks for the extension's page means the one in its panel.
  for (const name of ['data-slot', 'data-extension', 'title']) frame.removeAttribute(name)

  const end = () => {
    keysFree()
    for (const stop of [soon, told, most]) stop()
    unsaved.delete(frame)
    host.close()
    frame.remove()
  }
  const keysFree = staysOut(frame, () => end()) // moved like this, it would keep the keys
  let soon = inSteps(MOMENT, end)
  const told = inSteps(MOMENT, () => unsaved.has(frame) && late())
  const most = inSteps(UNSAVED, end)
  host.leave((how) => {
    soon()
    if (!how.more) return end()
    if (how.unsaved) unsaved.add(frame)
    else {
      unsaved.delete(frame)
      soon = inSteps(MOMENT, end)
    }
  }, methods)
  return true
}

const ROOM = 'extension-pages-left'

function roomIn(doc: Document): HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void } {
  const there = doc.getElementById(ROOM)
  if (there) return there
  const room = doc.createElement('div')
  room.id = ROOM
  room.inert = true
  room.className = 'pointer-events-none invisible fixed top-0 left-0 -z-10'
  doc.body.append(room)
  return room
}

// askBeforeClosing has the browser ask before the window closes while a page says that it is not saved: what it has goes
// with the window.
export function askBeforeClosing(): () => void {
  const ask = (event: BeforeUnloadEvent) => {
    if (unsaved.size || someUnsaved()) event.preventDefault()
  }
  window.addEventListener('beforeunload', ask)
  return () => window.removeEventListener('beforeunload', ask)
}
