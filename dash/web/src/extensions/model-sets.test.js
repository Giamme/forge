// @vitest-environment node
// 3D models that lie in several files, as most programs and downloads have them: a .gltf with its numbers and its pictures
// beside it, an .obj with its colours in an .mtl. Model reads them where they lie, says what is missing, and makes one .glb
// of those that come in together.
import validator from 'gltf-validator'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { titleOf } from '../../../extensions/model/doc/library.js'
import { hexOf } from '../../../extensions/model/doc/fields.js'
import { sceneOf as sceneIn } from '../../../extensions/model/in/apart.js'
import { Shelf, meshOf, readFile } from '../../../extensions/model/in/files.js'
import { opened, packed } from '../../../extensions/model/in/pack.js'
import { joined } from '../../../extensions/model/in/sets.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { carried, listed } from '../../../extensions/model/view/carried.js'
import { built, sceneOf } from './model-kit.js'

const PIXEL = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const OTHER = PIXEL.with(-1, 0) // another picture, as far as bytes go

const bytesOf = (text) => (typeof text === 'string' ? new TextEncoder().encode(text) : text)

// shelf has files as a project has them, and says of others that they are not there.
const shelf = (files) =>
  new Shelf(async (path) => {
    if (!(path in files)) throw Object.assign(new Error(`there is no ${path} in the folder`), { kind: 'unavailable' })
    return bytesOf(files[path])
  })
const read = async (files, path) => {
  const from = shelf(files)
  const mesh = await from.load(path)
  return { mesh, looks: mesh.looks, left: from.known(path).left }
}

// Node draws no pictures: that there is one is all that is asked for here.
beforeEach(() => {
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }))
})
afterEach(() => vi.unstubAllGlobals())

// split is a .glb as other programs write one: a .gltf with its numbers in a .bin, and its pictures in a folder.
function split(glb) {
  const doc = opened(glb)
  const [{ bytes }] = doc.buffers
  const files = { 'scene.bin': bytes }
  for (const [i, image] of doc.images.entries()) {
    const { byteOffset, byteLength } = doc.bufferViews[image.bufferView]
    files[`textures/50% old paint ${i}.png`] = bytes.slice(byteOffset, byteOffset + byteLength)
    doc.images[i] = { uri: `textures/${encodeURIComponent(`50% old paint ${i}.png`)}` }
  }
  doc.buffers = [{ uri: './scene.bin', byteLength: bytes.length }]
  return { 'scene.gltf': JSON.stringify(doc), ...files }
}
const inside = (folder, files) => Object.fromEntries(Object.entries(files).map(([path, one]) => [`${folder}/${path}`, one]))

let SIGN // the .glb of a sign on a post, with a picture on it, that turns
let PARTS // the same in several files
beforeAll(async () => {
  const scene = sceneOf([{ name: 'Post', shape: 'cylinder', radius: 0.02, height: 1, position: [0, 0.5, 0], material: 'wood' }, { name: 'Board', shape: 'box', size: [0.5, 0.3, 0.02], position: [0, 1.1, 0], material: 'painted' }], { materials: { wood: { color: '#8a5a33' }, painted: { map: 'paint.png' } }, clips: { turn: { length: 2, tracks: { Board: { rotation: [[0, [0, 0, 0]], [2, [0, 180, 0]]] } } } } }) // prettier-ignore
  SIGN = glbOf(scene, await built(scene), { pictures: new Map([['paint.png', { bytes: PIXEL, mime: 'image/png' }]]) })
  PARTS = split(SIGN)
})

