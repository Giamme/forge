// @vitest-environment node
// A 3D file as Model reads it: what takes long beside the page, with the same outcome as here: the text of a large .obj, and
// bodies that are packed with Draco; and one with corners that are no numbers, which is drawn without them and says so.
// And what is kept of what was read and built: as much as there is room for, and all that a model needs.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../../../extensions/model/doc/check.js'
import { EMPTY } from '../../../extensions/model/doc/scene.js'
import { take } from '../../../extensions/model/doc/take.js'
import { Builder, placed } from '../../../extensions/model/geo/build.js'
import { sceneOf } from '../../../extensions/model/in/apart.js'
import { Shelf, meshOf, readFile } from '../../../extensions/model/in/files.js'
import { WORK } from '../../../extensions/model/in/work.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { built, project, sceneOf as sceneFrom, serve } from './model-kit.js'

afterEach(() => vi.unstubAllGlobals())

const bytesOf = (text) => new TextEncoder().encode(text)
const plate = (name, at, faces = 'f 1 2 3\nf 1 3 4') => `o ${name}\n${at.map((one) => `v ${one}`).join('\n')}\n${faces}\n`
const SQUARE = ['0 0 0', '1 0 0', '1 0 1', '0 0 1']

const TABLE = `${plate('Table', ['0 0 0', '1 0 0', '1 0 1', '0 0 1'], 'usemtl Oak\nf 1 2 3\nusemtl Glass\nf 1 3 4')}o Edge
l 1 2
o Painted
v 0 1 0 1 0 0
v 1 1 0 0 1 0
v 1 1 1 0 0 1
usemtl Oak
f 5 6 7
`

// reader stands in for in/worker.js: it works in this thread, and hands over copies as a thread does.
function reader() {
  const own = { begun: 0, asked: [], ended: 0 }
  const start = () => {
    own.begun++
    const worker = {
      postMessage: ({ id, kind, what }) => {
        own.asked.push(kind)
        WORK[kind](structuredClone(what)).then(({ made }) => worker.onmessage({ data: structuredClone({ id, made }) }), ({ message }) => worker.onmessage({ data: { id, wrong: message } })) // prettier-ignore
      },
      terminate: () => void own.ended++,
    }
    return worker
  }
  return { start, own }
}

// silent is a browser that starts no worker.
const silent = () => {
  const worker = { postMessage: () => queueMicrotask(() => worker.onerror(new Event('error'))), terminate: () => {} }
  return worker
}

const plain = (mesh) => JSON.parse(JSON.stringify(mesh, (key, value) => (key === 'uuid' ? undefined : ArrayBuffer.isView(value) ? [...value] : value)))

