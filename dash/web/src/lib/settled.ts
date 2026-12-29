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

// useSeen is all of these that there were since the page came. A key that filters keeps its place so, once nothing is left
// for it: as tasks end and begin a state has none for a moment, and the keys after it would go to and fro.
export function useSeen<T>(there: readonly T[]): ReadonlySet<T> {
  const [seen, setSeen] = useState<ReadonlySet<T>>(() => new Set(there))
  const all = there.every((one) => seen.has(one)) ? seen : new Set([...seen, ...there])
  if (all !== seen) setSeen(all)
  return all
}

// useMost is the most that a number of one thing was since the page came. A column that has something to say for the first
// time takes its room from the others; it keeps it when that is over, so that they move once and not to and fro.
export function useMost(of: string, now: number): number {
  const [most, setMost] = useState({ of, n: now })
  if (of !== most.of || now > most.n) setMost({ of, n: now })
  return of === most.of ? Math.max(now, most.n) : now
}
