// useFollow: a log being written is read again a while after each answer, never twice at once, and
// once more when it stops changing.
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket, fakeSocket } from '@/test/fakes'
import { ForgeData } from './forgedata'
import { LiveProvider, useFollow } from './live'
import { obj, str } from './shape'

const Log = obj('Log', { id: str })
const PATH = '/api/runs/k1/executions/e1/transcript'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function setup() {
  const pending: ((value: unknown) => void)[] = []
  const get = vi.fn(() => new Promise<unknown>((resolve) => pending.push(resolve)))
  const socket = fakeSocket()
  const data = new ForgeData(socket, { get })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LiveProvider socket={socket} data={data}>
      {children}
    </LiveProvider>
  )
  return { pending, get, wrapper }
}

describe('useFollow', () => {
  it('reads again a while after each answer, and once more when the log stops changing', async () => {
    const { pending, get, wrapper } = setup()
    const { result, rerender, unmount } = renderHook(({ every, version }: { every: number | null; version: string }) => useFollow(PATH, Log, every, version), {
      wrapper,
      initialProps: { every: 2500 as number | null, version: 'running' },
    })
    expect(get).toHaveBeenCalledTimes(1)
    // A slow answer: no second request while the first is out.
    act(() => vi.advanceTimersByTime(10_000))
    expect(get).toHaveBeenCalledTimes(1)
    await act(async () => pending[0]({ id: 'a' }))
    expect(result.current).toEqual({ value: { id: 'a' }, loading: false })
    act(() => vi.advanceTimersByTime(2499))
    expect(get).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(1))
    expect(get).toHaveBeenCalledTimes(2)
    await act(async () => pending[1]({ id: 'b' }))
    expect(result.current.value).toEqual({ id: 'b' })

    // The step ended: one last read, then nothing more.
    rerender({ every: null, version: 'done' })
    expect(get).toHaveBeenCalledTimes(3)
    await act(async () => pending[2]({ id: 'c' }))
    act(() => vi.advanceTimersByTime(60_000))
    expect(get).toHaveBeenCalledTimes(3)
    expect(result.current.value).toEqual({ id: 'c' })
    unmount()
  })

  it('stops reading once the view is gone', async () => {
    const { pending, get, wrapper } = setup()
    const { unmount } = renderHook(() => useFollow(PATH, Log, 2500, 'running'), { wrapper })
    await act(async () => pending[0]({ id: 'a' }))
    unmount()
    act(() => vi.advanceTimersByTime(60_000))
    expect(get).toHaveBeenCalledTimes(1)
  })
})
