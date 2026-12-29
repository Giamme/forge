// Whether the system is light or dark, which jsdom has no word for: the page finds it as the test turns it. It goes with the test.
import { act } from '@testing-library/react'
import { onTestFinished } from 'vitest'

export type Mode = 'dark' | 'light'

export function systemMode(now: Mode): (mode: Mode) => void {
  const before = window.matchMedia
  const heard = new Set<() => void>()
  window.matchMedia = ((query: string) =>
    query.includes('prefers-color-scheme')
      ? {
          media: query,
          matches: query.includes(now),
          addEventListener: (_: string, changed: () => void) => heard.add(changed),
          removeEventListener: (_: string, changed: () => void) => heard.delete(changed),
        }
      : before(query)) as typeof window.matchMedia
  onTestFinished(() => {
    window.matchMedia = before
  })
  return (mode) => {
    now = mode
    act(() => heard.forEach((changed) => changed()))
  }
}
