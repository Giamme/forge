// A page whose parts come one by one moves under the eye, and under the pointer. What stands still at once is shown at
// once: a page waits a moment for its parts, and shows them together.
import { useEffect, useState } from 'react'

// LATE is how long a page waits for its parts, in ms: after that it shows what there is, and the rest as it comes.
export const LATE = 1000

// useSettled is whether a page can show its parts: they are all there, or have taken too long. It stays so: what comes
// later is a change to a page that stands.
export function useSettled(ready: boolean): boolean {
  const [settled, setSettled] = useState(ready)
  if (ready && !settled) setSettled(true)
  useEffect(() => {
    if (settled) return
    const timer = setTimeout(() => setSettled(true), LATE)
    return () => clearTimeout(timer)
  }, [settled])
  return settled || ready
}