describe('a .gltf with its parts beside it', () => {
  it('reads as the .glb of it does, with its pictures and its movements', async () => {
    const files = { 'sign.glb': SIGN, ...inside('assets/old-sign', PARTS) }
    const [whole, parts] = [await read(files, 'sign.glb'), await read(files, 'assets/old-sign/scene.gltf')]
    expect([parts.mesh.positions, parts.mesh.uvs, parts.mesh.index]).toEqual([whole.mesh.positions, whole.mesh.uvs, whole.mesh.index])
    expect(Object.keys(parts.looks)).toEqual(['wood', 'painted'])
    expect(parts.looks.painted.map).toMatchObject({ mime: 'image/png', bytes: PIXEL })
    expect(parts.left).toEqual([])
    const { scene } = await sceneIn(shelf(files), 'assets/old-sign/scene.gltf')
    expect([scene.objects.map((one) => one.name), Object.keys(scene.clips)]).toEqual([['Post', 'Board'], ['turn']])
  })

  it('shows without a picture that is not there, and says which', async () => {
    const { 'textures/50% old paint 0.png': _, ...others } = PARTS
    const { looks, left } = await read(inside('assets', others), 'assets/scene.gltf')
    expect(left).toEqual(['the picture textures/50% old paint 0.png'])
    expect(looks.painted.map).toBeNull()
  })

  it('says what it needs where its numbers are not there', async () => {
    const { 'scene.bin': _, ...others } = PARTS
    await expect(read(inside('assets', others), 'assets/scene.gltf')).rejects.toThrow('assets/scene.gltf needs scene.bin, which is not there: add it, or save the model as one .glb file')
    // Those that are written in it are not told in full.
    const doc = JSON.parse(others['scene.gltf'])
    doc.buffers[0].uri = `data:application/octet-stream;base64,${'?'.repeat(5000)}`
    await expect(read({ 'scene.gltf': JSON.stringify(doc) }, 'scene.gltf')).rejects.toThrow(/^scene\.gltf needs the numbers that are written in it, which cannot be read \(.{5,80}\): mend it, or save the model as one \.glb file$/)
  })

  it('has a picture lie as the file says, also where it is moved, made smaller or turned', async () => {
    const doc = opened(SIGN)
    const { pbrMetallicRoughness: paint } = doc.materials.find((one) => one.name === 'painted')
    const [[wide, high], [aside, down], turn] = [[2, 1.5], [0.1, 0.25], 0.3]
    paint.baseColorTexture.extensions = { KHR_texture_transform: { scale: [wide, high], offset: [aside, down], rotation: turn } }
    doc.extensionsUsed = ['KHR_texture_transform']
    const { mesh, looks } = await read({ 'sign.glb': packed(doc) }, 'sign.glb')
    const { map } = looks.painted.three
    map.updateMatrix()
    const [a, b, c, d, e, f, x, y] = map.matrix.elements
    for (let i = 0; i < 8; i += 2) {
      // Ours begin at the foot, and those of the file at the top.
      const [u, v, top] = [mesh.uvs[i], mesh.uvs[i + 1], 1 - mesh.uvs[i + 1]]
      expect(a * u + d * v + x).toBeCloseTo(wide * (Math.cos(turn) * u + Math.sin(turn) * top) + aside, 5)
      expect(b * u + e * v + y).toBeCloseTo(high * (Math.cos(turn) * top - Math.sin(turn) * u) + down, 5)
    }
    expect([c, f]).toEqual([0, 0])
  })

  it('is what its bytes are, whatever its name says; one of the first glTF is too old', async () => {
    expect((await read({ 'sign.gltf': SIGN }, 'sign.gltf')).mesh.parts).toEqual(['Post', 'Board'])
    const old = SIGN.slice()
    new DataView(old.buffer).setUint32(4, 1, true)
    await expect(read({ 'old.glb': old }, 'old.glb')).rejects.toThrow('old.glb does not read: it is of the first glTF, which nothing writes any more')
    await expect(read({ 'none.glb': new Uint8Array() }, 'none.glb')).rejects.toThrow('none.glb does not read: it is no 3D file, or not all of it is there')
  })
})

// A square of two triangles, each with a material of its own, and where a picture lies on it.
const PLATE = (more = '', [first, second] = ['Oak', 'Oak']) => `${more}
o Plate
v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
usemtl ${first}
f 1/1 2/2 3/3
usemtl ${second}
f 1/1 3/3 4/4
`
const obj = (mtl, more = {}) => read({ 'a/plate.obj': PLATE('mtllib plate.mtl'), 'a/plate.mtl': `newmtl Oak\n${mtl}`, ...more }, 'a/plate.obj')
const rounded = (list) => [...list].map((n) => Math.round(n * 1000) / 1000)

