// @vitest-environment node
// The run cloud's layouts and stored positions, against forge-ui's own cloudmodel.js and cloud3d.js.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLOUD_LAYOUTS, movedCount, trimPositions } from './cloud'

describe('the run cloud', () => {
  it("names forge-ui's five layouts as cloudmodel.js does", async () => {
    const model = (await import('@forge-ui-static/cloudmodel.js')).default as {
      LAYOUTS: string[]
      LAYOUT_INFO: Record<string, { name: string; blurb: string }>
    }
    expect(CLOUD_LAYOUTS.map((l) => l.value)).toEqual(model.LAYOUTS)
    for (const layout of CLOUD_LAYOUTS) {
      expect(layout.label).toBe(model.LAYOUT_INFO[layout.value].name)
      expect(layout.blurb).toBe(model.LAYOUT_INFO[layout.value].blurb)
    }
  })

  it('keeps its positions under the key cloud3d.js stores them by', () => {
    const cloud3d = readFileSync(new URL('../../../../ui/forge_ui/static/cloud3d.js', import.meta.url), 'utf8')
    const view = readFileSync(new URL('../stage/CloudView.tsx', import.meta.url), 'utf8')
    const key = /const STORE_KEY = '([^']+)'/.exec(cloud3d)?.[1]
    expect(key).toBeTruthy()
    expect(view).toContain(`export const POSITIONS = '${key}'`)
  })

  it('keeps the newest moves of each layout, and only moves', () => {
    const stored = {
      layouts: {
        helix: { a: [1, 2, 3, 10], b: [1, 2, 3, 30], c: [1, 2, 3, 20], bad: ['x', 2, 3] },
        sphere: { d: [0, 0, 0] },
        timeline: {},
      },
    }
    expect(trimPositions(stored, 2)).toEqual({ layouts: { helix: { b: [1, 2, 3, 30], c: [1, 2, 3, 20] }, sphere: { d: [0, 0, 0] } } })
    expect(trimPositions('junk')).toBeNull()
    expect(trimPositions({ layouts: [] })).toBeNull()
    expect(movedCount(trimPositions(stored), 'helix')).toBe(3)
    expect(movedCount(null, 'helix')).toBe(0)
  })
})