describe('an .obj', () => {
  const long = `${TABLE}${'# nothing at all\n'.repeat(70_000)}`

  it('has its bodies by their names, with their materials, and a line is none', async () => {
    const mesh = meshOf(await readFile(bytesOf(TABLE), 'table.obj'))
    expect(mesh.parts).toEqual(['Table', 'Painted'])
    expect([mesh.index.length / 3, mesh.runs.map((one) => [one.material, one.count])]).toEqual([3, [['Oak', 3], ['Glass', 3], ['Oak 2', 3]]]) // prettier-ignore
    expect([...mesh.colours.slice(-9)]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
    expect(mesh.note).toBeUndefined()
    const { left } = await sceneOf(new Shelf(async () => bytesOf(TABLE)), 'table.obj')
    expect(left).toEqual(['points and lines'])
  })

  it('that is large is read beside the page, and comes out the same', async () => {
    const { start, own } = reader()
    const shelf = new Shelf(async (path) => bytesOf(path === 'long.obj' ? long : TABLE), start)
    const [away, here] = [await shelf.load('long.obj'), await shelf.load('table.obj')]
    expect(own).toEqual({ begun: 1, asked: ['obj'], ended: 1 })
    expect(plain(away)).toEqual(plain(here))
  })

  it('is read here after all where no thread comes up, and says why where the thread cannot read it', async () => {
    expect(plain(meshOf(await readFile(bytesOf(long), 'long.obj', undefined, silent)))).toEqual(plain(meshOf(await readFile(bytesOf(TABLE), 'table.obj'))))
    const wrong = () => {
      const worker = { postMessage: ({ id }) => queueMicrotask(() => worker.onmessage({ data: { id, wrong: 'there is no room left' } })), terminate: () => {} }
      return worker
    }
    await expect(readFile(bytesOf(long), 'long.obj', undefined, wrong)).rejects.toThrow('long.obj does not read: there is no room left')
  })
})

describe('what is kept', () => {
  it('are the files that somebody asked for last, and those of an open model', async () => {
    const [read, held] = [[], []]
    const shelf = new Shelf(async (path) => (read.push(path), bytesOf(TABLE)), null, () => held)
    const ask = async (...paths) => {
      for (const path of paths) await shelf.load(path)
      return [...shelf.there.keys()].sort().map((path) => path[0]).join('')
    }
    expect(await ask('a.obj')).toBe('a')
    shelf.room = 2.5 * shelf.known('a.obj').bytes
    expect(await ask('b.obj', 'a.obj', 'c.obj')).toBe('ac')
    held.push('a.obj')
    expect(await ask('d.obj', 'e.obj')).toBe('ade')
    expect(await ask('b.obj')).toBe('abe')
    expect(read.filter((path) => path.endsWith('.obj')).map((path) => path[0]).join('')).toBe('abcdeb')
  })

  const TRIANGLE = { positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array(9), uvs: new Float32Array(6), index: Uint32Array.from([0, 1, 2]), runs: [{ start: 0, count: 3 }], looks: {} } // prettier-ignore
  const file = (name, more) => ({ name, shape: 'file', file: 'city.glb', ...more })
  const sceneFor = (objects) => ({ ...EMPTY, objects })
  const bodies = (scene, builder) => placed(scene, builder).filter(({ made }) => made?.mesh.index.length).length

  it('are all bodies of a model, however many: each is read and joined once', async () => {
    const [load, join] = [vi.fn(async () => TRIANGLE), vi.fn(async () => TRIANGLE)]
    const builder = new Builder({ load, join })
    const pins = (i) => Array.from({ length: 20 }, (_, n) => ({ name: `Pin ${i} ${n}`, shape: 'box', size: [1 + i, 1, 1 + n] }))
    const scene = sceneFor([...Array.from({ length: 1000 }, (_, i) => file(`House ${i}`, { part: `house ${i}` })), ...Array.from({ length: 30 }, (_, i) => ({ name: `Rack ${i}`, join: 'union', children: pins(i) }))])
    await builder.ready(scene)
    expect([bodies(scene, builder), load.mock.calls.length, join.mock.calls.length]).toEqual([1030, 1000, 30])
  })

  it.each([
    ['a large one', { normals: new Float32Array(24 * 2 ** 20), index: new Uint32Array(300_000) }], // 96 MB each, and there is room for 360
    ['a small one', { normals: new Float32Array(8 * 2 ** 20) }], // 32 MB each, and there is room for 128
  ])('are not all that an object ever was, and more of %s', async (_, its) => {
    const load = vi.fn(async () => ({ ...TRIANGLE, ...its }))
    const builder = new Builder({ load })
    const sized = (size) => builder.ready(sceneFor([file('Rock', { size })]))
    for (const size of [1, 2, 3, 4, 5]) await sized(size)
    await sized(4)
    expect(load).toHaveBeenCalledTimes(5)
    await sized(1)
    expect(load).toHaveBeenCalledTimes(6)
  })

  it('is not what an object of the same name was in the model before', async () => {
    const builder = new Builder({ load: async () => TRIANGLE })
    await builder.ready(sceneFor([file('Lid')]))
    const next = sceneFor([file('Lid', { part: 'lid' })])
    expect(bodies(next, builder)).toBe(1) // until the next one of this model is read
    builder.begin()
    expect(bodies(next, builder)).toBe(0)
  })
})

describe('a .glb that is packed with Draco', () => {
  // cart-draco.glb is this cart as Model writes it, packed by glTF Transform 4.5.1 (its transform draco()).
  const CART = sceneFrom(
    [
      { name: 'Bed', shape: 'box', size: [2, 0.2, 1], position: [0, 0.5, 0], material: 'Wood' },
      { name: 'Axle', position: [0.7, 0.3, 0], children: [{ name: 'Wheel', shape: 'cylinder', radius: 0.3, height: 0.1, rotation: [90, 0, 0], material: 'steel' }] },
    ],
    { materials: { Wood: { color: '#8a5a33' }, steel: { color: '#c3c7cb', metalness: 1 } }, clips: { roll: { length: 1, tracks: { Axle: { rotation: [[0, [0, 0, 0], 'linear'], [1, [0, 0, -360]]] } } } } }, // prettier-ignore
  )
  const packed = () => new Uint8Array(readFileSync(join(import.meta.dirname, '../../e2e/fixtures/cart-draco.glb')))
  const box = ({ positions }) => [0, 1, 2].flatMap((k) => [Math.min(...positions.filter((_, i) => i % 3 === k)), Math.max(...positions.filter((_, i) => i % 3 === k))].map((n) => Number(n.toFixed(3)) + 0)) // prettier-ignore

  it('is unpacked beside the page, or here where no thread comes up, and is what it was before', async () => {
    serve(project())
    const was = await readFile(glbOf(CART, await built(CART)), 'cart.glb')
    const { start, own } = reader()
    for (const by of [start, silent, null]) {
      const file = await readFile(packed(), 'cart.glb', undefined, by)
      const [mesh, before] = [meshOf(file), meshOf(was)]
      expect([mesh.parts, mesh.runs, mesh.index.length, box(mesh)]).toEqual([before.parts, before.runs, before.index.length, box(before)])
      expect([mesh.positions, mesh.normals].every((list) => list.every(Number.isFinite))).toBe(true)
      expect(file.clips.map((one) => [one.name, one.duration])).toEqual([['roll', 1]])
    }
    expect(own).toEqual({ begun: 1, asked: ['draco', 'draco'], ended: 1 })
  })

  it('says so when not all of it is there', async () => {
    serve(project())
    const cut = packed()
    cut.fill(0, -600) // the last body that is packed in it
    await expect(readFile(cut, 'cart.glb')).rejects.toThrow('cart.glb does not read: one of its bodies is packed with Draco, and not all of it is there')
  })
})

describe('a .glb whose pictures are in the form of a graphics card', () => {
  it('shows without them, and says so', async () => {
    vi.stubGlobal('self', globalThis)
    const json = {
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_texture_basisu'],
      extensionsRequired: ['KHR_texture_basisu'],
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'Plate' }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
      materials: [{ name: 'Tiles', pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], baseColorTexture: { index: 0 } }, normalTexture: { index: 0 } }],
      textures: [{ extensions: { KHR_texture_basisu: { source: 0 } } }],
      images: [{ uri: 'data:image/ktx2;base64,q0tUWCAyMLsNChoK' }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }], // prettier-ignore
      bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }], // prettier-ignore
      buffers: [{ byteLength: 60, uri: `data:application/octet-stream;base64,${Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1]).buffer).toString('base64')}` }],
    }
    const { scene, left } = await sceneOf(new Shelf(async () => bytesOf(JSON.stringify(json))), 'plate.gltf')
    expect(left).toEqual(['its pictures, which are in the form of a graphics card (KTX2)'])
    expect(scene.objects.map((one) => one.name)).toEqual(['Plate'])
    const { looks } = meshOf(await readFile(bytesOf(JSON.stringify(json)), 'plate.gltf'))
    expect([looks.Tiles.color, looks.Tiles.map, looks.Tiles.maps, looks.Tiles.three.normalMap]).toEqual(['#ff0000', null, undefined, null])
  })
})

