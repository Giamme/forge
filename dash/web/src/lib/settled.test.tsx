import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HOLD, LATE, useHeld, useMost, useSeen, useSettled } from './settled'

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

  it('waits anew for a part each time it is due', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ ready, due }) => useSettled(ready, due), { initialProps: { ready: true, due: false } })
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(LATE * 2)) // a moment before it was due does not count
    rerender({ ready: false, due: true })
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(LATE))
    expect(result.current).toBe(true)
    rerender({ ready: false, due: false })
    expect(result.current).toBe(false)
    rerender({ ready: false, due: true })
    expect(result.current).toBe(false)
    rerender({ ready: true, due: true })
    expect(result.current).toBe(true)
  })
})

describe('useHeld', () => {
  it('grows at once, and shrinks only when fewer rows stay', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ rows }) => useHeld(rows), { initialProps: { rows: 1 } })
    rerender({ rows: 3 })
    expect(result.current).toBe(3)
    rerender({ rows: 1 }) // two tasks end, and the next begin two seconds later
    act(() => vi.advanceTimersByTime(2000))
    expect(result.current).toBe(3)
    rerender({ rows: 3 })
    act(() => vi.advanceTimersByTime(HOLD * 2))
    expect(result.current).toBe(3)
    rerender({ rows: 0 })
    act(() => vi.advanceTimersByTime(HOLD))
    expect(result.current).toBe(0)
  })
})

describe('useSeen', () => {
  it('holds all that there was, and is the same set while nothing new comes', () => {
    const { result, rerender } = renderHook(({ there }) => useSeen(there), { initialProps: { there: ['waiting'] } })
    rerender({ there: ['work', 'waiting'] })
    const before = result.current
    expect([...before]).toEqual(['waiting', 'work'])
    rerender({ there: ['done'] })
    expect([...result.current]).toEqual(['waiting', 'work', 'done'])
    const all = result.current
    rerender({ there: [] })
    expect(result.current).toBe(all)
  })
})

describe('useMost', () => {
  it('grows and does not shrink, until it is about something else', () => {
    const { result, rerender } = renderHook(({ of, now }) => useMost(of, now), { initialProps: { of: 'k1', now: 0 } })
    rerender({ of: 'k1', now: 62 })
    expect(result.current).toBe(62)
    rerender({ of: 'k1', now: 31 })
    expect(result.current).toBe(62)
    rerender({ of: 'k2', now: 0 })
    expect(result.current).toBe(0)
  })
})
