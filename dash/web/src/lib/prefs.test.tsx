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
    store.replace({ theme: 'light' }) // the next the app tells is what it holds
    expect(store.get('theme')).toBe('light')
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

  // A save takes a while on a slow disk, and the app tells every setting after each change of any of them.
  it('keeps a change that is still on its way when the app tells the settings from before it', async () => {
    const answers: (() => void)[] = []
    const store = new PrefsStore(() => new Promise<void>((done) => answers.push(done)))
    store.replace({ 'page.runs.run': 'as it came', theme: 'dark', 'layout.u-abc123': {} })
    const saves = [store.set('page.runs.run', 'floated'), store.set('page.runs.run', 'made smaller'), store.set('layout.u-abc123', undefined)]
    store.replace({ 'page.runs.run': 'floated', theme: 'light', 'layout.u-abc123': {} })
    expect(store.get('page.runs.run')).toBe('made smaller')
    expect(store.get('layout.u-abc123')).toBeUndefined()
    expect(store.keys()).not.toContain('layout.u-abc123')
    expect(store.get('theme')).toBe('light') // what this window did not change follows the app

    // The first of two changes answered: the second is still on its way.
    answers[0]()
    await saves[0]
    store.replace({ 'page.runs.run': 'floated', theme: 'light', 'layout.u-abc123': {} })
    expect(store.get('page.runs.run')).toBe('made smaller')

    // Both answered: from here another window's change counts again.
    answers[1]()
    answers[2]()
    await Promise.all(saves)
    store.replace({ 'page.runs.run': 'moved in another window', theme: 'light', 'layout.u-abc123': {} })
    expect(store.get('page.runs.run')).toBe('moved in another window')
    expect(store.get('layout.u-abc123')).toEqual({})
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
