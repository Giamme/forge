// @vitest-environment node
// A body that bends and wears a texture, is seen in other ways, is frozen, or is asked about while it is bent: all that others
// do to a body holds for one with bones and forms as well.
import validator from 'gltf-validator'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { poseOf } from '../../../extensions/model/anim/pose.js'
import { find } from '../../../extensions/model/doc/scene.js'
import { Builder, bodyIn, placed } from '../../../extensions/model/geo/build.js'
import { Reach, massOf } from '../../../extensions/model/geo/reach.js'
import { distance } from '../../../extensions/model/geo/vec.js'
import { modelFrom } from '../../../extensions/model/in/apart.js'
import { Shelf } from '../../../extensions/model/in/files.js'
import { frozenOf, glbOf } from '../../../extensions/model/out/glb.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { Coats } from '../../../extensions/model/paint/coats.js'
import { MODES, World } from '../../../extensions/model/view/world.js'
import { built, sceneOf } from './model-kit.js'
import { cornersOf } from './model-rig-kit.js'

// What three.js takes from a browser to read the pictures of a file.
beforeAll(() => {
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close() {} }))
})

const RUSTY = { color: '#884422', roughness: 0.6, size: 256, layers: [{ kind: 'noise', color: '#226688', scale: 0.1 }] }
// An arm of two bones, painted, with a form, there a second time in a mirror with bones of its own.
const arm = (more = {}) => [
  { name: 'Up', bone: [0, 0.5, 0], position: [0, 0.2, 0], children: [{ name: 'On', bone: [0, 0.5, 0], position: [0, 0.5, 0] }] },
  { name: 'Arm', shape: 'tube', points: Array.from({ length: 11 }, (_, i) => [0, 0.2 + i / 10, 0]), radius: 0.1, sides: 8, material: 'Rust', skin: { bones: ['Up'] }, forms: { fat: { value: 0, modifiers: [{ kind: 'taper', amount: 0.6 }] } }, paint: { size: 256, layers: [{ kind: 'stroke', points: [[0.1, 0.7, 0]], radius: 0.1, color: '#ff0000' }] }, ...more },
] // prettier-ignore
const CLIPS = { wave: { length: 1, tracks: { On: { rotation: [[0, [0, 0, 0]], [0.5, [0, 0, 80]], [1, [0, 0, 0]]] }, Arm: { 'form fat': [[0, 0], [0.5, 1], [1, 0]] } } } }

async function coated(objects, more) {
  const scene = sceneOf(objects, more)
  const builder = await built(scene)
  const brush = new Brush()
  const coats = new Coats(builder, { bytesOf: async () => null, make: async (_, order) => brush.make(order) })
  await coats.ready(scene)
  return { scene, builder, coats }
}

describe('a painted body with bones', () => {
  const made = () => coated(arm(), { materials: { Rust: RUSTY }, clips: CLIPS })

  it('keeps its texture while it moves, and each corner stays with its bones', async () => {
    const { scene, builder, coats } = await made()
    const bare = builder.of(scene.objects[1], scene)
    const worn = coats.of(scene.objects[1], bare, 'Rust', scene)
    expect(worn.worn[0].look.baked.colour).toBeDefined()
    expect(worn.skin.joints).toHaveLength((worn.mesh.positions.length / 3) * 4)
    expect(worn.forms.fat.positions).toHaveLength(worn.mesh.positions.length)
    // The same place has the same weights, whatever corners the texture needed.
    const at = new Map()
    const key = ({ mesh }, i) => [0, 1, 2].map((k) => Math.round(mesh.positions[i * 3 + k] * 1e5)).join()
    for (let i = 0; i < bare.mesh.positions.length / 3; i++) at.set(key(bare, i), [...bare.skin.weights.slice(i * 4, i * 4 + 4)])
    for (let i = 0; i < worn.mesh.positions.length / 3; i++) expect([...worn.skin.weights.slice(i * 4, i * 4 + 4)]).toEqual(at.get(key(worn, i)))

    const world = new World(builder, { picture: (map) => map })
    world.show(scene)
    const [mesh] = world.meshesOf(['Arm'])
    const { map } = mesh.material
    expect(map).toBeTruthy()
    const still = world.boxOf(['Arm'])
    world.pose(poseOf(scene, 'wave', 0.5))
    expect(world.meshesOf(['Arm'])[0]).toBe(mesh)
    expect(mesh.material.map).toBe(map)
    expect(world.boxOf(['Arm']).min[0]).toBeLessThan(still.min[0] - 0.3)
  })

  it('goes into a .glb with its texture, its bones and its forms on one body, and comes back so', async () => {
    const { scene, builder, coats } = await made()
    await coats.packed(scene)
    const bytes = glbOf(scene, builder)
    const { issues } = await validator.validateBytes(bytes)
    expect(issues.messages.filter(({ severity }) => severity < 2)).toEqual([])
    const json = jsonOf(bytes)
    const { attributes, targets } = json.meshes[0].primitives[0]
    expect(Object.keys(attributes)).toEqual(expect.arrayContaining(['TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']))
    expect(targets).toHaveLength(1)
    expect(json.materials[0].pbrMetallicRoughness.baseColorTexture).toBeDefined()
    const { back, again } = await backFrom(bytes)
    expect(farApart(cornersOf(scene, builder, 'wave', 0.5), cornersOf(back, again, 'wave', 0.5))).toBeLessThan(0.002)
  })

  it('is bent in every mode, and shows whose it is over its material', async () => {
    const { scene, builder } = await made()
    const world = new World(builder)
    for (const mode of Object.keys(MODES).filter((one) => one !== 'uv')) {
      world.show(scene, { mode })
      world.pose(poseOf(scene, 'wave', 0.5))
      expect(world.boxOf(['Arm']).min[0], mode).toBeLessThan(-0.35)
      world.pose(null)
    }
    world.show(scene, { mode: 'material', weights: 'On' })
    const { material, geometry } = world.meshesOf(['Arm'])[0]
    expect([material.map, material.vertexColors, geometry.attributes.color.count]).toEqual([null, true, geometry.attributes.position.count])
  })
})

