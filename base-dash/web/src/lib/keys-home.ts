// Where the keys go when what had them is gone: a menu closes whose key went with its tile, a row leaves a list as
// its terminal ends, a dialog closes on another page than it opened on. Left on the window's body, or on a key of the
// frame around the page, they reach nothing that one came for, and Tab starts over from the window's top. So the
// workbench, which knows the panel in front, says how to give them to it.
import { useEffect, useLayoutEffect, type RefObject } from 'react'

export interface Home {
  give(): void // gives them to the panel in front
  page(): string // names the page that shows
  holds(at: Element): boolean // whether an element is in that page, not in the frame around it
  last?(): Element | undefined // what had them last in a panel: not a menu or a dialog over it
}

let home: Home | undefined

// keysHome says who has the keys when nothing else does.
export function keysHome(now: Home): () => void {
  home = now
  return () => {
    if (home === now) home = undefined
  }
}

// pageNow names the page that shows, for what asks later whether it still does.
export function pageNow(): string | undefined {
  return home?.page()
}

// inPopup says whether an element is in a menu or a dialog that is open, not in one that fades: the person is there, as
// in the question that a page asks as soon as one has come to it.
export function inPopup(at: Element): boolean {
  return !!at.closest('[data-base-ui-portal] [data-open]')
}

// openerGone says whether what had the keys in the page before a dialog came over it is not there any more: a question
// that was answered in it, a row that it took away.
export const openerGone = (): boolean => home?.last?.()?.isConnected === false

// soon looks once what closed has given the keys back to what opened it: whether that is still there, and whether the
// person has gone to another page since (from is the one it opened on), which has them then.
function soon(from = pageNow()) {
  const then = home
  if (!then) return
  setTimeout(() => {
    if (home !== then) return
    const at = document.activeElement
    if (!at || at === document.body || (home.page() !== from && !home.holds(at) && !inPopup(at))) home.give()
  })
}

// byKey goes to another page by a key: the keys go there too, also from the bar and the sidebar, which stay.
export function byKey(go: () => void) {
  const from = pageNow()
  go()
  soon(from)
}

// KeysGoHome is in every menu, popover and dialog: once it has closed, the keys are somewhere.
export function KeysGoHome() {
  useEffect(() => {
    const from = pageNow()
    return () => soon(from)
  }, [])
  return null
}

// useKeysHome does the same for an element that can go while it has the keys.
export function useKeysHome(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current
    return () => {
      if (element?.contains(document.activeElement)) soon()
    }
  }, [ref])
}
