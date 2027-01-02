// High-poly bodies and their light versions: the form that the one takes from the other, what a scene says of them and what
// follows from it, and the tools that make, bake and export them, in numbers.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { aged, check } from '../../../extensions/model/doc/check.js'
import * as edit from '../../../extensions/model/doc/edit.js'
import { bakedState, forGame, highsIn, lightName, lightsIn, notedOn, pairsOf, seenAs, seenOf, signsOf } from '../../../extensions/model/doc/pair.js'
import { find, readScene } from '../../../extensions/model/doc/scene.js'
import { closed } from '../../../extensions/model/geo/body.js'
import { bodyIn, placed } from '../../../extensions/model/geo/build.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { boxSize } from '../../../extensions/model/geo/vec.js'
import { opened } from '../../../extensions/model/in/pack.js'
import { flatOf } from '../../../extensions/model/paint/flat.js'
import { readPicture } from '../../../extensions/model/paint/png.js'
import { command, copied } from '../../../extensions/model/view/commands.js'
import { exportInto, oldLine, paste } from '../../../extensions/model/view/files.js'
import { openHanding } from '../../../extensions/model/view/handing.js'
import { openLightening } from '../../../extensions/model/view/lightening.js'
import { bakeAgain, pairPage, workLine } from '../../../extensions/model/view/pairing.js'
import { exportMenu, objectMenu } from '../../../extensions/model/view/menu.js'
import { Outliner } from '../../../extensions/model/view/outliner.js'
import { World } from '../../../extensions/model/view/world.js'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { opened as openedInView } from './model-hand-kit.js'
import { pngOf } from './model-picture-kit.js'
import { built, project, sceneOf, serve, studioOf, worker } from './model-kit.js'

afterEach(() => vi.unstubAllGlobals())

// A stone with hills, and pebbles on them that no light body can have in its form.
const ROCK = { name: 'Rock high', shape: 'icosphere', radius: 0.5, detail: 5, position: [0, 0.6, 0], material: 'Stone', modifiers: [{ kind: 'noise', amount: 0.08, size: 0.5 }, { kind: 'noise', amount: 0.01, size: 0.06 }] }
const SMALL = { ...ROCK, detail: 4, modifiers: [ROCK.modifiers[0]] } // the stone alone, where the pebbles do not matter
// A case with rounded edges, and four bolts that lie on it.
const CASE = {
  name: 'Case high',
  children: [
    { name: 'Shell', shape: 'box', size: [0.4, 0.26, 0.22], modifiers: [{ kind: 'bevel', select: { sharp: 30 }, width: 0.018, steps: 4 }, { kind: 'subdivide', levels: 1 }] },
    { name: 'Bolts', shape: 'cylinder', radius: 0.007, height: 0.006, sides: 12, position: [-0.17, 0.08, 0.112], rotation: [90, 0, 0], repeat: [{ count: 2, offset: [0.34, 0, 0] }, { count: 2, offset: [0, -0.16, 0] }] },
  ],
}
const MATERIALS = { Stone: { color: '#998877' } }
const light = (over, more = {}) => ({ name: 'Light', shape: 'mesh', modifiers: [{ kind: 'lighter', over, triangles: 600, ...more }] })
const madeOf = async (objects, name = 'Light') => {
  const scene = sceneOf(objects, { materials: MATERIALS })
  const builder = await built(scene)
  return { scene, builder, made: builder.of(find(scene, name).object, scene) }
}
const toldOf = (made) => bodyIn(made).told.find((one) => one.how)
const triangles = (made) => made.mesh.index.length / 3
const long = ({ box: { min, max } }) => Math.max(...max.map((n, k) => n - min[k]))

describe('the change lighter', () => {
  it('gives a soft sculpt a form of few even faces, near to it and in one piece, with places on a picture', async () => {
    const { made, builder, scene } = await madeOf([ROCK, light('Rock high')])
    const high = builder.of(scene.objects[0], scene)
    const told = toldOf(made)
    expect([made.error, triangles(high) > 70_000, closed(bodyIn(made)), told.how]).toEqual([undefined, true, true, 'soft'])
    expect(triangles(made)).toBeLessThanOrEqual(600)
    expect(triangles(made)).toBeGreaterThan(560)
    // In parts of its size: 0.4 % in the mean, and 2.2 % where it is furthest.
    expect(told.off / long(high)).toBeLessThan(0.006)
    expect(told.most / long(high)).toBeLessThan(0.03)
    const { pieces } = flatOf(made)
    expect(Math.max(...pieces) + 1).toBeLessThan(25)
  })

  it('takes faces away from what has edges, and keeps those: the sides of a case stay flat', async () => {
    const { made } = await madeOf([CASE, light('Case high', { triangles: 200 })])
    expect(toldOf(made)).toMatchObject({ how: 'fewer', loose: 4 })
    expect(triangles(made)).toBeLessThanOrEqual(200)
    expect(made.box.max.map((n) => Math.round(n * 1000) / 1000)).toEqual([0.2, 0.13, 0.11])
    const all = await madeOf([CASE, light('Case high', { triangles: 400, loose: 0 })])
    expect(toldOf(all.made).loose).toBe(0)
    expect(all.made.box.max[2]).toBeCloseTo(0.115, 3)
  })

  it('comes down to as few as it is asked for, also where a fine mesh would stick', async () => {
    const cracked = { ...ROCK, modifiers: [{ kind: 'remesh', faces: 20_000 }, { kind: 'noise', amount: 0.12, size: 0.5 }, { kind: 'displace', pattern: 'cracks', height: 0.02, size: 0.15, detail: 0 }] }
    const { made } = await madeOf([cracked, light('Rock high', { triangles: 300 })])
    expect(triangles(made)).toBeLessThanOrEqual(300)
  })

  it('has the form of the other as that is by itself: where the two stand, or that it is hidden, builds nothing anew', async () => {
    const turned = { ...CASE, position: [3, 0, 0], rotation: [0, 40, 0], hidden: true }
    const { made } = await madeOf([turned, { ...light('Case high'), position: [-2, 0, 0] }])
    const plain = await madeOf([CASE, light('Case high')])
    expect(made.key).toBe(plain.made.key)
    expect(made.mesh.positions).toEqual(plain.made.mesh.positions)
  })

  it('is made of the high-poly parts of a group, also once one of them has a light version of its own that shows in its place', async () => {
    const plain = await madeOf([CASE, light('Case high')])
    const [shell, bolts] = CASE.children
    const own = { name: 'Shell light', shape: 'mesh', looksOf: ['Shell'], modifiers: [{ kind: 'lighter', over: 'Shell', triangles: 100 }] }
    const paired = { ...CASE, children: [{ ...shell, high: true, hidden: true }, own, bolts] }
    const { scene, made } = await madeOf([paired, light('Case high')])
    expect(made.key).toBe(plain.made.key)
    expect(made.mesh.positions).toEqual(plain.made.mesh.positions)
    // So it is with what is baked from there, and what somebody hid who means it stays out.
    expect(signsOf(scene, 'Light', ['Case high']).of).toEqual(signsOf(plain.scene, 'Light', ['Case high']).of)
    const less = await madeOf([{ ...CASE, children: [shell, { ...bolts, hidden: true }] }, light('Case high')])
    expect(less.made.key).not.toBe(plain.made.key)
  })

  it('says what is missing, and that nothing can be made of itself', async () => {
    expect((await madeOf([light('Nobody')])).made.error).toContain('there is no object called Nobody')
    expect((await madeOf([{ name: 'Lamp', light: 'point' }, light('Lamp')])).made.error).toContain('Lamp has no body whose form it could take')
    expect((await madeOf([light('Light')])).made.error).toContain('is made of it')
  })
})

