// What has the browser give back the memory that a page let go of: against a browser of the test's own, which collects once
// it was asked for so much.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const MB = 2 ** 20
const [WEBKIT, CHROME] = ['Apple Computer, Inc.', 'Google Inc.']

describe('what a page let go of', () => {
  let Sweep, partsOf, browser
  const says = (vendor) => vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor)

  // The browser has collected all that was there when `after` MB were asked for, and tells of it a moment later.
  beforeEach(async () => {
    browser = {
      after: 200,
      asked: 0, // MB
      there: [], // how it tells of each thing that it is to tell of
      asks: (size) => {
        browser.asked += size / MB
        if (browser.asked < browser.after) return
        for (const tell of browser.there.splice(0)) setTimeout(tell)
      },
    }
    vi.stubGlobal('FinalizationRegistry', class {
      constructor(hears) {
        this.hears = hears
      }

      register(thing, held) {
        browser.there.push(() => this.hears(held))
      }
    })
    vi.resetModules()
    ;({ Sweep, partsOf } = await import('../../../internal/extensions/kit/memory.js'))
    says(WEBKIT)
  })

  it('is collected once a page asked for enough', async () => {
    const sweep = new Sweep({ asks: browser.asks })
    await sweep.over()
    expect(browser.asked).toBeGreaterThanOrEqual(200)
    expect(browser.asked).toBeLessThan(1000) // it hears of it, and asks no more
  })

  it('is waited for only so long, where the browser never says so', async () => {
    browser.after = Infinity
    await new Sweep({ asks: browser.asks, most: 512 * MB }).over()
    expect(browser.asked).toBe(512)
  })

  it('stays with the browser where it gives the page no more', async () => {
    const asks = () => {
      throw new RangeError('Out of memory')
    }
    await expect(new Sweep({ asks }).over()).resolves.toBeUndefined()
  })

  it('is nothing to do where the browser sees to it', async () => {
    says(CHROME)
    await new Sweep({ asks: browser.asks }).over()
    expect(browser.asked).toBe(0)
  })

  it('is collected by itself once it is much, and once at a time', async () => {
    const sweep = new Sweep({ asks: browser.asks })
    sweep.lets(200 * MB)
    expect(browser.asked).toBe(0)
    sweep.lets(100 * MB)
    const asked = browser.asked
    expect(asked).toBeGreaterThan(0)
    sweep.lets(300 * MB) // while it is still at it
    expect(browser.asked).toBe(asked)
    await vi.waitFor(() => expect(sweep.sweeps).toBe(false))
    const all = browser.asked
    sweep.lets(1) // what came meanwhile is much already
    expect(browser.asked).toBeGreaterThan(all)
    await vi.waitFor(() => expect(sweep.sweeps).toBe(false))
    const done = browser.asked
    sweep.lets(200 * MB)
    expect(browser.asked).toBe(done)
  })

  // An answer of fetch as WebKit has it: its body knows no `for await`.
  const answer = (...parts) => {
    const reader = {
      read: vi.fn(async () => (parts.length ? { done: false, value: new Uint8Array(parts.shift()) } : { done: true })),
      cancel: vi.fn(async () => {}),
    }
    return { reader, body: { getReader: () => reader } }
  }

  it('is gone at once with a file: each part, when the next one is asked for', async () => {
    const parts = []
    const read = []
    for await (const part of partsOf(answer([1, 2], [3], [4, 5, 6]))) {
      parts.push(part)
      read.push(...part)
      expect(parts.map(({ length }) => length)).toEqual([...Array(parts.length - 1).fill(0), part.length])
    }
    expect(read).toEqual([1, 2, 3, 4, 5, 6])
    expect(parts.map(({ length }) => length)).toEqual([0, 0, 0])
  })

  it('is no more of a file than what was read of it, when who reads had enough', async () => {
    const { reader, body } = answer([1], [2], [3])
    for await (const part of partsOf({ body })) if (part[0] === 2) break
    expect(reader.read).toHaveBeenCalledTimes(2)
    expect(reader.cancel).toHaveBeenCalledOnce()
  })
})
