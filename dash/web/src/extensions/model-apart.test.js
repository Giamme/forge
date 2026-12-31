// @vitest-environment node
// A 3D file taken apart by Model: its own .glb files come back with every body where it was, at rest and at any moment of
// a clip; and one as other programs write them, with nodes that have no name, a body of two materials, a part in a part,
// lights, and movements that go straight, jump or curve.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { poseAt, valueAt } from '../../../extensions/model/anim/clip.js'
import { filled } from '../../../extensions/model/doc/fields.js'
import { stemOf, wordsOf } from '../../../extensions/model/doc/library.js'
import { MATERIAL } from '../../../extensions/model/doc/looks.js'
import { EMPTY, readObject, readScene, walk } from '../../../extensions/model/doc/scene.js'
import { take } from '../../../extensions/model/doc/take.js'
import { boxAround, placed } from '../../../extensions/model/geo/build.js'
import { apart, modelFrom, sceneOf, splits, unpack } from '../../../extensions/model/in/apart.js'
import { Shelf, partsOf, readFile } from '../../../extensions/model/in/files.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { built } from './model-kit.js'

const STARTERS = join(import.meta.dirname, '../../../extensions/model/starter')

// scened is a file of the bytes as a scene of its parts, with what builds it: { scene, builder, got }.
async function scened(bytes, path = 'assets/it.glb', of) {
  const shelf = new Shelf(async () => bytes)
  const got = apart(await shelf.open(path), path, of)
  const { scene, notes } = take(EMPTY, got, { strict: true })
  expect(notes).toEqual([])
  return { scene, got, builder: await built(scene, (...what) => shelf.load(...what)) }
}
const near = (box, other, places) => ['min', 'max'].forEach((side) => box[side].forEach((n, i) => expect(n).toBeCloseTo(other[side][i], places)))
const middles = (scene, builder, pose) => placed(scene, builder, pose).map(({ matrix }) => matrix.slice(12, 15))
// far is how far the body is that is furthest from where one was.
const far = (now, before) => Math.max(...now.map((at) => Math.min(...before.map((was) => Math.hypot(...at.map((n, i) => n - was[i]))))))

describe('one of our own', () => {
  it.each(readdirSync(STARTERS).filter((name) => name.endsWith('.json')))('%s: every body is where it was, at rest and while it moves', async (name) => {
    const { scene } = readScene(readFileSync(join(STARTERS, name), 'utf8'))
    const builder = await built(scene)
    const other = await scened(glbOf(scene, builder))
    near(boxAround(placed(other.scene, other.builder)), boxAround(placed(scene, builder)), 4)
    expect(Object.keys(other.scene.clips)).toEqual(Object.keys(scene.clips))
    for (const [name, clip] of Object.entries(scene.clips)) {
      for (const part of [0.13, 0.37, 0.5, 0.81]) {
        const time = clip.length * part
        const [was, is] = [middles(scene, builder, poseAt(clip, time)), middles(other.scene, other.builder, poseAt(other.scene.clips[name], time))]
        const size = Math.max(...boxAround(placed(scene, builder)).max.map(Math.abs))
        expect(is).toHaveLength(was.length)
        expect(Math.max(far(is, was), far(was, is)), `${name} at ${time}`).toBeLessThan(size * 0.002)
      }
    }
  })
})

// told is a material with every field, to so many places as a file keeps.
const told = (look) => Object.fromEntries(Object.entries(filled(MATERIAL, look)).map(([key, value]) => [key, typeof value === 'number' ? Math.round(value * 1000) / 1000 : value]))

