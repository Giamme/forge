import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { applyTheme, isThemeChoice, STORAGE_KEY } from '@/theme/theme'
import { RequestError } from './api'
import { PrefsStore, usePref } from './prefs'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// Saves that end when the test says so.
function slowSaves() {
  const sent: { key: string; value: unknown; done(): void; fail(): void }[] = []
  const save = (key: string, value: unknown) =>
    new Promise<void>((resolve, reject) => {
      sent.push({ key, value, done: resolve, fail: () => reject(new RequestError(500, 'no space left on device')) })
    })
  return { sent, store: new PrefsStore(save) }
}

describe('PrefsStore', () => {
  it('applies a change at once and saves it', async () => {
    const save = vi.fn(() => Promise.resolve())
    const store = new PrefsStore(save)
    const changed = vi.fn()
    store.subscribe(changed)
    await store.set('theme', 'light')
    expect(store.get('theme')).toBe('light')
    expect(save).toHaveBeenCalledWith('theme', 'light')
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('forgets a setting given undefined, through a DELETE', async () => {
    const fetch = stubFetch({ 'DELETE /app/prefs/layout.u-abc123': {} })
    const store = new PrefsStore()
    store.replace({ 'layout.u-abc123': { grid: {} }, theme: 'dark' })
    await store.set('layout.u-abc123', undefined)
    expect(store.get('layout.u-abc123')).toBeUndefined()
    expect(fetch).toHaveBeenCalledWith('/app/prefs/layout.u-abc123', expect.objectContaining({ method: 'DELETE' }))
    fetch.mockClear()
    await store.set('never-set', undefined) // nothing to forget: nothing sent
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps a change that could not be saved, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = new PrefsStore(() => Promise.reject(new Error('offline')))
    await store.set('theme', 'dark')
    expect(store.get('theme')).toBe('dark')
    expect(warn).toHaveBeenCalledWith('The setting theme was not saved:', expect.any(Error))
    warn.mockRestore()
  })

  it('takes the settings the app holds, and is loaded from then on', () => {
    const store = new PrefsStore(() => Promise.resolve())
    expect(store.loaded).toBe(false)
    store.replace({ theme: 'light', 'layout.current': 'run' })
    expect(store.loaded).toBe(true)
    expect(store.get('layout.current')).toBe('run')
    store.replace({})
    expect(store.get('theme')).toBeUndefined()
  })

  // The app tells every setting at each change of one, to the window that made it too.
  it('keeps a change while what the app tells is older than it', () => {
    const { store } = slowSaves()
    store.replace({ theme: 'dark', 'ui.scale': 90 })
    void store.set('ui.scale', 100)
    store.replace({ theme: 'light', 'ui.scale': 90 }) // the theme was changed, before the app had this one
    expect(store.get('theme')).toBe('light')
    expect(store.get('ui.scale')).toBe(100)
    store.replace({ theme: 'light', 'ui.scale': 100 })
    store.replace({ theme: 'light', 'ui.scale': 110 }) // another window's change, after it
    expect(store.get('ui.scale')).toBe(110)
  })

  it('keeps a setting forgotten while the app still tells it', () => {
    const { store } = slowSaves()
    store.replace({ 'page.run': { grid: {} } })
    void store.set('page.run', undefined)
    store.replace({ 'page.run': { grid: {} }, theme: 'dark' })
    expect(store.keys()).toEqual(['theme'])
    store.replace({ theme: 'dark' })
    store.replace({ theme: 'dark', 'page.run': { grid: { two: 2 } } })
    expect(store.get('page.run')).toEqual({ grid: { two: 2 } })
  })

  it('saves a setting one change at a time, and only the newest of those that waited', async () => {
    const { store, sent } = slowSaves()
    void store.set('split', 1)
    void store.set('split', 2)
    const last = store.set('split', 3)
    void store.set('theme', 'dark') // another setting does not wait
    expect(sent.map((s) => [s.key, s.value])).toEqual([['split', 1], ['theme', 'dark']])
    sent[0].done()
    await vi.waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[2]).toMatchObject({ key: 'split', value: 3 })
    sent[2].done()
    await last
    void store.set('split', 4)
    expect(sent[3]).toMatchObject({ key: 'split', value: 4 })
  })

  it('ends where it was left when it is changed and changed back at once', async () => {
    const { store, sent } = slowSaves()
    store.replace({ open: true })
    void store.set('open', false)
    void store.set('open', true)
    store.replace({ open: true, theme: 'dark' }) // from before both
    store.replace({ open: false, theme: 'dark' }) // the first of them
    expect(store.get('open')).toBe(true)
    sent[0].done()
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1].value).toBe(true)
  })

  it('goes by what the app told last when a change is not told back', async () => {
    vi.useFakeTimers()
    const { store, sent } = slowSaves()
    const changed = vi.fn()
    store.replace({})
    void store.set('theme', 'light')
    store.replace({ theme: 'dark' }) // older: told before the app had saved it
    sent[0].done()
    await vi.advanceTimersByTimeAsync(2000)
    expect(store.get('theme')).toBe('light')

    void store.set('theme', 'system')
    sent[1].done()
    await vi.advanceTimersByTimeAsync(0)
    store.replace({ theme: 'dark' }) // another window's, told in the place of this one
    expect(store.get('theme')).toBe('system')
    store.subscribe(changed)
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.get('theme')).toBe('dark')
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('keeps a change made before the first settings came', async () => {
    vi.useFakeTimers()
    const { store, sent } = slowSaves()
    void store.set('nav.last', '#/home')
    sent[0].done()
    await vi.advanceTimersByTimeAsync(0)
    store.replace({ 'nav.last': '#/runs', theme: 'dark' })
    expect(store.get('theme')).toBe('dark')
    await vi.advanceTimersByTimeAsync(2000)
    expect(store.get('nav.last')).toBe('#/home')
  })

  it('goes by the app again after a change that could not be saved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { store, sent } = slowSaves()
    const saved = store.set('theme', 'light')
    sent[0].fail()
    await saved
    expect(store.get('theme')).toBe('light')
    store.replace({ theme: 'dark' })
    expect(store.get('theme')).toBe('dark')
    warn.mockRestore()
  })

  it('knows what it could not save and why, until it is saved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let full = true
    const saved: Record<string, unknown> = {}
    const store = new PrefsStore((key, value) => (full ? Promise.reject(new RequestError(500, 'no space left on device')) : Promise.resolve((saved[key] = value))))
    await Promise.all([store.set('theme', 'dark'), store.set('app.ui-scale', 100)])
    expect(store.unsaved).toEqual({ keys: ['theme', 'app.ui-scale'], why: 'no space left on device' })
    // what the app tells meanwhile does not save it by itself
    store.replace({})
    expect(saved).toEqual({})
    full = false
    await store.again()
    expect(store.unsaved).toBeNull()
    expect(saved).toEqual({ theme: 'dark', 'app.ui-scale': 100 })
    expect(store.get('theme')).toBe('dark')
    warn.mockRestore()
  })

  it('saves what it could not once the app answers again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let away = true
    const save = vi.fn(() => (away ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve()))
    const store = new PrefsStore(save)
    await store.set('theme', 'dark')
    expect(store.unsaved?.why).toMatch(/does not answer/)
    away = false
    store.replace({ theme: 'light' }) // the app is back, and tells its settings
    await waitFor(() => expect(store.unsaved).toBeNull())
    expect(save).toHaveBeenLastCalledWith('theme', 'dark')
    expect(store.get('theme')).toBe('dark')
    warn.mockRestore()
  })

  it('goes on with the defaults when the settings cannot be read', () => {
    const store = new PrefsStore(() => Promise.resolve())
    const changed = vi.fn()
    store.subscribe(changed)
    store.giveUp()
    store.giveUp()
    expect(store.loaded).toBe(true)
    expect(changed).toHaveBeenCalledTimes(1)
  })
})