describe('a body that is frozen', () => {
  // frozen is a scene in which a body stands for the file that was made of it, as bake leaves it.
  async function frozen(scene, builder, name, fields) {
    const { bytes } = frozenOf(scene, name, builder.of(find(scene, name).object, scene))
    expect((await validator.validateBytes(bytes)).issues.messages.filter(({ severity }) => severity < 2)).toEqual([])
    const shelf = new Shelf(async () => bytes)
    const { shape: _, points: __, radius: ___, sides: ____, modifiers: _____, part: ______, ...rest } = find(scene, name).object
    const next = sceneOf(scene.objects.map((one) => (one.name === name ? { ...rest, shape: 'file', file: 'it.glb', ...fields } : one)), { clips: scene.clips, materials: scene.materials })
    return { scene: next, builder: await built(next, (...of) => shelf.load(...of)) }
  }

  it('bends as before by the bones and the forms that it has in the scene', async () => {
    const scene = sceneOf(arm({ paint: undefined, origin: 'bottom' }), { materials: { Rust: RUSTY }, clips: CLIPS })
    const builder = await built(scene)
    const after = await frozen(scene, builder, 'Arm', { origin: undefined })
    expect(after.builder.of(find(after.scene, 'Arm').object, after.scene).error).toBeUndefined()
    expect(farApart(cornersOf(scene, builder, 'wave', 0.5), cornersOf(after.scene, after.builder, 'wave', 0.5))).toBeLessThan(0.008) // its weights are worked out anew, on triangles
  })

  it('keeps the bones and the forms that its file had, also when it was changed', async () => {
    const first = sceneOf(arm({ paint: undefined }), { materials: { Rust: { color: '#884422' } }, clips: CLIPS })
    const { back, again } = await backFrom(glbOf(first, await built(first)))
    // The brought file is another one than that which is made of it: both are at hand by their names.
    const body = find(back, 'Arm').object
    const { bytes } = frozenOf(back, 'Arm', again.of(body, back))
    const json = jsonOf(bytes)
    expect([json.skins[0].joints.length, json.meshes[0].extras.targetNames]).toEqual([2, ['fat']])
    expect((await validator.validateBytes(bytes)).issues.messages.filter(({ severity }) => severity < 2)).toEqual([])
    const shelf = new Shelf(async () => bytes)
    const next = structuredClone(back)
    Object.assign(find(next, 'Arm').object, { file: 'frozen.glb', part: undefined })
    const builder = new Builder({ load: (...of) => shelf.load(...of) })
    await builder.ready(next)
    expect(builder.of(find(next, 'Arm').object, next).error).toBeUndefined()
    expect(farApart(cornersOf(back, again, 'wave', 0.5), cornersOf(next, builder, 'wave', 0.5))).toBeLessThan(1e-4)
  })
})

describe('what is told of a body in a pose', () => {
  it('is of the same faces, where they are now', async () => {
    const scene = sceneOf(arm({ paint: undefined, forms: undefined }), { materials: { Rust: { color: '#884422' } }, clips: { wave: { length: 1, tracks: { On: { rotation: [[0, [0, 0, 0]], [0.5, [0, 0, 90]], [1, [0, 0, 0]]] } } } } })
    const builder = await built(scene)
    const [still, now] = [null, 'wave'].map((clip) => placed(scene, builder, poseOf(scene, clip, 0.5)).find(({ object }) => object.name === 'Arm'))
    expect(bodyIn(now.made).faces).toBe(bodyIn(still.made).faces)
    expect(bodyIn(now.made).points).not.toEqual(bodyIn(still.made).points)
    // The upper half lies along -x now: a ray from above meets it there.
    const hit = new Reach([now]).meet([-0.35, 3, 0], [0, -1, 0])
    expect(hit.at[1]).toBeCloseTo(0.8, 1)
    expect(hit.looks[1]).toBeGreaterThan(0.9)
    expect(new Reach([still]).meet([-0.35, 3, 0], [0, -1, 0])).toBeNull()
    const [a, b] = [still, now].map(({ made }) => massOf(made.mesh).volume)
    expect(b / a).toBeGreaterThan(0.85)
  })
})

async function backFrom(bytes) {
  const shelf = new Shelf(async () => bytes)
  const { scene: back } = await modelFrom(shelf, 'it.glb', 'models/it')
  const again = new Builder({ load: (...of) => shelf.load(...of) })
  await again.ready(back)
  return { back, again }
}

// farApart is how far the corners of one are from the nearest of the other, at the most: a file may have others.
const farApart = (one, other) => Math.max(...one.filter((_, i) => i % 3 === 0).map((p) => Math.min(...other.map((q) => distance(p, q)))))

function jsonOf(bytes) {
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long)))
}