describe('a scene with a sculpt and its light version', () => {
  const pair = () => sceneOf([{ ...ROCK, high: true, hidden: true }, { ...light('Rock high'), looksOf: ['Rock high'], budget: 600, position: ROCK.position }], { materials: MATERIALS, clips: { sway: { length: 1, tracks: { 'Rock high': { rotation: [[0, [0, 0, 0]], [1, [0, 90, 0]]] } } } } })

  it('reads what they say of themselves, and nothing of it on what has no body', () => {
    const { problems } = readScene(JSON.stringify({ forge_model: 1, objects: [{ name: 'Lamp', light: 'point', high: true }, { name: 'Ball', shape: 'sphere', looksOf: 'Lamp', budget: 0 }] }))
    expect(problems.map((one) => one.message)).toEqual(['budget takes a whole number from 1 to 250000'].map((one) => expect.stringContaining(one.slice(0, 30))))
    expect(pair().objects[1]).toMatchObject({ looksOf: ['Rock high'], budget: 600 })
  })

  it('follows the names: renamed, copied together, and gone', () => {
    const scene = notedOn(pair(), 'Light', ['Rock high'], { size: 256, occlusion: 0.5 })
    const named = edit.rename(scene, 'Rock high', 'Boulder')
    expect(find(named, 'Light').object).toMatchObject({ looksOf: ['Boulder'], modifiers: [{ over: 'Boulder' }] })
    expect(bakedState(named, lightsIn(named)[0])).toBe(null)
    const { scene: twice, names } = edit.duplicate(scene, ['Rock high', 'Light'])
    expect(names).toEqual(['Rock high 2', 'Light 2'])
    expect(find(twice, 'Light 2').object).toMatchObject({ looksOf: ['Rock high 2'], modifiers: [{ over: 'Rock high 2' }] })
    expect(find(edit.duplicate(scene, ['Light']).scene, 'Light 2').object.looksOf).toEqual(['Rock high'])
    const less = find(edit.remove(scene, ['Rock high']), 'Light').object
    expect([less.looksOf, less.baked]).toEqual([undefined, undefined])
  })

  it('knows whether what was baked still fits: by what the sculpt and the body are, and not by where they stand or what shows', () => {
    const scene = notedOn(pair(), 'Light', ['Rock high'], { size: 256, occlusion: 0.5, reach: null })
    const { baked } = find(scene, 'Light').object
    expect(baked).toMatchObject({ size: 256, occlusion: 0.5 })
    expect(JSON.stringify(baked).length).toBeLessThan(150)
    const after = (work) => bakedState(work(scene), lightsIn(work(scene))[0])
    const change = (name, fields) => (one) => edit.change(one, name, fields)
    expect(after((one) => one)).toBe(null)
    expect(bakedState(pair(), lightsIn(pair())[0])).toEqual({ none: true })
    for (const same of [change('Light', { position: [4, 0, 0], rotation: [0, 90, 0] }), change('Rock high', { position: [1, 1, 1], hidden: null, about: 'the sculpt' }), change('Light', { budget: 400 })]) expect(after(same)).toBe(null)
    // off is that its pictures do not fit it any more: its mesh is another, and laid flat anew.
    const rough = { changed: ['Rock high'], own: false, files: [], off: false }
    expect(after(change('Rock high', { radius: 0.4 }))).toEqual({ ...rough, off: true })
    expect(after((one) => edit.relook(one, 'Stone', { color: '#335577' }))).toEqual(rough)
    expect(after(change('Rock high', { paint: { layers: [{ kind: 'fill', color: '#ff0000' }] } }))).toEqual(rough)
    expect(after(change('Light', { modifiers: [{ kind: 'lighter', over: 'Rock high', triangles: 300 }] }))).toEqual({ changed: [], own: true, files: [], off: true })
  })

  it('says it of what an earlier Model baked, which laid the same body in other places', () => {
    const scene = notedOn(pair(), 'Light', ['Rock high'], { size: 256 })
    const { baked } = find(scene, 'Light').object
    const old = edit.change(scene, 'Light', { baked: { ...baked, laid: '1s0hk0a' } })
    expect(bakedState(old, lightsIn(old)[0])).toEqual({ changed: [], own: false, files: [], off: true })
    expect(aged(old, lightsIn(old))).toMatchObject([{ kind: 'stale', names: ['Light'], say: expect.stringContaining('an earlier version of Model') }])
    expect(aged(scene, lightsIn(scene))).toEqual([])
  })

  it('knows it too where another picture is pressed into the one or the other', () => {
    const pressed = (file) => ({ kind: 'displace', file, size: 0.2, height: 0.01 })
    const scene = pair()
    const both = edit.change(edit.change(scene, 'Rock high', { modifiers: [pressed('art/a.png')] }), 'Light', { modifiers: [...find(scene, 'Light').object.modifiers, pressed('art/a.png')] })
    const noted = notedOn(both, 'Light', ['Rock high'], { size: 256 })
    const state = (one) => bakedState(one, lightsIn(one)[0])
    expect(state(noted)).toBe(null)
    expect(state(edit.change(noted, 'Rock high', { modifiers: [pressed('art/b.png')] }))).toEqual({ changed: ['Rock high'], own: false, files: [], off: true })
    expect(state(edit.change(noted, 'Light', { modifiers: [find(noted, 'Light').object.modifiers[0], pressed('art/b.png')] }))).toEqual({ changed: [], own: true, files: [], off: false })
    // What is in the picture counts as well, where somebody knows it: null and undefined say that nobody does.
    const signed = notedOn(both, 'Light', ['Rock high'], { size: 256, files: ['art/a.png 1x.2y', 'art/other.png 3z'] })
    expect(find(signed, 'Light').object.baked.files).toEqual(['art/a.png 1x.2y'])
    const by = (sign) => bakedState(signed, lightsIn(signed)[0], () => sign)
    expect(['1x.2y', null, undefined].map(by)).toEqual([null, null, null])
    expect(by('4w')).toEqual({ changed: [], own: false, files: ['art/a.png'], off: false })
  })

  it('goes by its files wherever the model lies: another name of it changes nothing', () => {
    const at = (folder) => {
      const file = { kind: 'displace', file: `${folder}/textures/a.png`, size: 0.2, height: 0.01 }
      return edit.change(edit.relook(pair(), 'Stone', { map: `${folder}/textures/stone.png` }), 'Rock high', { modifiers: [file] })
    }
    const { baked } = find(notedOn(at('models/first'), 'Light', ['Rock high'], { size: 256, files: ['models/first/textures/a.png 1x'] }), 'Light').object
    const moved = edit.change(at('models/second'), 'Light', { baked })
    const state = (one, sign) => bakedState(one, lightsIn(one)[0], sign)
    expect(state(moved)).toBe(null)
    expect(state(moved, (path) => (path === 'models/second/textures/a.png' ? '1x' : null))).toBe(null)
    expect(state(moved, () => '2x').files).toEqual(['models/second/textures/a.png'])
    expect(state(edit.change(at('elsewhere'), 'Light', { baked })).changed).toEqual(['Rock high'])
  })

  it('shows the one, the other or both, and gives a game the light one whatever shows', () => {
    const scene = pair()
    const pairs = pairsOf(scene, ['Rock high'])
    expect(pairs.map(({ object }) => object.name)).toEqual(['Light'])
    expect(seenOf(scene, pairs)).toBe('light')
    for (const way of ['high', 'both', 'light']) expect(seenOf(seenAs(scene, pairs, way), pairsOf(seenAs(scene, pairs, way), []))).toBe(way)
    const shows = (one) => one.objects.filter(({ hidden }) => !hidden).map(({ name }) => name)
    for (const way of ['high', 'both', 'light']) expect(shows(forGame(seenAs(scene, pairs, way)).scene)).toEqual(['Light'])
    expect(forGame(seenAs(scene, pairs, 'high'))).toMatchObject({ left: ['Rock high'], back: ['Light'] })
    expect(shows(forGame(scene, { high: true }).scene)).toEqual(['Rock high', 'Light'])
    expect(shows(forGame(scene, { high: true, instead: true }).scene)).toEqual(['Rock high'])
    // A light body that somebody hid by itself is not wanted.
    expect(shows(forGame(edit.change(scene, 'Light', { hidden: true })).scene)).toEqual([])
    const plain = sceneOf([ROCK], { materials: MATERIALS })
    expect(forGame(plain).scene).toBe(plain)
  })

  it('takes a join as one body: high of a part of it hides nothing of that, and the check says where it belongs', async () => {
    const cup = (more = {}) => ({ name: 'Cup', join: 'subtract', children: [{ name: 'Body', shape: 'box', high: true }, { name: 'Hole', shape: 'box', size: 0.4 }], ...more })
    const scene = sceneOf([cup()])
    expect([[...highsIn(scene)], forGame(scene).left]).toEqual([[], []])
    expect(check(scene, await built(scene)).map(({ say }) => say)).toContain('Body says high, but is a part of Cup, which is one body: it means nothing there. Say it of Cup, if all of that is high-poly.')
    const all = sceneOf([cup({ high: true })])
    expect([[...highsIn(all)], forGame(all).left]).toEqual([['Cup', 'Body', 'Hole'], ['Cup']])
  })

  it('has nobody as the light version of itself, nor a lamp as one of anything', async () => {
    const { scene } = readScene(JSON.stringify({ forge_model: 1, objects: [{ name: 'Me', shape: 'box', looksOf: ['Me'] }, { name: 'Lamp', light: 'point', looksOf: ['Me'] }] }))
    expect(lightsIn(scene)).toEqual([])
    expect(check(scene, await built(scene)).map(({ say }) => say)).toContainEqual(expect.stringMatching(/^Me takes its looks from itself/))
  })

  it('never lets a body lie in what it is made of, and says so where a file has it there', async () => {
    const group = { name: 'Case high', children: [{ name: 'Shell', shape: 'box' }] }
    const over = { ...light('Case high', { triangles: 20 }), name: 'Case' }
    expect(() => edit.move(sceneOf([group, over]), ['Case'], { into: 'Case high' })).toThrow('Case is made of Case high, so it cannot lie in it')
    const { made } = await madeOf([{ ...group, children: [...group.children, over] }], 'Case')
    expect(made.error).toContain('Case is made of Case high and lies in it')
  })

  it('calls a light version as the sculpt without its “high”', () => {
    const scene = sceneOf(['Helmet high', 'Sword_highpoly', 'Mug', 'Cup high', 'Cup', 'Highway'].map((name) => ({ name, shape: 'box' })))
    expect(['Helmet high', 'Sword_highpoly', 'Mug', 'Cup high', 'Highway'].map((name) => lightName(scene, name))).toEqual(['Helmet', 'Sword', 'Mug light', 'Cup light', 'Highway light'])
  })

  it('draws the light one as edges over the sculpt where both show in one place, and as a body beside it', async () => {
    const scene = sceneOf([{ ...SMALL, high: true }, { ...light('Rock high', { triangles: 100 }), looksOf: ['Rock high'], position: ROCK.position }], { materials: MATERIALS })
    const world = new World(await built(scene))
    world.show(scene)
    const seen = (name) => world.nodes.get(name)[0].mesh
    expect([seen('Light').material.visible, seen('Light').children.length, seen('Rock high').material.visible]).toEqual([false, 1, true])
    world.show(edit.change(scene, 'Light', { position: [2, 0.6, 0] }))
    expect([seen('Light').material.visible, seen('Light').children.length]).toEqual([true, 0])
    world.show(seenAs(scene, pairsOf(scene, []), 'light'))
    expect(seen('Light').material.visible).toBe(true)
    world.dispose()
  })
})

