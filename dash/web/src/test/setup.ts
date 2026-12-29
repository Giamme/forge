import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach } from 'vitest'
import { forgetKept } from '@/lib/kept'

// The DOM parts apply where there is a DOM: some checks run in plain Node (tokens.test.ts).
if (typeof window !== 'undefined') {
  // A page that closes takes its timers with it. Here they are Node's and go on: one that rings after the last test of a
  // file finds no page any more, and on a slow computer that fails the whole run once in a while.
  const timers = new Set<ReturnType<typeof setTimeout>>()
  for (const name of ['setTimeout', 'setInterval'] as const) {
    const start = globalThis[name] as typeof setTimeout
    const kept = (...how: Parameters<typeof setTimeout>) => {
      const timer = start(...how)
      timers.add(timer)
      return timer
    }
    Object.assign(globalThis, { [name]: Object.assign(kept, start) })
  }
  afterAll(() => timers.forEach((timer) => clearTimeout(timer)))

  afterEach(() => {
    cleanup()
    // What still waits to give the keys to something (go-to-need.ts, type-ahead.ts) ends at a press: its timers would run
    // on when the page is gone.
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    forgetKept()
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    delete document.documentElement.dataset.keyboard
  })

  // jsdom has no layout: the observers the dock uses do nothing, no words are at any point, and no media query matches.
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
  document.caretRangeFromPoint = () => null
  document.caretPositionFromPoint = () => null
  // jsdom draws nothing: a canvas has no context, as in a browser without WebGL (jsdom would also
  // complain on the console each time).
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
  // Chrome says of a message whether somebody pressed in the page that sent it, and the app asks for that first
  // (lib/frame-input.ts). A test for another browser takes it away.
  Object.defineProperty(MessageEvent.prototype, 'userActivation', { configurable: true, get: () => null })
}
