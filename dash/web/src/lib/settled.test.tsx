import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LATE, useSettled } from './settled'

afterEach(() => vi.useRealTimers())

describe('useSettled', () => {
  it('shows a page once its parts are there, and keeps it on screen after that', () => {
    const { result, rerender } = renderHook(({ ready }) => useSettled(ready), { initialProps: { ready: false } })
    expect(result.current).toBe(false)
    rerender({ ready: true })
    expect(result.current).toBe(true)
    rerender({ ready: false }) // another part comes later
    expect(result.current).toBe(true)
  })

  it('has nothing to wait for where all is there at once', () => {
    const seen: boolean[] = []
    renderHook(() => seen.push(useSettled(true)))
    expect(seen[0]).toBe(true)
  })

  it('waits no longer than a second', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useSettled(false))
    act(() => vi.advanceTimersByTime(LATE - 1))
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(true)
  })
})
