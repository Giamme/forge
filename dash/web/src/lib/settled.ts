// A page whose parts come one by one moves under the eye, and under the pointer. What stands still at once is shown at
// once: a page waits a moment for its parts, and shows them together.
import { useEffect, useState } from 'react'

// LATE is how long a page waits for its parts, in ms: after that it shows what there is, and the rest as it comes.
export const LATE = 1000

// useSettled is whether a page can show its parts: they are all there, or have taken too long. It stays so: what comes
// later is a change to a page that stands. A part that only comes while the page stands, as the models of a plan do
// once it is made, is waited for from when it is due, and each time anew.
export function useSettled(ready: boolean, due = true): boolean {
  const [settled, setSettled] = useState(due && ready)
  if (due ? ready && !settled : settled) setSettled(due)
  useEffect(() => {
    if (settled || !due) return
    const timer = setTimeout(() => setSettled(true), LATE)
    return () => clearTimeout(timer)
  }, [settled, due])
  return due && (settled || ready)
}

// HOLD is how long a list that got shorter keeps the room of the rows it had, in ms.
export const HOLD = 5000

// useHeld is a number of rows that grows at once and shrinks late. Between the end of one task and the start of the next
// a list of what is at work is shorter for a second or two, and what stands under it would go up and down each time.
export function useHeld(rows: number): number {
  const [held, setHeld] = useState(rows)
  if (rows > held) setHeld(rows)
  useEffect(() => {
    if (rows >= held) return
    const timer = setTimeout(() => setHeld(rows), HOLD)
    return () => clearTimeout(timer)
  }, [rows, held])
  return Math.max(rows, held)
}
