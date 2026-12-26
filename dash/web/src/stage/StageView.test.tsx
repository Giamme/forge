// StageView (E3, #319) with a stand-in for forge-ui's stage: it starts once its panel is on screen, shows
// the run and keeps it in step, passes picks both ways, keeps the stage's keys in its panel, reads the
// colours again after a theme change it missed, hands on what to draw, the findings and the replay's
// time, and releases the stage when it unmounts, also when the stage arrives after that.
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYERS, DEFAULT_OVERLAY } from '@/lib/runmap'
import { runDetail } from '@/test/runs'
import type { Stage, StageCallbacks } from './load'
import { createStage, releaseStage } from './load'
import { StageView } from './StageView'

vi.mock('./load', async (original) => ({
  ...(await original<typeof import('./load')>()),
  createStage: vi.fn(),
  releaseStage: vi.fn(),
}))

// The panel is on screen when the observer says so and the panel has a size.
const observers: { callback: ResizeObserverCallback }[] = []
class ObserverStub {
  callback: ResizeObserverCallback
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    observers.push(this)
  }
  observe() {}
  unobserve() {}
  disconnect() {
    observers.splice(observers.indexOf(this), 1)
  }
}
let width = 0
const onScreen = (w: number) =>
  act(() => {
    width = w
    for (const observer of [...observers]) observer.callback([], observer as unknown as ResizeObserver)
  })

function fakeStage(): Stage {
  return {
    showRun: vi.fn(),
    update: vi.fn(),
    setMode: vi.fn(),
    select: vi.fn(),
    setReplay: vi.fn(),
    setFindings: vi.fn(),
    setLayers: vi.fn(),
    setOverlay: vi.fn(),
    reframe: vi.fn(),
    dispose: vi.fn(),
    mode: 'plan',
    showCloud: vi.fn(),
    cloud: null,
  }
}

let callbacks: StageCallbacks = {}
let stage: Stage
let resolve: (stage: Stage) => void = () => {}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ObserverStub)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => (width ? 400 : 0))
  stage = fakeStage()
  vi.mocked(createStage).mockImplementation((_host, given) => {
    callbacks = given
    return new Promise((ok) => (resolve = ok))
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(createStage).mockReset()
  vi.mocked(releaseStage).mockReset()
  observers.length = 0
  width = 0
})

const run = runDetail()
const props = { run, mode: 'plan' as const, task: null, onPickTask: vi.fn(), onMode: vi.fn(), onFail: vi.fn() }

async function started(ui = <StageView {...props} />) {
  const view = render(ui)
  await onScreen(800)
  await act(async () => resolve(stage))
  return view
}

