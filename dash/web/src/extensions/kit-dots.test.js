// How many dots of the screen a px of an extension's page is, and a window that is carried to a screen with others
// (kit/forge-kit.js): a canvas has to be drawn anew there, or it is soft.
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('has a page draw anew on another screen, in the look that it has', async () => {
  const screens = []
  vi.stubGlobal('matchMedia', (query) => {
    const one = { query, matches: false, heard: [], addEventListener: (_, heard) => one.heard.push(heard), removeEventListener() {} }
    if (query.includes('resolution')) screens.push(one)
    return one
  })
  const carry = (points) => {
    vi.stubGlobal('devicePixelRatio', points)
    screens.at(-1).heard.forEach((heard) => heard())
  }
  const { applyTheme, dots, forge } = await import('../../../internal/extensions/kit/forge-kit.js')
  const drawn = vi.fn()
  forge.on('theme.changed', drawn)

  carry(2)
  expect(drawn).not.toHaveBeenCalled() // it has no look yet, and draws when the app tells it one
  expect([dots(), document.documentElement.style.getPropertyValue('--fd-zoom')]).toEqual([2, '2'])

  const look = { mode: 'dark', palette: 'forge', tokens: { ink: '#fff' }, scale: 0.9 }
  applyTheme(look)
  carry(1.5)
  expect(drawn.mock.calls).toEqual([[look]])
  expect(dots()).toBeCloseTo(1.35)
  expect(screens.map(({ query }) => query)).toEqual(['(resolution: 1dppx)', '(resolution: 2dppx)', '(resolution: 1.5dppx)'])
})
