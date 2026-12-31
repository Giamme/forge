// The tools that give a model bones and have it move, as an AI calls them: what they answer, what they leave in the model as
// one step, and what they refuse.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { starterOf } from '../../../extensions/model/starter/list.js'
import { project, serve, worker } from './model-kit.js'
import { person, rigged } from './model-rig-kit.js'

const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../../../extensions/model/forge-extension.json'), 'utf8'))
const model = (objects, more = {}) => JSON.stringify({ forge_model: 1, objects, ...more })

function desk(files = {}) {
  const lab = project(files)
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: starterOf, shown: async () => false })
  const call = async (name, input = {}) => {
    const { properties = {} } = manifest.tools[name].input
    for (const field of Object.keys(input)) if (!properties[field]) throw new Error(`${name} has no field ${field}`)
    return tools[name]({ ...(properties.look ? { look: false } : {}), ...(files['models/man/scene.json'] && name !== 'create' ? { model: 'man' } : {}), ...input }, { ...lab.bridge, by: 'Claude Code' })
  }
  const steps = async () => (await lab.bridge.store.get({ key: 'steps', scope: 'project' })).value.list
  return { ...lab, call, steps }
}
afterEach(() => vi.unstubAllGlobals())
const named = (objects, name) => {
  for (const one of objects) {
    const found = one.name === name ? one : named(one.children ?? [], name)
    if (found) return found
  }
  return null
}

// A person whose skeleton was found once: finding it anew for each test takes long.
let ready
beforeAll(async () => {
  const { scene, builder } = await rigged('humanoid', [person()])
  ready = { file: JSON.stringify(scene), glb: glbOf(scene, builder) }
}, 60_000)
const man = (more = () => {}) => {
  const scene = JSON.parse(ready.file)
  more(scene)
  return desk({ 'models/man/scene.json': JSON.stringify(scene) })
}

