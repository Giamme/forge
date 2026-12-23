// The kit's background.js: an extension's pages in several windows of the app, and the one of them that has its background
// page, which starts later, or goes on in another window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Background, answers } from '../../../internal/extensions/kit/background.js'

const later = (ms = 5) => new Promise((done) => setTimeout(done, ms))

// A bus over every window: each page hears what another says, as a copy, a moment later.
function windows() {
  const pages = new Set()
  return () => {
    const listeners = []
    const page = {
      said: [],
      on: (_event, listener) => listeners.push(listener),
      close: () => pages.delete(page),
      hears: (message) => listeners.forEach((listener) => listener(message)),
      bus: {
        send: vi.fn(async ({ topic, data }) => {
          const copy = JSON.stringify(data)
          if (copy.length > 300_000) throw Object.assign(new Error('That is too much for the bus.'), { kind: 'too_large' })
          if (!pages.has(page)) throw new Error('The window is closed.')
          page.said.push(data)
          for (const other of pages) if (other !== page) setTimeout(() => other.hears({ topic, data: JSON.parse(copy) }))
        }),
      },
    }
    pages.add(page)
    return page
  }
}

describe('the background page of an extension', () => {
  let page
  beforeEach(() => (page = windows()))
  afterEach(() => vi.useRealTimers())

  it('answers a page in any window, with a value or with what went wrong', async () => {
    answers(page(), {
      draw: async ({ words }) => ({ path: `${words}.png` }),
      stop: () => {},
      fail: () => {
        throw Object.assign(new Error('There is no room left.'), { kind: 'too_large' })
      },
    })
    const [one, two] = [new Background(page()), new Background(page())]
    expect(await Promise.all([one.ask('draw', { words: 'kettle' }), two.ask('draw', { words: 'cup' })])).toEqual([{ path: 'kettle.png' }, { path: 'cup.png' }])
    expect(await one.ask('stop')).toBeUndefined()
    await expect(one.ask('fail')).rejects.toMatchObject({ message: 'There is no room left.', kind: 'too_large' })
    for (const what of ['paint', 'toString']) await expect(two.ask(what)).rejects.toThrow(`The background page has no answer to “${what}”.`)
    expect([one.calls.size, two.calls.size]).toEqual([0, 0])
  })

  it('tells every page, and none of the extension’s other messages is taken for one of these', async () => {
    const own = page()
    const [here, there, opened] = [vi.fn(), vi.fn(), vi.fn()]
    new Background(page(), { told: here, opened })
    new Background(page(), { told: there })
    const draw = vi.fn()
    const tell = answers(own, { draw })
    tell({ at: 'a kettle' })
    tell(null)
    await page().bus.send({ topic: 'change', data: { ask: 'draw', from: 'x', call: 1, told: 'x', opened: true } })
    await later()
    expect(here.mock.calls).toEqual([[{ at: 'a kettle' }], [null]])
    expect(there).toHaveBeenCalledTimes(2)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(draw).not.toHaveBeenCalled()
  })

  it('answers what was asked before it was there, once', async () => {
    const asks = new Background(page())
    const early = asks.ask('draw', { words: 'kettle' })
    await later()
    const draw = vi.fn(async () => (await later(20), 'drawn'))
    answers(page(), { draw })
    expect(await early).toBe('drawn')
    // The question can be on its way when the background page opens: then it comes twice.
    const twice = asks.ask('draw', { words: 'cup' })
    for (const one of asks.calls.values()) one.send()
    expect(await twice).toBe('drawn')
    expect(draw.mock.calls).toEqual([[{ words: 'kettle' }], [{ words: 'cup' }]])
  })

  it('goes on in another window with what it was at when its own was closed', async () => {
    vi.useFakeTimers()
    const first = page()
    const stuck = vi.fn(() => new Promise(() => {}))
    answers(first, { draw: stuck })
    const draws = new Background(page()).ask('draw', { words: 'kettle' })
    await vi.advanceTimersByTimeAsync(60_000) // longer than its patience: it was heard
    expect(stuck).toHaveBeenCalledTimes(1)
    first.close()
    answers(page(), { draw: async ({ words }) => `${words}, drawn anew` })
    await vi.advanceTimersByTimeAsync(10)
    expect(await draws).toBe('kettle, drawn anew')
  })

  it('is missed after a while when there is none, and says so when something is too much for the bus', async () => {
    vi.useFakeTimers()
    const asks = new Background(page())
    const rejects = async (question, error, wait) => {
      const seen = expect(question).rejects.toMatchObject(error)
      await vi.advanceTimersByTimeAsync(wait)
      await seen
    }
    await rejects(asks.ask('draw'), { kind: 'silent', message: expect.stringContaining('does not answer') }, 30_000)
    answers(page(), { list: async () => 'x'.repeat(300_000) })
    await rejects(asks.ask('draw', { words: 'x'.repeat(300_000) }), { kind: 'too_large' }, 0)
    await rejects(asks.ask('list'), { kind: 'too_large' }, 10)
    expect(asks.calls.size).toBe(0)
  })
})
