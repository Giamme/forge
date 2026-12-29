// The Run map's replay (#319): plays a run from its start at the chosen speed, jumps, goes back to live.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Stage } from '@/stage/load'
import { runDetail } from '@/test/runs'
import type { RunDetail } from './forge'
import { useReplay } from './replay'
import type { RunModel } from './runmap'

const START = 1_000
const END = 1_120 // two minutes of run

const model = {
  timeRange: (run: RunDetail) => (run.key === 'new' ? null : { start: START, end: END }),
} as unknown as RunModel

function stage() {
  return { current: { setReplay: vi.fn() } as unknown as Stage }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useReplay', () => {
  it('plays the run from its start at the chosen speed, moving the stage each frame, and stops at its end', () => {
    const ref = stage()
    const { result } = renderHook(() => useReplay(runDetail(), model, 60, ref))
    expect(result.current.range).toEqual({ start: START, end: END })
    expect(result.current.at).toBeNull()
    act(() => result.current.toggle())
    expect(result.current.playing).toBe(true)
    expect(result.current.at).toBe(START)
    act(() => vi.advanceTimersByTime(1000)) // one second at ×60: a minute of the run
    const times = vi.mocked(ref.current.setReplay).mock.calls.map(([t]) => t as number)
    expect(times.length).toBeGreaterThan(10)
    expect(times.every((t, i) => i === 0 || t >= times[i - 1])).toBe(true)
    expect(times.at(-1)).toBeCloseTo(START + 60, 0)
    act(() => vi.advanceTimersByTime(5000))
    expect(result.current.playing).toBe(false)
    expect(result.current.at).toBe(END)
  })

  it('pauses, and plays on from where it was', () => {
    const ref = stage()
    const { result } = renderHook(() => useReplay(runDetail(), model, 10, ref))
    act(() => result.current.toggle())
    act(() => vi.advanceTimersByTime(1000))
    act(() => result.current.toggle())
    expect(result.current.playing).toBe(false)
    const paused = result.current.at!
    expect(paused).toBeGreaterThan(START)
    act(() => result.current.toggle())
    expect(result.current.at).toBe(paused)
  })

  it('jumps to a share of the run, and goes back to live', () => {
    const { result } = renderHook(() => useReplay(runDetail(), model, 60, stage()))
    act(() => result.current.scrub(0.5))
    expect(result.current.at).toBe(START + 60)
    act(() => result.current.scrub(2))
    expect(result.current.at).toBe(END)
    act(() => result.current.live())
    expect(result.current.at).toBeNull()
  })

  it('goes back to live for another run, and has nothing to play before a run starts', () => {
    const { result, rerender } = renderHook(({ run }) => useReplay(run, model, 60, stage()), { initialProps: { run: runDetail() } })
    act(() => result.current.scrub(0.25))
    expect(result.current.at).toBe(START + 30)
    rerender({ run: runDetail({ key: 'new' }) })
    expect(result.current.at).toBeNull()
    expect(result.current.range).toBeNull()
    act(() => result.current.toggle())
    expect(result.current.playing).toBe(false)
  })
})
