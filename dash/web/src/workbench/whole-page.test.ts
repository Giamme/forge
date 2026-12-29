// A frame whose page, or a file of it, got lost loads it again once it can be had, and says what cannot be.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WAITS } from '@/lib/again'
import { WholePage } from './whole-page'

const PAGE = 'http://127.0.0.1:8765/ext/github/KEY/index.html'
const SCRIPT = 'http://127.0.0.1:8765/ext/github/KEY/view/list.js'

const SHEET = 'http://127.0.0.1:8765/ext/github/KEY/app.css'

// has is whether the app answers, and has the file.
let has: 'lost' | 404 | 200 = 200
const none = new Set<string>() // the files it never has
const fetch = vi.fn(async (file: string, _init?: RequestInit) => {
  if (has === 'lost') throw new TypeError('Failed to fetch')
  return new Response(null, { status: none.has(new URL(file, PAGE).href) ? 404 : has })
})

beforeEach(() => {
  vi.useFakeTimers()
  fetch.mockClear()
  vi.stubGlobal('fetch', fetch)
  has = 200
  none.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function frame(at = PAGE) {
  const did = { load: vi.fn(), there: vi.fn(), lost: vi.fn() }
  return { ...did, page: new WholePage({ page: at, ...did }) }
}
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms)

it('a page that came, whole, is left alone', async () => {
  const { page, load, there, lost } = frame()
  page.heard({ forge: 'here' })
  page.loaded()
  expect(there).toHaveBeenCalledTimes(1)
  await after(60_000)
  expect([load, lost, fetch].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
})

it('one that says so a moment late is too, as is one that says only what the kit says', async () => {
  for (const forge of ['here', 'ready']) {
    const { page, load, there } = frame()
    page.loaded()
    await after(1000)
    page.heard({ forge, nonce: 'a' })
    await after(60_000)
    expect(there).toHaveBeenCalledTimes(1)
    expect(load).not.toHaveBeenCalled()
  }
})

it('one that did not come loads again, once the app has it', async () => {
  const { page, load, there } = frame()
  has = 'lost'
  page.loaded() // the browser's own page
  await after(2000)
  expect(fetch).toHaveBeenCalledWith('/ext/github/KEY/index.html', { method: 'HEAD', cache: 'no-store' })
  expect(load).not.toHaveBeenCalled()
  has = 200
  await after(WAITS[1])
  expect(load).toHaveBeenCalledTimes(1)
  expect(there).not.toHaveBeenCalled()
  page.heard({ forge: 'here' })
  page.loaded()
  expect(there).toHaveBeenCalledTimes(1)
})

it('one that lacks a script loads again, once for all it lacks', async () => {
  const { page, load, there } = frame()
  page.heard({ forge: 'here' })
  page.heard({ forge: 'lost', file: SCRIPT })
  page.heard({ forge: 'lost', file: `${SCRIPT}x` })
  page.loaded()
  await after(WAITS[0])
  expect(load).toHaveBeenCalledTimes(1)
  expect(there).not.toHaveBeenCalled()
})

it('a file the app does not have is told, and not asked for for ever', async () => {
  const { page, load, lost } = frame()
  has = 404
  page.heard({ forge: 'here' })
  page.heard({ forge: 'lost', file: SCRIPT })
  await after(WAITS[0])
  expect(lost).toHaveBeenCalledExactlyOnceWith({ file: 'view/list.js', gone: true, sheet: false })
  expect(load).not.toHaveBeenCalled()
})

it('one without a stylesheet the app does not have shows, and still gets the script that was lost', async () => {
  const { page, load, there, lost } = frame()
  none.add(SHEET)
  const come = async (...files: string[]) => {
    page.heard({ forge: 'here' })
    for (const file of files) page.heard({ forge: 'lost', file, sheet: file === SHEET })
    page.loaded()
    await after(1000)
  }
  await come(SHEET, SCRIPT)
  expect(load).toHaveBeenCalledTimes(1)
  await come(SHEET)
  expect(load).toHaveBeenCalledTimes(1)
  expect(there).toHaveBeenCalledTimes(1)
  expect(lost).toHaveBeenCalledExactlyOnceWith({ file: 'app.css', gone: true, sheet: true })
  const alone = frame()
  alone.page.heard({ forge: 'here' })
  alone.page.heard({ forge: 'lost', file: SHEET, sheet: true })
  alone.page.loaded()
  await after(1000)
  expect(alone.there).toHaveBeenCalledTimes(1)
  expect(alone.load).not.toHaveBeenCalled()
})

it('what a page under a name of its own lacks is asked for at the app’s address', async () => {
  const named = (address: string) => address.replace('127.0.0.1', 'x-github-0123456789abcdef.localhost')
  const { page, load, lost } = frame(named(PAGE))
  page.heard({ forge: 'lost', file: named(SCRIPT) })
  await after(WAITS[0])
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/ext/github/KEY/view/list.js', { method: 'HEAD', cache: 'no-store' })
  expect(load).toHaveBeenCalledTimes(1)
  page.heard({ forge: 'lost', file: SCRIPT }) // at another address than its own
  await after(5000)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(lost).toHaveBeenCalledExactlyOnceWith({ file: SCRIPT, gone: true, sheet: false })
})

it('a page has nothing asked for but the files of its own folder', async () => {
  const { page, load, lost } = frame()
  page.heard({ forge: 'lost', file: 'http://127.0.0.1:8765/api/runs/k1' })
  page.heard({ forge: 'lost', file: 'https://fonts.example/css2?family=Inter', sheet: true })
  page.heard({ forge: 'lost', file: 'not an address' })
  await after(5000)
  expect(fetch).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(lost.mock.calls.map(([loss]) => loss.file)).toEqual(['http://127.0.0.1:8765/api/runs/k1', 'https://fonts.example/css2?family=Inter'])
})

it('a page that loses something each time is given up, until it is asked for again', async () => {
  const { page, load, lost } = frame()
  const lose = async () => {
    page.heard({ forge: 'here' })
    page.heard({ forge: 'lost', file: SCRIPT })
    page.loaded()
    await after(5000)
  }
  for (let i = 0; i < 10; i++) await lose()
  expect(load).toHaveBeenCalledTimes(WAITS.length)
  expect(lost).toHaveBeenCalledWith({ file: 'view/list.js', gone: false, sheet: false })
  page.again()
  expect(load).toHaveBeenCalledTimes(WAITS.length + 1)
  await lose()
  expect(load).toHaveBeenCalledTimes(WAITS.length + 2)
})

it('a frame that goes meanwhile does nothing more', async () => {
  const { page, load } = frame()
  page.heard({ forge: 'lost', file: SCRIPT })
  page.stop()
  await after(60_000)
  expect(load).not.toHaveBeenCalled()
})
