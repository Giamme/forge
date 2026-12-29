// CloudView (E4, #320) with a stand-in for forge-ui's stage: the kept positions go into the browser's
// storage before the stage starts, the first showing lays the cloud out, and each later change goes to
// the cloud itself; picks and moves come back; the stage is released when the panel goes.
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runSummary } from '@/test/runs'
import { CloudView, POSITIONS, type CloudViewProps } from './CloudView'
import type { Cloud, Stage, StageCallbacks } from './load'
import { createStage, releaseStage } from './load'

vi.mock('./load', async (original) => ({
  ...(await original<typeof import('./load')>()),
  createStage: vi.fn(),
  releaseStage: vi.fn(),
}))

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

function fakeCloud(): Cloud {
  return {
    update: vi.fn(),
    setLayout: vi.fn(),
    setShape: vi.fn(),
    select: vi.fn(),
    focusProject: vi.fn(),
    focusRun: vi.fn(),
    resetView: vi.fn(),
    setInsets: vi.fn(),
    pinnedCount: () => 0,
    isPinned: () => false,
    resetPositions: vi.fn(() => () => {}),
    exportPositions: vi.fn(),
    importPositions: vi.fn(() => ({ ok: true, errors: [] })),
    counts: vi.fn(),
    layout: 'helix',
    shape: 'blocks',
    focus: null,
  }
}

let callbacks: StageCallbacks = {}
let cloud: Cloud
let stage: Stage
let seenAtStart: string | null = null
let resolve: (stage: Stage) => void = () => {}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ObserverStub)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => (width ? 400 : 0))
  localStorage.clear()
  cloud = fakeCloud()
  let made: Cloud | null = null
  stage = {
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
    showCloud: vi.fn(() => {
      made = cloud
      return { visible: 0, total: 0, projects: 0, layout: 'helix' as const, shape: 'blocks' as const }
    }),
    get cloud() {
      return made
    },
  }
  vi.mocked(createStage).mockImplementation((_host, given) => {
    callbacks = given
    seenAtStart = localStorage.getItem(POSITIONS)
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

const runs = [runSummary({ key: 'k1' }), runSummary({ key: 'k2' })]
const handlers = () => ({
  onReady: vi.fn(),
  onSelect: vi.fn(),
  onFocus: vi.fn(),
  onOpen: vi.fn(),
  onMoved: vi.fn(),
  onLayout: vi.fn(),
  onShape: vi.fn(),
  onFail: vi.fn(),
})

function props(over: Partial<CloudViewProps> = {}): CloudViewProps {
  return { runs, layout: 'helix', shape: 'blocks', sel: null, focus: null, inset: null, positions: null, ...handlers(), ...over }
}

describe('CloudView', () => {
  it('puts the kept positions in the storage, then lays the cloud out once and frames the picked run', async () => {
    const kept = { layouts: { helix: { k1: [1, 2, 3, 4] } } }
    const given = props({ sel: 'k2', positions: kept })
    render(<CloudView {...given} />)
    expect(createStage).not.toHaveBeenCalled()
    await onScreen(800)
    expect(seenAtStart).toBe(JSON.stringify(kept))
    await act(async () => resolve(stage))
    expect(stage.showCloud).toHaveBeenCalledWith(runs, { layout: 'helix', shape: 'blocks', sel: 'k2', focus: null, inset: null })
    expect(cloud.focusRun).toHaveBeenCalledWith('k2')
    expect(given.onReady).toHaveBeenLastCalledWith(cloud)
  })

  it('tells the cloud how a run stands as every list does', async () => {
    render(<CloudView {...props()} />)
    await onScreen(800)
    const standing = (over: Parameters<typeof runSummary>[0]) => callbacks.cloud!.standing!(runSummary({ task_count: 2, ...over }))
    expect(standing({ counts: { MERGED: 1, RUNNING: 1 } })).toEqual(['RUNNING', 'running'])
    expect(standing({ counts: { MERGED: 1, NEEDS_DECISION: 1 } })).toEqual(['NEEDS_INPUT', 'needs you'])
    expect(standing({ counts: { MERGED: 2 } })).toEqual(['MERGED', 'finished'])
    expect(standing({ counts: { MERGED: 2 }, verification_status: 'FAIL' })).toEqual(['FAIL', 'failed'])
    expect(standing({ counts: { MERGED: 1, INTERRUPTED: 1 } })).toEqual(['INTERRUPTED', 'stopped'])
    const kept = (state: string) => standing({ counts: { MERGED: 2 }, not_taken: { branch: 'main', state, at: 1 } })
    expect(['checks', 'moved'].map(kept)).toEqual([['FAIL', 'not in main'], ['INTERRUPTED', 'not in main']])
  })

  it('sends each later change to the cloud itself', async () => {
    const view = render(<CloudView {...props()} />)
    await onScreen(800)
    await act(async () => resolve(stage))
    const more = [...runs, runSummary({ key: 'k3' })]
    view.rerender(<CloudView {...props({ runs: more, layout: 'timeline', shape: 'orbs', sel: 'k3', focus: 'p1', inset: [{ l: 0, r: 300, t: 0, b: 0 }] })} />)
    expect(stage.showCloud).toHaveBeenCalledTimes(1)
    expect(cloud.update).toHaveBeenCalledWith(more)
    expect(cloud.setLayout).toHaveBeenCalledWith('timeline')
    expect(cloud.setShape).toHaveBeenCalledWith('orbs')
    expect(cloud.select).toHaveBeenLastCalledWith('k3')
    expect(cloud.focusProject).toHaveBeenCalledWith('p1')
    expect(cloud.setInsets).toHaveBeenLastCalledWith([{ l: 0, r: 300, t: 0, b: 0 }])
  })

  it("passes on the cloud's picks, opens, moves and keys, and releases the stage when it goes", async () => {
    const given = props()
    const view = render(<CloudView {...given} />)
    await onScreen(800)
    await act(async () => resolve(stage))
    callbacks.cloud?.onSelect?.('k1')
    callbacks.cloud?.onOpenRun?.('k2')
    callbacks.cloud?.onMoved?.('k1')
    callbacks.cloud?.onLayout?.('sphere')
    callbacks.cloud?.onShape?.('orbs')
    callbacks.cloud?.onFocus?.('p2')
    expect(given.onSelect).toHaveBeenCalledWith('k1')
    expect(given.onOpen).toHaveBeenCalledWith('k2')
    expect(given.onMoved).toHaveBeenCalled()
    expect(given.onLayout).toHaveBeenCalledWith('sphere')
    expect(given.onShape).toHaveBeenCalledWith('orbs')
    expect(given.onFocus).toHaveBeenCalledWith('p2')
    const host = view.container.querySelector('.forge-stage')
    view.unmount()
    expect(releaseStage).toHaveBeenCalledWith(stage, host)
    expect(given.onReady).toHaveBeenLastCalledWith(null)
  })
})
