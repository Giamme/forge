// The plan of a model and what it still wants (dash/extensions/model/doc/plan.js, doc/wants.js, ai/plan.js): that one may begin with a
// plan, and that the advice fits what there is: a creature is no machine, and a wire has no bevel.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { LISTS, shortOf } from '../../../extensions/model/doc/plan.js'
import { isAlive, wantsOf } from '../../../extensions/model/doc/wants.js'
import { built, project, sceneOf, serve, worker } from './model-kit.js'

afterEach(() => vi.unstubAllGlobals())

function lab(files = {}) {
  const own = project(files)
  serve(own)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: vi.fn(), shown: vi.fn() })
  return { ...own, call: (name, input) => tools[name]({ look: false, ...input }, { ...own.bridge, by: 'Claude Code' }) }
}

describe('a plan', () => {
  it('makes the model that it is the plan of, and is put to what is there from then on', async () => {
    const { call, scene } = lab()
    expect(await call('plan', { model: 'old-radio', level: 'game', parts: ['Case', 'Dial'] })).toMatch(/models\/old-radio\/scene\.json is there now, with this plan and nothing else/)
    expect(scene('old-radio')).toMatchObject({ plan: { level: 'game', parts: { Case: [], Dial: [] } } })
    expect(await call('plan', { model: 'old-radio', parts: ['Handle'] })).toMatch(/What you did not name stays as it was/)
    await call('plan', { parts: { Dial: null } })
    expect(Object.keys(scene('old-radio').plan.parts)).toEqual(['Case', 'Handle'])
    await call('add', { objects: [{ name: 'Case', shape: 'box' }] })
    expect(scene('old-radio').objects).toHaveLength(1)
  })

  it('makes none where a name is nearly that of one that is there, or where nothing was planned', async () => {
    const { call, paths } = lab({ 'models/old-radio/scene.json': JSON.stringify(sceneOf([{ name: 'Case', shape: 'box' }])) })
    await expect(call('plan', { model: 'radio', level: 'game' })).rejects.toThrow(/There is no model radio.*old-radio/)
    await expect(call('plan', { model: 'kettle' })).rejects.toThrow(/There is no model kettle/)
    expect(paths().filter((path) => path.endsWith('scene.json'))).toHaveLength(1)
  })

  it('asks less of a creature than of a machine, and other things', async () => {
    const plan = { level: 'game', marks: { Mole: [] } }
    expect(shortOf(plan).marks).toBe(3)
    expect(shortOf(plan, true).marks).toBeUndefined()
    for (const [name, { asks, alive }] of Object.entries(LISTS)) expect([asks, alive].every((words) => words.endsWith('?')), name).toBe(true)
    const beast = { ...sceneOf([{ name: 'Beast', shape: 'person', detail: 0 }, { name: 'Eyes', shape: 'eyes', of: 'Beast', detail: 0 }, { name: 'Base', shape: 'cylinder' }]), plan }
    expect(isAlive(beast)).toBe(true)
    const said = wantsOf(beast, await built(beast)).filter(({ kind }) => kind === 'short').map(({ say }) => say).join('\n') // prettier-ignore
    expect(said).toMatch(/such a creature has/)
    expect(said).not.toMatch(/screws|who made it/)
    // Somebody with a stand, a ring and a name plate is still somebody, and a machine with a driver in it is a machine.
    const among = (many) => sceneOf(Array.from({ length: many }, (_, i) => ({ name: `Part ${i}`, shape: 'box' })).concat({ name: 'Somebody', shape: 'person' }))
    expect([4, 30, 40].map((many) => isAlive(among(many)))).toEqual([true, true, false])
  })
})

describe('advice on sharp edges', () => {
  it('is for blocks that nobody rounded, not for wires, sheets and what has a bevel', async () => {
    const scene = sceneOf([
      { name: 'Block', shape: 'box', size: [1, 0.5, 0.5] },
      { name: 'Rounded', shape: 'box', size: [0.5, 0.5, 0.5], bevel: 0.01, position: [2, 0, 0] },
      { name: 'Paper', shape: 'box', size: [0.5, 0.0004, 0.5], position: [0, 1, 0] },
      { name: 'Wire', shape: 'cylinder', radius: 0.0015, height: 0.8, sides: 6, position: [0, 2, 0] },
    ])
    const knives = wantsOf(scene, await built(scene)).filter(({ kind }) => kind === 'knife')
    expect(knives.map(({ names }) => names)).toEqual([['Block']])
  })
})