describe('the notice of a setting that was not saved', () => {
  it('says why, tries again, can be put away, and goes once it is saved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let why = 'no space left on device'
    const fetch = stubFetch({
      '/app/prefs': {},
      'PUT /app/prefs/theme': () => (why ? new Response(JSON.stringify({ error: 'failed', detail: why }), { status: 500 }) : {}),
    })
    const store = new PrefsStore()
    render(
      <Toaster>
        <Providers socket={fakeSocket()} prefs={store}>
          <p>the page</p>
        </Providers>
      </Toaster>,
    )
    await waitFor(() => expect(store.loaded).toBe(true))
    await act(() => store.set('theme', 'dark'))
    expect(await screen.findByText('A setting was not saved')).toBeVisible()
    expect(screen.getByText('No space left on device.')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' })) // no better: it says so again
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    expect(await screen.findByText('A setting was not saved')).toBeVisible()
    await userEvent.click(screen.getByLabelText('Dismiss')) // put away: not again for the same reason
    await waitFor(() => expect(screen.queryByText('A setting was not saved')).toBeNull())
    await act(() => store.set('theme', 'light'))
    expect(screen.queryByText('A setting was not saved')).toBeNull()
    expect(store.get('theme')).toBe('light')
    why = 'permission denied'
    await act(() => store.set('theme', 'dark'))
    expect(await screen.findByText('Permission denied.')).toBeVisible()
    why = ''
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByText('A setting was not saved')).toBeNull())
    expect(store.unsaved).toBeNull()
    vi.mocked(console.warn).mockRestore()
  })
})

describe('usePref', () => {
  // The page's providers, with the app's settings served as values.
  function setup(values: Record<string, unknown>) {
    const fetch = stubFetch({ '/app/prefs': values })
    const store = new PrefsStore()
    const socket = fakeSocket()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Providers socket={socket} prefs={store}>
        {children}
      </Providers>
    )
    return { store, wrapper, fetch }
  }

  it('is the saved value, or the fallback, and follows changes', async () => {
    const { store, wrapper, fetch } = setup({ theme: 'light' })
    const { result } = renderHook(() => usePref('theme', 'system', isThemeChoice), { wrapper })
    await waitFor(() => expect(store.loaded).toBe(true))
    expect(result.current[0]).toBe('light')
    act(() => store.replace({}))
    expect(result.current[0]).toBe('system')
    act(() => result.current[1]('dark'))
    expect(result.current[0]).toBe('dark')
    expect(fetch).toHaveBeenCalledWith('/app/prefs/theme', expect.objectContaining({ method: 'PUT', body: '"dark"' }))
  })

  it('ignores a saved value that is not valid', async () => {
    const { store, wrapper } = setup({ theme: 'purple' })
    const { result } = renderHook(() => usePref('theme', 'system', isThemeChoice), { wrapper })
    await waitFor(() => expect(store.loaded).toBe(true))
    expect(result.current[0]).toBe('system')
  })
})

describe('applyTheme', () => {
  it('sets the page theme and keeps a copy for the next first paint', () => {
    const root = document.documentElement
    applyTheme('light', root)
    expect(root.dataset.theme).toBe('light')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('light')
    applyTheme('system', root)
    expect(root.hasAttribute('data-theme')).toBe(false)
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('system')
  })
})
