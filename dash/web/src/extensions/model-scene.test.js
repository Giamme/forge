// Model's file and what is done to it: it reads what others wrote, writes the same text for the same scene, and every
// change leaves the rest as it was.
import { describe, expect, it } from 'vitest'
import { EASES, curve, easeOf } from '../../../extensions/model/anim/ease.js'
import { baked, placeIn, poseAt, valueAt } from '../../../extensions/model/anim/clip.js'
import { MOTIONS, motionFor } from '../../../extensions/model/anim/motions.js'
import * as edit from '../../../extensions/model/doc/edit.js'
import { colour } from '../../../extensions/model/doc/fields.js'
import { write } from '../../../extensions/model/doc/format.js'
import { GROUPS, MATERIAL, READY, readyFor } from '../../../extensions/model/doc/looks.js'
import { find, namesOf, readScene } from '../../../extensions/model/doc/scene.js'
import { Builder, placed } from '../../../extensions/model/geo/build.js'
import { anglesOf, inverse, matrixOf, moved, partsOf, plainAngles, product, seatOf, turnOf } from '../../../extensions/model/geo/vec.js'
import { sceneOf } from './model-kit.js'

const near = (a, b, by = 1e-3) => a.forEach((n, i) => expect(Math.abs(n - b[i]), `${a} is not ${b}`).toBeLessThan(by))
const read = (more) => readScene(JSON.stringify({ forge_model: 1, objects: [], ...more }))

// where is the place of every object in the scene, at rest or at a time of a clip.
const where = (scene, pose) => Object.fromEntries(placed(scene, new Builder(), pose).map(({ object, matrix }) => [object.name, matrix]))