describe('the check', () => {
  const says = async (objects) => {
    const scene = sceneOf(objects, { materials: MATERIALS, world: { ground: 'none' } })
    return check(scene, await built(scene)).map(({ kind, say }) => [kind, say])
  }

  it('finds a high-poly body never too heavy, and says of a sculpt that it could be one', async () => {
    const worked = { ...ROCK, modifiers: [...ROCK.modifiers, { kind: 'sculpt', strokes: [{ brush: 'draw', at: [0, 0.5, 0], radius: 0.1 }] }] }
    const box = { name: 'Box', shape: 'box', size: [0.4, 0.4, 0.4], position: [0, 1.3, 0] }
    const [[kind, say]] = await says([worked, box])
    expect(kind).toBe('heavy')
    expect(say).toContain('One that is there to be baked from says high true, and light makes the version for the game.')
    expect(await says([{ ...worked, high: true }, box])).toEqual([])
    expect(await says([{ name: 'All', high: true, children: [worked] }, box])).toEqual([])
  })

  it('tells of a light one that nothing was baked on, and of one over its budget', async () => {
    const own = { name: 'Rock', shape: 'icosphere', radius: 0.5, detail: 2, position: [0, 0.6, 0], material: 'Stone', looksOf: ['Rock high'], budget: 100 }
    const found = await says([{ ...ROCK, high: true, hidden: true }, own])
    expect(found).toEqual([
      ['unbaked', 'Rock is the light version of Rock high, and nothing was baked on it yet: bake puts the bumps and colours on it.'],
      ['budget', expect.stringMatching(/^Rock has \d+ triangles, more than its budget of 100: light with fewer triangles brings it there\.$/)],
    ])
    // Both in one place are no twins: that is how one looks at them.
    expect((await says([{ ...ROCK, high: true }, own])).map(([kind]) => kind)).toEqual(['unbaked', 'budget'])
  })
})

describe('the page', () => {
  const BOTH = [{ name: 'Mug high', shape: 'cylinder', high: true, hidden: true }, { name: 'Mug', shape: 'cylinder', looksOf: ['Mug high'] }, { name: 'Lamp', light: 'point' }]
  const game = (studio) => objectMenu(studio, {}).find((one) => one?.title === 'For a game')?.items.filter(Boolean).map(({ title, checked }) => `${title}${checked ? ' *' : ''}`)

  it('marks a body as high-poly, and says of each in the list which it is', async () => {
    const studio = await studioOf([{ name: 'Mug', shape: 'cylinder' }, BOTH[2]])
    studio.pick(['Mug'])
    expect(game(studio)).toEqual(['Make the light version…', 'Draw the edge flow…', 'Lay a light mesh by hand…', 'High-poly, for baking'])
    await command('high').run(studio)
    expect(find(studio.scene, 'Mug').object.high).toBe(true)
    expect(new Outliner(studio, document.createElement('div'), {}).row(studio.scene.objects[0], 0).note).toBe('high-poly')
    expect(exportMenu(studio).map((one) => one?.title)).toContain('Download .glb with the high-poly bodies')
    await command('high').run(studio)
    expect(find(studio.scene, 'Mug').object.high).toBeUndefined()
    studio.pick(['Lamp'])
    expect(game(studio)).toBeUndefined()
  })

  it('switches between the one, the other and both, from either of them or from none, as one step', async () => {
    const studio = await studioOf(BOTH)
    studio.pick(['Mug high'])
    expect(game(studio)).toEqual(['Make the light version…', 'Draw the edge flow…', 'Another light mesh with lines…', 'Bake again', 'Only the light version *', 'Only the high-poly body', 'Both, one over the other', 'High-poly, for baking *'])
    const shows = () => studio.scene.objects.filter(({ hidden }) => !hidden).map(({ name }) => name).join()
    await command('see-both').run(studio)
    expect(shows()).toBe('Mug high,Mug,Lamp')
    studio.pick([])
    await command('see-next').run(studio)
    expect(shows()).toBe('Mug,Lamp')
    await command('see-next').run(studio)
    expect(shows()).toBe('Mug high,Lamp')
    expect(studio.steps.list).toHaveLength(1)
  })

  it('is pasted into another model with its sculpt, and into its own without', async () => {
    const { studio, put } = await openedInView([{ ...SMALL, detail: 3, high: true, hidden: true }, { name: 'Rock', shape: 'mesh', looksOf: ['Rock high'], modifiers: [{ kind: 'lighter', over: 'Rock high', triangles: 100 }] }], { materials: MATERIALS })
    const text = copied(studio, ['Rock'])
    const names = () => studio.scene.objects.map(({ name }) => name)
    paste(studio, text)
    expect(names()).toEqual(['Rock high', 'Rock', 'Rock 2'])
    expect(find(studio.scene, 'Rock 2').object.looksOf).toEqual(['Rock high'])
    put('models/other/scene.json', JSON.stringify({ forge_model: 1, objects: [{ name: 'Rock high', shape: 'box' }] }))
    await studio.reload()
    await studio.open('models/other')
    paste(studio, text)
    expect(names()).toEqual(['Rock high', 'Rock', 'Rock high 2'])
    expect(find(studio.scene, 'Rock').object).toMatchObject({ looksOf: ['Rock high 2'], modifiers: [{ over: 'Rock high 2' }] })
    expect(find(studio.scene, 'Rock high 2').object).toMatchObject({ high: true, hidden: true, material: 'Stone' })
    expect(studio.scene.materials.Stone).toEqual(MATERIALS.Stone)
  })

  it('keeps the light version of a group that is taken apart, and says so', async () => {
    const { studio } = await openedInView([{ ...CASE, high: true, hidden: true }, { name: 'Case', shape: 'mesh', looksOf: ['Case high'], modifiers: [{ kind: 'lighter', over: 'Case high', triangles: 200 }] }, { name: 'Pair', children: [{ name: 'One', shape: 'box' }, { name: 'Two', shape: 'box' }] }])
    const said = vi.spyOn(studio, 'say')
    studio.pick(['Pair'])
    await command('ungroup').run(studio)
    expect([said.mock.calls.length, studio.picked]).toEqual([0, ['One', 'Two']])
    studio.pick(['Case high'])
    await command('ungroup').run(studio)
    expect(said).toHaveBeenCalledWith('Case is a file now', 'It had its form from what is gone.')
    expect(find(studio.scene, 'Case').object).toMatchObject({ shape: 'file', looksOf: ['Shell', 'Bolts'] })
    expect(studio.picked).toEqual(['Shell', 'Bolts'])
    expect(find(studio.scene, 'Shell').object).toMatchObject({ high: true, hidden: true })
  })
})

// ---- the tools

function desk(objects, materials = MATERIALS) {
  const lab = project({ 'models/box/scene.json': JSON.stringify({ forge_model: 1, objects, materials }) })
  serve(lab)
  let tools
  const again = () => (tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown: null })) // as if the app had begun anew
  again()
  const call = (name, input) => tools[name]({ look: false, model: 'box', ...input }, { ...lab.bridge, by: 'Claude Code' })
  const object = (name) => find(sceneAt(), name)?.object
  const sceneAt = () => lab.scene('box')
  const bytes = async (path) => new Uint8Array((await lab.bridge.files.read({ folder: '.', path })).data)
  const steps = async () => (await lab.bridge.store.get({ key: 'steps', scope: 'project' })).value.list.filter((one) => !one.undone).map((one) => one.title)
  return { ...lab, call, again, object, scene: sceneAt, bytes, steps }
}

// meshOf reads the one body of a .glb: its lists by their names, its triangles, and the picture of its bumps.
async function meshOf(bytes) {
  const json = opened(bytes)
  const [{ bytes: bin }] = json.buffers
  const list = (at) => {
    const { bufferView, byteOffset = 0, count, type, componentType } = json.accessors[at]
    const from = bin.byteOffset + (json.bufferViews[bufferView].byteOffset ?? 0) + byteOffset
    return new { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[componentType](bin.buffer.slice(from, from + count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type] * { 5126: 4, 5125: 4, 5123: 2 }[componentType]))
  }
  const [{ attributes, indices, material }] = json.meshes[0].primitives
  const { bufferView } = json.images[json.textures[json.materials[material].normalTexture.index].source]
  const { byteOffset = 0, byteLength } = json.bufferViews[bufferView]
  return { ...Object.fromEntries(Object.entries(attributes).map(([name, at]) => [name, list(at)])), index: list(indices), bumps: await readPicture({ bytes: bin.slice(byteOffset, byteOffset + byteLength), mime: 'image/png' }), json }
}

