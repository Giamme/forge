// How a page knows that the one before it in this window ended by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inDesktop } from './desktop'
import { pagesEnded } from './page-ended'

vi.mock('./desktop', async (original) => ({ ...(await original<typeof import('./desktop')>()), inDesktop: vi.fn(() => false) }))

// loaded says how the browser came to this page.
const loaded = (type: string) => vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry])

const go = () => window.dispatchEvent(new Event('pagehide'))
const MINUTE = 60_000

beforeEach(() => {
  sessionStorage.clear()
  loaded('reload')
})
afterEach(() => {
  go() // the page of a test before says nothing in the next
  vi.restoreAllMocks()
})

describe('a page that comes', () => {
  it('counts those before it that ended by themselves, one soon after the other', () => {
    expect(pagesEnded(0)).toBe(0) // the first of this window
    expect(pagesEnded(10 * MINUTE)).toBe(1)
    expect(pagesEnded(11 * MINUTE)).toBe(2)
    expect(pagesEnded(15 * MINUTE)).toBe(1) // that was some time ago
  })

  it('counts none that said that it goes', () => {
    pagesEnded(0)
    go()
    expect(pagesEnded(MINUTE)).toBe(0)
    pagesEnded(MINUTE)
    pagesEnded(MINUTE)
    go() // somebody loaded it again: that begins anew
    expect(pagesEnded(MINUTE)).toBe(0)
  })

  it('is no other one’s where the window was opened from another, and has a copy of what that one keeps', () => {
    pagesEnded(0)
    loaded('navigate')
    expect(pagesEnded(MINUTE)).toBe(0)
    // The app's own window, on Windows, goes to the address anew.
    vi.mocked(inDesktop).mockReturnValue(true)
    expect(pagesEnded(MINUTE)).toBe(1)
  })

  it('is there again where the browser had kept it as it was', () => {
    pagesEnded(0)
    go()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(pagesEnded(MINUTE)).toBe(1)
  })

  it('goes without that where the browser keeps nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('no storage')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('no storage')
    })
    expect(pagesEnded(0)).toBe(0)
    sessionStorage.clear()
  })
})