describe('rig', () => {
  it('gives a person a skeleton in one step, says which bones, and has the body bend with them', async () => {
    const { call, scene, steps } = desk({ 'models/man/scene.json': model([person()]) })
    const said = await call('rig', { skeleton: 'humanoid', limits: true })
    expect(said).toMatch(/A skeleton of 21 bones: Hips, Spine, Chest/)
    expect(said).toMatch(/Body bends with \d+ bones: [\d,]+ points/)
    expect(said).not.toMatch(/a guess|far off/)
    expect(named(scene('man').objects, 'Body').skin).toEqual({ bones: ['Hips'] })
    expect(named(scene('man').objects, 'Left lower leg').limits.low[0]).toBeGreaterThan(-20)
    expect(await steps()).toHaveLength(1)
  })

  it('puts each part of a robot into its bone, makes its two legs two, and its clips go on', async () => {
    const { call, scene } = desk()
    await call('create', { name: 'bot', from: 'robot' })
    const said = await call('rig', { model: 'bot', skeleton: 'humanoid' })
    expect(said).toMatch(/The copies of Leg are objects of their own now/)
    expect(said).toMatch(/The clips wave, idle move the bones now/)
    const { objects, clips } = scene('bot')
    for (const [part, bone] of [['Skull', 'Head bone'], ['Left hand', 'Right hand bone'], ['Foot', 'Left foot'], ['Foot 2', 'Right foot']]) expect(named([named(objects, bone)], part), part).toBeTruthy()
    expect(Object.keys(clips.wave.tracks)).toEqual(expect.arrayContaining(['Left upper arm bone', 'Left lower arm bone']))
    expect(JSON.stringify(objects)).not.toContain('"skin"')
    expect(await call('motion', { model: 'bot', objects: ['Robot'], kind: 'walk' })).toMatch(/feet stand still on a ground/)
  })

  it('hangs hair on a head, with a spring, and clothes and a hat on the skeleton', async () => {
    const { call, scene } = man((of) => {
      of.objects.push({ name: 'Plait', shape: 'tube', points: [[0, 1.68, -0.09], [0, 1.5, -0.2], [0, 1.2, -0.24]], radius: 0.02 }, { name: 'Hat', shape: 'cone', radius: 0.12, height: 0.2, position: [0, 1.8, 0] }, { name: 'Shirt', shape: 'capsule', radius: 0.16, height: 0.6, position: [0, 1.2, 0] }) // prettier-ignore
    })
    await call('rig', { skeleton: 'chain', name: 'Hair', line: [[0, 1.66, -0.1], [0, 1.5, -0.2], [0, 1.2, -0.24]], count: 3, parent: 'Head', bodies: ['Plait'], set: { 'Hair 1': { spring: { speed: 3 } } } }) // prettier-ignore
    expect(await call('rig', { bodies: ['Hat', 'Shirt'], to: 'Hips' })).toMatch(/Hat by Head/)
    const { objects } = scene('man')
    expect(named([named(objects, 'Head')], 'Hair 3')).toBeTruthy()
    expect(named(objects, 'Plait').skin).toEqual({ bones: ['Hair 1'] })
    expect(named(objects, 'Hair 1').spring).toEqual({ speed: 3 })
    expect(named(objects, 'Shirt').skin).toEqual({ bones: ['Hips'] })
  })

  it('corrects weights in places of the scene, makes handles, and sets what bones do', async () => {
    const { call, scene } = man((of) => Object.assign(named(of.objects, 'Body'), { position: [0, 0.5, 0] }))
    await call('rig', { bodies: ['Body'], weights: { smooth: 2, rigid: [{ select: { near: [0, 2.2, 0], radius: 0.2 }, bone: 'Head' }] } })
    await call('rig', { bodies: ['Body'], weights: { smooth: null, adjust: [{ select: { near: [0.2, 1.4, 0], radius: 0.1 }, bone: 'Chest', how: 'less', value: 0.5 }] } })
    const { skin } = named(scene('man').objects, 'Body')
    expect(skin.smooth).toBeUndefined()
    expect(skin.rigid[0].select.near[1]).toBeCloseTo(1.7, 4)
    expect(skin.adjust).toHaveLength(1)
    const said = await call('rig', { handles: ['Left hand'], set: { Head: { aim: { at: 'Left hand handle' } } } })
    expect(said).toMatch(/Left hand reaches for Left hand handle/)
    expect(said).not.toMatch(/nothing in it/)
    expect(named(scene('man').objects, 'Left hand').reach).toMatchObject({ to: 'Left hand handle' })
    await call('rig', { set: { Head: { aim: null } } })
    expect(named(scene('man').objects, 'Head').aim).toBeUndefined()
  })

  it('says what is wrong and what to do instead', async () => {
    const { call } = man((of) => void of.objects.push({ name: 'Box', shape: 'box' }))
    for (const [input, wrong] of [
      [{}, /Say what to do: skeleton to make one/],
      [{ bodies: ['Body'], to: 'Box' }, /Box is no bone/],
      [{ skeleton: 'chain', bodies: ['Box'] }, /a chain takes line/],
      [{ skeleton: 'custom' }, /a custom skeleton takes bones/],
      [{ skeleton: 'custom', bones: [{ name: 'A', from: [0, 0, 0], to: [0, 1, 0], parent: 'B' }] }, /A hangs on B, which has to come before it/],
      [{ set: { Hed: { aim: { at: 'Box' } } } }, /no bone called Hed.*Head/],
      [{ set: { Head: { aim: { at: 'Bx' } } } }, /no object called that/],
      [{ bodies: ['Box'], weights: { smooth: 2 } }, /Box has no skin/],
      [{ handles: ['Hips'] }, /hangs on no bone/],
      [{ joints: { Hips: [0, 1, 0] } }, /joints are for a new skeleton/],
    ])
      await expect(call('rig', input), JSON.stringify(input)).rejects.toThrow(wrong)
  })
})