describe('the file', () => {
  it('leaves out what is as it always is, and reads back the same', () => {
    const scene = sceneOf([{ name: 'A', shape: 'box', size: [1, 1, 1], bevel: 0, position: [0, 0, 0], scale: 1, rotation: [0, 30, 0] }])
    expect(scene.objects[0]).toEqual({ name: 'A', shape: 'box', rotation: [0, 30, 0] })
    expect(write(readScene(write(scene)).scene)).toBe(write(scene))
  })

  it('writes a line for each object, and points as wide as the page', () => {
    const scene = sceneOf([
      { name: 'A', shape: 'box', size: [1, 2, 3] },
      { name: 'G', children: [{ name: 'B', shape: 'tube', points: Array.from({ length: 40 }, (_, i) => [i, i / 2, 0]) }] },
    ])
    const text = write(scene)
    expect(text).toContain('\n    { "name": "A", "shape": "box", "size": [1, 2, 3] },\n')
    expect(Math.max(...text.split('\n').map((line) => line.length))).toBeLessThanOrEqual(121)
    // One number changed is one line changed.
    const other = write(edit.change(scene, 'A', { size: [1, 2, 4] })).split('\n')
    expect(other.filter((line, i) => line !== text.split('\n')[i])).toHaveLength(1)
  })

  it('reads what is right in a file with faults, and says each fault with its object', () => {
    const { scene, problems } = read({
      objects: [
        { name: 'Lid', shape: 'box', size: 'large', bevel: 0.1 },
        { name: 'Lid', shape: 'sphere' },
        { name: 'Odd', shape: 'blob' },
        { name: 'Row', shape: 'box', repeat: { count: 9000 } },
        { name: 'Soft', shape: 'box', modifiers: [{ kind: 'melt' }] },
        'nothing',
      ],
      clips: { go: { tracks: { Nobody: { position: [] }, Lid: { colour: [], position: [[0, [0, 0]]] } } } },
    })
    expect(scene.objects.map((one) => one.name)).toEqual(['Lid', 'Lid 2', 'Odd', 'Row', 'Soft'])
    expect(scene.objects[0]).toEqual({ name: 'Lid', shape: 'box', bevel: 0.1 })
    const told = problems.map((one) => one.message).join('\n')
    for (const words of ['three lengths in metres', 'two objects called Lid', 'there is no shape "blob"', 'from 2 to 200', 'kind is one of bend', 'it moves Nobody', 'not colour', 'three numbers']) expect(told).toContain(words)
  })

  it('takes a ready material, a colour or a look where somebody wrote it in the place of a name', () => {
    const objects = [
      { name: 'Top', shape: 'box', material: 'oak' },
      { name: 'Legs', children: [{ name: 'Leg', shape: 'box', material: 'Oak' }, { name: 'Shoe', shape: 'box', material: 'gold' }] },
      { name: 'Tag', shape: 'box', material: '#ff8800' },
      { name: 'Cloth', shape: 'plane', material: { base: 'cloth', color: 'red' } },
      { name: 'Vase', shape: 'box', material: { name: 'Glaze', color: '#224488' } },
      { name: 'Odd', shape: 'box', material: 'Moonstone' },
    ]
    const { scene, problems } = readScene(JSON.stringify({ forge_model: 1, materials: { Brown: { base: 'oak', roughness: 0.2 } }, objects }))
    expect(Object.keys(scene.materials)).toEqual(['Brown', 'oak', 'gold', '#ff8800', 'Cloth material', 'Glaze'])
    expect(scene.materials.Brown).toEqual({ ...READY.oak, roughness: 0.2 })
    expect(scene.objects.map((one) => one.material)).toEqual(['oak', undefined, '#ff8800', 'Cloth material', 'Glaze', 'Moonstone'])
    expect(scene.objects[1].children.map((one) => one.material)).toEqual(['oak', 'gold'])
    expect(problems).toEqual([{ where: 'Odd', field: 'material', message: 'there is no material called Moonstone: it is plain' }])
    // What it wrote is a file like any other.
    expect(readScene(write(scene)).scene).toEqual(scene)
  })

  it('refuses what is no model, and one of a later kind', () => {
    expect(() => readScene('{')).toThrow('not JSON')
    expect(() => readScene('{"objects": 3}')).toThrow('no model')
    expect(() => readScene('{"forge_model": 9, "objects": []}')).toThrow('update the extension')
  })

  it('keeps fields it does not know', () => {
    const { scene } = read({ made_by: 'me', objects: [{ name: 'A', shape: 'box', later: { x: 1 } }] })
    expect(JSON.parse(write(scene))).toMatchObject({ made_by: 'me', objects: [{ later: { x: 1 } }] })
  })

  it('reads colours however they are said', () => {
    expect(['#ABC', '#aabbcc', 'rgb(170, 187, 204)', [170, 187, 204]].map(colour)).toEqual(Array(4).fill('#aabbcc'))
    expect(colour([1, 0, 0.5])).toBe('#ff0080')
    expect(colour('Gold')).toBe('#d9a83a')
    expect(() => colour('sort of blue')).toThrow('a colour such as')
  })

  it('every ready material has fields a material has, and stands in one group', () => {
    for (const [name, look] of Object.entries(READY)) for (const key of Object.keys(look)) expect(MATERIAL, name).toHaveProperty(key)
    expect(Object.values(GROUPS).flat().sort()).toEqual(Object.keys(READY).sort())
    expect(readyFor('Aluminum').name).toBe('aluminium')
  })
})

