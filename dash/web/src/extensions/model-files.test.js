// @vitest-environment node
// Model's .glb files: Khronos's own checker finds nothing to say, and three.js, which knows nothing of Model, opens
// them and finds what was in the scene.
import validator from 'gltf-validator'
import { beforeAll, describe, expect, it } from 'vitest'
import { READY } from '../../../extensions/model/doc/looks.js'
import { boxSize } from '../../../extensions/model/geo/vec.js'
import { partsOf } from '../../../extensions/model/in/files.js'
import { glbOf, restamped, stlOf } from '../../../extensions/model/out/glb.js'
import { Stamps, stampFor } from '../../../extensions/model/out/stamp.js'
import { Box3, GLTFLoader, Vector3 } from '../../../extensions/model/vendor/three.js'
import { boxAround, placed } from '../../../extensions/model/geo/build.js'
import { built, sceneOf } from './model-kit.js'

const PIXEL = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

const looks = (...names) => Object.fromEntries(names.map((name) => [name, READY[name]]))

const objects = [
  { name: 'Base', shape: 'cylinder', radius: 0.09, height: 0.02, bevel: 0.006, origin: 'bottom', material: 'car paint' },
  {
    name: 'Arm',
    position: [0, 0.02, 0],
    rotation: [-20, 0, 0],
    children: [
      { name: 'Rod', shape: 'capsule', radius: 0.006, height: 0.2, origin: 'bottom', material: 'steel' },
      {
        name: 'Head',
        position: [0, 0.2, 0],
        children: [
          { name: 'Bulb', shape: 'sphere', radius: 0.02, material: 'warm light' },
          { name: 'Light', light: 'spot', angle: 80, color: '#ffd9a0' },
        ],
      },
    ],
  },
  { name: 'Cup', join: 'subtract', position: [0.2, 0, 0], children: [{ name: 'Outside', shape: 'cylinder', radius: 0.04, height: 0.09, origin: 'bottom', material: 'glass' }, { name: 'Inside', shape: 'cylinder', radius: 0.035, height: 0.09, position: [0, 0.006, 0], origin: 'bottom' }] }, // prettier-ignore
  { name: 'Blob', join: 'union', blend: 0.03, detail: 'low', position: [-0.2, 0.05, 0], children: [{ name: 'B1', shape: 'sphere', radius: 0.05, material: 'cloth' }, { name: 'B2', shape: 'sphere', radius: 0.03, position: [0.05, 0.04, 0], material: 'water' }] }, // prettier-ignore
  { name: 'Peg', shape: 'cylinder', radius: 0.005, height: 0.03, position: [0.1, 0.015, 0.1], repeat: { count: 3, around: 'y', turn: [0, 10, 0] }, mirror: 'x' },
  { name: 'Poster', shape: 'plane', size: [0.1, 0.1], position: [0, 0.001, 0.2], material: 'poster' },
  { name: 'Ghost', shape: 'box', hidden: true },
  { name: 'Sun', light: 'sun', intensity: 3, rotation: [30, 0, 0] },
  { name: 'Lamp', light: 'point', distance: 4 },
  { name: 'View', camera: true, position: [0.5, 0.4, 0.8], look: 'Head', fov: 30 },
]
const more = {
  title: 'Desk lamp',
  materials: { ...looks('car paint', 'steel', 'warm light', 'glass', 'cloth', 'water'), poster: { map: 'poster.png' } },
  clips: {
    nod: { length: 2, tracks: { Head: { rotation: [[0, [0, 0, 0]], [0.5, [25, 0, 0]], [1, [-5, 0, 0]], [1.5, [20, 0, 0], 'bounce'], [2, [0, 0, 0]]] }, Peg: { rotation: [[0, [0, 0, 0], 'linear'], [2, [0, 720, 0]]], position: [[0, [0.1, 0.015, 0.1], 'hold'], [1, [0.12, 0.015, 0.1]]] } } }, // prettier-ignore
    grow: { length: 1, play: 'swing', tracks: { Base: { scale: [[0, [1, 1, 1]], [1, [1.1, 1, 1.1]]] } } }, // prettier-ignore
  },
}

const pictures = new Map([['poster.png', { bytes: PIXEL, mime: 'image/png' }]])

let scene
let builder
let glb
beforeAll(async () => {
  scene = sceneOf(objects, more)
  builder = await built(scene)
  glb = glbOf(scene, builder, { pictures })
})

