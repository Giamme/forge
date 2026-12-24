// The Run map's view settings and the run as it was at a moment (#319).
import { describe, expect, it } from 'vitest'
import { runDetail } from '@/test/runs'
import { changed, DEFAULT_LAYERS, DEFAULT_OVERLAY, isLayers, isOverlay, isSpeed, runAt, speedFor, type RunModel } from './runmap'

describe('the Run map view', () => {
  it("takes only a whole set of layers and a whole overlay, in forge-ui's words", () => {
    expect(isLayers(DEFAULT_LAYERS)).toBe(true)
    expect(isLayers({ ...DEFAULT_LAYERS, cables: 'yes' })).toBe(false)
    const { route: _route, ...partial } = DEFAULT_LAYERS
    void _route
    expect(isLayers(partial)).toBe(false)
    expect(isLayers([])).toBe(false)
    expect(isOverlay(DEFAULT_OVERLAY)).toBe(true)
    expect(isOverlay({ ...DEFAULT_OVERLAY, height: 'difficulty' })).toBe(false) // forge-ui calls it none
    expect(isOverlay({ ...DEFAULT_OVERLAY, color: 'rainbow' })).toBe(false)
    expect(isOverlay({ ...DEFAULT_OVERLAY, critical: 1 })).toBe(false)
    expect(isSpeed(60)).toBe(true)
    expect(isSpeed(30)).toBe(false)
  })

  it('replays a run in seconds one can watch, until a speed is picked', () => {
    // half a minute, two minutes, twenty, an hour, a night
    expect([30, 120, 1200, 3600, 8 * 3600].map(speedFor)).toEqual([10, 10, 60, 60, 600])
  })

  it("counts what differs from forge-ui's starting view", () => {
    expect(changed(DEFAULT_LAYERS, DEFAULT_OVERLAY)).toBe(0)
    expect(changed({ ...DEFAULT_LAYERS, beads: false, labels: false }, { ...DEFAULT_OVERLAY, height: 'tokens', critical: true })).toBe(4)
  })

  it('gives each task its status at a moment, as the run model says', () => {
    const model = { stateAt: () => ({ t: 5, tasks: { 'token-model': { status: 'RUNNING', role: 'dwarf' } } }) } as unknown as RunModel
    const then = runAt(model, runDetail(), 5)
    expect(then.tasks.map((t) => t.status)).toEqual(['RUNNING', 'RUNNING']) // tests is not in the model's answer: it keeps its own
    expect(runDetail().tasks[0].status).toBe('MERGED')
  })
})
