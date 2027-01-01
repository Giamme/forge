// What brushes do where a body has nearly as many faces as it may have. A body with that many takes long to make, so here it may have
// few.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { opened } from './model-hand-kit.js'
import { project, serve, worker } from './model-kit.js'
import { dome, letter, pngOf } from './model-picture-kit.js'

const { LARGEST } = vi.hoisted(() => ({ LARGEST: 40_000 }))
vi.mock('../../../extensions/model/geo/limits.js', () => ({ LARGEST }))
afterEach(() => vi.unstubAllGlobals())

const SLAB = { name: 'Slab', shape: 'box', size: [1, 0.8, 0.2], modifiers: [{ kind: 'remesh', edge: 0.03 }] }
const files = { 'textures/letter.png': pngOf(128, 128, letter), 'textures/dome.png': pngOf(64, 64, dome) }
const facesIn = (said) => Number(said.match(/last change, (\d+) faces/)[1])

describe('the tool sculpt', () => {
  const open = (objects = [SLAB]) => {
    const lab = project({ 'models/thing/scene.json': JSON.stringify({ forge_model: 1, objects }), ...files })
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: async () => null, shown: vi.fn() })
    const all = { model: 'thing', object: 'Slab', look: false }
    const by = { ...lab.bridge, by: 'Claude Code' }
    return { ...lab, sculpt: (...strokes) => tools.sculpt({ ...all, strokes }, by), mesh: (ops) => tools.mesh({ ...all, ops }, by), strokes: () => lab.scene('thing').objects[0].modifiers.at(-1).strokes }
  }
  const row = (y, more) => ({ brush: 'stamp', file: 'textures/letter.png', path: [[-0.45, y, 0.1], [0.45, y, 0.1]], radius: 0.03, ...more })

  it('has a long row of prints go by the room that is left, and says how many of the next one there was room for', async () => {
    const { sculpt, strokes } = open()
    const first = await sculpt(row(0.3))
    expect(first).toMatch(/1\. stamp: 16 prints of/)
    expect(first).not.toContain('not all there')
    let said = first
    for (const y of [0.2, 0.1, 0, -0.1, -0.2]) said = said.includes('not all there') ? said : await sculpt(row(y))
    const [, some, all] = said.match(/stamp, is not all there: (\d+) of its (\d+) prints are/)
    expect([Number(some) > 0, Number(some) < Number(all), all]).toEqual([true, true, '16'])
    expect(facesIn(said)).toBeGreaterThan(LARGEST * 0.8)
    expect(facesIn(said)).toBeLessThanOrEqual(LARGEST)
    expect(strokes().length).toBeGreaterThan(1)
  })

  it('does so with a pattern over all of a side, and refuses a detail that somebody has said', async () => {
    const { sculpt } = open()
    const over = { brush: 'pattern', path: [[-0.4, 0.2, 0.1], [0.4, 0.2, 0.1], [0.4, -0.2, 0.1], [-0.4, -0.2, 0.1]], radius: 0.2, size: 0.02 }
    for (const more of [{ file: 'textures/dome.png' }, {}]) expect(facesIn(await sculpt({ ...over, ...more }))).toBeLessThanOrEqual(LARGEST)
    await expect(sculpt({ ...over, detail: 0.002 })).rejects.toThrow('a detail of 0.002 m makes more than the 40000 faces of it that a body may have: say a larger one')
    await expect(sculpt(row(0.3, { detail: 0.0004 }))).rejects.toThrow('say a larger one')
  })

  it('takes a picture all the same where its mesh is fine enough for that, and says else how long its edges are and that 0 leaves them', async () => {
    const { sculpt, mesh } = open([{ ...SLAB, modifiers: [{ kind: 'remesh', edge: 0.0077 }] }])
    const one = { brush: 'stamp', file: 'textures/letter.png', at: [0, 0, 0.1], height: 0.004 }
    const first = await sculpt({ ...one, radius: 0.3 })
    expect(facesIn(first)).toBeGreaterThan(LARGEST * 0.98)
    expect(first).toContain('1. stamp: one print of')
    expect(first).not.toContain('not all there')
    // A small one would need a finer mesh, and there is no room for that.
    await expect(sculpt({ ...one, at: [0.4, 0.2, 0.1], radius: 0.01 })).rejects.toThrow('no room for more')
    await expect(sculpt({ ...one, at: [0.4, 0.2, 0.1], radius: 0.05, detail: 0.0005 })).rejects.toThrow(/a detail of 0\.0005 m makes more than the 40000 faces of it that a body may have: say a larger one, or 0, which leaves the mesh as it is, with edges of 0\.00\d+ m/)
    const over = { kind: 'displace', file: 'textures/letter.png', size: 0.2, height: 0.002 }
    expect(await mesh([over])).toContain('3 displace')
    await expect(mesh([{ ...over, detail: 0.002 }])).rejects.toThrow(/edges of 0\.002 m make (far )?more than 40000 faces of it, and they are 0\.00\d+ m long now: take longer ones, or 0, which leaves the mesh as it is/)
  })
})

it('in the view what is printed stays, and the field is named that makes room', async () => {
  const { ways, drag, rest, put, kept, studio, own, toasts } = await opened([SLAB], { way: 'sculpt' })
  for (const [path, bytes] of Object.entries(files)) put(path, bytes)
  ways.change({ brush: 'stamp', file: 'textures/letter.png', along: true, size: 16 })
  await vi.waitFor(() => expect(ways.hand.picture).toBeTruthy())
  await rest()
  for (let y = 170; y < 440 && !/no room/.test(ways.told); y += 40) {
    drag(Array.from({ length: 12 }, (_, i) => [170 + i * 42, y]))
    await rest()
    ways.held.ready(true)
  }
  expect(ways.told).toMatch(/no room for more. A larger Detail/)
  expect(toasts).toEqual([])
  const { strokes } = (await kept()).modifiers.at(-1)
  expect(strokes.length).toBeGreaterThan(1)
  // What the hand left is what the file gives.
  const { state } = ways.held
  const made = studio.builder.of(own(), studio.scene)
  expect(made.error).toBeUndefined()
  expect(made.packed.points.length).toBe(state.count * 3)
  expect(state.whole).toBeLessThanOrEqual(LARGEST)
}, 60_000)