describe('changes', () => {
  const lamp = () =>
    sceneOf(
      [
        { name: 'Base', shape: 'cylinder', radius: 0.1 },
        { name: 'Arm', position: [0, 1, 0], rotation: [0, 0, 90], children: [{ name: 'Rod', shape: 'box' }, { name: 'Head', position: [1, 0, 0], children: [{ name: 'Bulb', shape: 'sphere' }] }] }, // prettier-ignore
        { name: 'View', camera: true, look: 'Head' },
      ],
      { clips: { nod: { length: 2, tracks: { Head: { rotation: [[0, [0, 0, 0]], [1, [0, 0, 30]]], position: [[0, [1, 0, 0]], [2, [2, 0, 0]]] } } } } }, // prettier-ignore
    )

  it('touch only what they change', () => {
    const scene = lamp()
    const next = edit.change(scene, 'Rod', { bevel: 0.1 })
    expect(next).not.toBe(scene)
    expect(next.objects[0]).toBe(scene.objects[0])
    expect(next.objects[1].children[1]).toBe(scene.objects[1].children[1])
    expect(find(next, 'Rod').object).toEqual({ name: 'Rod', shape: 'box', bevel: 0.1 })
    expect(edit.change(next, 'Rod', { bevel: 0.1 })).toBe(next)
  })

  it('null takes a field back to what it is, and another shape drops what only the old one had', () => {
    const scene = edit.change(edit.change(lamp(), 'Base', { bevel: 0.01, rotation: [0, 45, 0] }), 'Base', { rotation: null, shape: 'box' })
    expect(find(scene, 'Base').object).toEqual({ name: 'Base', shape: 'box', bevel: 0.01 })
  })

  it('say what is wrong in words that help', () => {
    expect(() => edit.change(lamp(), 'Bse', {})).toThrow('there is no object called Bse')
    expect(() => edit.change(lamp(), 'head ', {})).toThrow('do you mean Head?')
    expect(() => edit.change(lamp(), 'Rod', { radius: 3 })).toThrow('Rod: a box has no radius: it has size, bevel')
    expect(() => edit.change(lamp(), 'Rod', { size: 'big' })).toThrow('size takes three lengths')
    expect(() => edit.change(lamp(), 'Rod', { material: 'gosamer' })).toThrow('there is no material called gosamer')
  })

  it('another name is known everywhere', () => {
    const scene = edit.rename(lamp(), 'Head', 'Shade')
    expect(find(scene, 'View').object.look).toBe('Shade')
    expect(Object.keys(scene.clips.nod.tracks)).toEqual(['Shade'])
    expect(() => edit.rename(scene, 'Rod', 'Shade')).toThrow('another object called Shade')
  })

  it('what goes takes its movement with it', () => {
    const scene = edit.remove(lamp(), ['Arm', 'Bulb'])
    expect([...namesOf(scene)]).toEqual(['Base', 'View'])
    expect(scene.clips.nod.tracks).toEqual({})
  })

  it('an object put in another group stays where it stands, and moves as it did', () => {
    const scene = lamp()
    const out = edit.move(scene, ['Head'], { into: null })
    for (const name of ['Head', 'Bulb']) near(where(out)[name], where(scene)[name])
    for (const time of [0, 0.5, 1, 1.6]) near(where(out, poseAt(out.clips.nod, time)).Bulb, where(scene, poseAt(scene.clips.nod, time)).Bulb, 0.01)
    expect(out.objects.map((one) => one.name)).toEqual(['Base', 'Arm', 'View', 'Head'])
    const back = edit.move(out, ['Head'], { after: 'Rod' })
    near(where(back).Bulb, where(scene).Bulb)
    expect(() => edit.move(scene, ['Arm'], { into: 'Head' })).toThrow('cannot lie in itself')
    expect(() => edit.move(scene, ['Rod'], { into: 'View' })).toThrow('nothing can lie in it')
  })

  it('goes to the place in a list that was asked for', () => {
    const scene = sceneOf(['A', 'B', 'C', 'D'].map((name) => ({ name, shape: 'box' })))
    const order = (more) => edit.move(scene, ['A', 'C'], more).objects.map((one) => one.name).join('')
    expect(order({ into: null })).toBe('BDAC')
    expect(order({ at: 0 })).toBe('ACBD')
    expect(order({ at: 4 })).toBe('BDAC')
    expect(order({ before: 'D' })).toBe('BACD')
    expect(order({ after: 'B' })).toBe('BACD')
  })

  it('groups and takes apart again, and nothing moves', () => {
    const scene = lamp()
    const { scene: grouped, name } = edit.group(scene, ['Rod', 'Head', 'Bulb'], { name: 'Upper', pivot: [0.2, 0.3, 0.4] })
    expect(name).toBe('Upper')
    expect(find(grouped, 'Upper').path.map((one) => one.name)).toEqual(['Arm'])
    expect(find(grouped, 'Upper').object.children.map((one) => one.name)).toEqual(['Rod', 'Head'])
    near(moved(where(grouped).Upper, [0, 0, 0]), [0.2, 0.3, 0.4])
    for (const one of ['Rod', 'Bulb']) near(where(grouped)[one], where(scene)[one])
    const { scene: apart } = edit.ungroup(grouped, 'Upper')
    for (const one of ['Rod', 'Bulb']) near(where(apart)[one], where(scene)[one])
    expect(find(apart, 'Upper')).toBeNull()
  })

  it('a join is a group with a join, and its material goes to its parts when it is taken apart', () => {
    const scene = sceneOf([{ name: 'A', shape: 'box' }, { name: 'B', shape: 'sphere', material: 'red' }], { materials: { red: { color: '#ff0000' }, blue: { color: '#0000ff' } } }) // prettier-ignore
    const { scene: cut } = edit.group(scene, ['A', 'B'], { name: 'Cut', join: 'subtract' })
    expect(find(cut, 'Cut').object).toMatchObject({ join: 'subtract' })
    const { scene: apart } = edit.ungroup(edit.paint(cut, ['Cut'], 'blue'), 'Cut')
    expect([find(apart, 'A').object.material, find(apart, 'B').object.material]).toEqual(['blue', 'red'])
  })

  it('a group that becomes a join leaves its parts their own materials, and gives its own to those that have none', () => {
    const scene = sceneOf([{ name: 'Shield', material: 'wood', children: [{ name: 'Plate', shape: 'box' }, { name: 'Boss', shape: 'sphere', material: 'iron' }, { name: 'Rim', children: [{ name: 'Ring', shape: 'torus' }, { name: 'Nail', shape: 'box', material: 'iron' }] }, { name: 'Lamp', light: 'point' }] }], { materials: { wood: { color: '#aa7744' }, iron: { color: '#777777' } } }) // prettier-ignore
    const look = (from, name) => find(from, name).object.material
    const joined = edit.unite(scene, 'Shield', { join: 'union', name: 'Round shield' })
    expect(['Round shield', 'Plate', 'Boss', 'Rim', 'Ring', 'Nail', 'Lamp'].map((name) => look(joined, name))).toEqual([undefined, 'wood', 'iron', undefined, 'wood', 'iron', undefined])
    // What is cut is of one material, and so is what somebody says one for; where all have the same, the join has it too.
    expect(look(edit.unite(scene, 'Shield', { join: 'subtract' }), 'Shield')).toBe('wood')
    expect(look(edit.unite(scene, 'Shield', { join: 'union', material: 'iron' }), 'Shield')).toBe('iron')
    expect(look(edit.unite(edit.paint(scene, ['Shield'], 'iron'), 'Shield', { join: 'union' }), 'Shield')).toBe('iron')
    // One that is a join already has its material for all of it, and keeps that.
    expect(look(edit.unite(edit.unite(scene, 'Shield', { join: 'hull' }), 'Shield', { join: 'union' }), 'Shield')).toBe('wood')
  })

  it('another pivot leaves what is in the group where it is, also while it moves', () => {
    const scene = lamp()
    const out = edit.repivot(scene, 'Head', [0, 0, 0])
    near(moved(where(out).Head, [0, 0, 0]), [0, 0, 0])
    near(where(out).Bulb, where(scene).Bulb)
  })

  it('a copy has names of its own and moves as the first does', () => {
    const { scene, names } = edit.duplicate(lamp(), ['Head'])
    expect(names).toEqual(['Head 2'])
    expect(find(scene, 'Head 2').object.children[0].name).toBe('Bulb 2')
    expect(scene.clips.nod.tracks['Head 2']).toEqual(scene.clips.nod.tracks.Head)
  })

  it('copies become objects of their own', () => {
    const scene = sceneOf([{ name: 'Leg', shape: 'box', position: [1, 0, 1], mirror: ['x', 'z'] }])
    const places = placed(scene, new Builder()).map(({ matrix }) => moved(matrix, [0, 0, 0]))
    const { scene: out, name } = edit.separate(scene, 'Leg')
    expect(find(out, name).object.children.map((one) => one.name)).toEqual(['Leg', 'Leg 2', 'Leg 3', 'Leg 4'])
    expect(find(out, name).object.children.map((one) => one.position).sort()).toEqual(places.map((p) => p.map(Math.round)).sort())
  })

  it('a material is a name, a ready one, a colour or a look', () => {
    let scene = edit.paint(lamp(), ['Base', 'Rod'], 'brass')
    expect(scene.materials).toEqual({ brass: READY.brass })
    scene = edit.paint(scene, ['Bulb'], '#ff8800')
    scene = edit.paint(scene, ['Rod'], { base: 'brass', roughness: 0.6, name: 'old brass' })
    expect(Object.keys(scene.materials)).toEqual(['brass', '#ff8800', 'old brass'])
    expect(scene.materials['old brass']).toEqual({ ...READY.brass, roughness: 0.6 })
    scene = edit.renameLook(scene, '#ff8800', 'glow')
    expect(find(scene, 'Bulb').object.material).toBe('glow')
    scene = edit.removeLook(scene, 'glow')
    expect(find(scene, 'Bulb').object.material).toBeUndefined()
    expect(edit.unused(edit.paint(scene, ['Base'], null))).toEqual(['brass'])
    expect(() => edit.relook(scene, 'brass', { shiny: 1 })).toThrow('a material has no shiny')
  })

  it('the world takes a light, a ground and a colour behind it', () => {
    const scene = edit.changeWorld(lamp(), { light: 'sunset', background: 'navy' })
    expect(scene.world).toEqual({ light: 'sunset', background: '#1f3a6e' })
    expect(edit.changeWorld(scene, { light: null, background: null }).world).toEqual({})
    expect(() => edit.changeWorld(scene, { sky: 1 })).toThrow('the world has no sky')
  })
})