describe('an .obj with its colours in an .mtl', () => {
  it('shows them: the colour, the gloss, a metal, what is seen through, and what glows', async () => {
    const { mesh, looks, left } = await read(
      {
        'a/plate.obj': PLATE('# from Blender\nmtllib plate.mtl', ['Oak', 'Brass lamp']),
        'a/plate.mtl': '# two of them\r\nnewmtl Oak\r\nKd 0.8 0.4 0.2\r\nNs 250\r\nd 0.5\r\nillum 2\r\n\r\nnewmtl Brass lamp\r\n\tKd 0.9 0.7 0.3\r\n\tKa 1.0 1.0 1.0\r\n\tNs 640\r\n\tKe 2 1 0\r\n\tillum 3\r\n',
      },
      'a/plate.obj',
    )
    expect(mesh.runs.map(({ material, count }) => [material, count])).toEqual([['Oak', 3], ['Brass lamp', 3]]) // prettier-ignore
    expect(looks.Oak).toMatchObject({ color: hexOf(0xcc6633), metalness: 0, roughness: 0.5, opacity: 0.5, both: true, map: null })
    expect(looks['Brass lamp']).toMatchObject({ color: hexOf(0xe6b34d), metalness: 1, opacity: 1, emissive: hexOf(0xff8000), emissiveIntensity: 2 })
    expect(looks['Brass lamp'].roughness).toBeCloseTo(0.2, 5)
    expect(left).toEqual([])
  })

  it('has its picture on it the way it lay, once for all that are made of it', async () => {
    const { mesh, looks, left } = await obj('Kd 0.8 0.8 0.8\nmap_Kd textures\\old oak.png\n', { 'a/textures/old oak.png': PIXEL })
    expect(looks.Oak).toMatchObject({ color: '#ffffff', map: { mime: 'image/png', bytes: PIXEL } })
    expect(rounded(mesh.uvs)).toEqual([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1])
    expect(left).toEqual([])
    // A colour that somebody chose stays under it.
    expect((await obj('Kd 1 0 0\nmap_Kd oak.png', { 'a/oak.png': PIXEL })).looks.Oak).toMatchObject({ color: '#ff0000', map: { bytes: PIXEL } })
  })

  it('has it as large, and as far to the side, as the file says', async () => {
    const { mesh, looks } = await obj('map_Kd -s 2 3 1 -o 0.5 0.25 0 -bm 1.0 "my oak.png"', { 'a/my oak.png': PIXEL })
    expect(looks.Oak.map.bytes).toEqual(PIXEL)
    expect(rounded(mesh.uvs)).toEqual([0.5, 0.25, 2.5, 0.25, 2.5, 3.25, 0.5, 0.25, 2.5, 3.25, 0.5, 3.25])
  })

  it('has its other pictures too: what glows, what is rough, and how the surface turns', async () => {
    const files = { 'a/glow.png': PIXEL, 'a/rough.png': OTHER, 'a/oak_normal.png': PIXEL, 'a/height.png': OTHER, 'a/oak.png': PIXEL }
    const { looks, left } = await obj('map_Kd oak.png\nmap_d oak.png\nmap_Ke glow.png\nmap_Pr rough.png\nmap_Bump -bm 0.5 oak_normal.png', files)
    expect(looks.Oak.maps).toMatchObject({ glow: { bytes: PIXEL }, rough: { bytes: OTHER }, normal: { bytes: PIXEL } })
    expect(looks.Oak).toMatchObject({ emissive: '#ffffff', roughness: 1 })
    expect(looks.Oak.three.alphaTest).toBe(0.5) // its picture has holes in it
    expect(left).toEqual([])
    // A picture of heights is nothing that Model could show.
    expect((await obj('map_Bump height.png', files)).looks.Oak.maps).toBeUndefined()
  })

  it('is as plain as anything else where nothing is said of it', async () => {
    const plain = { color: '#c9ccd0', metalness: 0, roughness: 0.62, opacity: 1 }
    expect((await obj('')).looks.Oak).toMatchObject(plain)
    expect((await obj('d 0\nTr 1')).looks.Oak).toMatchObject(plain) // it was meant the other way round
    expect((await obj('Kd 0.5 0.5 0.5\nKs 0 0 0\nNs 900')).looks.Oak).toMatchObject({ color: '#808080', roughness: 1 })
    expect((await obj('Kd 0.5 0.5 0.5\nPr 0.3\nPm 0.7\nTr 0.25')).looks.Oak).toMatchObject({ roughness: 0.3, metalness: 0.7, opacity: 0.75 })
    const { looks } = await read({ 'crate.obj': 'o Crate\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n' }, 'crate.obj')
    expect(looks).toEqual({ Plain: expect.objectContaining(plain) })
  })

  it('from Blender has its colours as light, and glass, metals and the pictures of a surface its own way', async () => {
    // #cc6633, as Blender has it.
    const kd = 'Kd 0.603827 0.132868 0.033105'
    const by = (lines, more) => obj(lines, { 'a/plate.mtl': `# Blender 5.3.1 MTL File: 'plate.blend'\n# www.blender.org\n\nnewmtl Oak\n${lines}\n`, ...more })
    expect((await by(`Ns 250.000000\nKa 1.000000 1.000000 1.000000\n${kd}\nKs 0.500000 0.500000 0.500000\nKe 0.000000 0.000000 0.000000\nNi 1.500000\nd 1.000000\nillum 2`)).looks.Oak).toMatchObject({ color: '#cc6633', metalness: 0, roughness: 0.5, opacity: 1, transmission: 0, emissive: '#000000' }) // prettier-ignore
    expect((await by(`${kd}\nNs 1000\nd 0.000000\nillum 7`)).looks.Oak).toMatchObject({ color: '#cc6633', roughness: 0, opacity: 1, transmission: 1 })
    expect((await by(`${kd}\nd 1.000000\nillum 2\nPr 0.100000\nTf 0.800000 0.800000 0.800000`)).looks.Oak).toMatchObject({ roughness: 0.1, transmission: 0.8 })
    expect((await by(`${kd.replace('Kd', 'Ks')}\nKd 0 0 0\nKa 1 1 1\nillum 3`)).looks.Oak).toMatchObject({ color: '#cc6633', metalness: 1 })
    const { looks } = await by('map_Kd oak.png\nmap_Ns oak.png\nmap_Bump -bm 0.300000 height.png', { 'a/oak.png': PIXEL, 'a/height.png': OTHER })
    expect(looks.Oak).toMatchObject({ color: '#ffffff', map: { bytes: PIXEL }, maps: { rough: { bytes: PIXEL }, normal: { bytes: OTHER } } })
    expect(looks.Oak.three.normalScale.x).toBeCloseTo(0.3, 5)
  })

  it('has directions that are one long, whatever the file says', async () => {
    const { mesh } = await read({ 'a.obj': 'v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 5\nvn 0 0 0\nf 1//1 2//1 3//2\nf 1 1 2\n' }, 'a.obj')
    expect(rounded(mesh.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])
  })

  it('keeps the colours at its corners', async () => {
    const { mesh, looks } = await read({ 'a.obj': 'mtllib a.mtl\no A\nusemtl Oak\nv 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 0 1 0 0 0 1\nf 1 2 3\n', 'a.mtl': 'newmtl Oak\nKd 0.8 0.8 0.8' }, 'a.obj')
    expect([looks.Oak.color, rounded(mesh.colours)]).toEqual(['#ffffff', [1, 0, 0, 0, 1, 0, 0, 0, 1]])
  })

  it('finds them where they are now: under the name of the .obj, or without the folder that somebody else had them in', async () => {
    const red = 'newmtl Oak\nKd 1 0 0\nmap_Kd C:\\Users\\ada\\oak.png'
    for (const [said, there] of [['mtllib C:\\Users\\ada\\my plate.mtl', 'my plate.mtl'], ['mtllib other.mtl', 'plate.mtl'], ['mtllib "my plate.mtl" second.mtl', 'my plate.mtl'], ['', 'plate.mtl']]) { // prettier-ignore
      const { looks } = await read({ 'a/plate.obj': PLATE(said), [`a/${there}`]: red, 'a/textures/oak.png': PIXEL }, 'a/plate.obj')
      expect([said, looks.Oak.color, looks.Oak.map?.bytes]).toEqual([said, '#ff0000', PIXEL])
    }
  })

  it('shows without what is not there, and says what that is', async () => {
    const none = await read({ 'a/plate.obj': PLATE('mtllib plate.mtl') }, 'a/plate.obj')
    expect([none.left, none.looks.Oak.color]).toEqual([['the colours of plate.mtl'], '#c9ccd0'])
    expect((await read({ 'a/plate.obj': PLATE('mtllib C:\\Users\\ada\\oak 2.mtl') }, 'a/plate.obj')).left).toEqual(['the colours of oak 2.mtl'])
    // One that names no file has nothing that could be missing.
    expect((await read({ 'a/plate.obj': PLATE() }, 'a/plate.obj')).left).toEqual([])
    const { left, looks } = await obj('Kd 1 0 0\nmap_Kd oak.png\nmap_Ke oak.tga\nnewmtl Other\nmap_Kd unused.png')
    expect([left, looks.Oak.map, looks.Oak.color]).toEqual([['the picture oak.png', 'the picture oak.tga'], null, '#ff0000'])
  })
})