it.each(readdirSync(STARTERS).filter((name) => name.endsWith('.json')))('%s: every part has its material again, by its name', async (name) => {
  const { scene } = readScene(readFileSync(join(STARTERS, name), 'utf8'))
  const { scene: other } = await scened(glbOf(scene, await built(scene)), 'assets/it.glb', { dress: true })
  const now = objectsOf(other)
  let count = 0
  const go = (object, over) => {
    const material = object.material ?? over
    if (object.shape && now[object.name]?.shape) {
      count++
      expect(now[object.name].material, object.name).toBe(material)
      // Layers are pictures in a file: what the material is without them comes back.
      const { layers: _, size: __, ...plain } = scene.materials[material]
      expect(told(other.materials[material]), material).toEqual(told(plain))
    }
    for (const child of object.join ? [] : (object.children ?? [])) go(child, material)
  }
  for (const object of scene.objects) go(object)
  expect(count).toBeGreaterThan(5)
})

it.each(readdirSync(STARTERS).filter((name) => name.endsWith('.json')))('%s: every movement has the keys again that it was drawn with', async (name) => {
  const { scene } = readScene(readFileSync(join(STARTERS, name), 'utf8'))
  const other = await scened(glbOf(scene, await built(scene)))
  for (const [clip, { length, tracks }] of Object.entries(scene.clips)) {
    for (const [object, fields] of Object.entries(tracks)) {
      for (const [field, keys] of Object.entries(fields)) {
        const now = other.scene.clips[clip].tracks[object][field]
        const what = `${clip}: ${object}, ${field}`
        // A track that ends before its clip does stays where it is until then: a file says so with one key more.
        const all = keys.at(-1)[0] < length ? [...keys, [length, keys.at(-1)[1]]] : keys
        expect(now.map(([time]) => time), what).toEqual(all.map(([time]) => time))
        now.forEach(([, value], i) => value.forEach((n, k) => expect(Math.abs(n - all[i][1][k]), what).toBeLessThan(0.02)))
        // Whether it runs softly or straight between two that are the same makes no difference.
        const ways = (track) => track.slice(0, -1).map(([, value, ease], i) => (value.every((n, k) => Math.abs(n - track[i + 1][1][k]) < 1e-3) ? '' : (ease ?? 'smooth')))
        expect(ways(now), what).toEqual(ways(all))
      }
    }
  }
})

// ---- as other programs write them

const FLOAT = 5126
// gltfOf writes a .gltf: its bodies are small wedges, `materials` of one each; a track is [times, values, how].
function gltfOf({ nodes, animations = [], materials = [['Paint']], ...more }) {
  const views = []
  const accessors = []
  const chunks = []
  let size = 0
  const put = (list, type, bounds) => {
    const bytes = Buffer.from(Float32Array.from(list).buffer)
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length })
    chunks.push(bytes)
    size += bytes.length
    const wide = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type]
    const of = (pick) => Array.from({ length: wide }, (_, k) => pick(...list.filter((_, i) => i % wide === k)))
    return accessors.push({ bufferView: views.length - 1, componentType: FLOAT, count: list.length / wide, type, ...(bounds ? { min: of(Math.min), max: of(Math.max) } : {}) }) - 1
  }
  const wedge = put([0, 0, 0, 0.4, 0, 0, 0, 0.2, 0, 0, 0, 0, 0, 0.2, 0, 0, 0, 0.3], 'VEC3', true)
  const names = [...new Set(materials.flat())]
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: nodes.flatMap((_, i) => (nodes.some((one) => one.children?.includes(i)) ? [] : [i])) }],
    nodes,
    meshes: materials.map((list) => ({ primitives: list.map((name) => ({ attributes: { POSITION: wedge }, material: names.indexOf(name) })) })),
    materials: names.map((name) => ({ name, pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } })),
    animations: animations.map(({ name, tracks }) => {
      const samplers = tracks.map(([, path, times, values, interpolation = 'LINEAR']) => ({ input: put(times, 'SCALAR', true), output: put(values.flat(), path === 'rotation' ? 'VEC4' : 'VEC3'), interpolation }))
      return { name, samplers, channels: tracks.map(([node, path], sampler) => ({ sampler, target: { node, path } })) }
    }),
    accessors,
    bufferViews: views,
    ...more,
  }
  if (!animations.length) delete json.animations
  json.buffers = [{ byteLength: size, uri: `data:application/octet-stream;base64,${Buffer.concat(chunks).toString('base64')}` }]
  return new TextEncoder().encode(JSON.stringify(json))
}
const outline = (list) => list.map(({ name, children }) => (children ? { [name]: outline(children) } : name))
const objectsOf = (scene) => {
  const out = {}
  walk(scene, (object) => void (out[object.name] = object))
  return out
}