describe('motion and animate', () => {
  it('walk by one word; a wave over it takes the arm alone, and the walk goes round until it is done', async () => {
    const { call, scene } = man()
    expect(await call('motion', { objects: ['Body'], kind: 'walk' })).toMatch(/at 1\.\d+ m\/s/)
    const { walk } = scene('man').clips
    const said = await call('motion', { objects: ['Hips'], kind: 'wave', clip: 'walk' })
    expect(said).toMatch(/walk goes round 3 times in it now/)
    const { walk: both } = scene('man').clips
    expect(both.length).toBeCloseTo(walk.length * 3, 2)
    expect(both.tracks['Left foot'].rotation.length).toBeGreaterThan(walk.tracks['Left foot'].rotation.length * 2)
    expect(await call('motion', { objects: ['Hips'], kind: 'walk', speed: 0.7, clip: 'slow' })).toMatch(/at 0\.7 m\/s/)
  })

  it('poses many bones, copies, mirrors and turns round, and begins as another clip', async () => {
    const { call, scene } = man()
    await call('animate', { clip: 'hello', play: 'once', poses: [[0, { 'Left upper arm': { by: [0, 0, 80] } }], [1, { 'Left upper arm': null }]], copy: [{ from: 0, to: 2, mirror: true }] }) // prettier-ignore
    const { tracks } = scene('man').clips.hello
    expect(tracks['Left upper arm'].rotation).toEqual([[0, [0, 0, 80]], [1, [0, 0, 0]], [2, [0, 0, 0]]])
    expect(tracks['Right upper arm'].rotation).toEqual([[1, [0, 0, 0]], [2, [0, 0, -80]]])
    await call('animate', { clip: 'back', like: 'hello', reverse: true })
    expect(scene('man').clips.back.tracks['Left upper arm'].rotation[2]).toEqual([2, [0, 0, 80]])
    expect(await call('animate', { clip: 'one', poses: [[0.5, { Head: { by: [10, 0, 0] } }]] })).toMatch(/one key only/)
  })

  it('refuse what does not fit', async () => {
    const { call } = man((of) => void of.objects.push({ name: 'Box', shape: 'box' }))
    for (const [tool, input, wrong] of [
      ['motion', { objects: ['Box'], kind: 'walk' }, /Box has no skeleton.*There is the skeleton Hips, which Body goes along with: name that.*rig/],
      ['motion', { objects: ['Body'], kind: 'walk', axis: 'x' }, /takes no axis/],
      ['motion', { objects: ['Box'], kind: 'spin', speed: 2 }, /takes no speed/],
      ['motion', { objects: ['Body'], kind: 'flap' }, /wings/],
      ['motion', { objects: ['Body'], kind: 'trot' }, /no four legs/],
      ['motion', { objects: ['Body'], kind: 'talk' }, /no form to talk/],
      ['animate', { clip: 'a', tracks: { Body: { 'form smile': [[0, 1]] } } }, /no form smile/],
      ['animate', { clip: 'a', tracks: { 'Left hand': { reach: [[0, 1]] } } }, /reaches for nothing/],
      ['animate', { clip: 'a', like: 'b' }, /no clip called b/],
      ['animate', { clip: 'a', delay: [{ objects: ['Head'], by: 0.1 }] }, /does not move Head/],
    ])
      await expect(call(tool, input), JSON.stringify(input)).rejects.toThrow(wrong)
  })
})

it('a rigged .glb comes in whole and still, or apart with its bones, and moves on', async () => {
  const { call, scene } = desk({ 'assets/man.glb': ready.glb, 'models/x/scene.json': model([{ name: 'Box', shape: 'box' }]) })
  expect(await call('bring', { model: 'x', file: 'assets/man.glb' })).toMatch(/its bones come along with apart/)
  await call('create', { name: 'again', from: 'assets/man.glb' })
  expect(named(scene('again').objects, 'Body').skin).toMatchObject({ from: 'file' })
  expect(await call('motion', { model: 'again', objects: ['Body'], kind: 'run' })).toMatch(/feet stand still/)
})
