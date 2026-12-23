import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { forgetKept } from '@/lib/kept'

// The DOM parts apply where there is a DOM: some checks run in plain Node (tokens.test.ts).
if (typeof window !== 'undefined') {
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

  // jsdom has no layout: the observers the dock uses do nothing, and no media query matches.
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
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