describe('movement', () => {
  const keys = [[0, [0, 0, 0]], [1, [10, 0, 0]], [2, [0, 0, 0]]] // prettier-ignore

  it('goes softly through its keys and never past them', () => {
    expect(valueAt(keys, -1)).toEqual([0, 0, 0])
    expect(valueAt(keys, 1)).toEqual([10, 0, 0])
    expect(valueAt(keys, 9)).toEqual([0, 0, 0])
    const all = Array.from({ length: 200 }, (_, i) => valueAt([[0, [0, 0, 0]], [1, [1, 0, 0]], [1.2, [5, 0, 0]], [3, [5.1, 0, 0]]], (i * 3) / 199)[0]) // prettier-ignore
    for (let i = 1; i < all.length; i++) expect(all[i]).toBeGreaterThanOrEqual(all[i - 1] - 1e-9)
  })

  it('a clip that begins again goes through its ends without a stop', () => {
    const ring = [[0, [0, 0, 0]], [1, [5, 5, 0]], [2, [10, 0, 0]], [3, [5, -5, 0]], [4, [0, 0, 0]]] // prettier-ignore
    const step = (round) => valueAt(ring, 0.05, round)[1]
    expect(step(true)).toBeGreaterThan(step(false) * 2)
  })

  it('every ease begins at nothing and ends at all', () => {
    for (const [name, { of }] of Object.entries(EASES)) {
      expect(of(0), name).toBeCloseTo(0, 5)
      expect(of(1), name).toBeCloseTo(1, 5)
    }
    expect(curve([0.25, 0.1, 0.25, 1])(0.5)).toBeCloseTo(0.802, 2)
    expect(easeOf('hold')(0.99)).toBe(0)
  })

  it('plays round, once, and there and back', () => {
    expect(placeIn({ length: 2 }, 5)).toBe(1)
    expect(placeIn({ length: 2, play: 'once' }, 5)).toBe(2)
    expect(placeIn({ length: 2, play: 'swing' }, 3)).toBe(1)
  })

  it('is written for files as few moments between which the way is straight', () => {
    const clip = { length: 2, tracks: {} }
    expect(baked(clip, 'position', [[0, [0, 0, 0], 'linear'], [2, [4, 0, 0]]])).toHaveLength(2) // prettier-ignore
    const soft = baked(clip, 'position', keys)
    expect(soft.length).toBeGreaterThan(10)
    // Two whole turns are written in steps that leave no doubt about the way round.
    const spin = baked(clip, 'rotation', [[0, [0, 0, 0], 'linear'], [2, [0, 720, 0]]]) // prettier-ignore
    expect(spin.length).toBeGreaterThanOrEqual(8)
    for (let i = 1; i < spin.length; i++) expect(spin[i].value.reduce((sum, n, k) => sum + n * spin[i - 1].value[k], 0)).toBeGreaterThan(0.5)
    expect(baked({ ...clip, play: 'swing' }, 'position', keys).at(-1).time).toBe(4)
    const jump = baked(clip, 'position', [[0, [0, 0, 0], 'hold'], [1, [1, 0, 0]]]) // prettier-ignore
    expect(jump.map(({ value }) => value[0])).toEqual([0, 0, 1])
  })

  it.each(Object.keys(MOTIONS))('the ready movement %s begins and ends where it should', (kind) => {
    const object = { name: 'A', shape: 'box', position: [1, 2, 0], rotation: [10, 0, 0] }
    const scene = sceneOf([object], { clips: { go: { length: 3, tracks: {} } } })
    let out = scene
    const tracks = motionFor(kind, object, { length: 3 })
    for (const [field, list] of Object.entries(tracks)) out = edit.track(out, 'go', 'A', field, list)
    expect(out.clips.go.length).toBe(3)
    for (const list of Object.values(out.clips.go.tracks.A)) {
      expect(list[0][0]).toBe(0)
      expect(list.length).toBeGreaterThan(1)
      if (!['spin', 'arrive'].includes(kind)) near(list[0][1], list.at(-1)[1], 1e-3)
    }
  })

  it('keys are set, taken away and spread over another length', () => {
    let scene = sceneOf([{ name: 'A', shape: 'box' }], { clips: { go: { length: 2, tracks: {} } } })
    scene = edit.setKey(scene, 'go', 'A', 'position', 0, [0, 0, 0], 'bounce')
    scene = edit.setKey(scene, 'go', 'A', 'position', 1, [1, 0, 0])
    scene = edit.setKey(scene, 'go', 'A', 'position', 0, [0, 1, 0])
    expect(scene.clips.go.tracks.A.position).toEqual([[0, [0, 1, 0], 'bounce'], [1, [1, 0, 0]]]) // prettier-ignore
    scene = edit.setKey(scene, 'go', 'A', 'position', 5, [1, 0, 0])
    expect(scene.clips.go.length).toBe(5)
    expect(edit.setLength(scene, 'go', 10, true).clips.go.tracks.A.position.map(([time]) => time)).toEqual([0, 2, 10])
    expect(edit.setLength(scene, 'go', 2).clips.go.tracks.A.position.map(([time]) => time)).toEqual([0, 1])
    expect(edit.dropKeys(scene, 'go', 'A', 'position', () => true).clips.go.tracks).toEqual({})
    expect(() => edit.setKey(scene, 'gone', 'A', 'position', 0, [0, 0, 0])).toThrow('there is no clip called gone')
    expect(() => edit.setKey(scene, 'go', 'A', 'position', 0, [0, 0, 0], 'wobble')).toThrow('there is no ease "wobble"')
  })
})

describe('the sums', () => {
  it('angles, turns and matrices come back as they went in', () => {
    for (const angles of [[10, 20, 30], [-80, 45, 170], [0, 89, 0], [90, 0, 0]]) near(turnOf(anglesOf(turnOf(angles))), turnOf(angles)) // prettier-ignore
    // The same turn in the way that is easier to read.
    const turnedBy = (angles) => matrixOf([0, 0, 0], turnOf(angles), [1, 1, 1])
    for (const angles of [[180, 0, 180], [-180, 10, -180], [170, -20, 175], [10, 20, 30], [180, 0, 0]]) near(turnedBy(plainAngles(angles)), turnedBy(angles)) // prettier-ignore
    expect([plainAngles([-180, 10, -180]), plainAngles([10, 20, 30])]).toEqual([[0, 170, 0], [10, 20, 30]]) // prettier-ignore
    expect(seatOf(turnedBy([0, 170, 0])).rotation).toEqual([0, 170, 0])
    const m = matrixOf([1, 2, 3], turnOf([20, 30, 40]), [2, 3, -4])
    near(product(m, inverse(m)), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    const { position, turn, scale } = partsOf(m)
    near(matrixOf(position, turn, scale), m)
  })
})
