// While one searches within the page (workbench/page-search.ts), a long table or diff draws its rows out of sight too, for
// there to be something to find in them: so many on each side that it is all of them, but for a very long one. What draws a
// part only says so, and the search says of its count that there may be more.
import { useEffect, useSyncExternalStore } from 'react'

const MOST = 2_000 // rows on each side of those in sight

let open = false
let parts = 0 // the lists that draw a part only
const heard = new Set<() => void>()

function set(now: boolean) {
  if (open === now) return
  open = now
  for (const tell of heard) tell()
}

// drawAll has the lists draw their rows, and answers once they have.
export async function drawAll() {
  if (open) return
  set(true)
  await new Promise((done) => setTimeout(done))
}

export const drawAsUsual = () => set(false)

export const drawnInPart = () => parts > 0

const subscribe = (tell: () => void) => {
  heard.add(tell)
  return () => heard.delete(tell)
}

// useOverscan is how many rows a list of so many draws beyond those in sight: usual ones, and more while one searches.
export function useOverscan(rows: number, usual: number): number {
  const more = useSyncExternalStore(subscribe, () => open)
  const part = more && rows > MOST
  useEffect(() => {
    if (!part) return
    parts++
    return () => {
      parts--
    }
  }, [part])
  return more ? MOST : usual
}
