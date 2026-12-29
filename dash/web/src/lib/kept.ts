// What a panel would lose with its page. Showing another page builds its panels anew, and with them goes
// their own state: a goal half written on Home, a message to an agent, an answer in Needs you, a form
// half filled, a log scrolled up. It is kept here, by panel and item, as long as the window lives. It is
// not a setting, and nothing of it goes to disk. What is back as it was at first is forgotten, so a field
// that was sent, or emptied, leaves nothing behind.
import { useCallback, useSyncExternalStore } from 'react'

const kept = new Map<string, unknown>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// useKept is useState for what a panel would not lose with its page: key names the panel and the item it
// is about, first is what it holds until the user changes it (undefined is not a value).
export function useKept<T>(key: string, first: T): [T, (next: T | ((now: T) => T)) => void] {
  const own = useSyncExternalStore(subscribe, () => kept.get(key)) as T | undefined
  const set = useCallback(
    (next: T | ((now: T) => T)) => {
      const now = kept.has(key) ? (kept.get(key) as T) : first
      const value = typeof next === 'function' ? (next as (now: T) => T)(now) : next
      if (Object.is(value, now)) return
      if (Object.is(value, first)) kept.delete(key)
      else kept.set(key, value)
      for (const listener of [...listeners]) listener()
    },
    [key, first],
  )
  return [own === undefined ? first : own, set]
}

// forgetKept forgets all of it (the tests, between two of them).
export function forgetKept() {
  if (!kept.size) return
  kept.clear()
  for (const listener of [...listeners]) listener()
}