describe('one as others write them', () => {
  const car = {
    materials: [['Paint', 'Chrome'], ['Paint']],
    nodes: [
      { name: 'Car', translation: [0, 1, 0], children: [1, 3, 6, 7] },
      { name: 'Body', mesh: 0, children: [2] },
      { name: 'Door', mesh: 1, translation: [1, 0, 0], rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
      { translation: [0, 0, 1], children: [4] },
      { name: 'Wheel', mesh: 1, translation: [0.5, 0, 0] },
      { mesh: 1, translation: [0, 0, -2] },
      { name: 'Beam', translation: [0, 2, 0], extensions: { KHR_lights_punctual: { light: 0 } } },
      { name: 'Eye', camera: 0, translation: [0, 0, 5] },
    ],
    cameras: [{ type: 'perspective', perspective: { yfov: Math.PI / 4, znear: 0.1 } }],
    extensionsUsed: ['KHR_lights_punctual'],
    extensions: { KHR_lights_punctual: { lights: [{ type: 'spot', color: [1, 1, 1], intensity: 7, range: 9, spot: { innerConeAngle: 0, outerConeAngle: Math.PI / 6 } }] } },
  }

  it('its parts by their names, what has none by the file’s, and a body of two materials is one', async () => {
    const { scene, got } = await scened(gltfOf(car), 'assets/car.gltf', { name: 'Pickup' })
    expect(outline(scene.objects)).toEqual(['Pickup', { Car: [{ Body: ['Body body', 'Door'] }, 'Wheel', 'Beam', 'Eye'] }])
    expect(got).toMatchObject({ count: 6, clips: {}, left: [] })
    const { Pickup, Car, Body, Door, Wheel, Beam, Eye, ...rest } = objectsOf(scene)
    expect(Pickup).toMatchObject({ shape: 'file', file: 'assets/car.gltf', alone: true })
    expect(Car.position).toEqual([0, 1, 0])
    expect(Body).toEqual({ name: 'Body', children: expect.any(Array) })
    expect(rest['Body body']).toEqual({ name: 'Body body', shape: 'file', file: 'assets/car.gltf', part: 'Body', alone: true })
    expect(Door).toMatchObject({ part: 'Door', position: [1, 0, 0], rotation: [0, 90, 0] })
    // The node that holds the wheel has no name: the wheel stands where it stood.
    expect(Wheel).toMatchObject({ part: 'Wheel', position: [0.5, 0, 1] })
    expect(Beam).toMatchObject({ light: 'spot', intensity: 7, distance: 9, position: [0, 2, 0], rotation: [90, 0, 0] })
    expect(Beam.angle ?? 60).toBeCloseTo(60, 4)
    expect(Eye).toMatchObject({ camera: true, position: [0, 0, 5] })
    expect(Eye.fov).toBeCloseTo(45, 4)
  })

  it('each body once: a part with parts in it is without them', async () => {
    const bytes = gltfOf(car)
    const { scene, builder } = await scened(bytes, 'assets/car.gltf')
    const runs = Object.fromEntries(placed(scene, builder).filter(({ made }) => made).map(({ object, made }) => [object.name, made.mesh.runs.map((one) => [one.material, one.count])]))
    expect(runs).toEqual({ 'Body 2': [['Paint', 6]], 'Body body': [['Paint', 6], ['Chrome', 6]], Door: [['Paint', 6]], Wheel: [['Paint', 6]] }) // prettier-ignore
    const file = await readFile(bytes, 'assets/car.gltf')
    expect(partsOf(file).map(({ name, depth, meshes }) => [name, depth, meshes])).toEqual([['Car', 0, 4], ['Body', 1, 3], ['Door', 2, 1], ['Wheel', 1, 1]]) // prettier-ignore
  })

  it('a part of it by itself, with what lies in that', async () => {
    const { scene } = await scened(gltfOf(car), 'assets/car.gltf', { part: 'Body', name: 'Shell' })
    expect(outline(scene.objects)).toEqual(['Shell', 'Door'])
    expect(objectsOf(scene).Shell).toEqual({ name: 'Shell', shape: 'file', file: 'assets/car.gltf', part: 'Body', alone: true })
    expect(() => apart({ three: { updateMatrixWorld() {}, children: [], userData: {}, traverse() {} } }, 'x.glb', { part: 'Leg' })).toThrow('there is no part called Leg')
  })

  it('what turns about a node without a name goes round it; what jumps, jumps; what curves, curves', async () => {
    const turn = [[0, 0, 0, 1], [0, 1, 0, 0]] // prettier-ignore
    const still = [0, 0, 0]
    const { scene } = await scened(gltfOf({
      ...car,
      animations: [
        { name: 'drive', tracks: [
          [3, 'rotation', [0, 2], turn],
          [1, 'scale', [0, 1, 2], [[1, 1, 1], [2, 2, 2], [1, 1, 1]], 'STEP'],
          [2, 'translation', [0, 2], [still, [1, 0, 0], still, still, [1, 4, 0], still], 'CUBICSPLINE'],
          [0, 'translation', [0, 2], [[0, 1, 0], [0, 1, 0]]],
        ] },
        { name: 'nothing', tracks: [[0, 'translation', [0, 1], [[0, 1, 0], [0, 1, 0]]]] },
      ],
    }), 'assets/car.gltf') // prettier-ignore
    // One that moves nothing is left out.
    expect(Object.keys(scene.clips)).toEqual(['drive'])
    const { drive } = scene.clips
    expect(drive.length).toBe(2)
    expect(Object.keys(drive.tracks)).toEqual(['Body', 'Door', 'Wheel'])
    const at = (time) => poseAt(drive, time)
    const close = (list, wanted, places = 2) => list.forEach((n, i) => expect(n).toBeCloseTo(wanted[i], places))
    close(at(1).Wheel.position, [0, 0, 0.5])
    close(at(1).Wheel.rotation, [0, 90, 0], 1)
    close(at(1.5).Wheel.position, [-0.5 * Math.SQRT1_2, 0, 1 - 0.5 * Math.SQRT1_2])
    // Past a quarter turn two sets of angles say the same: they go on as they went.
    close(at(1.5).Wheel.rotation, [0, 135, 0], 1)
    expect([0.5, 0.99, 1, 1.5].map((time) => at(time).Body.scale[0])).toEqual([1, 1, 2, 2])
    close(at(0.5).Door.position, [1, 4 * 0.15625, 0])
    // Few keys tell it: a line needs its ends alone.
    expect(drive.tracks.Body.scale.length).toBeLessThan(8)
    expect(drive.tracks.Wheel.rotation.length).toBeLessThan(6)
    expect(drive.tracks.Wheel).not.toHaveProperty('scale')
  })

  it('a part that leans in its group stays in one piece with it, and one without a name is one body', async () => {
    const askew = [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]
    const lean = { nodes: [{ name: 'Hood', mesh: 0, children: [1] }, { scale: [1, 3, 1], children: [2] }, { name: 'Askew', mesh: 0, rotation: askew }, { name: 'Fine', mesh: 0, scale: [1, 3, 1], children: [4] }, { name: 'Bent', mesh: 0, rotation: askew }] }
    const { scene, got } = await scened(gltfOf(lean), 'a/b.gltf')
    expect(outline(scene.objects)).toEqual(['Hood', { Fine: ['Fine body', 'Bent'] }])
    expect(objectsOf(scene).Hood).toEqual({ name: 'Hood', shape: 'file', file: 'a/b.gltf', part: 'Hood' })
    expect(got.count).toBe(3)
    const plain = await scened(gltfOf({ nodes: [{ mesh: 0 }, { mesh: 0, translation: [1, 0, 0] }] }), 'a/b.gltf', { name: 'Rock' })
    expect(plain.scene.objects).toEqual([{ name: 'Rock', shape: 'file', file: 'a/b.gltf' }])
    expect(plain.got.count).toBe(1)
  })

  it('its materials become those of the scene, as far as those can say them', async () => {
    const materials = [
      { name: 'Paint', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 0, roughnessFactor: 0.4 } },
      { name: 'Paint', pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1], metallicFactor: 0, roughnessFactor: 0.4 } },
      { name: 'Varnish', extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.8, clearcoatRoughnessFactor: 0.03 } } },
      { name: 'Frost on varnish', extensions: { KHR_materials_clearcoat: { clearcoatFactor: 0.8, clearcoatRoughnessFactor: 0.6 } } },
      { name: 'Soap', extensions: { KHR_materials_iridescence: { iridescenceFactor: 1, iridescenceIor: 1.8 } } },
      { name: 'Red silk', extensions: { KHR_materials_sheen: { sheenColorFactor: [1, 0, 0], sheenRoughnessFactor: 0.5 } } },
      { name: 'Leaf', alphaMode: 'BLEND', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.5], metallicFactor: 0 } },
      { pbrMetallicRoughness: { metallicFactor: 0.25 } },
    ]
    const json = JSON.parse(new TextDecoder().decode(gltfOf({ nodes: [...materials.map((_, i) => ({ name: `Part ${i + 1}`, mesh: i })), { name: 'Two', mesh: 8 }, { name: 'Again', mesh: 0 }], materials: [...materials.map((_, i) => [i]), [0, 2]] })))
    const { scene, got } = await scened(new TextEncoder().encode(JSON.stringify({ ...json, materials })), 'assets/all.gltf', { dress: true })
    expect(scene.objects.map((one) => one.material)).toEqual(['Paint', 'Paint 2', 'Varnish', 'Frost on varnish', undefined, 'Red silk', 'Leaf', 'Material', undefined, 'Paint'])
    expect(scene.materials).toEqual({
      Paint: { color: '#ff0000', roughness: 0.4 },
      'Paint 2': { color: '#0000ff', roughness: 0.4 },
      Varnish: { color: '#ffffff', metalness: 1, roughness: 1, clearcoat: 0.8, clearcoatRoughness: 0.03 },
      'Frost on varnish': { color: '#ffffff', metalness: 1, roughness: 1, clearcoat: 0.8, clearcoatRoughness: 0.6 },
      'Red silk': { color: '#ffffff', metalness: 1, roughness: 1, sheen: 1, sheenColor: '#ff0000' },
      Leaf: { color: '#ffffff', roughness: 1, opacity: 0.5 },
      Material: { color: '#ffffff', metalness: 0.25, roughness: 1 },
    })
    expect(got.materials).toEqual(scene.materials)
    // Nobody asked for them: then each part is as it is in the file, or all are of the one that somebody chose.
    const as = async (of) => (await scened(gltfOf(car), 'assets/car.gltf', of)).got
    expect((await as({})).materials).toEqual({})
    expect(JSON.stringify((await as({})).objects)).not.toContain('material')
    const brass = await as({ dress: true, material: 'brass' })
    expect([brass.materials, objectsOf({ objects: brass.objects }).Door.material]).toEqual([{}, 'brass'])
  })

  it('one that says nothing of the light on it is flat, triangle by triangle', async () => {
    const shelf = new Shelf(async () => gltfOf({ nodes: [{ name: 'Rock', mesh: 0 }] }))
    const { positions, normals, index } = await shelf.load('rock.gltf')
    const at = (list, i) => [...list.slice(i * 3, i * 3 + 3)]
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(positions, index[i + k]))
      const [u, v] = [b, c].map((p) => p.map((n, k) => n - a[k]))
      const out = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const long = Math.hypot(...out)
      for (const k of [0, 1, 2]) at(normals, index[i + k]).forEach((n, axis) => expect(n).toBeCloseTo(out[axis] / long, 5))
    }
  })

  it('what has the name of its mesh alone goes by that, and what lies beside a .gltf is read with it', async () => {
    const json = JSON.parse(new TextDecoder().decode(gltfOf({ nodes: [{ mesh: 0 }, { mesh: 0, translation: [1, 0, 0] }] })))
    json.meshes[0].name = 'Big rock.001'
    const numbers = Buffer.from(json.buffers[0].uri.split(',')[1], 'base64')
    json.buffers[0].uri = '../numbers/the%20rock.bin'
    const asked = []
    const file = await readFile(new TextEncoder().encode(JSON.stringify(json)), 'assets/rocks/it.gltf', async (path) => (asked.push(path), numbers))
    expect(asked).toEqual(['assets/numbers/the rock.bin'])
    expect(partsOf(file).map((one) => one.name)).toEqual(['Big rock.001', 'Big rock.001 2'])
    expect(apart(file, 'assets/rocks/it.gltf').objects.map(({ name, part, position }) => [name, part, position])).toEqual([['Big rock.001', 'Big rock.001', [0, 0, 0]], ['Big rock.001 2', 'Big rock.001 2', [1, 0, 0]]]) // prettier-ignore
    await expect(readFile(new TextEncoder().encode(JSON.stringify(json)), 'it.gltf', async () => { throw new Error('404') })).rejects.toThrow('it.gltf needs ../numbers/the rock.bin, which cannot be read (404): mend it, or save the model as one .glb file') // prettier-ignore
  })

  it('a body that says neither what it is made of nor how light falls on it is one too', async () => {
    const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
    const json = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'Plate' }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
      bufferViews: [{ buffer: 0, byteLength: corners.length }],
      buffers: [{ byteLength: corners.length, uri: `data:application/octet-stream;base64,${corners.toString('base64')}` }],
    }
    const { scene, builder } = await scened(new TextEncoder().encode(JSON.stringify(json)), 'assets/plate.gltf')
    expect(scene.objects.map((one) => one.name)).toEqual(['Plate'])
    near(boxAround(placed(scene, builder)), { min: [0, 0, 0], max: [1, 1, 0] }, 5)
  })

  it.each([
    ['nothing at all', 'it.glb', () => new Uint8Array(0)],
    ['words', 'it.glb', () => new TextEncoder().encode('this is no 3D file')],
    ['half of a file', 'it.glb', (scene) => scene.subarray(0, scene.length / 2)],
    ['words', 'it.gltf', () => new TextEncoder().encode('this is no 3D file')],
    ['a body without its numbers', 'it.gltf', () => new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 4 } }] }] }))],
  ])('%s in the place of %s is told as that', async (_, name, bytes) => {
    const { scene } = readScene(JSON.stringify({ forge_model: 1, objects: [{ name: 'Ball', shape: 'sphere' }] }))
    const whole = glbOf(scene, await built(scene))
    await expect(readFile(bytes(whole), `assets/${name}`)).rejects.toThrow(`assets/${name} does not read: it is no 3D file, or not all of it is there`)
  })

  describe('its movements', () => {
    const moved = async (times, value, how) => {
      const { got } = await scened(gltfOf({ nodes: [{ name: 'Bob', mesh: 0 }], animations: [{ name: 'go', tracks: [[0, 'translation', times, times.map(value), how]] }] }), 'assets/bob.gltf')
      return got.clips.go.tracks.Bob.position
    }
    const film = Array.from({ length: 91 }, (_, i) => i / 30)

    it('a film of one is told in the few keys that it was drawn with', async () => {
      // Up and down, a rest, and up once more in two steps, softly from each key to the next, as thirty pictures a second.
      const drawn = [[0, 0], [0.5, 1], [1, 0], [2, 0], [2.4, 0.8], [3, 1.5]] // prettier-ignore
      const height = (time) => valueAt(drawn.map(([at, y]) => [at, [0, y, 0]]), time)[1]
      const soft = await moved(film, (time) => [0, height(time), 0])
      expect(soft.map(([time, [, y], ...ease]) => [time, y, ...ease])).toEqual(drawn)
    })

    it('one in straight lines, and one that jumps, are told as that', async () => {
      const corners = [0, 0.5, 1, 1.5, 2, 2.5]
      const up = (time) => [0, (time * 2) % 2, 0]
      expect((await moved(corners, up)).map(([time, [, y], ease]) => [time, y, ease])).toEqual(corners.map((time, i) => [time, i % 2, i < 5 ? 'linear' : undefined]))
      expect((await moved(corners, up, 'STEP')).map(([time, [, y], ease]) => [time, y, ease])).toEqual(corners.map((time, i) => [time, i % 2, i < 5 ? 'hold' : undefined]))
      // A wheel goes on for as long as it does, however many pictures it has.
      expect(await moved(film, (time) => [time * 2, 0, 0])).toEqual([[0, [0, 0, 0], 'linear'], [3, [6, 0, 0]]])
    })

    it('one that no few keys can say stays as near as nobody sees', async () => {
      const wild = (time) => [Math.sin(time * 9), Math.sin(time * 14 + 1), Math.cos(time * 5) * time]
      const keys = await moved(film, wild)
      for (const time of film) valueAt(keys, time, true).forEach((n, k) => expect(Math.abs(n - wild(time)[k])).toBeLessThan(0.012))
    })
  })

  it('one that moves in very many keys is told in as many as are quick to work with, and nearly the same', async () => {
    // Forty things that each go their own way for forty seconds, a key at every thirtieth of a second.
    const [many, keys] = [40, 1200]
    const way = (i, k) => [Math.sin(k / 7 + i), Math.sin(k / 11 + i * 2), Math.cos(k / 5 + i)]
    const nodes = Array.from({ length: many }, (_, i) => ({ name: `Bee ${i + 1}`, mesh: 0 }))
    const times = Array.from({ length: keys }, (_, k) => k / 30)
    const { got } = await scened(gltfOf({ nodes, animations: [{ name: 'swarm', tracks: nodes.map((_, i) => [i, 'translation', times, times.map((_, k) => way(i, k))]) }] }), 'assets/bees.gltf')
    const { swarm } = got.clips
    const counts = Object.values(swarm.tracks).map(({ position }) => position.length)
    expect(counts).toHaveLength(many)
    expect(counts.reduce((sum, n) => sum + n)).toBeLessThanOrEqual(6000)
    for (const k of [100, 333, 1000]) poseAt(swarm, times[k])['Bee 3'].position.forEach((n, axis) => expect(Math.abs(n - way(2, k)[axis])).toBeLessThan(0.25))
  }, 30_000)
})

