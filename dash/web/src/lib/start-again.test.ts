// The app starts again for a Forge that came: its window is told to start it once the app has ended, and not a moment before,
// since it would find the old one. An app that does not end leaves everything as it is.
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appWindow } from '@/test/app-window'
import { stubFetch } from '@/test/fakes'
import { forgetStart, startAgain, useStartingAgain } from './start-again'

afterEach(() => {
  vi.useRealTimers()
  act(forgetStart)
  vi.unstubAllGlobals()
})

const answers = () => new Response('{}', { headers: { 'Content-Type': 'application/json' } })

describe('the start of the app again', () => {
  it('has the window start it once the old one has ended', async () => {
    const own = appWindow('darwin', { canStart: true })
    let ended = false
    const looks = vi.fn(() => {
      if (ended) throw new TypeError('Failed to fetch')
      return answers()
    })
    const fetch = stubFetch({ 'GET /app/health': looks, 'POST /app/shutdown': { stopping: true } })
    const { result } = renderHook(() => useStartingAgain())
    expect(result.current).toBe('')

    const started = startAgain('Forge 0.25')
    await waitFor(() => expect(result.current).toBe('Forge 0.25')) // the page says at once what comes
    await waitFor(() => expect(looks.mock.calls.length).toBeGreaterThan(1))
    expect(fetch.mock.calls[0][0]).toBe('/app/shutdown')
    expect(own.said('forge:start')).toEqual([])
    ended = true
    await started
    expect(own.said('forge:start')).toEqual(['forge:start'])
    expect(result.current).toBe('Forge 0.25') // until the new one is here, and this page goes
  })

  it('leaves an app that does not end, and says why', async () => {
    const own = appWindow('darwin', { canStart: true })
    stubFetch({ 'POST /app/shutdown': () => new Response('{"error":"busy","detail":"the app is busy"}', { status: 409 }) })
    const { result } = renderHook(() => useStartingAgain())
    await expect(startAgain('Forge 0.25')).rejects.toThrow('the app is busy')
    expect(result.current).toBe('')
    expect(own.said('forge:start')).toEqual([])
  })

  it('gives up on one that goes on after it said that it ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const own = appWindow('darwin', { canStart: true })
    stubFetch({ 'GET /app/health': answers, 'POST /app/shutdown': { stopping: true } })
    const { result } = renderHook(() => useStartingAgain())
    const started = expect(startAgain('Forge 0.25')).rejects.toThrow('it still answers')
    await act(() => vi.advanceTimersByTimeAsync(2_000))
    expect(result.current).toBe('Forge 0.25')
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    await started
    expect(result.current).toBe('') // the question comes back with that word
    expect(own.said('forge:start')).toEqual([])
  })

  it('goes on with one that somebody else has started meanwhile', async () => {
    const own = appWindow('darwin', { canStart: true })
    stubFetch({ 'GET /app/health': () => new Response('{"error":"no"}', { status: 401 }), 'POST /app/shutdown': { stopping: true } })
    await startAgain('Forge 0.25')
    expect(own.said('forge:start')).toEqual(['forge:start']) // the window finds it, with its new sign-in
  })
})