describe('light', { timeout: 120_000 }, () => {
  it('makes, pairs, bakes and places the light version as one step, and undo takes all of it back', async () => {
    const { call, object, scene, steps, has } = desk([SMALL])
    const before = scene()
    const said = await call('light', { object: 'Rock high', triangles: 500, size: 256 })
    expect(said).toContain('Rock is the light version of Rock high now')
    expect(said).toMatch(/Rock has \d+ triangles for the \d+ of Rock high: what is finer than its faces was left out of its form, and is in the bumps \(soft\)\. It lies \d+\.\d+ mm from the sculpt in the mean/)
    expect(object('Rock high')).toMatchObject({ high: true, hidden: true })
    expect(object('Rock')).toMatchObject({ shape: 'mesh', position: ROCK.position, looksOf: ['Rock high'], budget: 500, material: 'Rock baked', modifiers: [{ kind: 'lighter', over: 'Rock high', triangles: 500, how: 'soft' }], baked: { size: 256, occlusion: 0.6 } })
    expect(scene().materials['Rock baked'].normalMap).toBe('models/box/textures/rock-bumps.png')
    expect(await steps()).toEqual(['Make Rock, the light version of Rock high'])
    await call('undo', {})
    expect(scene()).toEqual(before)
    expect(has('models/box/textures/rock-bumps.png')).toBe(false)
  })

  it('has light fall on it as it does on the sculpt: by the bumps in the .glb it looks where the sculpt looks', async () => {
    const { call, bytes, scene } = desk([{ ...ROCK, position: [0, 0, 0] }])
    await call('light', { object: 'Rock high', triangles: 600, size: 1024, occlusion: 0 })
    await call('export', {})
    const { POSITION: p, NORMAL: n, TANGENT: t, TEXCOORD_0: uv, index, bumps, json } = await meshOf(await bytes('models/box/box.glb'))
    expect(json.nodes.map(({ name }) => name).filter(Boolean)).toEqual(['Rock'])
    const sculpt = await built(scene())
    const { mesh } = sculpt.of(scene().objects[0], scene())
    const tree = new Tree(mesh.positions, mesh.index)
    const unit = (v) => v.map((one) => one / Math.hypot(...v))
    const apart = (a, b) => (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI
    let [bare, baked, count] = [0, 0, 0]
    for (let f = 0; f < index.length; f += 3) {
      for (const parts of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) {
        const at = (list, wide) => Array.from({ length: wide }, (_, k) => parts.reduce((sum, part, c) => sum + part * list[index[f + c] * wide + k], 0))
        const place = at(p, 3)
        const own = unit(at(n, 3))
        const right = unit(at(t, 4).slice(0, 3))
        const up = [own[1] * right[2] - own[2] * right[1], own[2] * right[0] - own[0] * right[2], own[0] * right[1] - own[1] * right[0]].map((one) => one * t[index[f] * 4 + 3])
        const [u, v] = at(uv, 2)
        const dot = (Math.min(bumps.height - 1, Math.floor(v * bumps.height)) * bumps.width + Math.min(bumps.width - 1, Math.floor(u * bumps.width))) * 4
        const [x, y, z] = [0, 1, 2].map((k) => (bumps.data[dot + k] / 255) * 2 - 1)
        tree.nearest(...place)
        const there = unit([0, 1, 2].map((k) => [0, 1, 2].reduce((sum, c) => sum + tree.parts[c] * mesh.normals[mesh.index[tree.found * 3 + c] * 3 + k], 0)))
        bare += apart(own, there)
        baked += apart(unit([0, 1, 2].map((k) => right[k] * x + up[k] * y + own[k] * z)), there)
        count++
      }
    }
    // Without its bumps it looks 13.2 degrees elsewhere than the sculpt in the mean, and with them 1.4.
    expect(bare / count).toBeGreaterThan(12)
    expect(baked / count).toBeLessThan(2.5)
  })

  it('makes the same one anew: with other numbers, and with what was done to it since', async () => {
    const { call, object, scene, steps } = desk([{ ...SMALL, position: [1, 0.6, 0], rotation: [0, 30, 0] }, { name: 'Mug', shape: 'cylinder' }])
    await call('light', { object: 'Rock high', triangles: 300, size: 256, occlusion: 0.3, reach: 0.05 })
    await call('change', { objects: [{ name: 'Rock', position: [4, 0, 0], modifiers: [...object('Rock').modifiers, { kind: 'taper', to: 0.8 }] }] })
    expect(await call('check')).toContain('Rock itself was changed since it was baked')
    expect(await call('light', { object: 'Rock high', triangles: 200 })).toContain('Rock has 200 triangles')
    expect(object('Rock')).toMatchObject({ position: [4, 0, 0], budget: 200, modifiers: [{ kind: 'lighter', triangles: 200 }, { kind: 'taper', to: 0.8 }], baked: { size: 256, occlusion: 0.3, reach: 0.05 } })
    expect(await call('check')).not.toContain('was baked')
    expect(Object.keys(scene().materials)).toEqual(['Stone', 'Rock baked'])
    // A second one, for far away, and one of them by its name.
    await call('light', { object: 'Rock high', name: 'Rock far', triangles: 80, bake: false })
    expect(await call('check')).toContain('Rock far is the light version of Rock high, and nothing was baked on it yet')
    await expect(call('light', { object: 'Rock high', triangles: 100 })).rejects.toThrow('Rock high has 2 light versions, Rock far, Rock: say which one')
    await expect(call('light', { object: 'Rock high', name: 'Mug' })).rejects.toThrow('Mug is another object, and no light version of Rock high')
    await expect(call('light', { object: 'Rock' })).rejects.toThrow('Rock is a light version itself, of Rock high')
    await expect(call('light', { object: 'Mug', how: 'even', flow: {} })).rejects.toThrow('how and flow are two ways')
    await expect(call('light', { object: 'Mug', bake: false, size: 512 })).rejects.toThrow('leave out bake')
    expect(await steps()).toEqual(['Make Rock, the light version of Rock high', 'Change Rock', 'Renew Rock, the light version of Rock high', 'Make Rock far, the light version of Rock high'])
  })

  it('says how far it lies from one sculpt also where that stands there several times, in the mirror and in a row', async () => {
    const off = async (more) => Number(/It lies ([\d.]+) mm from the sculpt in the mean/.exec(await desk([{ ...SMALL, ...more }]).call('light', { object: 'Rock high', triangles: 300, bake: false }))[1])
    const alone = await off({})
    expect(alone).toBeGreaterThan(0.5)
    expect(await off({ position: [1, 0.6, 0], mirror: ['x'], repeat: [{ count: 3, offset: [0, 0, 2] }], scale: 1 })).toBeCloseTo(alone, 1)
  })

  it('takes a group as one, and moves as the sculpt does', async () => {
    const lab = desk([CASE], {})
    await lab.call('light', { object: 'Case high', triangles: 200, size: 256 })
    expect(lab.object('Case')).toMatchObject({ looksOf: ['Case high'], budget: 200 })
    expect([...highsIn(readScene(lab.text('models/box/scene.json')).scene)]).toEqual(['Case high', 'Shell', 'Bolts'])
  })

  it('and by hand: a body that says whose light version it is, which bake takes its looks from, hidden or not', async () => {
    const { call, object, scene, steps } = desk([{ ...SMALL, high: true, hidden: true }, { name: 'Rock', shape: 'icosphere', radius: 0.51, detail: 1, position: ROCK.position, looksOf: ['Rock high'] }])
    const said = await call('bake', { object: 'Rock', size: 256, material: 'Pebbled' })
    expect(said).toContain('Rock is made of Pebbled now.')
    expect(said).not.toContain('still there')
    expect(object('Rock high').hidden).toBe(true)
    const { baked } = object('Rock')
    expect(await call('check')).not.toContain('bake')
    await call('change', { objects: [{ name: 'Rock high', radius: 0.52 }] })
    expect(await call('check')).toContain('Rock high is not as it was when Rock was baked: bake Rock again.')
    await call('bake', { object: 'Rock' })
    expect(object('Rock')).toMatchObject({ material: 'Pebbled', baked: { size: 256, form: baked.form } })
    expect(object('Rock').baked.of).not.toEqual(baked.of)
    // Nothing piles up on it, however often it is baked.
    expect(object('Rock').modifiers).toEqual([{ kind: 'unwrap' }])
    expect(Object.keys(scene().materials)).toEqual(['Stone', 'Pebbled'])
    expect((await steps()).at(-1)).toBe('Bake Rock high onto Rock')
  })

  it('keeps what no picture has: that light goes into it, and how much it mirrors, where most of the sculpt is so', async () => {
    const light = { name: 'Rock', shape: 'icosphere', radius: 0.51, detail: 1, position: ROCK.position, looksOf: ['Rock high', 'Bead'] }
    const wax = { color: '#b08a50', scattering: 0.6, scatterColor: '#4aa832', specularIntensity: 0.5 }
    for (const [radius, like] of [[0.05, wax], [0.5, { color: undefined }]]) {
      const { call, scene } = desk([{ ...SMALL, high: true, hidden: true, material: 'Wax' }, { name: 'Bead', shape: 'icosphere', radius, detail: 2, position: ROCK.position, high: true, hidden: true }, light], { ...MATERIALS, Wax: wax })
      await call('bake', { object: 'Rock', size: 128, material: 'Worn' })
      const { scattering, scatterColor, specularIntensity } = scene().materials.Worn
      expect({ scattering, scatterColor, specularIntensity }).toEqual({ scattering: like.scattering, scatterColor: like.scatterColor, specularIntensity: like.specularIntensity })
    }
  })

  it('covers faces that have a material of their own, and once is enough', async () => {
    const own = { name: 'Rock', shape: 'icosphere', radius: 0.51, detail: 1, position: ROCK.position, looksOf: ['Rock high'], modifiers: [{ kind: 'dress', select: { facing: 'up' }, material: 'Moss' }] }
    const { call, object } = desk([{ ...SMALL, high: true, hidden: true }, own], { ...MATERIALS, Moss: { color: '#00ff00' } })
    await call('bake', { object: 'Rock', size: 256, material: 'Pebbled' })
    await call('bake', { object: 'Rock' })
    expect(object('Rock').modifiers).toEqual([own.modifiers[0], { kind: 'unwrap' }, { kind: 'dress', select: { all: true }, material: 'Pebbled' }])
  })

  it('stands beside a group that is high-poly or hidden, in the same place, and not in it', async () => {
    const parts = { name: 'Set', high: true, position: [1, 0, 0], rotation: [0, 90, 0], children: [{ ...SMALL, name: 'A high', detail: 3, position: [0, 0, 2] }, { ...SMALL, name: 'B high', detail: 3 }] }
    const { call, object, scene, bytes } = desk([parts, { ...SMALL, name: 'Aside', detail: 3, hidden: true }, { name: 'Two', high: true, repeat: { count: 2, offset: [1, 0, 0] }, children: [{ ...SMALL, name: 'C high', detail: 3 }] }])
    await call('light', { object: 'A high', triangles: 200, size: 128 })
    expect(scene().objects.map(({ name }) => name)).toEqual(['Set', 'A', 'Aside', 'Two'])
    expect(object('A')).toMatchObject({ position: [3, 0, 0], rotation: [0, 90, 0] })
    await call('export', {})
    expect(opened(await bytes('models/box/box.glb')).nodes.map(({ name }) => name).filter(Boolean)).toEqual(['A'])
    await expect(call('light', { object: 'C high', triangles: 200 })).rejects.toThrow('C high lies in Two, which is high-poly, and shows in several places by Two: light Two as a whole, or take C high out of it first')
  })

  it('goes to another model as a file with its form where its sculpt stays behind, and with it as it is', async () => {
    const { put, text, call, bytes, has } = desk([SMALL])
    const other = () => JSON.parse(text('models/other/scene.json')).objects
    put('models/other/scene.json', JSON.stringify({ forge_model: 1, objects: [] }))
    await call('light', { object: 'Rock high', triangles: 200, size: 128 })
    const said = await call('copy', { objects: ['Rock'], to_model: 'other' })
    expect(said).toContain('Rock has its form from Rock high, which stays in box: here it is a file with that form, models/other/baked/rock.glb.')
    expect(other()).toEqual([{ name: 'Rock', shape: 'file', file: 'models/other/baked/rock.glb', position: ROCK.position, material: 'Rock baked', budget: 200 }])
    expect(opened(await bytes('models/other/baked/rock.glb')).meshes).toHaveLength(1)
    await call('undo', { model: 'other' })
    expect([other(), has('models/other/baked/rock.glb')]).toEqual([[], false])
    await call('copy', { objects: ['Rock high', 'Rock'], to_model: 'other' })
    expect(other()[1]).toMatchObject({ shape: 'mesh', looksOf: ['Rock high'] })
    expect(await call('check', { model: 'other' })).not.toMatch(/bake Rock|no object/)
  })

  it('is called as it is written down, and export says what is wrong with it rather than that there is none', async () => {
    const { call, object, put } = desk([{ ...SMALL, detail: 3 }, { name: 'Head', shape: 'file', file: 'art/head.glb' }])
    expect(await call('light', { object: 'Rock high', name: ' My  rock ', triangles: 200, bake: false })).toContain('My rock is the light version of Rock high now')
    expect(object('My rock').looksOf).toEqual(['Rock high'])
    await expect(call('light', { object: 'Rock high', name: '  ' })).rejects.toThrow('a name has at least one letter')
    await call('remove', { objects: ['My rock', 'Rock high'] })
    put('models/box/scene.json', JSON.stringify({ forge_model: 1, objects: [{ name: 'Head high', shape: 'file', file: 'art/head.glb', high: true, hidden: true }, { name: 'Head', shape: 'mesh', looksOf: ['Head high'], modifiers: [{ kind: 'lighter', over: 'Head high', triangles: 100 }] }] }))
    await expect(call('export', {})).rejects.toThrow(/^box has nothing for a game yet: Head( high)?: .*art\/head\.glb/)
  })

  it('stays when its sculpt is removed, with its form and its pictures', async () => {
    const { call, object, bytes } = desk([SMALL])
    await call('light', { object: 'Rock high', triangles: 300, size: 256 })
    await call('export', {})
    const before = await meshOf(await bytes('models/box/box.glb'))
    const said = await call('remove', { objects: ['Rock high'] })
    expect(said).toContain('Rock had its form from there, and is a file with that form now: models/box/baked/rock.glb.')
    expect(object('Rock')).toEqual({ name: 'Rock', shape: 'file', file: 'models/box/baked/rock.glb', position: ROCK.position, material: 'Rock baked', budget: 300 })
    await call('export', {})
    const after = await meshOf(await bytes('models/box/box.glb'))
    expect(after.index.length).toBe(before.index.length)
    expect(Math.max(...after.TEXCOORD_0)).toBeCloseTo(Math.max(...before.TEXCOORD_0), 4)
    await call('undo', { steps: 2 })
    expect(object('Rock').modifiers[0].over).toBe('Rock high')
  })

  it('stays when its group is taken apart, whose parts it is the light version of from then on', async () => {
    const { call, object, bytes, scene } = desk([CASE], {})
    await call('light', { object: 'Case high', triangles: 200, size: 256 })
    const said = await call('ungroup', { object: 'Case high' })
    expect(said).toContain('Case had its form from there, and is a file with that form now: models/box/baked/case.glb.')
    expect(object('Case')).toMatchObject({ shape: 'file', file: 'models/box/baked/case.glb', looksOf: ['Shell', 'Bolts'], budget: 200, material: 'Case baked' })
    for (const part of ['Shell', 'Bolts']) expect(object(part)).toMatchObject({ high: true, hidden: true })
    expect(await call('check')).not.toMatch(/bake Case|baked it|no object/)
    await call('export', {})
    expect(opened(await bytes('models/box/box.glb')).nodes.map(({ name }) => name).filter(Boolean)).toEqual(['Case'])
    await call('change', { objects: [{ name: 'Bolts', height: 0.008 }] })
    expect(await call('check')).toContain('Bolts is not as it was when Case was baked: bake Case again.')
    await call('bake', { object: 'Case' })
    expect(await call('check')).not.toContain('bake Case')
    expect(Object.keys(scene().materials)).toEqual(['Case baked'])
  })

  it('has a material and pictures of its own, whatever others are called', async () => {
    const { call, object, bytes, scene } = desk([SMALL], { ...MATERIALS, Red: { color: '#ff0000' } })
    const bumps = (material) => scene().materials[material].normalMap
    await call('light', { object: 'Rock high', triangles: 200, size: 128 })
    const own = scene().materials['Rock baked']
    const were = await bytes(own.normalMap)
    // A copy of the light body, that gets a form of its own.
    await call('copy', { objects: ['Rock'] })
    expect(object('Rock 2').material).toBe('Rock baked')
    await call('light', { object: 'Rock high', name: 'Rock 2', triangles: 120 })
    expect([object('Rock 2').material, bumps('Rock 2 baked')]).toEqual(['Rock 2 baked', 'models/box/textures/rock-2-bumps.png'])
    // A copy of both, of which the sculpt is changed.
    await call('copy', { objects: ['Rock high', 'Rock'] })
    await call('change', { objects: [{ name: 'Rock high 2', radius: 0.4 }] })
    await call('bake', { object: 'Rock 3' })
    expect(object('Rock 3').material).not.toBe('Rock baked')
    // Another one of the same name, once the first is called otherwise.
    for (const [from, to] of [['Rock', 'Boulder'], ['Rock high', 'Boulder high']]) await call('rename', { from, to })
    await call('add', { objects: [{ name: 'Rock high', shape: 'box', material: 'Red', modifiers: [{ kind: 'noise', amount: 0.01, size: 0.1 }] }] })
    await call('light', { object: 'Rock high', triangles: 100, size: 128 })
    expect(object('Boulder').material).toBe('Rock baked')
    expect(scene().materials['Rock baked']).toEqual(own)
    expect(await bytes(own.normalMap)).toEqual(were)
    const wear = ['Boulder', 'Rock 2', 'Rock 3', 'Rock'].map((name) => object(name).material)
    expect(new Set(wear).size).toBe(4)
    expect(new Set(wear.map(bumps)).size).toBe(4)
  })
})

describe('a sculpt that is made of files', { timeout: 120_000 }, () => {
  const file = 'art/rock.glb'
  // rock is a .glb with a stone in it.
  const rock = async (more) => {
    const { call, bytes } = desk([{ ...SMALL, detail: 3, position: undefined, material: undefined, ...more }])
    await call('export', {})
    return bytes('models/box/box.glb')
  }

  it('is baked again when one of them holds something else: the check says so, also another day, and the light one has the new form', async () => {
    const [round, small] = [await rock({}), await rock({ radius: 0.3 })]
    const { put, call, object, again } = desk([{ name: 'Rock high', shape: 'file', file }])
    put(file, round)
    await call('light', { object: 'Rock high', triangles: 300, size: 128 })
    expect(object('Rock').baked.files).toEqual([expect.stringMatching(/^art\/rock\.glb \S+$/)])
    const wide = async () => Number((await call('measure', { objects: ['Rock'] })).match(/Rock: ([\d.]+) x /)[1])
    expect(await wide()).toBeGreaterThan(0.95)
    expect(await call('check')).not.toContain('bake Rock')
    // The same once more, as git writes it, is no other one.
    put(file, round.slice())
    expect(await call('check')).not.toContain('bake Rock')
    put(file, small)
    expect(await wide()).toBeLessThan(0.7)
    const says = 'art/rock.glb holds something else than when Rock was baked: bake Rock again.'
    expect(await call('check')).toContain(says)
    again()
    expect(await call('check')).toContain(says)
    await call('bake', { object: 'Rock' })
    expect(await call('check')).not.toContain('bake Rock')
  })

  it('so it is with a picture that is pressed into it', async () => {
    const { put, call } = desk([{ ...SMALL, name: 'Rock high', detail: 3, modifiers: [{ kind: 'displace', file: 'art/bumps.png', height: 0.05, size: 0.3 }] }])
    const bumps = (most) => pngOf(16, 16, (u, v) => ((Math.floor(u * 4) + Math.floor(v * 4)) % 2) * most)
    put('art/bumps.png', bumps(1))
    await call('light', { object: 'Rock high', triangles: 300, size: 128 })
    expect(await call('check')).not.toContain('bake Rock')
    put('art/bumps.png', bumps(0.5))
    expect(await call('check')).toContain('art/bumps.png holds something else than when Rock was baked: bake Rock again.')
  })

  it('and the pane of the page says so too, without anybody asking', async () => {
    const [round, small] = [await rock({}), await rock({ radius: 0.3 })]
    const { studio, put, rest } = await openedInView([{ name: 'Rock high', shape: 'file', file, high: true, hidden: true }, { name: 'Rock', shape: 'mesh', looksOf: ['Rock high'], modifiers: [{ kind: 'lighter', over: 'Rock high', triangles: 200 }] }])
    const changes = async (bytes) => {
      put(file, bytes)
      await studio.reload([file])
      await rest()
    }
    const pane = () => {
      const at = document.createElement('div')
      render(pairPage(studio, find(studio.scene, 'Rock').object), at)
      return at.textContent
    }
    const wide = () => boxSize(studio.builder.of(find(studio.scene, 'Rock').object, studio.scene).box)[0]
    await changes(round)
    expect([wide() > 0.95, pane().includes('Nothing was baked on it yet.')]).toEqual([true, true])
    studio.pick(['Rock'])
    await command('bake-again').run(studio)
    await vi.waitFor(() => expect(studio.busy).toBeNull())
    expect(pane()).not.toMatch(/baked/)
    await changes(small)
    expect(wide()).toBeLessThan(0.7)
    pane()
    await vi.waitFor(() => expect(pane()).toContain('art/rock.glb holds something else since it was baked.'))
  })
})

describe('the forms of a sculpt', { timeout: 120_000 }, () => {
  // A stone that swells on one side and has a dent on the other, and a pimple that no light body can have.
  const swell = { modifiers: [{ kind: 'sculpt', strokes: [{ brush: 'inflate', at: [0.5, 0, 0], radius: 0.4, strength: 1 }] }] }
  const FORMS = { swell, dent: { value: 0.25, modifiers: [{ kind: 'move', select: { near: [-0.5, 0, 0], radius: 0.2, soft: 0.3 }, by: [0.12, 0, 0] }] }, pimple: { modifiers: [{ kind: 'sculpt', strokes: [{ brush: 'draw', at: [0, 0.5, 0], radius: 0.03 }] }] } }
  const HEAD = { ...SMALL, name: 'Head high', forms: FORMS }
  const clips = { chew: { length: 2, tracks: { 'Head high': { position: [[0, [0, 0.6, 0]], [2, [0, 0.7, 0]]], 'form swell': [[0, 0], [1, 1], [2, 0]], 'form pimple': [[0, 0], [2, 1]] } } } }

  // apart is how far the surface of one body lies from that of another where a form is there wholly: the mean and the most over its
  // places, as parts of how far the form goes.
  const apart = async (scene, [one, a], [two, b], form) => {
    const builder = await built(scene)
    const [light, high] = [one, two].map((name) => builder.of(find(scene, name).object, scene))
    const formed = ({ mesh, forms }, by) => mesh.positions.map((n, i) => n + (by ? forms[form].positions[i] : 0) )
    const off = (whole) => {
      const tree = new Tree(formed(high, whole).map((n, i) => n + b[i % 3]), high.mesh.index)
      const at = formed(light, whole).map((n, i) => n + a[i % 3])
      return Array.from({ length: at.length / 3 }, (_, i) => (tree.nearest(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]), tree.far))
    }
    const [rest, now] = [off(false), off(true)]
    const goes = Math.max(...Array.from({ length: high.mesh.positions.length / 3 }, (_, i) => Math.hypot(...high.forms[form].positions.subarray(i * 3, i * 3 + 3))))
    return Math.max(...now.map((n, i) => n - rest[i])) / goes
  }

  it('go along to the light version, with the clips that move them, but for what is finer than its faces', async () => {
    const lab = desk([HEAD])
    lab.put('models/box/scene.json', JSON.stringify({ ...lab.scene(), clips }))
    const said = await lab.call('light', { object: 'Head high', triangles: 800, bake: false })
    expect(said).toMatch(/Head has the forms of Head high too: swell, which moves it \d+(\.\d+)? mm at most \(Head high: \d+(\.\d+)? mm\); dent, /)
    expect(said).toMatch(/Left out is the form pimple \(\d+(\.\d+)? mm of \d+(\.\d+)? mm\): what it moves is finer than the faces of Head\./)
    const like = (form) => [{ kind: 'like', over: 'Head high', form }]
    expect(lab.object('Head').forms).toEqual({ swell: { modifiers: like('swell') }, dent: { value: 0.25, modifiers: like('dent') } })
    const { tracks } = lab.scene().clips.chew
    expect(tracks.Head).toEqual({ position: tracks['Head high'].position, 'form swell': tracks['Head high']['form swell'] })
    const { scene } = readScene(lab.text('models/box/scene.json'))
    for (const form of ['swell', 'dent']) expect(await apart(scene, ['Head', [0, 0, 0]], ['Head high', [0, 0, 0]], form)).toBeLessThan(0.12)
    expect(await lab.call('check')).not.toMatch(/form/)
    await lab.call('undo', {})
    expect(lab.object('Head')).toBeUndefined()
  })

  it('leave a tooth its form whose root lies in a lip that goes another way, and go along only where they are chosen to', async () => {
    const lip = { name: 'Lip', shape: 'box', size: [4, 1, 1], position: [0, 0.5, 0] }
    const fang = { name: 'Fang', shape: 'box', size: [0.2, 0.9, 0.2], position: [0, -0.15, 0] }
    const light = (name, more) => ({ name, shape: 'mesh', modifiers: [{ kind: 'lighter', over: 'Apart', triangles: 60, loose: 0 }], forms: { snarl: { modifiers: [{ kind: 'like', over: 'High', form: 'snarl', ...more }] } } })
    const own = { kind: 'move', select: { box: [[-3, -0.01, -1], [3, 0.01, 1]] }, by: [0, 0.3, 0] } // the lower side of the lip
    const scene = sceneOf([
      { name: 'High', join: 'union', high: true, hidden: true, children: [lip, fang], forms: { snarl: { modifiers: [own] } } },
      { name: 'Apart', high: true, hidden: true, children: [{ ...lip, name: 'Lip apart' }, { ...fang, name: 'Fang apart' }] },
      light('Whole'),
      light('Left', { select: { box: [[-3, -1, -1], [-1, 2, 1]] } }),
    ])
    const builder = await built(scene)
    const goes = (name) => {
      const { mesh, forms } = builder.of(find(scene, name).object, scene)
      return Array.from({ length: mesh.positions.length / 3 }, (_, i) => ({ at: [0, 1, 2].map((k) => mesh.positions[i * 3 + k]), by: [0, 1, 2].map((k) => forms.snarl.positions[i * 3 + k]) }))
    }
    const all = goes('Whole')
    const isFang = ({ at: [x] }) => Math.abs(x) < 0.5
    expect(all.filter(isFang).map(({ at }) => at[1]).sort((a, b) => a - b).at(-1)).toBeCloseTo(0.3) // its root is in the lip
    for (const { by } of all.filter(isFang)) expect(Math.hypot(...by)).toBeLessThan(1e-6)
    const low = (list) => list.filter((one) => !isFang(one) && Math.abs(one.at[1]) < 1e-6)
    expect(low(all).length).toBeGreaterThan(3)
    for (const { by } of low(all)) expect(by[1]).toBeCloseTo(0.3)
    for (const { at, by } of low(goes('Left'))) expect(by[1]).toBeCloseTo(at[0] < 0 ? 0.3 : 0)
  })

  it('come from the parts of a group as well, wherever these stand, and stay right when the sculpt is worked on', async () => {
    const group = { name: 'Hero high', children: [{ ...HEAD, name: 'Skull', origin: 'bottom', position: [0, 1, 0], scale: [0.5, 0.5, 0.5], forms: { swell } }, { name: 'Trunk', shape: 'capsule', radius: 0.3, height: 0.8, detail: 'high', position: [0, 0.4, 0] }] }
    const { call, object, scene } = desk([group])
    await call('light', { object: 'Hero high', triangles: 1200, bake: false })
    expect(object('Hero').forms).toEqual({ swell: { modifiers: [{ kind: 'like', over: 'Hero high', form: 'swell' }] } })
    const goes = async () => {
      const now = sceneOf(scene().objects, { materials: MATERIALS })
      const { mesh, forms } = (await built(now)).of(find(now, 'Hero').object, now)
      let [most, low] = [0, Infinity]
      for (let i = 0; i < mesh.positions.length; i += 3) {
        const far = Math.hypot(...forms.swell.positions.subarray(i, i + 3))
        most = Math.max(most, far)
        if (far > 1e-4) low = Math.min(low, mesh.positions[i + 1])
      }
      return { most, low }
    }
    const was = await goes()
    expect(was.low).toBeGreaterThan(0.95) // the trunk stays where it is
    await call('change', { objects: [{ name: 'Skull', forms: { swell: { modifiers: [{ kind: 'sculpt', strokes: [{ ...swell.modifiers[0].strokes[0], strength: 2 }] }] } } }] })
    expect((await goes()).most / was.most).toBeCloseTo(2, 0)
  })

  it('that are there already stay as somebody made them, and new ones come with the next call', async () => {
    const { call, object } = desk([{ ...HEAD, forms: { swell } }])
    await call('light', { object: 'Head high', triangles: 800, bake: false })
    const own = { modifiers: [{ kind: 'move', select: { near: [0, 0.5, 0], radius: 0.3 }, by: [0, 0.1, 0] }] }
    await call('change', { objects: [{ name: 'Head', forms: { swell: own } }, { name: 'Head high', forms: { swell, dent: FORMS.dent } }] })
    await call('light', { object: 'Head high', bake: false })
    expect(object('Head').forms.swell.modifiers[0].kind).toBe('move')
    expect(object('Head').forms.dent.modifiers).toEqual([{ kind: 'like', over: 'Head high', form: 'dent' }])
    await call('light', { object: 'Head high', triangles: 1500, bake: false })
    expect(Object.keys(object('Head').forms)).toEqual(['swell', 'dent'])
  })

  it('stay when the sculpt is removed, and one that is gone is missed by its name', async () => {
    const { call, object, bytes } = desk([{ ...HEAD, forms: { swell } }])
    await call('light', { object: 'Head high', triangles: 800, bake: false })
    await expect(call('change', { objects: [{ name: 'Head', forms: { smile: { modifiers: [{ kind: 'like', over: 'Head high', form: 'smile' }] } } }] })).resolves.toMatch(/Head high has no form called smile: it has swell/)
    await call('undo', {})
    await call('remove', { objects: ['Head high'] })
    expect(object('Head')).toMatchObject({ shape: 'file', forms: { swell: { from: 'swell' } } })
    await call('export', {})
    expect(opened(await bytes('models/box/box.glb')).meshes[0].extras.targetNames).toEqual(['swell'])
  })

  it('may be there when it is baked: both stand alike then, with all colours, and it stays right when they go', async () => {
    // Its texture is made on it while nothing bends it, and is there for that alone.
    const PAINTED = { ...HEAD, paint: { layers: [{ kind: 'noise', color: '#ffffff', color2: '#00aa22', scale: 0.3 }] } }
    const colours = async (lab) => (await readPicture({ bytes: await lab.bytes('models/box/textures/head-colour.png') })).data
    const bakes = async (value) => {
      const lab = desk([{ ...PAINTED, forms: { swell } }])
      await lab.call('light', { object: 'Head high', triangles: 800, size: 256, reach: 0.02 })
      await lab.call('change', { objects: [{ name: 'Head high', forms: { swell: { ...swell, value } } }] })
      return { ...lab, said: await lab.call('bake', { object: 'Head' }) }
    }
    const [still, grown] = [await bakes(0), await bakes(1)]
    expect(still.said).not.toMatch(/It was baked as|has nothing of/)
    expect(grown.said).toContain('3 pictures of 256 by 256')
    expect(grown.said).toContain('It was baked as Head high stands, with the form swell at 1: what opens there is seen into.')
    expect(grown.said).not.toContain('has nothing of')
    const [a, b] = [await colours(still), await colours(grown)]
    expect(a.reduce((sum, n, i) => sum + Math.abs(n - b[i]), 0) / a.length).toBeLessThan(6)
    // The same mouth, open or shut; and another one is told of.
    const { call, object } = grown
    expect(object('Head').forms.swell.value ?? 0).toBe(0)
    await call('change', { objects: [{ name: 'Head high', forms: { swell: { ...swell, value: 0 } } }, { name: 'Head', forms: { swell: { ...object('Head').forms.swell, value: 0.5 } } }] })
    expect(await call('check')).not.toMatch(/bake Head/)
    await call('change', { objects: [{ name: 'Head high', forms: { swell: FORMS.dent } }] })
    expect(await call('check')).toContain('Head high is not as it was when Head was baked: bake Head again.')
  })

  it('that only the sculpt has are told of when it is baked while they are there', async () => {
    const { call } = desk([{ ...HEAD, high: true, forms: { swell: { ...swell, value: 1 } } }, { name: 'Head', shape: 'icosphere', radius: 0.51, detail: 2, position: HEAD.position, looksOf: ['Head high'] }])
    expect(await call('bake', { object: 'Head', size: 128, reach: 0.02 })).toContain('Head high stands with the form swell, which Head does not have: what it moves lies elsewhere than on Head. Set its value to 0 and bake again, or give Head it too, as light does.')
    expect(await call('check')).toMatch(/Head/)
  })

  it('go along by the dialog of the page too, which says so', async () => {
    const { studio } = await openedInView([{ ...HEAD, forms: { swell } }])
    const said = vi.spyOn(studio, 'say').mockImplementation(() => {})
    HTMLDialogElement.prototype.showModal ??= () => {} // jsdom has none
    HTMLDialogElement.prototype.close ??= () => {}
    const dialog = openLightening(studio, 'Head high')
    dialog.querySelector('fd-switch').dispatchEvent(new CustomEvent('change', { detail: { value: false } }))
    dialog.querySelector('footer [data-variant="primary"]').click()
    // Somebody who closes the dialog meanwhile still sees that it goes on.
    const foot = document.createElement('div')
    const line = () => (render(html`${workLine(studio)}`, foot), foot.textContent.trim())
    expect(line()).toBe('Making Head, the light version of Head high')
    await vi.waitFor(() => expect(said.mock.calls.length || dialog.querySelector('.wrong')?.textContent).toBeTruthy(), 30_000)
    expect(said.mock.lastCall[1]).toContain('Head has the form of Head high too: swell')
    expect(find(studio.scene, 'Head').object.forms.swell.modifiers[0]).toEqual({ kind: 'like', over: 'Head high', form: 'swell' })
    await vi.waitFor(() => expect(line()).toBe(''))
  })
})