describe('a file of the project', () => {
  const shelfOf = (json) => new Shelf(async () => gltfOf(json))
  const two = { nodes: [{ name: 'Left', mesh: 0 }, { name: 'Right', mesh: 0, translation: [1, 0, 0] }] }

  it('has something to take apart where there are several things in it, or a movement', async () => {
    const one = { nodes: [{ name: 'Rock', mesh: 0 }] }
    const moves = { ...one, animations: [{ name: 'fall', tracks: [[0, 'translation', [0, 1], [[0, 1, 0], [0, 0, 0]]]] }] } // prettier-ignore
    const says = async (json, part) => splits(await readFile(gltfOf(json), 'it.gltf'), part)
    expect([await says(one), await says(moves), await says(moves, 'Rock'), await says(two), await says(two, 'Left')]).toEqual([false, true, false, true, false])
  })

  it('is looked at where it lies, with its floor under it', async () => {
    const at = (y, more) => sceneOf(shelfOf({ nodes: [{ name: 'Rock', mesh: 0, translation: [0, y, 0], ...more }] }), 'rock.gltf')
    expect((await at(0)).scene.floor).toBe(0)
    expect((await at(3)).scene.floor).toBe(0)
    expect((await at(-3)).scene.floor).toBeCloseTo(-3, 5)
    expect(await at(-3)).toMatchObject({ count: 1, left: [], scene: { objects: [{ name: 'Rock', position: [0, -3, 0] }] } })
  })

  it('begins a model as it is, or lifted onto the ground and of a size that things have', async () => {
    const from = async (json) => (await modelFrom(shelfOf(json), 'assets/oldRock_2.gltf')).scene
    const rock = (more) => ({ name: 'Rock', mesh: 0, ...more })
    expect(await from(two)).toMatchObject({ objects: [{ name: 'Left' }, { name: 'Right' }] })
    expect(await from({ nodes: [rock()] })).not.toHaveProperty('floor')
    // One thing is lifted itself; several, or one that a movement has in its place, are in a group for it.
    const own = { name: 'Rock', shape: 'file', file: 'assets/oldRock_2.gltf', part: 'Rock', material: 'Paint' }
    expect((await from({ nodes: [rock({ translation: [2, -3, 0] })] })).objects).toEqual([{ ...own, position: [2, 0, 0] }])
    expect(await from({ nodes: two.nodes.map((one) => ({ ...one, translation: [0, -3, 0] })) })).toMatchObject({ objects: [{ name: 'Old Rock 2', position: [0, 3, 0], children: [{ name: 'Left' }, { name: 'Right' }] }] })
    const falls = [{ name: 'fall', tracks: [[0, 'translation', [0, 1], [[0, -3, 0], [0, -4, 0]]]] }] // prettier-ignore
    expect(await from({ nodes: [rock({ translation: [0, -3, 0] })], animations: falls })).toMatchObject({ objects: [{ name: 'Old Rock 2', position: [0, 3, 0], children: [{ name: 'Rock', position: [0, -3, 0] }] }] })
    // Its longest side is 0.4 of whatever it was made in.
    const [{ position, scale }] = (await from({ nodes: [rock({ translation: [0, -500, 0], scale: [1000, 1000, 1000] })] })).objects
    ;[scale].flat().forEach((n) => expect(n).toBeCloseTo(2.5, 6))
    expect(position).toEqual([0, 0, 0])
  })

  it('stands taken apart as it stood in one piece, also made smaller and set on a side of it', async () => {
    const shelf = shelfOf(two)
    const load = (...of) => shelf.load(...of)
    const object = readObject({ name: 'Pair', shape: 'file', file: 'pair.gltf', size: 0.2, origin: 'bottom', position: [1, 2, 3], rotation: [0, 90, 0] }, { used: new Set(), say: () => () => {} })
    const whole = { ...EMPTY, objects: [object] }
    const { scene, names, clips, looks, left } = await unpack(shelf, whole, 'Pair')
    expect([names, clips, looks, left, outline(scene.objects)]).toEqual([['Pair parts'], [], ['Paint'], [], [{ Pair: [{ 'Pair parts': ['Left', 'Right'] }] }]])
    near(boxAround(placed(scene, await built(scene, load))), boxAround(placed(whole, await built(whole, load))), 5)
    expect(whole.objects[0].shape).toBe('file')
  })

  it.each([['CesiumMilkTruck', 'Cesium Milk Truck'], ['desk-lamp', 'Desk lamp'], ['old_rock__2', 'Old rock 2'], ['ÉcranPlat', 'Écran Plat'], ['ABC', 'ABC']])('%s is called %s', (name, words) => {
    expect(wordsOf(stemOf(`assets/${name}.glb`))).toBe(words)
  })
})
