// Whether the app's own search within the page is open (workbench/page-search.ts). A long table or diff draws only the rows
// in sight; meanwhile it draws them all, or as many as useDrawnFor says, so that there is something to find in them.
import { useSyncExternalStore } from 'react'

let open = false
const heard = new Set<() => void>()

export function setFinding(now: boolean) {
  if (open === now) return
  open = now
  for (const tell of heard) tell()
}

const subscribe = (tell: () => void) => {
  heard.add(tell)
  return () => heard.delete(tell)
}

const MOST = 5_000 // rows on each side of those in sight, while one searches

// useDrawnFor is how many rows beyond those in sight a list draws: usual ones, and many more while one searches the page.
export function useDrawnFor(usual: number): number {
  return useSyncExternalStore(subscribe, () => open) ? MOST : usual
}
