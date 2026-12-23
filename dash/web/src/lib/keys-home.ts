// Where the keys go when what had them is gone: a menu closes whose key went with its tile, a row leaves a list as
// its terminal ends. Left on the window's body they reach nothing, and Tab starts over from the window's top. So the
// workbench, which knows the panel in front, says how to give them to it.
import { useEffect, useLayoutEffect, type RefObject } from 'react'

let home: (() => void) | undefined

// keysHome says who has the keys when nothing else does.
export function keysHome(give: () => void): () => void {
  home = give
  return () => {
    if (home === give) home = undefined
  }
}

// soon looks once what closed has given the keys back to what opened it, if that is still there.
const soon = () => void setTimeout(() => home && document.activeElement === document.body && home())

// KeysGoHome is in every menu, popover and dialog: once it has closed, the keys are somewhere.
export function KeysGoHome() {
  useEffect(() => soon, [])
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
