// What moves behind Home draws back while the page clears for a chat: who clears it says so here.
import { useLayoutEffect, useSyncExternalStore } from 'react'

let many = 0
const hearers = new Set<() => void>()

const add = (n: number) => {
  many += n
  hearers.forEach((hear) => hear())
}

// useDrawsBack holds it back for as long as away is true.
export function useDrawsBack(away: boolean) {
  useLayoutEffect(() => {
    if (!away) return
    add(1)
    return () => add(-1)
  }, [away])
}

const hear = (hearer: () => void) => {
  hearers.add(hearer)
  return () => void hearers.delete(hearer)
}

export const useIsAway = () => useSyncExternalStore(hear, () => many > 0)