describe('the .glb', () => {
  it('has nothing in it that the Khronos checker would say a word about', async () => {
    const { issues, info } = await validator.validateBytes(glb)
    expect(issues.messages).toEqual([])
    expect(info).toMatchObject({ version: '2.0', animationCount: 2, hasTextures: true })
    expect(info.extensionsUsed).toEqual(['KHR_lights_punctual', 'KHR_materials_clearcoat', 'KHR_materials_emissive_strength', 'KHR_materials_sheen', 'KHR_materials_transmission', 'KHR_materials_volume'])
  })

  it('says of which model it is, and of which after that has another name', async () => {
    const made = glbOf(scene, builder, { pictures, stamp: stampFor('{}', 'models/desk-lamp') })
    const again = restamped(made, { scene: 'x1', of: 'models/a-lamp-that-nods-to-everybody' })
    const stamps = new Stamps(async ({ bytes }, many) => bytes.slice(0, many))
    const files = [made, again, glb].map((bytes, i) => ({ path: `${i}.glb`, size: bytes.length, modified: i, bytes }))
    await stamps.learn(files)
    expect(files.map((file) => stamps.of(file))).toMatchObject([{ scene: stampFor('{}').scene, of: 'models/desk-lamp' }, { scene: 'x1', of: 'models/a-lamp-that-nods-to-everybody' }, {}])
    expect(stamps.of(files[2]).of).toBeUndefined()
    for (const bytes of [made, again]) expect((await validator.validateBytes(bytes)).issues.messages).toEqual([])
    // All else in it is what it was.
    const [was, is] = [made, again].map((bytes) => bytes.slice(20 + new DataView(bytes.buffer).getUint32(12, true)))
    expect(is).toEqual(was)
  })

  it('opens in another viewer with the names, the size and the movement it had', async () => {
    const plain = glbOf({ ...scene, materials: { ...scene.materials, poster: {} } }, builder)
    const gltf = await new GLTFLoader().parseAsync(plain.buffer, '')
    const names = []
    gltf.scene.traverse((one) => names.push(one.name))
    for (const name of ['Base', 'Arm', 'Rod', 'Head', 'Bulb', 'Cup', 'Blob', 'Peg', 'View']) expect(names).toContain(name)
    expect(names).not.toContain('Ghost')
    const size = new Box3().setFromObject(gltf.scene, true).getSize(new Vector3()).toArray()
    const own = boxSize(boxAround(placed(scene, builder)))
    size.forEach((n, i) => expect(n).toBeCloseTo(own[i], 2))
    expect(gltf.animations.map((one) => [one.name, one.duration])).toEqual([['nod', 2], ['grow', 2]]) // prettier-ignore
    expect(gltf.cameras).toHaveLength(1)
    // What only holds the place of a copy is no part of it.
    const parts = partsOf({ three: gltf.scene }).map((one) => one.name)
    expect(parts).toEqual(['Base', 'Arm', 'Rod', 'Head', 'Bulb', 'Cup', 'Blob', 'Peg', 'Peg (2)', 'Peg (3)', 'Peg (4)', 'Peg (5)', 'Peg (6)', 'Poster'])
  })

  it('copies share one mesh, and each of them moves', () => {
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true))))
    expect(json.meshes.filter((mesh) => mesh.name === 'Peg')).toHaveLength(1)
    const pegs = json.nodes.map((node, i) => [node.name, i]).filter(([name]) => /^Peg( \(\d+\))?$/.test(name))
    expect(pegs).toHaveLength(6)
    const moved = json.animations[0].channels.filter((channel) => channel.target.path === 'translation').map((channel) => channel.target.node)
    expect(moved.sort()).toEqual(pegs.map(([, i]) => i).sort())
  })

  it('an empty scene is a file too', async () => {
    const empty = sceneOf([])
    const { issues } = await validator.validateBytes(glbOf(empty, await built(empty)))
    expect(issues.numErrors).toBe(0)
  })

  it('one clip alone goes when only that is asked for', async () => {
    const { info } = await validator.validateBytes(glbOf(scene, builder, { clips: ['grow'] }))
    expect(info.animationCount).toBe(1)
  })
})

describe('the .stl', () => {
  it('has every triangle, in millimetres and standing on its foot', async () => {
    const one = sceneOf([{ name: 'A', shape: 'box', size: [0.1, 0.2, 0.3], origin: 'bottom' }, { name: 'B', shape: 'box', size: 0.01, position: [1, 0, 0], mirror: 'x' }]) // prettier-ignore
    const bytes = stlOf(one, await built(one))
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(80, true)).toBe(36)
    expect(bytes.length).toBe(84 + 36 * 50)
    let high = 0
    for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) high = Math.max(high, view.getFloat32(84 + i * 50 + 12 + k * 12 + 8, true))
    expect(high).toBeCloseTo(200, 2)
  })
})
