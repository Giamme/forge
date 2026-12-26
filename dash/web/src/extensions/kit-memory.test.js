// What has the browser give back the memory that a page let go of: against a browser of the test's own, which collects once
// it was asked for so much.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MB = 2 ** 20
const [WEBKIT, CHROME] = ['Apple Computer, Inc.', 'Google Inc.']

describe('what a page let go of', () => {
  let Sweep, partsOf, browser
  const says = (vendor) => vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor)

  // The browser has collected all that was there when `after` MB were asked for, and tells of it once the page lets it.
  beforeEach(async () => {
    browser = {
      after: 200,
      asked: 0, // MB
      there: [], // how it tells of each thing that it is to tell of
      asks: (size) => {
        browser.asked += size / MB
        if (browser.asked < browser.after) return
        browser.there.splice(0).forEach(queueMicrotask)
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
    expect(browser.asked).toBe(256) // 64 at a time, until it hears of it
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

  // As on a Mac that is short of memory: the app's answer ends before all of the file is there.
  describe('of a file whose reading breaks off', () => {
    const file = [1, 2, 3, 4, 5, 6]
    const url = 'https://example.invalid/model.onnx'
    // It breaks off after so many bytes each time, and from the last one on it does not.
    const breaksOff = (...after) => (from) => {
      const most = after.shift()
      const parts = most === undefined ? [file.slice(from)] : most ? [file.slice(from, from + most)] : []
      const read = async () => {
        if (parts.length) return { done: false, value: new Uint8Array(parts.shift()) }
        if (most === undefined) return { done: true }
        throw new TypeError('Load failed')
      }
      return { url, status: from ? 206 : 200, body: { getReader: () => ({ read, cancel: async () => {} }) } }
    }
    const readAll = async (answers) => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      vi.stubGlobal('fetch', vi.fn(async (_, { headers }) => answers(Number(/^bytes=(\d+)-$/.exec(headers.Range)[1]))))
      const read = []
      const reads = (async () => {
        for await (const part of partsOf(answers(0))) read.push(...part)
        return read
      })().catch((error) => error)
      await vi.advanceTimersByTimeAsync(60_000)
      return reads
    }
    afterEach(() => vi.useRealTimers())

    it('is what is there already: it goes on after that', async () => {
      expect(await readAll(breaksOff(2, 3))).toEqual(file)
      expect(fetch.mock.calls.map(([address, { headers }]) => [address, headers.Range])).toEqual([[url, 'bytes=2-'], [url, 'bytes=5-']])
    })

    it('is all of it once nothing more comes, a few times in a row', async () => {
      expect((await readAll(breaksOff(2, 0, 0, 0, 0))).message).toBe('Load failed')
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(await readAll(breaksOff(2, 0, 0, 1, 0, 0))).toEqual(file)
    })

    it('is never mixed with a file from its beginning, which a server may answer that knows no parts', async () => {
      const answers = breaksOff(2)
      expect((await readAll((from) => ({ ...answers(from), status: 200 }))).message).toBe('The rest of the file cannot be read.')
    })
  })

  it('is no more of a file than what was read of it, when who reads had enough', async () => {
    const { reader, body } = answer([1], [2], [3])
    for await (const part of partsOf({ body })) if (part[0] === 2) break
    expect(reader.read).toHaveBeenCalledTimes(2)
    expect(reader.cancel).toHaveBeenCalledOnce()
  })
})
