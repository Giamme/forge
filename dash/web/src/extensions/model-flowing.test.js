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

afterEach(() => vi.unstubAllGlobals())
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
  return { ...lab, flow, object, body }
}

describe('the tool flow', () => {
  it('lays a light mesh over a sculpt, tells how good it is, and changes it when it is called again', async () => {
    const lab = desk()
    const text = await lab.flow({ object: 'Figure high', faces: 1200, mirror: 'x', lines: [{ ring: [0.35, 1.06, 0] }] })
    // It stands as the sculpt does, wears the same, and the sculpt is out of sight.
    expect(lab.object('Figure')).toEqual({ name: 'Figure', shape: 'mesh', modifiers: [{ kind: 'flow', over: 'Figure high', faces: 1200, mirror: ['x'], lines: [{ ring: [0.7, 0.12, 0] }] }], position: [0, 1, 0], scale: [0.5, 0.5, 0.5], material: 'clay' })
    expect(lab.object('Figure high').hidden).toBe(true)
    const of = await lab.body('Figure')
    expect(healthOf(of)).toMatchObject({ faults: [], rims: 0 })
    const { faces, quads, odd } = measured(of, denseOf(await lab.body('Figure high')))
    expect(quads).toBe(faces)
    expect(text).toContain('Figure is the light mesh over Figure high now, a body of its own in the same place, and Figure high is hidden.')
    expect(text).toContain(`It has ${faces} faces, ${faces * 2} triangles, for the `)
    expect(text).toContain('All of its faces have four corners.')
    expect(text).toContain(`${odd.length} points have not four edges, counted on both sides and told of on one: ${odd.filter((one) => one.edges === 3).length} with 3, at [`)
    const [, mean, most] = /lies ([\d.]+) mm from it in the mean and ([\d.]+) mm at most, at \[/.exec(text).map(Number)
    expect(mean).toBeLessThan(1.5)
    expect(most).toBeLessThan(10)
    expect(text).toMatch(/Its lines: 1: a ring, \d+ edges\./)

    // Another line, and a smaller number of faces: all else stays as it was, and what comes after it too.
    const again = await lab.flow({ object: 'Figure', faces: 800, add: [{ ring: [0, 0.8, 0.15], way: 'up' }] })
    expect(again).toContain('Figure lies over Figure high.')
    expect(again).toMatch(/Its lines: 1: a ring, \d+ edges; 2: a ring, \d+ edges\./)
    expect(lab.object('Figure').modifiers[0]).toMatchObject({ faces: 800, mirror: ['x'], lines: [{ ring: [0.7, 0.12, 0] }, { ring: [0, -0.4, 0.3], way: [0, 2, 0] }] })
    // The sculpt named means the light mesh that it has. A length takes the place of the number.
    await lab.flow({ object: 'Figure high', edge: 0.04, drop: [1] })
    const { modifiers: [own] } = lab.object('Figure') // prettier-ignore
    expect(own).toEqual({ kind: 'flow', over: 'Figure high', edge: 0.08, mirror: ['x'], lines: [{ ring: [0, -0.4, 0.3], way: [0, 2, 0] }] })
    expect(await lab.flow({ object: 'Figure', edge: 0.04 })).toContain('Nothing changed')
    expect(lab.scene('it').objects).toHaveLength(2)
  })

  it('leaves the model as it was where something cannot be done, and says why', async () => {
    const lab = desk([FIGURE, { name: 'Ball', shape: 'sphere', modifiers: [{ kind: 'flow' }] }, { name: 'Lamp', light: 'point' }])
    const before = lab.text('models/it/scene.json')
    await expect(lab.flow({ object: 'Lamp' })).rejects.toThrow('Lamp is a point light: flow lays a mesh over a body')
    await expect(lab.flow({ object: 'Ball' })).rejects.toThrow('the tool mesh changes that')
    await expect(lab.flow({ object: 'Figure high', name: 'Ball' })).rejects.toThrow('Ball is there already')
    await expect(lab.flow({ object: 'Figure high', drop: [1] })).rejects.toThrow('There is no line 1: it has no lines yet.')
    await expect(lab.flow({ object: 'Figure high', lines: [{ ring: [0, 1, 0.15], round: [0, 1, 0.15] }] })).rejects.toThrow('line 1 says ring and round')
    await expect(lab.flow({ object: 'Figure high', lines: [{ round: [0, 1, 0.15], radius: 3 }] })).rejects.toThrow('Nothing was changed.')
    expect(lab.text('models/it/scene.json')).toBe(before)
  })
})
