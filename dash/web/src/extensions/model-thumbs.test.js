// The small pictures on the first page of Model: each shows what is there now. One of a 3D file is drawn anew when a file
// that it names comes, changes or goes, as when somebody copies a folder into the project; one of a model, when a file that
// it is made of does; and what was kept the last time is there at once. What draws them stands in: it reads the files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keyFor } from '../../../extensions/model/view/album.js'
import { Pictures } from '../../../extensions/model/view/pictures.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { Thumbs } from '../../../extensions/model/view/thumbs.js'
import { project, serve } from './model-kit.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const text = (value) => `${JSON.stringify(value, null, 2)}\n`
const PIXEL = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

// A side of a crate, as another program writes it: a .gltf that names its numbers and its picture.
const NUMBERS = new Uint8Array(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1]).buffer)
const SIDE = text({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'Side', mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
  materials: [{ name: 'Paint', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
  textures: [{ source: 0 }],
  images: [{ uri: 'textures/oak.png' }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }], // prettier-ignore
  bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }],
  buffers: [{ uri: 'scene.bin', byteLength: 60 }],
})
const FILE = 'assets/crate/scene.gltf'

beforeEach(() => {
  vi.stubGlobal('self', globalThis)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:here') // jsdom has no address for bytes in memory
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// opened is the first page over a project. shows tells what a card has: how often things were drawn here, of what, or what
// is wrong. kept is a store that an earlier page left.
// With real it is Model's own way to draw, on a painter that only looks where the pictures on materials are.
async function opened(files, { store, real = false } = {}) {
  const lab = project(files)
  if (store) lab.bridge.store = store
  serve(lab)
  const { fetch } = globalThis
  vi.stubGlobal('fetch', async (url) => (url === 'blob:here' ? { blob: async () => PIXEL } : fetch(url)))
  const studio = Object.assign(new Studio(lab.bridge), { stage: { changed() {}, update() {} } })
  const drawn = []
  const thumbs = new Thumbs(studio, () => {})
  const picture = (world) => {
    const src = `data:image/webp,${[...world.looks.values()].map((one) => (one.map ? 'with' : 'without')).join()}`
    return { toDataURL: () => src }
  }
  if (real) studio.stage.painter = { soft: false, colours: { back: '#101412' }, patch() {}, prepared: async () => {}, picture }
  else thumbs.picture = async (scene) => {
    const all = await Promise.all(scene.objects.filter((one) => one.file).map(async ({ file }) => Object.values((await studio.shelf.load(file)).looks)))
    drawn.push(scene.objects[0].name)
    return { src: `data:,${drawn.length}`, pictures: all.flat().filter((look) => look.map).length }
  }
  await studio.start(SHOP)
  await thumbs.begin()
  const { library } = studio
  const one = (path) => library.model(path) ?? library.file(path)
  const shows = (path) => thumbs.of(one(path))
  // rests waits until nothing is to be drawn any more.
  const rests = async (path) => {
    shows(path)
    await vi.waitFor(() => expect(thumbs.wanted.size).toBe(0))
    return shows(path)
  }
  const comes = async (path, content) => (lab.put(path, content), await studio.reload())
  return { ...lab, studio, thumbs, drawn, shows, rests, comes }
}

describe('the picture of a 3D file that names others', () => {
  it('comes once they are all there, whichever comes last', async () => {
    const { rests, comes, shows, drawn, bridge, studio } = await opened({ [FILE]: SIDE })
    expect(await rests(FILE)).toMatchObject({ wrong: `${FILE} needs scene.bin, which is not there: add it, or save the model as one .glb file` })
    await comes('assets/crate/scene.bin', NUMBERS)
    expect(shows(FILE).wrong).toMatch(/needs scene\.bin/) // until the new one is there
    expect(await rests(FILE)).toMatchObject({ src: 'data:,1', pictures: 0 })
    await comes('assets/crate/textures/oak.png', PIXEL)
    expect(shows(FILE).src).toBe('data:,1')
    expect(await rests(FILE)).toMatchObject({ src: 'data:,2', pictures: 1 })
    // What it does not name is nothing to it.
    await comes('assets/crate/textures/ash.png', PIXEL)
    await comes('assets/other.bin', NUMBERS)
    expect((await rests(FILE)).src).toBe('data:,2')
    await bridge.files.remove({ folder: '.', path: 'assets/crate/textures/oak.png' })
    await studio.reload()
    expect(await rests(FILE)).toMatchObject({ src: 'data:,3', pictures: 0 })
    expect(drawn).toHaveLength(3)
  })

  it('is there at once the next time, and drawn anew where one of them changed meanwhile', async () => {
    const files = { [FILE]: SIDE, 'assets/crate/scene.bin': NUMBERS, 'assets/crate/textures/oak.png': PIXEL }
    const first = await opened(files)
    await first.rests(FILE)
    first.thumbs.album.keep.now?.()
    await first.thumbs.album.save()
    const { store } = first.bridge
    const again = await opened(files, { store })
    expect([again.shows(FILE), again.thumbs.wanted.size]).toEqual([expect.objectContaining({ src: 'data:,1', pictures: 1 }), 0])
    const late = await opened({ ...files, 'more.png': PIXEL, 'assets/crate/textures/oak.png': new Uint8Array([...PIXEL, 0]) }, { store })
    expect([late.shows(FILE).src, late.thumbs.wanted.size]).toEqual(['data:,1', 1])
    await late.rests(FILE)
    expect(late.drawn).toEqual(['Crate'])
  })

  it('of an earlier Model, which did not know of them, is drawn anew', async () => {
    const files = { [FILE]: SIDE, 'assets/crate/scene.bin': NUMBERS }
    const first = await opened(files)
    const { key } = await first.rests(FILE)
    const { store } = first.bridge
    await store.set({ key: 'thumbs', scope: 'project', value: { [FILE]: { src: 'data:,white', key } } })
    const { shows, rests } = await opened(files, { store })
    expect(shows(FILE).src).toBe('data:,white')
    expect((await rests(FILE)).src).toBe('data:,1')
  })
})

it('the picture of a model is drawn anew when a file that it is made of changes', async () => {
  const files = { [FILE]: SIDE, 'assets/crate/scene.bin': NUMBERS, 'art/oak.png': PIXEL, 'art/ash.png': PIXEL }
  const scene = { forge_model: 1, materials: { Oak: { map: 'art/oak.png' } }, objects: [{ name: 'Crate', shape: 'file', file: FILE }, { name: 'Lid', shape: 'box', material: 'Oak' }] }
  const { rests, comes } = await opened({ ...files, 'models/crate/scene.json': text(scene) })
  expect((await rests('models/crate')).src).toBe('data:,1')
  for (const [path, times] of [['art/oak.png', 2], ['art/ash.png', 2], ['assets/crate/scene.bin', 3], [FILE, 4]]) {
    await comes(path, files[path])
    expect([path, (await rests('models/crate')).src]).toEqual([path, `data:,${times}`])
  }
})

it('the picture of a model says which one on its materials is missing, and lets go of those that it had', async () => {
  const clear = vi.spyOn(Pictures.prototype, 'clear')
  const scene = { forge_model: 1, materials: { Oak: { map: 'art/oak.png' }, Ash: { map: 'art/ash.png' } }, objects: [{ name: 'Lid', shape: 'box', material: 'Oak' }] } // prettier-ignore
  const { rests, comes } = await opened({ 'art/ash.png': PIXEL, 'models/crate/scene.json': text(scene) }, { real: true })
  expect(await rests('models/crate')).toMatchObject({ src: 'data:image/webp,without', left: 'Oak: art/oak.png is not there' })
  await comes('art/oak.png', PIXEL)
  expect(await rests('models/crate')).toEqual(expect.not.objectContaining({ left: expect.anything() }))
  expect([(await rests('models/crate')).src, clear.mock.calls.length]).toEqual(['data:image/webp,with', 2])
})

it('a file that goes on changing, as one that is just being copied, is drawn one picture at a time, and keeps no other waiting', async () => {
  const side = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
  const { thumbs, drawn, comes, shows, rests } = await opened({ 'large.obj': side, 'small.obj': side })
  const { picture } = thumbs
  const at = { now: 0, most: 0 }
  thumbs.picture = async (scene) => {
    at.most = Math.max(at.most, ++at.now)
    await new Promise((done) => setTimeout(done, 80))
    at.now--
    return picture(scene)
  }
  for (const path of ['large.obj', 'small.obj']) shows(path)
  for (let i = 1; i <= 12; i++) {
    await comes('large.obj', side + '# more\n'.repeat(i))
    shows('large.obj')
    await new Promise((done) => setTimeout(done, 30))
  }
  expect(shows('small.obj').src).toMatch('data:,')
  const { key } = await rests('large.obj')
  expect(at).toEqual({ now: 0, most: 1 })
  expect(drawn.length).toBeLessThan(12)
  expect(key).toBe(keyFor(thumbs.studio.library.file('large.obj')))
})