describe('export', () => {
  it('leaves high-poly bodies out of all that is for a game and says so, and takes them along when asked', async () => {
    const { call, bytes, has } = desk([{ ...SMALL, high: true, hidden: true }, { name: 'Rock', shape: 'icosphere', radius: 0.5, detail: 1, looksOf: ['Rock high'], position: ROCK.position, material: 'Stone' }])
    const names = async () => opened(await bytes('models/box/box.glb')).nodes.map(({ name }) => name).filter(Boolean)
    const out = 'Left out, as it is high-poly: Rock high. export with high true takes it along.'
    expect(await call('export', {})).toContain(out)
    expect(await names()).toEqual(['Rock'])
    expect(await call('export', { high: true })).not.toContain('Left out')
    expect(await names()).toEqual(['Rock high', 'Rock'])
    const small = (await call('export', { as: 'stl' }), await bytes('models/box/box.stl')).length
    await call('export', { as: 'stl', high: true })
    expect((await bytes('models/box/box.stl')).length).toBeGreaterThan(small * 3)
    // While the sculpt alone shows, the game still gets the light one.
    await call('change', { objects: [{ name: 'Rock high', hidden: false }, { name: 'Rock', hidden: true }] })
    expect(await call('export', { for: 'web' })).toContain('Rock is in it though hidden just now, as the light version of what shows.')
    expect(has('models/box/textures/web/box.glb')).toBe(true)
    await expect(call('export', { for: 'web', objects: ['Rock high'] })).rejects.toThrow('Rock high is high-poly, to bake from and not for the game')
    await expect(call('export', { as: 'png', high: true })).rejects.toThrow('high is about files with bodies in them')
  })

  it('says of a light version that is not as it was baked any more that the file has it as it was', async () => {
    const { call } = desk([{ ...SMALL, detail: 3 }])
    await call('light', { object: 'Rock high', triangles: 300, size: 64 })
    const old = 'Look at it again: Rock high is not as it was when Rock was baked: bake Rock again. Until then it is plain, as its pictures do not fit the form that it has now. Then export once more: what is written is not up to date.'
    for (const how of [{}, { for: 'web' }]) expect(await call('export', how)).not.toContain('Look at it again')
    await call('change', { objects: [{ name: 'Rock high', radius: 0.4 }] })
    for (const how of [{}, { for: 'web' }, { for: 'web', objects: ['Rock'] }]) expect(await call('export', how)).toContain(old)
    for (const how of [{ as: 'stl' }, { high: true, as: 'stl' }]) expect(await call('export', how)).not.toContain('Look at it again')
    await call('bake', { object: 'Rock' })
    expect(await call('export', {})).not.toContain('Look at it again')
  }, 60_000)

  it('leaves out what was baked for another form, which would lie anywhere on it, and keeps what still fits', async () => {
    const { call, bytes, object } = desk([{ ...SMALL, detail: 3 }])
    await call('light', { object: 'Rock high', triangles: 300, size: 64 })
    const pictures = async () => (await call('export', {}), opened(await bytes('models/box/box.glb')).images?.length ?? 0)
    const all = await pictures()
    expect(all).toBeGreaterThan(1)
    const said = async (fields, name = 'Rock') => (await call('change', { objects: [{ name, ...fields }] }), call('check'))
    // Its points may be moved, and its sculpt may have another colour, and another form that somebody opens: all lies where it lay.
    expect(await said({ modifiers: [...object('Rock').modifiers, { kind: 'move', select: { near: [0, 1, 0] }, by: [0, 0.1, 0] }] })).toContain('Rock itself was changed since it was baked, and its pictures may not lie right any more')
    expect(await pictures()).toBe(all)
    for (const fields of [{ material: 'red' }, { forms: { swell: { value: 0.1, modifiers: [{ kind: 'sculpt', strokes: [{ brush: 'inflate', at: [0.5, 0, 0], radius: 0.4 }] }] } } }]) {
      expect(await said(fields, 'Rock high')).toContain('Rock high is not as it was when Rock was baked: bake Rock again.\n')
      expect(await pictures()).toBe(all)
    }
    // Another sculpt, or other triangles, are another mesh, which is laid flat anew.
    expect(await said({ radius: 0.45 }, 'Rock high')).toContain('Until then it is plain')
    expect(await pictures()).toBe(0)
    await call('bake', { object: 'Rock' })
    expect(await pictures()).toBe(all)
    expect(await said({ modifiers: object('Rock').modifiers.map((one) => (one.kind === 'lighter' ? { ...one, triangles: 200 } : one)) })).toContain('Rock itself was changed since it was baked: bake it again. Until then it is plain')
    expect(await pictures()).toBe(0)
  }, 60_000)

  it('says so in the page too, over the view and in the window for textures, and bakes and writes it again at a press', async () => {
    const { studio, rest, bridge } = await openedInView([{ ...SMALL, detail: 3, high: true, hidden: true }, { name: 'Rock', shape: 'mesh', looksOf: ['Rock high'], modifiers: [{ kind: 'lighter', over: 'Rock high', triangles: 300 }], baked: { size: 64 } }], { materials: MATERIALS })
    const line = () => {
      const at = document.createElement('div')
      render(oldLine(studio), at)
      return at
    }
    const older = () => line().textContent.replaceAll(/\s+/g, ' ').trim()
    const file = async () => String(new Uint8Array((await bridge.files.read({ folder: '.', path: 'models/thing/thing.glb' })).data))
    await exportInto(studio)
    expect(older()).toContain('Rock is the light version of Rock high, and nothing was baked on it yet')
    await bakeAgain(studio, pairsOf(studio.scene))
    await exportInto(studio)
    expect(older()).toBe('')
    const was = await file()
    await studio.edit('Smaller', (scene) => edit.change(scene, 'Rock high', { radius: 0.4 }))
    await rest()
    await exportInto(studio)
    expect(older()).toContain('The file is not up to date. Rock high is not as it was when Rock was baked: bake Rock again.')
    const between = await file()
    line().querySelector('.fd-key').click()
    await vi.waitFor(async () => expect([(await file()) === between, older()]).toEqual([false, '']), 20_000)
    expect(await file()).not.toBe(was)
    // It goes away by itself once somebody goes on with the model.
    await studio.edit('Smaller', (scene) => edit.change(scene, 'Rock high', { radius: 0.3 }))
    await rest()
    await exportInto(studio)
    expect(older()).not.toBe('')
    Object.assign(HTMLDialogElement.prototype, { showModal() {}, close() { this.dispatchEvent(new Event('close')) } }) // jsdom has none
    openHanding(studio)
    const dialog = () => document.querySelector('dialog[aria-label="Textures for another program"]')
    await vi.waitFor(() => expect(dialog().textContent).toContain('Rock high is not as it was when Rock was baked'))
    ;[...dialog().querySelectorAll('button')].find((one) => one.textContent === 'Bake again first').click()
    await vi.waitFor(() => expect([studio.busy, dialog()?.textContent.includes('Textures for another program'), dialog()?.textContent.includes('is not as it was')]).toEqual([null, true, false]), 20_000)
    expect(older()).toBe('')
    dialog().close()
  }, 60_000)

  it('has pictures as wide as they were baked where nobody says it, and says how wide they are', async () => {
    const { call } = desk([SMALL])
    await call('light', { object: 'Rock high', triangles: 300, size: 512 })
    expect(await call('export', { for: 'web' })).toMatch(/512 by 512/)
    expect(await call('export', { for: 'web', size: 256 })).toMatch(/256 by 256/)
  }, 60_000)

  it('has what was baked as it is, to the last bump, and darkens no hollow twice', async () => {
    // A stone with pebbles on it, in a bowl that little light comes into.
    const bowl = { name: 'Rock high', children: [{ ...SMALL, name: 'Stone', modifiers: ROCK.modifiers }, { name: 'Bowl', shape: 'cylinder', radius: 0.62, height: 0.8, wall: 0.05, position: [0, 0.4, 0], material: 'Stone' }] }
    const { call, bytes } = desk([bowl])
    await call('light', { object: 'Rock high', triangles: 600, how: 'fewer', size: 256, occlusion: 0.6, for: 'godot' })
    const read = async (path) => (await readPicture({ bytes: await bytes(`models/box/textures/${path}.png`) })).data
    const off = (a, b) => Math.max(...Array.from({ length: 256 }, (_, row) => a.subarray(row * 1024, row * 1024 + 1024).reduce((most, n, i) => Math.max(most, Math.abs(n - b[row * 1024 + i])), 0)))
    const [bumps, surface] = [await read('rock-bumps'), await read('rock-surface')]
    expect(Math.min(...surface.filter((_, i) => i % 4 === 0))).toBeLessThan(140) // the hollow between the two
    for (const again of [false, true]) {
      if (again) await call('export', { for: 'godot' })
      for (const [was, now] of [[bumps, 'godot/rock_normal'], [surface, 'godot/rock_orm']]) expect(off(was, await read(now))).toBeLessThan(2)
    }
    // Whoever asks for it has them darker, and what somebody painted over it is in the pictures too.
    await call('bake', { object: 'Rock', for: 'godot', occlusion: 1 })
    expect(off(surface, await read('godot/rock_orm'))).toBeGreaterThan(20)
    await call('change', { objects: [{ name: 'Rock', paint: { layers: [{ kind: 'noise', color: '#ffffff', color2: '#00aa22', scale: 0.3 }] } }] })
    await call('export', { for: 'godot' })
    const green = await read('godot/rock_albedo')
    expect(green.reduce((sum, n, i) => sum + (i % 4 === 1 ? n : i % 4 === 0 ? -n : 0), 0)).toBeGreaterThan(0)
    expect(off(surface, await read('godot/rock_orm'))).toBeLessThan(3)
  }, 90_000)

  it('says what to do where all of it is high-poly', async () => {
    const { call } = desk([{ ...SMALL, high: true }])
    await expect(call('export', {})).rejects.toThrow('box has nothing for a game yet, as Rock high is high-poly: light makes the version for it, and high true writes it as it is.')
    expect(await call('read', {})).toMatch(/; 0 triangles, and \d+ that are high-poly/)
  })
})
