// A request that is lost on its way to an app that runs is made again; one that is answered is not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { again, loadCode, WAITS } from './again'
import { api, RequestError } from './api'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.head.replaceChildren()
})

const LOST = new TypeError('Failed to fetch')

describe('what gets lost on the way to the app', () => {
  it('is asked for again after a moment, and then a longer one', async () => {
    const ask = vi.fn<() => Promise<string>>().mockRejectedValueOnce(LOST).mockRejectedValueOnce(LOST).mockResolvedValue('here')
    const got = again(ask)
    await vi.advanceTimersByTimeAsync(WAITS[0])
    expect(ask).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(WAITS[1])
    expect(await got).toBe('here')
    expect(ask).toHaveBeenCalledTimes(3)
  })

  it('is given up in the end, and at once when it was answered', async () => {
    const never = vi.fn(() => Promise.reject(LOST))
    const got = expect(again(never)).rejects.toBe(LOST)
    await vi.advanceTimersByTimeAsync(10_000)
    await got
    expect(never).toHaveBeenCalledTimes(WAITS.length + 1)
    const refused = vi.fn(() => Promise.reject(new RequestError(409, 'in use')))
    await expect(again(refused)).rejects.toThrow('in use')
    expect(refused).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a read is', () => api.get('/api/runs'), WAITS.length + 1],
    ['a setting is', () => api.put('/app/prefs/theme', 'dark'), WAITS.length + 1],
    ['a command is not', () => api.post('/app/commands/run', {}), 1],
    ['a removal is not', () => api.delete('/app/terminals/t1'), 1],
  ])('%s, and says in plain words that nobody answered', async (_name, ask, times) => {
    const fetch = vi.fn(() => Promise.reject(LOST))
    vi.stubGlobal('fetch', fetch)
    const got = expect(ask()).rejects.toMatchObject({ name: 'TypeError', message: 'the app did not answer' })
    await vi.advanceTimersByTimeAsync(10_000)
    await got
    expect(fetch).toHaveBeenCalledTimes(times)
  })
})

describe('a panel’s code', () => {
  it.each([
    'Failed to fetch dynamically imported module: http://127.0.0.1:8765/assets/run-map-1.js',
    'error loading dynamically imported module: http://127.0.0.1:8765/assets/run-map-1.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/stage-1.css',
  ])('is loaded again when it did not come: %s', async (message) => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error(message)).mockResolvedValue('the map')
    const got = loadCode(load)
    await vi.advanceTimersByTimeAsync(WAITS[0])
    expect(await got).toBe('the map')
  })

  it('that fails as it starts is not', async () => {
    const load = vi.fn(() => Promise.reject(new TypeError('Cannot read properties of undefined')))
    await expect(loadCode(load)).rejects.toThrow('Cannot read')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('comes with the stylesheet that was lost', async () => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = '/assets/stage-1.css'
    document.head.append(link)
    link.dispatchEvent(new Event('error'))
    const load = vi.fn(() => Promise.resolve('the map'))
    const got = loadCode(load)
    await vi.advanceTimersByTimeAsync(0)
    const next = document.querySelector('link')!
    expect(next).not.toBe(link)
    expect(next.href).toBe(link.href)
    expect(load).not.toHaveBeenCalled()
    next.dispatchEvent(new Event('load'))
    expect(await got).toBe('the map')
  })
})
