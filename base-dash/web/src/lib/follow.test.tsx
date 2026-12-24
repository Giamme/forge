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

  it('is one read for all that follow the same answer, also for one that comes later or stays alone', async () => {
    const { pending, get, wrapper } = setup()
    const follow = (version = 1) => renderHook((props: { version: number }) => useFollow(PATH, Log, 2000, props.version), { wrapper, initialProps: { version } })
    const [first, second] = [follow(), follow()]
    expect(get).toHaveBeenCalledTimes(1)
    await act(async () => pending[0]({ id: 'a' }))
    expect([first.result.current.value, second.result.current.value]).toEqual([{ id: 'a' }, { id: 'a' }])

    act(() => vi.advanceTimersByTime(900))
    const late = follow()
    expect(get).toHaveBeenCalledTimes(1)
    expect(late.result.current.value).toEqual({ id: 'a' })
    act(() => vi.advanceTimersByTime(1100))
    expect(get).toHaveBeenCalledTimes(2)
    await act(async () => pending[1]({ id: 'b' }))
    act(() => vi.advanceTimersByTime(900)) // the late one's turn: it has an answer of 900 ms ago
    expect(get).toHaveBeenCalledTimes(2)
    expect(late.result.current.value).toEqual({ id: 'b' })

    first.unmount()
    second.unmount()
    await act(async () => vi.advanceTimersByTime(2000))
    expect(get).toHaveBeenCalledTimes(3)
    late.unmount()
  })

  it('reads at once when what it depends on changed, once for all', async () => {
    const { pending, get, wrapper } = setup()
    const follow = () => renderHook((props: { version: number }) => useFollow(PATH, Log, 2000, props.version), { wrapper, initialProps: { version: 1 } })
    const [first, second] = [follow(), follow()]
    await act(async () => pending[0]({ id: 'a' }))
    first.rerender({ version: 2 })
    second.rerender({ version: 2 })
    expect(get).toHaveBeenCalledTimes(2)
    // It changed again while that one is on its way: what that one answers is old by now.
    first.rerender({ version: 3 })
    second.rerender({ version: 3 })
    expect(get).toHaveBeenCalledTimes(3)
    await act(async () => pending[1]({ id: 'old' }))
    expect(first.result.current.value).toEqual({ id: 'a' })
    await act(async () => pending[2]({ id: 'new' }))
    expect([first.result.current.value, second.result.current.value]).toEqual([{ id: 'new' }, { id: 'new' }])
    first.unmount()
    second.unmount()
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
