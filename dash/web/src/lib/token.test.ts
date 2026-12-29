// How the page comes to the app's token, keeps it, and sends it with every question: the other end of
// internal/server/enter_test.go.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WAITS } from './again'

let page: typeof import('./token')

const KEPT = 'forge-dash-token'

type Asked = [path: string, init: { method?: string; headers: Record<string, string>; body?: string }]

// app stands in for the app: it gives the token for the word, and takes the questions that carry it.
function app({ word = 'w0', token = 'new-Token_1' } = {}) {
  const fetch = vi.fn(async (...[path, init]: Asked) => {
    if (path === '/app/enter') return JSON.parse(init.body!).word === word ? Response.json({ token }) : new Response('{}', { status: 401 })
    return new Response('{}', { status: init.headers['X-Forge-Dash-Token'] === token ? 200 : 401 })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

const at = (address: string) => window.history.replaceState({ kept: 1 }, '', address)
const sent = (path: string) => [...vi.mocked(fetch).mock.calls].reverse().find(([asked]) => asked === path)?.[1]?.headers

beforeEach(async () => {
  window.localStorage.clear()
  at('/')
  vi.resetModules()
  page = await import('./token') // that has just loaded
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the token of the app', () => {
  it('comes for the word that the link brought, which leaves the address', async () => {
    const fetch = app()
    at('/?extensions=off&enter=w0#/runs/k1')
    const going = page.letIn()
    expect(window.location.href).toMatch(/\/\?extensions=off#\/runs\/k1$/) // before anything else reads it
    expect(window.history.state).toEqual({ kept: 1 })
    expect(await going).toBe(true)
    expect(fetch.mock.calls).toEqual([['/app/enter', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{"word":"w0"}' }]])
    expect(window.localStorage.getItem(KEPT)).toBe('new-Token_1')
    expect(document.cookie).toBe('')
  })

  it('goes with every question, and is the name of a protocol on a websocket', async () => {
    app()
    window.localStorage.setItem(KEPT, 'new-Token_1')
    const answer = await page.ask('/app/prefs/theme', { method: 'PUT', headers: { Accept: 'application/json' }, body: '1' })
    expect([answer.status, sent('/app/prefs/theme')]).toEqual([200, { Accept: 'application/json', 'X-Forge-Dash-Token': 'new-Token_1' }])
    const made = vi.fn(function () {})
    vi.stubGlobal('WebSocket', made)
    page.openSocket('ws://127.0.0.1/app/ws')
    expect(made).toHaveBeenCalledWith('ws://127.0.0.1/app/ws', ['forge-dash', 'forge-dash.token.new-Token_1'])
  })

  it('lets a page in that has one from before, and none that has an old one or none', async () => {
    const fetch = app()
    expect(await page.letIn()).toBe(false)
    window.localStorage.setItem(KEPT, 'of-before')
    expect(await page.letIn()).toBe(false)
    window.localStorage.setItem(KEPT, 'new-Token_1')
    expect(await page.letIn()).toBe(true)
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/app/health', '/app/health', '/app/health'])
    // A word that is over, as in an address that the browser opens again, does no harm to a page that has the token.
    at('/?enter=over')
    expect([await page.letIn(), window.location.search]).toEqual([true, ''])
  })

  it('is asked for again when the answer got lost, and a page without an answer is not refused', async () => {
    vi.useFakeTimers()
    const fetch = app()
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    at('/?enter=w0')
    const going = page.letIn()
    await vi.advanceTimersByTimeAsync(WAITS[0] + WAITS[1])
    expect([await going, window.localStorage.getItem(KEPT)]).toEqual([true, 'new-Token_1'])

    fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    const without = page.letIn()
    await vi.advanceTimersByTimeAsync(WAITS.reduce((sum, wait) => sum + wait))
    expect(await without).toBe(true) // the app is gone, which the page says (AppGone.tsx)
  })

  it('is the newest one that any page of this browser has', async () => {
    app()
    window.localStorage.setItem(KEPT, 'of-before')
    expect((await page.ask('/app/status')).status).toBe(401)
    window.localStorage.setItem(KEPT, 'new-Token_1') // by the link that another tab opened
    expect((await page.ask('/app/status')).status).toBe(200)
    window.localStorage.setItem(KEPT, 'no token,\nX-Other: 1')
    await page.ask('/app/status')
    expect(sent('/app/status')).toEqual({ 'X-Forge-Dash-Token': '' })
  })

  it('stays with a page that may keep nothing, for as long as that is there', async () => {
    app()
    for (const way of ['getItem', 'setItem'] as const) {
      vi.spyOn(Storage.prototype, way).mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      })
    }
    at('/?enter=w0')
    expect([await page.letIn(), (await page.ask('/app/status')).status]).toEqual([true, 200])
  })

  it('tells a page without one when another page of this browser has a newer one', () => {
    const then = vi.fn()
    const end = page.whenLetIn(then)
    const says = (key: string, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
    says('forge-dash-theme', 'dark')
    says(KEPT, null)
    expect(then).not.toHaveBeenCalled()
    says(KEPT, 'new-Token_1')
    end()
    says(KEPT, 'one-more')
    expect(then).toHaveBeenCalledOnce()
  })
})
