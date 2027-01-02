// The tool that lays a light mesh over a sculpt: what an AI says and hears, and what is written down of it. The mesh itself is
// tested in model-flow.test.js.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { measured } from '../../../extensions/model/geo/flow/measure.js'
import { denseOf } from '../../../extensions/model/geo/flow.js'
import { starterOf } from '../../../extensions/model/starter/list.js'
import { healthOf } from './model-health.js'
import { built, project, serve, solids, worker } from './model-kit.js'

// The pictures need WebGL: what would be in them is what the tools ask for.
const { taken } = vi.hoisted(() => ({ taken: [] }))
vi.mock('../../../extensions/model/view/painter.js', () => ({ Painter: class {}, SAMPLES: 96 }))
vi.mock('../../../extensions/model/ai/look.js', async (original) => ({
  ...(await original()),
  pictured: (_, scene, shots, how) => (taken.push({ scene, shots, how }), { canvas: {}, tiles: [] }),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  taken.length = 0
})
beforeAll(solids)

const { input: takes } = JSON.parse(readFileSync(join(import.meta.dirname, '../../../extensions/model/forge-extension.json'), 'utf8')).tools.flow

// A trunk with an arm to each side, melted into one, half as large as it was made, a metre up.
const FIGURE = {
  name: 'Figure high', join: 'union', blend: 0.08, position: [0, 1, 0], scale: 0.5, material: 'clay',
  children: [{ name: 'Trunk', shape: 'capsule', radius: 0.3, height: 1.4 }, { name: 'Arms', shape: 'capsule', radius: 0.12, height: 2, rotation: [0, 0, 90] }],
} // prettier-ignore

function desk(objects = [FIGURE]) {
  const lab = project({ 'models/it/scene.json': JSON.stringify({ forge_model: 1, objects }) })
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: starterOf, shown: async () => false })
  const flow = (input) => {
    for (const field of Object.keys(input)) expect(Object.keys(takes.properties)).toContain(field)
    return tools.flow({ model: 'it', look: false, ...input }, { ...lab.bridge, by: 'Claude Code' })
  }
  const object = (name) => lab.scene('it').objects.find((one) => one.name === name)
  const body = async (name) => {
    const { scene } = readScene(lab.text('models/it/scene.json'))
    const made = (await built(scene)).of(scene.objects.find((one) => one.name === name), scene)
    expect(made.error).toBeUndefined()
    return bodyIn(made)
  }
  const mesh = (input) => tools.mesh({ model: 'it', look: false, ...input }, { ...lab.bridge, by: 'Claude Code' })
  const light = (input) => tools.light({ model: 'it', look: false, bake: false, ...input }, { ...lab.bridge, by: 'Claude Code' })
  return { ...lab, flow, mesh, light, object, body }
}

