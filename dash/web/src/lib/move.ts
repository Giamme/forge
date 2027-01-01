// A change of the page with its way drawn: the browser takes a picture of what was, and lets each thing that has a name in
// both (index.css, data-move) go to where it is now, and the rest fade into what is there. Where somebody wants less motion, or
// the browser knows no such thing, the page just changes.
import { flushSync } from 'react-dom'

// Move names what happens, for the page's styles: Home clears for a chat (start) and comes back (back), the chat's own page
// takes its place (arrive), widgets open and close (fold), a chat and the page of an extension come together (join) and part
// again (part).
export type Move = 'start' | 'back' | 'arrive' | 'fold' | 'join' | 'part'

const MOST = 600 // ms that the picture of what was waits for what comes

export const lessMotion = () => document.documentElement.dataset.motion === 'less' || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// there waits until a page shows what it is to show. The browser draws nothing meanwhile, so a frame would not come.
async function there(shows: () => boolean) {
  const until = Date.now() + MOST
  while (!shows() && Date.now() < until) await new Promise((done) => setTimeout(done, 8))
}

let going: Promise<void> = Promise.resolve() // the way that is being drawn

// move does a change, and is done once it was drawn. shows tells when what comes is on the page, where that takes a moment.
// What the page does by itself after a message went out waits for the way that is being drawn, and does not cut it short;
// what somebody does comes at once.
export async function move(kind: Move, change: () => void, shows?: () => boolean): Promise<void> {
  const now = () => flushSync(change)
  if (!document.startViewTransition || document.hidden || lessMotion()) return now()
  const root = document.documentElement
  if (kind === 'arrive' || kind === 'back') await going
  root.dataset.move = kind
  const way = document.startViewTransition(async () => {
    now()
    if (shows) await there(shows)
  })
  way.ready.catch(() => {}) // one that another took the place of
  going = way.finished.catch(() => {})
  await going
  if (root.dataset.move === kind) delete root.dataset.move
}
