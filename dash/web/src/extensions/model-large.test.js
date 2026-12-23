// @vitest-environment node
// A 3D file as Model reads it: the text of a large .obj beside the page, with the same outcome as here; and one with
// corners that are no numbers, which is drawn without them and says so.
import { describe, expect, it } from 'vitest'
import { check } from '../../../extensions/model/doc/check.js'
import { EMPTY } from '../../../extensions/model/doc/scene.js'
import { take } from '../../../extensions/model/doc/take.js'
import { sceneOf } from '../../../extensions/model/in/apart.js'
import { Shelf, meshOf, readFile } from '../../../extensions/model/in/files.js'
import { textOf } from '../../../extensions/model/in/obj.js'
import { built } from './model-kit.js'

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

// reader stands in for in/worker.js: it reads in this thread, and hands over copies as a thread does.
function reader() {
  const own = { asked: 0, ended: 0 }
  const start = () => {
    own.asked++
    const worker = {
      postMessage: ({ bytes }) => queueMicrotask(() => worker.onmessage({ data: structuredClone({ bodies: textOf(bytes).bodies }) })),
      terminate: () => void own.ended++,
    }
    return worker
  }
  return { ...own, start, own }
}

const plain = (mesh) => JSON.parse(JSON.stringify(mesh, (_, value) => (ArrayBuffer.isView(value) ? [...value] : value)))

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
    expect(own).toEqual({ asked: 1, ended: 1 })
    expect(plain(away)).toEqual(plain(here))
  })

  it('is read here after all where no thread comes up, and says why where the thread cannot read it', async () => {
    const none = () => {
      const worker = { postMessage: () => queueMicrotask(() => worker.onerror(new Event('error'))), terminate: () => {} }
      return worker
    }
    expect(plain(meshOf(await readFile(bytesOf(long), 'long.obj', undefined, none)))).toEqual(plain(meshOf(await readFile(bytesOf(TABLE), 'table.obj'))))
    const wrong = () => {
      const worker = { postMessage: () => queueMicrotask(() => worker.onmessage({ data: { wrong: 'there is no room left' } })), terminate: () => {} }
      return worker
    }
    await expect(readFile(bytesOf(long), 'long.obj', undefined, wrong)).rejects.toThrow('there is no room left')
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
