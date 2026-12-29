// How a page of an extension comes in (kit/come-in.js): once, when it stands, and the stylesheet's part in it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { comeIn } from '../../../internal/extensions/kit/come-in.js'

const root = document.documentElement
const isThere = () => 'fdThere' in root.dataset
const wait = (ms) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  delete root.dataset.fdThere
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'performance', 'setTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  delete document.body.getAnimations
})

describe('how a page of an extension comes in', () => {
  it('waits for what the app has at hand, and for the page to stand still', async () => {
    let asks = true
    comeIn(() => asks)
    await wait(150)
    expect(isThere()).toBe(false)
    asks = false
    document.body.append('its first words')
    await wait(20)
    document.body.append(' and the rest')
    await wait(30)
    expect(isThere()).toBe(false) // it changed a moment ago
    await wait(40)
    expect(isThere()).toBe(true)
  })

  it('shows as it is after 400 ms, whatever it waits for', async () => {
    comeIn(() => true)
    await wait(390)
    expect(isThere()).toBe(false)
    await wait(40)
    expect(isThere()).toBe(true)
  })

  it('ends the wait of the stylesheet and lets it fade in, and is not held back a second time', async () => {
    let end
    const coming = { animationName: 'fd-come-in', currentTime: 90, finished: new Promise((resolve) => (end = resolve)) }
    document.body.getAnimations = () => [{ animationName: 'another', currentTime: 3 }, coming]
    comeIn(() => false)
    await wait(80)
    expect(coming.currentTime).toBe(400)
    expect(isThere()).toBe(false) // it fades in
    end()
    await wait(0)
    expect(isThere()).toBe(true)
  })

  it('has the same longest wait in the stylesheet, for a page with a script alone', () => {
    const css = readFileSync(join(import.meta.dirname, '../../../internal/extensions/kit/forge-kit.css'), 'utf8')
    expect(css).toMatch(/:where\(html:not\(\[data-fd-there\]\):has\(script\[type="module"\]\) > body\) \{\s*animation: fd-come-in var\(--fd-motion-fast\) ease-out 400ms backwards;/)
  })
})