describe('the title of a file', () => {
  it.each([
    ['assets/chair.obj', 'Chair'],
    ['old_car/scene.gltf', 'Old car'],
    ['assets/old_car/source/model.obj', 'Old car'],
    ['assets/scene.gltf', 'Scene'],
    ['scene.gltf', 'Scene'],
  ])('%s is %s', (path, title) => expect(titleOf(path)).toBe(title))
})

describe('files that come in together', () => {
  // come has files come from outside, in this order.
  const come = async (files) => {
    const got = await joined(Object.entries(files).map(([path, one]) => ({ path, read: async () => bytesOf(one) })))
    return { ...got, names: got.files.map((one) => one.path), bytes: (path) => got.files.find((one) => one.path === path).read() }
  }

  it('are one .glb where they belong together, which the Khronos checker has nothing to say about', async () => {
    const { names, bytes, left } = await come({ 'logo.svg': '<svg/>', 'scene.bin': PARTS['scene.bin'], '50% old paint 0.png': PIXEL, 'scene.gltf': PARTS['scene.gltf'], 'other.png': OTHER })
    expect([names, left]).toEqual([['logo.svg', 'Scene.glb', 'other.png'], []])
    const glb = await bytes('Scene.glb')
    const { issues, info } = await validator.validateBytes(glb)
    expect(issues.messages.filter((one) => one.severity < 2)).toEqual([])
    expect(info).toMatchObject({ animationCount: 1, hasTextures: true, resources: [{ storage: 'glb' }, { storage: 'buffer-view', mimeType: 'image/png' }] })
    const [made, whole] = [meshOf(await readFile(glb, 'a.glb')), meshOf(await readFile(SIGN, 'b.glb'))]
    expect([made.positions, made.index, made.looks.painted.map.bytes]).toEqual([whole.positions, whole.index, PIXEL])
  })

  it('an .obj too, with its colours and its pictures', async () => {
    const { names, bytes, left } = await come({ 'my plate.obj': PLATE('mtllib plate.mtl', ['Oak', 'Glass']), 'plate.mtl': 'newmtl Oak\nmap_Kd C:\\oak.png\nmap_Ke gone.png\nnewmtl Glass\nKd 0 0 1\nd 0.5', 'oak.png': PIXEL })
    expect([names, left]).toEqual([['My plate.glb'], ['the picture gone.png']])
    const glb = await bytes('My plate.glb')
    expect((await validator.validateBytes(glb)).issues.messages.filter((one) => one.severity < 2)).toEqual([])
    const { looks, runs } = meshOf(await readFile(glb, 'plate.glb'))
    expect([looks.Oak.map.bytes, looks.Glass.color, looks.Glass.opacity, runs.map((one) => one.count)]).toEqual([PIXEL, '#0000ff', 0.5, [3, 3]])
  })

  it('stay as they are where each is something by itself', async () => {
    const files = { 'sign.glb': SIGN, 'plate.obj': PLATE(), 'logo.svg': '<svg/>', 'oak.png': PIXEL }
    const { files: got, left } = await come(files)
    expect([got.map((one) => one.path), left]).toEqual([Object.keys(files), []])
    expect(await got[0].read()).toBe(SIGN)
  })

  it('in a folder each take what lies beside them, also where others have the same names', async () => {
    const plate = (colour) => ({ 'scene.obj': PLATE('mtllib scene.mtl'), 'scene.mtl': `newmtl Oak\nKd ${colour}` })
    const { names, bytes } = await come({ ...inside('set/red_plate', plate('1 0 0')), ...inside('set/blue_plate', plate('0 0 1')), 'set/license.txt': 'yours' })
    expect(names).toEqual(['Red plate.glb', 'Blue plate.glb', 'set/license.txt'])
    const colour = async (path) => meshOf(await readFile(await bytes(path), path)).looks.Oak.color
    expect([await colour('Red plate.glb'), await colour('Blue plate.glb')]).toEqual(['#ff0000', '#0000ff'])
  })

  it('say what is missing where a part of a model came without it', async () => {
    const says = (message) => ({ message, folder: true })
    await expect(come({ 'scene.gltf': PARTS['scene.gltf'] })).rejects.toMatchObject(says('scene.gltf needs scene.bin, which did not come along: take both, or the folder that they are in'))
    await expect(come({ 'scene.bin': PARTS['scene.bin'] })).rejects.toMatchObject(says('scene.bin is a part of a model: take it together with the .gltf that names it, or the folder that they are in'))
    await expect(come({ 'plate.mtl': 'newmtl Oak', 'oak.png': PIXEL })).rejects.toMatchObject(says('plate.mtl is a part of a model: take it together with the .obj that names it, or the folder that they are in'))
  })

  it('that are packed for the web are packed as they were', async () => {
    // One buffer only says how much room there is for what another has packed.
    const view = { buffer: 1, byteLength: 72, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: 4, byteLength: 8, byteStride: 12, count: 6, mode: 'ATTRIBUTES' } } }
    const doc = { asset: { version: '2.0' }, buffers: [{ byteLength: 12, bytes: new Uint8Array(12) }, { byteLength: 72 }, { byteLength: 3, bytes: new Uint8Array(3).fill(7) }], bufferViews: [view, { buffer: 2, byteLength: 3 }] } // prettier-ignore
    const again = opened(packed(doc))
    expect(again.buffers).toEqual([{ byteLength: 16, bytes: expect.any(Uint8Array) }, { byteLength: 72 }])
    expect(again.bufferViews).toEqual([{ ...view, byteOffset: 0 }, { buffer: 0, byteOffset: 12, byteLength: 3 }])
    expect([...again.buffers[0].bytes.slice(12, 15)]).toEqual([7, 7, 7])
  })
})