describe('the tool flow', () => {
  it('lays a light mesh over a sculpt, tells how good it is, and changes it when it is called again', async () => {
    const lab = desk()
    const text = await lab.flow({ object: 'Figure high', faces: 1200, mirror: 'x', lines: [{ ring: [0.35, 1.06, 0] }] })
    // It stands as the sculpt does, wears the same, and the sculpt is out of sight.
    expect(lab.object('Figure')).toEqual({ name: 'Figure', shape: 'mesh', looksOf: ['Figure high'], modifiers: [{ kind: 'flow', over: 'Figure high', faces: 1200, mirror: ['x'], lines: [{ ring: [0.7, 0.12, 0] }] }], position: [0, 1, 0], scale: [0.5, 0.5, 0.5], material: 'clay' })
    expect(lab.object('Figure high')).toMatchObject({ hidden: true, high: true })
    const of = await lab.body('Figure')
    expect(healthOf(of)).toMatchObject({ faults: [], rims: 0 })
    const { faces, quads, odd } = measured(of, denseOf(await lab.body('Figure high')))
    expect(quads).toBe(faces)
    expect(text).toContain('Figure is the light mesh over Figure high now, a body of its own in the same place, and Figure high is hidden and marked as high-poly.')
    expect(text).toContain(`It has ${faces} faces, ${faces * 2} triangles, for the `)
    expect(text).toContain('All of its faces have four corners.')
    expect(text).toContain(`${odd.length} points have not four edges, counted on both sides and told of on one: ${odd.filter((one) => one.edges === 3).length} with 3, at [`)
    const [, mean, most] = /lies ([\d.]+) mm from it in the mean, and the two are ([\d.]+) mm apart at most, at \[/.exec(text).map(Number)
    expect(mean).toBeLessThan(1.5)
    expect(most).toBeLessThan(10)
    expect(text).toMatch(/Its lines: 1: a ring, \d+ edges\./)
    expect(text).not.toContain('the side that the mirror makes')

    // Another line, and a smaller number of faces: all else stays as it was, and what comes after it too.
    const again = await lab.flow({ object: 'Figure', faces: 800, add: [{ ring: [0, 0.8, 0.15], way: 'up' }] })
    expect(again).toContain('Figure lies over Figure high.')
    expect(again).toMatch(/Its lines: 1: a ring, \d+ edges; 2: a ring, \d+ edges\./)
    expect(lab.object('Figure').modifiers[0]).toMatchObject({ faces: 800, mirror: ['x'], lines: [{ ring: [0.7, 0.12, 0] }, { ring: [0, -0.4, 0.3], way: [0, 2, 0] }] })
    // The sculpt named means the light mesh that it has. A length takes the place of the number.
    await lab.flow({ object: 'Figure high', edge: 0.04, drop: [1] })
    const { modifiers: [own] } = lab.object('Figure') // prettier-ignore
    expect(own).toEqual({ kind: 'flow', over: 'Figure high', edge: 0.08, mirror: ['x'], lines: [{ ring: [0, -0.4, 0.3], way: [0, 2, 0] }] })
    // What is so already changes nothing, and one is told how it is all the same.
    const same = await lab.flow({ object: 'Figure', edge: 0.04 })
    expect(same).toContain('Nothing changed: it was so already. This is how Figure lies over Figure high.')
    expect(same).toMatch(/Its lines: 1: a ring, \d+ edges\./)
    expect(lab.scene('it').objects).toHaveLength(2)
  })

  it('says where the sculpt is another on the side that the mirror makes, and has the budget go with the faces', async () => {
    const knob = { name: 'Knob', shape: 'sphere', radius: 0.12, position: [-0.25, 0.4, 0.15] }
    const lab = desk([{ ...FIGURE, children: [...FIGURE.children, knob] }, { name: 'Figure', shape: 'mesh', position: [0, 1, 0], scale: 0.5, budget: 900, looksOf: ['Figure high'], modifiers: [{ kind: 'flow', over: 'Figure high', faces: 450 }] }])
    const text = await lab.flow({ object: 'Figure', faces: 700, mirror: 'x' })
    expect(text).toContain('That is on the side that the mirror makes: where the sculpt is another there, leave mirror out.')
    expect(lab.object('Figure').budget).toBeGreaterThanOrEqual(1400)
    expect(text).not.toContain('budget of')
  })

  it('says that it has more faces than it was asked for where a part is thin, and which of its places with smaller faces changes nothing', async () => {
    const stick = { name: 'Stick', shape: 'capsule', radius: 0.03, height: 1.6, rotation: [0, 0, 90], position: [0.6, 0.45, 0] }
    const lab = desk([{ ...FIGURE, blend: 0.02, children: [...FIGURE.children, stick] }])
    const text = await lab.flow({ object: 'Figure high', faces: 120, dense: [{ at: [0, 1, 0.15], radius: 1e-5 }] })
    expect(Number(/It has (\d+) faces/.exec(text)[1])).toBeGreaterThan(144)
    expect(text).toContain('That is more than the 120 it was asked for: with fewer its thin or small parts would be crumpled')
    expect(text).toContain('dense 1 is smaller than a face there, so it changes nothing: say a larger radius, or more faces.')
  })

  it('is told of by the tool light as well, which keeps it within its triangles', async () => {
    const lab = desk()
    const text = await lab.light({ object: 'Figure high', triangles: 1500, flow: { mirror: 'x', lines: [{ ring: [0.35, 1.06, 0] }] } })
    const [, triangles] = /It has \d+ faces, (\d+) triangles, for the \d+ triangles of Figure high\./.exec(text).map(Number)
    expect(triangles).toBeLessThanOrEqual(1500)
    expect(triangles).toBeGreaterThan(1200)
    expect(lab.object('Figure').budget).toBe(1500)
    expect(text).toContain('All of its faces have four corners.')
    expect(text).toMatch(/Its lines: 1: a ring, \d+ edges\./)
    expect(text).toMatch(/Figure high lies [\d.]+ mm from it in the mean/)
    expect(text).toContain('The tool flow changes how its edges run.')
  })

  it('makes nothing anew when somebody moves the light body away from its sculpt, turns it, or lays more on it there', async () => {
    const quad = [[-0.05, 0.1, 0.3], [0.05, 0.1, 0.3], [0.05, 0.2, 0.3], [-0.05, 0.2, 0.3]] // prettier-ignore
    const light = { name: 'Figure', shape: 'mesh', position: [0, 1, 0], scale: 0.5, modifiers: [{ kind: 'flow', over: 'Figure high', faces: 400 }, { kind: 'delete', select: { near: [0, 0.15, 0.3], radius: 0.2 } }, { kind: 'lay', over: 'Figure high', faces: [{ quad }] }, { kind: 'move', select: { tag: 'new' }, by: [0, 0.03, 0], on: 'Figure high' }] }
    const read = (more) => readScene(JSON.stringify({ forge_model: 1, objects: [{ ...FIGURE, hidden: true }, { ...light, ...more }] })).scene
    const first = read({})
    const builder = await built(first)
    const was = builder.of(first.objects[1], first)
    expect(was.error).toBeUndefined()
    expect(was.mesh.index.length / 3).toBeGreaterThan(600)
    for (const more of [{ position: [3, 0, 1] }, { rotation: [0, 40, 10], scale: 2 }]) {
      const scene = read(more)
      const now = builder.of(scene.objects[1], scene)
      expect(now.waiting).toBeUndefined()
      expect(now.mesh.positions).toBe(was.mesh.positions)
    }
  })

  it('leaves the model as it was where something cannot be done, and says why', async () => {
    const lab = desk([FIGURE, { name: 'Ball', shape: 'sphere', modifiers: [{ kind: 'flow' }] }, { name: 'Lamp', light: 'point' }])
    const before = lab.text('models/it/scene.json')
    await expect(lab.flow({ object: 'Lamp' })).rejects.toThrow('Lamp is a point light: flow lays a mesh over a body')
    await expect(lab.flow({ object: 'Ball' })).rejects.toThrow('the tool mesh changes that')
    await expect(lab.flow({ object: 'Figure high', name: 'Ball' })).rejects.toThrow('Ball is another object, and no light version of Figure high')
    await expect(lab.flow({ object: 'Figure high', drop: [1] })).rejects.toThrow('There is no line 1: it has no lines yet.')
    await expect(lab.flow({ object: 'Figure high', lines: [{ ring: [0, 1, 0.15], round: [0, 1, 0.15] }] })).rejects.toThrow('line 1 says ring and round')
    await expect(lab.flow({ object: 'Figure high', lines: [{ ring: [0, 4, 0] }] })).rejects.toThrow(/line 1: the place \[0,6,0\] is [\d.]+ m off the surface/)
    await expect(lab.flow({ object: 'Figure high', lines: [{ round: [0, 1, 0.15], radius: 3 }] })).rejects.toThrow('Nothing was changed.')
    expect(lab.text('models/it/scene.json')).toBe(before)
  })
})

describe('the tool mesh on a light mesh', () => {
  const EMPTY = { name: 'Figure', shape: 'mesh', points: [], faces: [], looksOf: ['Figure high'], position: [0, 1, 0], scale: 0.5 }
  const EYE = { kind: 'lay', over: 'Figure high', faces: [{ ring: [0.04, 1.2, 0.14], radius: 0.02, width: 0.015, count: 8, mirror: ['x'] }] }

  it('lays the first faces of one in which there is nothing yet, by places of the scene', async () => {
    const lab = desk([FIGURE, EMPTY])
    const text = await lab.mesh({ object: 'Figure', ops: [EYE] })
    expect(text).toContain('1 lay: laid 16 faces')
    // Half as large and a metre up, as the body lies.
    const [{ faces: [piece] }] = lab.object('Figure').modifiers // prettier-ignore
    expect(piece).toEqual({ ring: [0.08, 0.4, 0.28], radius: 0.04, width: 0.03, count: 8, mirror: ['x'] })
    expect((await lab.body('Figure')).faces).toHaveLength(16)
  })

  it('shows what was laid by itself with its edges, and a body that lies over none as it was', async () => {
    const lab = desk([FIGURE, EMPTY, { name: 'Box', shape: 'box', position: [3, 0.5, 0] }])
    await lab.mesh({ object: 'Figure', ops: [EYE], look: true })
    await lab.mesh({ object: 'Figure', ops: [{ kind: 'relax', select: { all: true }, on: 'Figure high' }], look: true })
    await lab.mesh({ object: 'Box', ops: [{ kind: 'bevel', select: { sharp: 30 }, width: 0.05 }], look: true })
    const [laid, relaxed, box] = taken
    for (const { shots, how } of [laid, relaxed]) {
      expect(how.mode).toBe('mesh')
      expect(shots.map(({ alone }) => alone)).toEqual(shots.map(() => ['Figure']))
    }
    expect([box.how.mode, box.shots.some(({ alone }) => alone)]).toEqual([undefined, false])
  })

  it('says of a change that tells faces by their numbers that these are others after the next line', async () => {
    const lab = desk()
    await lab.flow({ object: 'Figure high', faces: 400 })
    const text = await lab.mesh({ object: 'Figure', ops: [{ kind: 'delete', select: { faces: [4, 5] } }] })
    expect(text).toMatch(/Figure has its mesh from Figure high, and its change 2 \(delete\) tells faces or points by their numbers, .*Say where they lie/)
    expect(await lab.flow({ object: 'Figure', faces: 500 })).toMatch(/Its change 2 \(delete\) tells faces or points by their numbers, and these are others now/)
    // Told by where they lie they are the same ones.
    await lab.mesh({ object: 'Figure', drop: [2], ops: [{ kind: 'delete', select: { near: [0, 1.2, 0.15], radius: 0.05 } }] })
    expect(await lab.flow({ object: 'Figure', faces: 400 })).not.toContain('by their numbers')
  })
})
