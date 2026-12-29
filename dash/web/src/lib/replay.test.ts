// The Run map's replay (#319): plays a run from its start at the chosen speed, jumps, goes back to live.
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Stage } from '@/stage/load'
import { execution, runDetail, task } from '@/test/runs'
import type { RunDetail } from './forge'
import { useReplay } from './replay'
import { runModel as model } from './runmap'

const START = 1_000
const END = 1_120 // two minutes of run

const step = (id: string, started: number, ended: number) => execution({ id, started, ended, duration_s: ended - started })
const ran = (over: Partial<RunDetail> = {}) => runDetail({ tasks: [task({ id: 'one', merged_at: null, executions: [step('d1', START, END)] })], final_reviews: [], ...over })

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
    const { result } = renderHook(() => useReplay(ran(), model, 60, ref))
    expect(result.current.clock).toMatchObject({ start: START, end: END, total: 120 })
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
    const { result } = renderHook(() => useReplay(ran(), model, 10, ref))
    act(() => result.current.toggle())
    act(() => vi.advanceTimersByTime(1000))
    act(() => result.current.toggle())
    expect(result.current.playing).toBe(false)
    const paused = result.current.at!
    expect(paused).toBeGreaterThan(START)
    act(() => result.current.toggle())
    expect(result.current.at).toBe(paused)
  })

  it('passes over a night in which nothing ran, and has it as a small part of its slider', () => {
    const DAWN = END + 10 * 3600
    const ref = stage()
    const run = ran({ tasks: [task({ id: 'one', merged_at: null, executions: [step('d1', START, END), step('d2', DAWN, DAWN + 80)] })] })
    const { result } = renderHook(() => useReplay(run, model, 60, ref))
    expect(result.current.clock).toMatchObject({ end: DAWN + 80, total: 120 + 8 + 80 }) // 4% of the 200 seconds worked
    act(() => result.current.toggle())
    act(() => vi.advanceTimersByTime(3000)) // three seconds at ×60: 180 of its 208
    expect(result.current.at).toBeGreaterThan(DAWN)
    expect(result.current.at).toBeLessThan(DAWN + 80)
    act(() => result.current.scrub(124 / 208))
    expect(result.current.at).toBeCloseTo((END + DAWN) / 2, 0)
  })

  it('jumps to a share of the run, and goes back to live', () => {
    const { result } = renderHook(() => useReplay(ran(), model, 60, stage()))
    act(() => result.current.scrub(0.5))
    expect(result.current.at).toBe(START + 60)
    act(() => result.current.scrub(2))
    expect(result.current.at).toBe(END)
    act(() => result.current.live())
    expect(result.current.at).toBeNull()
  })

  it('goes back to live for another run, and has nothing to play before a run starts', () => {
    const { result, rerender } = renderHook(({ run }) => useReplay(run, model, 60, stage()), { initialProps: { run: ran() } })
    act(() => result.current.scrub(0.25))
    expect(result.current.at).toBe(START + 30)
    rerender({ run: ran({ key: 'new', tasks: [] }) })
    expect(result.current.at).toBeNull()
    expect(result.current.clock).toBeNull()
    act(() => result.current.toggle())
    expect(result.current.playing).toBe(false)
  })
})