describe('corners that are no numbers', () => {
  const HALF = plate('Plate', [...SQUARE, 'nan nan nan', '5 1e999 0'], 'usemtl Oak\nf 1 2 3\nf 1 2 5\nusemtl Glass\nf 1 3 4\nf 6 2 3')

  it('are left out with their triangles, and the rest has its place and its size', async () => {
    const mesh = meshOf(await readFile(bytesOf(HALF), 'half.obj'))
    expect(mesh.runs.map((one) => [one.material, one.count])).toEqual([['Oak', 3], ['Glass', 3]]) // prettier-ignore
    expect(mesh.note).toBe('2 of its triangles are left out: they have corners that are no numbers')
    expect([mesh.positions, mesh.normals, mesh.uvs].every((list) => list.every(Number.isFinite))).toBe(true)
  })

  it('are told where the file is looked at, and to an AI that asks for a check', async () => {
    const shelf = new Shelf(async () => bytesOf(HALF))
    const { scene } = await sceneOf(shelf, 'half.obj')
    const builder = await built(scene, (...of) => shelf.load(...of))
    const made = builder.of(scene.objects[0], scene)
    expect([made.note, made.box]).toEqual(['2 of its triangles are left out: they have corners that are no numbers', { min: [0, 0, 0], max: [1, 0, 1] }]) // prettier-ignore
    const own = take(EMPTY, { objects: [{ name: 'Plate', shape: 'file', file: 'half.obj' }] }).scene
    expect(check(own, await built(own, (...of) => shelf.load(...of))).filter((one) => one.kind === 'broken')).toMatchObject([{ names: ['Plate'], say: 'Plate: 2 of its triangles are left out: they have corners that are no numbers' }])
  })

  it('leave nothing to draw where there are no others', async () => {
    const file = await readFile(bytesOf(plate('Plate', ['nan 0 0', '1 0 0', '1 0 1', '0 0 1'])), 'none.obj')
    expect(() => meshOf(file)).toThrow('its corners are no numbers: there is nothing to draw')
  })

  it('are left out of a .gltf too, whose bodies share their corners', async () => {
    const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, NaN, 0, 1]).buffer)
    const list = Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer)
    const json = {
      asset: { version: '2.0' },
      scenes: [{ nodes: [0, 1] }],
      nodes: [{ mesh: 0, name: 'One' }, { mesh: 0, name: 'Other', translation: [0, 2, 0] }], // prettier-ignore
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' }], // prettier-ignore
      bufferViews: [{ buffer: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 12 }], // prettier-ignore
      buffers: [{ byteLength: 60, uri: `data:application/octet-stream;base64,${Buffer.concat([corners, list]).toString('base64')}` }],
    }
    const mesh = meshOf(await readFile(bytesOf(JSON.stringify(json)), 'plates.gltf'))
    expect([mesh.index.length, mesh.note]).toEqual([6, '2 of its triangles are left out: they have corners that are no numbers'])
    expect(mesh.positions.every(Number.isFinite)).toBe(true)
  })
})
