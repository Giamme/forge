import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { applyTheme, isThemeChoice, STORAGE_KEY } from '@/theme/theme'
import { PrefsStore, usePref } from './prefs'

afterEach(() => vi.unstubAllGlobals())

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
