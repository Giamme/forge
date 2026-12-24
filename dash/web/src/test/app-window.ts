// The app's own window around a page in jsdom: what the page says to it, and what it tells the page. It goes with the test.
import { act } from '@testing-library/react'
import { onTestFinished } from 'vitest'
import { watchDesktop, type WindowAsk, type WindowState } from '@/lib/desktop'

export interface AppWindow {
  // said is what the page said that begins with start, since the last look.
  said(start?: string): string[]
  // tells the page how the window is. One that shows notifications of the system gives it the key for them, KEY7.
  tells(state: Partial<WindowState>): void
  asks(ask: WindowAsk): void
}

// noteWord is a word on the system's notifications, as the window hears it.
export const noteWord = (what: object) => `forge:notes:KEY7:${JSON.stringify(what)}`

// watch is the page's own, for a test that has the page's modules anew.
export function appWindow(os: 'darwin' | 'linux' | 'windows', state: Partial<WindowState> = {}, watch = watchDesktop): AppWindow {
  let sent: string[] = []
  window._wails = { invoke: (message: string) => sent.push(message), environment: { OS: os } }
  const stop = watch()
  onTestFinished(() => {
    stop()
    delete window._wails
  })
  const own: AppWindow = {
    said(start = '') {
      const words = sent.filter((message) => message.startsWith(start))
      sent = []
      return words
    },
    tells(now) {
      act(() => window.__forgeWindowState?.({ ...now, key: now.notes && 'KEY7' }))
    },
    asks(ask) {
      act(() => window.__forgeCommand?.(ask))
    },
  }
  own.tells(state)
  return own
}
