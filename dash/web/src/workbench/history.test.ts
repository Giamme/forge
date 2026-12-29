// The app's history on the browser's: which way Back and Forward lead (finding 33 of the review of #451),
// and the address the app starts at.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { format, parse } from './address'
import { History } from './history'

let history: History
beforeEach(() => {
  window.history.replaceState(null, '', '/#/home')
  history = new History()
})
afterEach(() => history.dispose())

const go = (to: string, options?: { replace?: boolean }) => history.go(parse(to)!, options)
const ways = () => ({ back: history.canBack(), forward: history.canForward() })

// The browser goes to an address the app did not make: it says so by popstate, then by hashchange.
function typed(hash: string) {
  window.history.pushState(null, '', hash)
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

function browser(way: 'back' | 'forward') {
  return new Promise<void>((resolve) => {
    window.addEventListener('popstate', () => resolve(), { once: true })
    window.history[way]()
  })
}

describe('the history', () => {
  it('leads back from an address typed in the address bar, or a plain link', async () => {
    const heard = vi.fn()
    history.subscribe(heard)
    typed('#/library/skills')
    expect(format(history.current())).toBe('#/library/skills')
    expect(ways()).toEqual({ back: true, forward: false })
    expect(heard).toHaveBeenCalledTimes(1)
    await browser('back')
    expect(format(history.current())).toBe('#/home')
    expect(ways()).toEqual({ back: false, forward: true })
    await browser('forward')
    expect(format(history.current())).toBe('#/library/skills')
    expect(ways()).toEqual({ back: true, forward: false })
  })

  it('leads both ways past an address that stands for another', async () => {
    // The page puts #/runs/all in place of #/runs as soon as it hears of it.
    history.subscribe(() => format(history.current()) === '#/runs' && go('#/runs/all', { replace: true }))
    typed('#/runs')
    expect(format(history.current())).toBe('#/runs/all')
    expect(ways()).toEqual({ back: true, forward: false })
    await browser('back')
    expect(ways()).toEqual({ back: false, forward: true })
  })

  it('says so when only the way back and forward changed', async () => {
    go('#/runs/all')
    typed('#/runs/all') // the same address again: an entry more
    expect(ways()).toEqual({ back: true, forward: false })
    const heard = vi.fn()
    history.subscribe(heard)
    await browser('back')
    expect(format(history.current())).toBe('#/runs/all')
    expect(ways()).toEqual({ back: true, forward: true })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('has an address once the app was opened at one, or went to one', () => {
    expect(history.hasHash()).toBe(true)
    window.history.replaceState(null, '', '/')
    const bare = new History()
    expect(bare.hasHash()).toBe(false)
    bare.go(parse('#/library/harnesses')!)
    expect(bare.hasHash()).toBe(true)
    bare.dispose()
  })
})