describe('what a hand lets go of', () => {
  const file = (name) => ({ name, isFile: true, file: (done) => done(new File([name], name)) })
  // folder tells what is in it some at a time, as a browser does.
  const folder = (name, inside) => ({ name, isDirectory: true, createReader: () => { const rest = [...inside]; return { readEntries: (done) => done(rest.splice(0, 2)) } } }) // prettier-ignore
  const placed = (entry, over = '') => {
    entry.fullPath = `${over}/${entry.name}`
    const { createReader } = entry
    if (createReader) entry.createReader = () => { const { readEntries } = createReader(); return { readEntries: (done) => readEntries((some) => done(some.map((one) => placed(one, entry.fullPath)))) } } // prettier-ignore
    return entry
  }
  const data = (...entries) => ({ items: entries.map((one) => ({ webkitGetAsEntry: () => placed(one) })), files: entries.map((one) => new File([], one.name)) })
  const paths = (some) => some.map((one) => one.path)

  it('are files by their names, and those of a folder with their way in it', async () => {
    expect(paths(await carried(data(file('a.glb'), file('b.png'))))).toEqual(['a.glb', 'b.png'])
    const some = await carried(data(folder('old_car', [file('scene.gltf'), file('scene.bin'), file('.DS_Store'), folder('textures', [file('a.png'), file('b.png'), file('c.png')]), folder('.git', [file('HEAD')])]), file('more.svg')))
    expect(paths(some)).toEqual(['old_car/scene.gltf', 'old_car/scene.bin', 'old_car/textures/a.png', 'old_car/textures/b.png', 'old_car/textures/c.png', 'more.svg'])
    expect(await some[2].file.text()).toBe('a.png')
  })

  it('is told apart from a folder that the browser keeps to itself, which its chooser hands over', async () => {
    const refused = { ...folder('old_car', []), createReader: () => ({ readEntries: (_, wrong) => wrong(new DOMException('A URI supplied to the API was malformed', 'EncodingError')) }) }
    await expect(carried(data(refused))).rejects.toMatchObject({ message: 'A folder cannot be let go of here', folder: true })
    const chosen = ['old_car/scene.gltf', 'old_car/.git/HEAD', 'old_car/.DS_Store'].map((path) => Object.assign(new File([], path.split('/').pop()), { webkitRelativePath: path }))
    expect(paths(listed([...chosen, new File([], 'c.obj')]))).toEqual(['old_car/scene.gltf', 'c.obj'])
  })

  it('is not looked through for ever', async () => {
    await expect(carried(data(folder('home', Array.from({ length: 3001 }, (_, i) => file(`${i}.txt`)))))).rejects.toThrow('There are more than 3,000 files in it')
  })
})