const key = (target: EventTarget, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

describe('StageView', () => {
  it('starts the stage once its panel is on screen, in a host of its own, and shows the run', async () => {
    const view = render(<StageView {...props} />)
    await onScreen(0)
    expect(createStage).not.toHaveBeenCalled()
    await onScreen(800)
    expect(createStage).toHaveBeenCalledTimes(1)
    const host = vi.mocked(createStage).mock.calls[0][0]
    expect(host).toHaveClass('forge-stage')
    expect(view.container.querySelector('[data-slot=stage]')).toContainElement(host)
    expect(callbacks.alone).toBe(true) // nothing in the panel scrolls: the wheel is the stage's before a press in it
    expect(callbacks.between!(new Date(2026, 11, 25, 8, 1).getTime() / 1000, new Date(2026, 11, 26, 10, 11).getTime() / 1000)).toBe('25 Dec 08:01 to 26 Dec 10:11')
    await act(async () => resolve(stage))
    expect(stage.setMode).toHaveBeenCalledWith('plan')
    expect(stage.showRun).toHaveBeenLastCalledWith(run, { mode: 'plan', sel: null })
    await onScreen(900)
    expect(createStage).toHaveBeenCalledTimes(1)
  })

  it('keeps the stage in step with the run, the mode and the picked task', async () => {
    const view = await started()
    const next = runDetail({ run_id: 'next' })
    view.rerender(<StageView {...props} run={next} mode="exec" task="tests" />)
    expect(stage.setMode).toHaveBeenLastCalledWith('exec')
    expect(stage.showRun).toHaveBeenLastCalledWith(next, { mode: 'exec', sel: { kind: 'task', id: 'tests' } })
  })

  it('picks the task of what was picked on the stage, and keeps showing that', async () => {
    const onPickTask = vi.fn()
    const view = await started(<StageView {...props} onPickTask={onPickTask} />)
    const attempt = { kind: 'execution', task: 'tests', id: 'tests', exec: 'tests-dwarf-2' }
    act(() => callbacks.onSelect?.(attempt))
    expect(onPickTask).toHaveBeenLastCalledWith('tests')
    view.rerender(<StageView {...props} onPickTask={onPickTask} task="tests" />)
    expect(stage.showRun).toHaveBeenLastCalledWith(run, { mode: 'plan', sel: attempt })
    // a task picked elsewhere wins
    view.rerender(<StageView {...props} onPickTask={onPickTask} task="token-model" />)
    expect(stage.showRun).toHaveBeenLastCalledWith(run, { mode: 'plan', sel: { kind: 'task', id: 'token-model' } })
    // the finish line is about no task
    act(() => callbacks.onSelect?.({ kind: 'final' }))
    expect(onPickTask).toHaveBeenLastCalledWith(null)
    view.rerender(<StageView {...props} onPickTask={onPickTask} task={null} />)
    expect(stage.showRun).toHaveBeenLastCalledWith(run, { mode: 'plan', sel: { kind: 'final' } })
    act(() => callbacks.onSelect?.(null))
    expect(onPickTask).toHaveBeenLastCalledWith(null)
  })

  it("hands on what to draw, the run's findings and the replay's time, and the stage itself", async () => {
    const onStage = vi.fn()
    const layers = { ...DEFAULT_LAYERS, beacons: false }
    const overlay = { ...DEFAULT_OVERLAY, critical: true }
    const view = await started(<StageView {...props} layers={layers} overlay={overlay} onStage={onStage} />)
    expect(onStage).toHaveBeenLastCalledWith(stage)
    expect(stage.setLayers).toHaveBeenLastCalledWith(layers)
    expect(stage.setOverlay).toHaveBeenLastCalledWith(overlay)
    // what it draws reaches the stage before the run does
    expect(vi.mocked(stage.setLayers).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(stage.showRun).mock.invocationCallOrder[0])
    expect(stage.setFindings).not.toHaveBeenCalled()
    expect(stage.setReplay).toHaveBeenLastCalledWith(null)
    const findings = { run: run.key, tasks: [] }
    view.rerender(<StageView {...props} layers={layers} overlay={overlay} onStage={onStage} findings={findings} replay={1765900100} />)
    expect(stage.setFindings).toHaveBeenLastCalledWith(findings)
    expect(stage.setReplay).toHaveBeenLastCalledWith(1765900100)
    view.unmount()
    expect(onStage).toHaveBeenLastCalledWith(null)
  })

  it("passes on the stage's own key for the mode", async () => {
    const onMode = vi.fn()
    await started(<StageView {...props} onMode={onMode} />)
    act(() => callbacks.onMode?.('exec'))
    expect(onMode).toHaveBeenCalledWith('exec')
  })

  it("keeps the stage's keys in its panel and never opens forge-ui's sheet of keys", async () => {
    const view = await started()
    const host = vi.mocked(createStage).mock.calls[0][0]
    const field = document.body.appendChild(document.createElement('input'))
    expect(key(document.body, { key: 'l' })).toBe(true)
    expect(key(host, { key: 'l' })).toBe(false)
    expect(key(host, { key: 'F', shiftKey: true })).toBe(false)
    expect(key(host, { key: '?' })).toBe(true)
    expect(key(document.body, { key: 'ArrowDown' })).toBe(false)
    expect(key(document.body, { key: 'l', altKey: true })).toBe(false)
    expect(key(field, { key: 'l' })).toBe(false)
    view.unmount()
    expect(key(document.body, { key: 'l' })).toBe(false)
    field.remove()
  })

  it('reads its colours again when it comes back after a theme change', async () => {
    document.documentElement.dataset.theme = 'dark'
    await started()
    const told = vi.fn()
    window.addEventListener('forge-theme', told)
    await onScreen(0)
    document.documentElement.dataset.theme = 'light'
    await onScreen(800)
    expect(told).toHaveBeenCalledTimes(1)
    await onScreen(820)
    expect(told).toHaveBeenCalledTimes(1)
    window.removeEventListener('forge-theme', told)
  })

  it('releases the stage when it unmounts, and one that arrives after', async () => {
    const view = await started()
    const host = vi.mocked(createStage).mock.calls[0][0]
    view.unmount()
    expect(releaseStage).toHaveBeenCalledWith(stage, host)
    expect(host.isConnected).toBe(false)
    expect(observers).toHaveLength(0)

    const late = render(<StageView {...props} />)
    await onScreen(800)
    const second = vi.mocked(createStage).mock.calls[1][0]
    late.unmount()
    expect(second.isConnected).toBe(false)
    const after = fakeStage()
    await act(async () => resolve(after))
    expect(releaseStage).toHaveBeenLastCalledWith(after, second)
  })

  it('says why when the stage cannot start', async () => {
    const onFail = vi.fn()
    vi.mocked(createStage).mockRejectedValue(new Error('Error creating WebGL context.'))
    render(<StageView {...props} onFail={onFail} />)
    await onScreen(800)
    await act(async () => {})
    expect(onFail).toHaveBeenCalledWith('Error creating WebGL context.')
  })
})
