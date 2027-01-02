// files.js: 3D files of others: .glb, .gltf and .obj. One is read once and gives a mesh of all that is in it, or of
// one part by its name, with the materials it brings. apart.js makes objects of its parts, and clips of its movements.
import { hexOf } from '../doc/fields.js'
import { MATERIAL, THROUGH } from '../doc/looks.js'
import { determinant, round } from '../geo/vec.js'
import { BufferAttribute, BufferGeometry, Color, GLTFLoader, MeshoptDecoder, Texture, Vector3 } from '../vendor/three.js'
import { Aside } from './aside.js'
import { boned, fleshOf, placedAs } from './flesh.js'
import { dressed } from './mtl.js'
import { readObj } from './obj.js'
import { gathered, kindOfFile, opened } from './pack.js'
import { whole } from './whole.js'

export const KINDS = ['glb', 'gltf', 'obj']

const MOST = 8_000_000 // corners one file may have: a body of a million faces has as many as four million
const ROOM = 192 * 1024 * 1024 // bytes that files take which were read

// Shelf keeps files that were read, as many as there is room for. bytesOf(path) gives a file's bytes, or throws what is
// wrong; start gives a worker that runs worker.js, for what takes long (aside.js); held() are the paths of those that stay
// in any case, as an open model's.
export class Shelf {
  constructor(bytesOf, start = null, held = () => []) {
    this.bytesOf = bytesOf
    this.start = start
    this.held = held
    this.room = ROOM
    this.files = new Map() // the one that was asked for last is at the end
    this.there = new Map() // those that were read
    this.beside = new Map() // each that was ever opened -> the paths that it names beside it, also where there is none
  }

  // open reads a file, once: see readFile.
  open(path) {
    const file = this.files.get(path) ?? this.begin(path)
    this.files.delete(path)
    this.files.set(path, file)
    return file
  }

  begin(path) {
    const beside = this.beside.get(path) ?? new Set()
    this.beside.set(path, beside)
    const file = this.bytesOf(path).then((bytes) => readFile(bytes, path, (part) => (beside.add(part), this.bytesOf(part)), this.start))
    const done = (then) => (made) => this.files.get(path) === file && then(made) // or it changed meanwhile
    file.then(
      done((made) => {
        this.there.set(path, made)
        this.tidy()
      }),
      done(() => this.files.delete(path)), // it may be there the next time
    )
    return file
  }

  // tidy lets go of those that nobody asked for the longest, where all together take more room than there is. They are read
  // again when somebody does.
  tidy() {
    const held = new Set(this.held())
    let bytes = 0
    for (const path of [...this.files.keys()].reverse()) {
      const made = this.there.get(path)
      if (!made) continue // it is on its way
      made.bytes ??= bytesIn(made)
      if (bytes && bytes + made.bytes > this.room && !held.has(path)) for (const kept of [this.files, this.there]) kept.delete(path)
      else bytes += made.bytes
    }
  }

  // known is a file that was read already, or null.
  known = (path) => this.there.get(path) ?? null

  // partsOf is a file with all that it names beside it, once it was opened.
  partsOf = (path) => [path, ...(this.beside.get(path) ?? [])]

  // forget lets go of files that changed, and of those that name one of them. It answers which of them were ever opened. What
  // they name stays known: one of them may be just being read, and who reads it asks for that afterwards.
  forget(paths) {
    const gone = [...this.beside.keys()].filter((file) => this.partsOf(file).some((path) => paths.includes(path)))
    for (const file of gone) for (const kept of [this.files, this.there]) kept.delete(file)
    return gone
  }

  // load is a file, or one part of it, as a mesh: see meshOf.
  async load(path, part = null, alone = false, flesh = null) {
    const file = await this.open(path)
    file.meshes ??= new Map()
    const key = `${alone ? 'alone' : 'whole'} ${flesh ? `${flesh.skin} ${flesh.forms}` : ''} ${part ?? ''}`
    if (!file.meshes.has(key)) file.meshes.set(key, meshOf(file, part, alone, flesh))
    return file.meshes.get(key)
  }
}

// bytesIn is about what a file takes once it was read: its numbers, and as many again as a mesh (meshOf); its pictures as a
// screen has them, and as they lie in the file.
function bytesIn({ three, images }) {
  const all = new Map([...images.values()].map(({ bytes }) => [bytes, bytes.length]))
  three.traverse(({ geometry, material }) => {
    if (geometry) for (const one of [geometry.index, ...Object.values(geometry.attributes)]) if (one) all.set(one.array, 2 * one.array.byteLength)
    for (const { image } of picturesOn(material)) if (image) all.set(image, 4 * image.width * image.height)
  })
  return [...all.values()].reduce((sum, bytes) => sum + bytes, 0)
}

// picturesOn are the pictures on a material of three.js, or on several.
export const picturesOn = (material) => [material ?? []].flat().flatMap((one) => Object.values(one).filter((value) => value?.isTexture))

// isThing says whether a size is one that a thing can have, in metres: files come in every unit.
export const isThing = (size) => size > 0.005 && size < 200

// readFile reads the bytes of a file: { three, images, clips, shares, left }: what is in it as three.js has it, the pictures
// of its materials, its movements, the bodies in it that are no parts by themselves, and what of it is not there: Model has
// nothing for it, or cannot read it. beside(path) gives the bytes of a file that it names; start is as in Shelf.
export async function readFile(bytes, path, beside, start) {
  const aside = new Aside(start)
  const left = []
  try {
    return await gltfOf(await documentOf(bytes, path, beside, aside, left), aside, left)
  } catch (error) {
    throw unread(path, error)
  } finally {
    aside.end()
  }
}

// documentOf is a file as the document of a .gltf, with all that it names in it (pack.js).
export async function documentOf(bytes, path, beside, aside, left) {
  const kind = kindOfFile(path)
  if (!KINDS.includes(kind)) throw new Error(`${path} is no 3D file: Model reads .glb, .gltf and .obj`)
  if (kind === 'obj') return dressed(await readObj(bytes, aside), path, beside, left)
  return gathered(opened(bytes), path, beside, left)
}

// gltfOf reads such a document: see readFile.
async function gltfOf(doc, aside, left) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setDRACOLoader(unpacker(aside)).register(atHand(doc))
  const parse = () => loader.parseAsync(doc, '')
  const gltf = await parse().catch(async (error) => {
    // Pictures in the form of a graphics card, with no others beside them: the bodies show without.
    if (!/KTX2/.test(error.message)) throw error
    const none = (_, done) => done(new Texture())
    loader.setKTX2Loader({ isKTX2Loader: true, parse: none, load: none })
    left.push('its pictures, which are in the form of a graphics card (KTX2)')
    const got = await parse()
    got.scene.traverse(({ material }) => [material ?? []].flat().forEach(bare))
    return got
  })
  gltf.scene.updateMatrixWorld(true)
  const { associations, json } = gltf.parser
  // One that has several materials comes as a body for each of them.
  const shares = new Set()
  // A look that three.js made for a body without one is there with nothing beside it.
  for (const [one, { nodes, meshes } = {}] of associations) {
    if (nodes === undefined) one.isMesh && shares.add(one)
    // A node without a name goes by that of its mesh.
    else one.userData.name ??= json.meshes?.[meshes]?.name ?? ''
  }
  boned(gltf.scene)
  return { three: whole(gltf.scene), images: await imagesOf(gltf.parser), clips: gltf.animations, shares, left }
}

// atHand has three.js's reader take the numbers of a document from the document itself: as they are where they have memory
// of their own, and a copy where they lie in that of a whole file.
const atHand = ({ buffers, bufferViews }) => (parser) => {
  const own = ({ bytes }, start = 0, size = bytes.length) => (size === bytes.buffer.byteLength ? bytes.buffer : bytes.slice(start, start + size).buffer)
  parser.loadBuffer = async (i) => own(buffers[i])
  parser.loadBufferView = async (i) => own(buffers[bufferViews[i].buffer], bufferViews[i].byteOffset, bufferViews[i].byteLength)
  return { name: 'at hand' }
}

// bare takes the pictures off a material that nothing could be made of.
function bare(material) {
  for (const [key, one] of Object.entries(material)) if (one?.isTexture && one.userData.mimeType === 'image/ktx2') material[key] = null
}

// unpacker is what three.js's reader asks for a body that is packed with Draco.
const unpacker = (aside) => ({
  preload() {},
  decodeDracoFile: (bytes, done, ids, types, _, wrong) =>
    void aside.ask('draco', { bytes, ids, types }).then(({ index, numbers }) => {
      const geometry = new BufferGeometry().setIndex(new BufferAttribute(index, 1))
      for (const [name, [array, size]] of Object.entries(numbers)) geometry.setAttribute(name, new BufferAttribute(array, size))
      done(geometry)
    }, wrong),
})

// unread is why a file does not read. What a browser says of bytes that are none of the format, or not all of them, tells
// a person nothing.
function unread(path, error) {
  const { message } = error
  if (message.startsWith(`${path} `)) return error // it says so itself
  const broken = [RangeError, SyntaxError, TypeError].some((kind) => error instanceof kind)
  return new Error(`${path} does not read: ${broken ? 'it is no 3D file, or not all of it is there' : message}`, { cause: error })
}

// imagesOf are the pictures of a .glb as they lie in it, by the texture that three.js made of each.
async function imagesOf(parser) {
  const { json } = parser
  const images = new Map()
  const read = new Map() // one that several textures show is one
  for (const [texture, { textures } = {}] of parser.associations) {
    if (textures === undefined || !texture.isTexture) continue
    const { source, extensions } = json.textures[textures]
    const at = source ?? extensions?.EXT_texture_webp?.source
    const image = json.images?.[at]
    if (!image) continue
    if (!read.has(at)) read.set(at, { name: image.name || `picture ${at + 1}`, mime: image.mimeType, bytes: new Uint8Array(await parser.getDependency('bufferView', image.bufferView)) })
    images.set(texture, read.get(at))
  }
  return images
}

// The loader writes names anew that have a space or a dot; the file's own is kept beside.
const nameOf = (node) => String(node.userData?.name ?? node.name ?? '').trim()

// isHelp says whether a node only holds the place of one copy, its body turned, or a light the way ours shine: our own .glb
// files have them (out/glb.js).
const isHelp = (node) => {
  const [name, over] = [nameOf(node), nameOf(node.parent ?? node)]
  return (node.children.length === 1 && name === `${nameOf(node.children[0])} place`) || name === `${over} turned` || (Boolean(node.isLight) && name === `${over} light`)
}

// namedIn lists what a file has a name for: [{ name, depth, node }], each under a name that no other of it has.
export function namedIn({ three, shares }) {
  const out = []
  const used = new Set()
  const go = (node, depth) => {
    const own = nameOf(node)
    const named = Boolean(own) && node !== three && !shares?.has(node) && !isHelp(node)
    if (named) {
      let name = own
      for (let i = 2; used.has(name); i++) name = `${own} ${i}`
      used.add(name)
      out.push({ name, depth, node })
    }
    for (const child of node.children) go(child, depth + (named ? 1 : 0))
  }
  go(three, 0)
  return out
}

// partsOf lists the bodies that a file is made of, by the names it gives: what namedIn says of each, and how many meshes
// it has.
export const partsOf = (file) =>
  namedIn(file).flatMap((one) => {
    let meshes = 0
    one.node.traverse((node) => void (node.isMesh && meshes++))
    return meshes ? [{ ...one, meshes }] : []
  })

// meshOf makes one mesh of a file, or of a part of it, in its own place: { positions, normals, uvs, index, runs, looks,
// open, parts, note }. alone leaves out the parts that lie in it. looks are its materials by name, as doc/looks.js has them;
// `three` in one is how three.js draws it. parts are the names of all parts of the file. flesh asks for what bends it, which
// comes in a field of that name (flesh.js).
export function meshOf(file, part = null, alone = false, flesh = null) {
  file.parts ??= partsOf(file)
  let root = file.three
  if (part) {
    root = file.parts.find((one) => one.name === part)?.node
    if (!root) throw new Error(`there is no part called ${part} in the file: it has ${file.parts.map((one) => one.name).slice(0, 40).join(', ') || 'no names'}`)
  }
  const others = new Set(alone ? file.parts.map((one) => one.node).filter((node) => node !== root) : [])
  root.updateWorldMatrix(true, true)
  const back = root === file.three ? null : root.matrixWorld.clone().invert()
  const found = []
  let count = 0
  let lost = 0
  const go = (one) => {
    if (others.has(one)) return
    if (one.isMesh && one.geometry.attributes.position) {
      let { geometry } = one
      // One that does not say how light falls on it is flat, triangle by triangle.
      if (!geometry.attributes.normal) {
        geometry = geometry.index ? geometry.toNonIndexed() : geometry
        geometry.computeVertexNormals()
      }
      count += geometry.attributes.position.count
      lost += one.geometry.userData.lost ?? 0
      found.push({ mesh: one, held: one.userData, ...placedAs(one, geometry, back, flesh), materials: [one.material].flat() })
    }
    one.children.forEach(go)
  }
  go(root)
  if (!count) throw new Error('there is no body in the file')
  if (count > MOST) throw new Error(`the file has ${count.toLocaleString('en')} points: ${MOST.toLocaleString('en')} at most`)

  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  // Where one part has a colour at each corner, all have: that of their material.
  const colours = found.some(({ geometry }) => geometry.attributes.color) ? new Float32Array(count * 3).fill(1) : null
  const byLook = new Map() // a look's name -> lists of corners
  const looks = {}
  const names = new Map()
  const called = (material) => {
    if (!names.has(material)) {
      const wanted = material?.name?.trim() || 'Material'
      let name = wanted
      for (let i = 2; looks[name]; i++) name = `${wanted} ${i}`
      looks[name] = lookOf(material, file.images)
      names.set(material, name)
    }
    return names.get(material)
  }
  const at = new Vector3()
  let base = 0
  for (const { geometry, matrix, materials } of found) {
    const { position, normal, uv, color } = geometry.attributes
    const own = materials[0]?.color?.toArray() ?? [1, 1, 1]
    for (let i = 0, to = base * 3; i < position.count; i++, to += 3) {
      if (colours) for (let k = 0; k < 3; k++) colours[to + k] = own[k] * (color ? color.getComponent(i, k) : 1)
      at.fromBufferAttribute(position, i).applyMatrix4(matrix)
      positions[to] = at.x
      positions[to + 1] = at.y
      positions[to + 2] = at.z
      at.fromBufferAttribute(normal, i).transformDirection(matrix)
      normals[to] = at.x || 0
      normals[to + 1] = at.y || 0
      normals[to + 2] = at.z || 0
      if (uv) {
        uvs[(base + i) * 2] = uv.getX(i) || 0
        uvs[(base + i) * 2 + 1] = 1 - (uv.getY(i) || 0)
      }
    }
    // A mirrored part has its corners the other way round.
    const flip = determinant(matrix.elements) < 0
    const total = geometry.index ? geometry.index.count : position.count
    const corner = geometry.index ? (i) => geometry.index.getX(i) : (i) => i
    for (const { start, count: many, materialIndex } of geometry.groups.length && materials.length > 1 ? geometry.groups : [{ start: 0, count: total, materialIndex: 0 }]) {
      const name = called(materials[materialIndex] ?? materials[0])
      const list = new Uint32Array(Math.floor(Math.min(many, total - start) / 3) * 3)
      for (let i = 0; i < list.length; i += 3) for (let k = 0; k < 3; k++) list[i + k] = base + corner(start + i + (flip ? [0, 2, 1][k] : k))
      byLook.set(name, [...(byLook.get(name) ?? []), list])
    }
    base += position.count
  }
  const { marks, tags, quads, crease } = heldIn(found, count)
  const index = new Uint32Array([...byLook.values()].flat().reduce((sum, list) => sum + list.length, 0))
  if (lost && !index.length) throw new Error('its corners are no numbers: there is nothing to draw')
  const runs = []
  let start = 0
  for (const [material, lists] of byLook) {
    const from = start
    for (const list of lists) {
      index.set(list, start)
      start += list.length
    }
    runs.push({ start: from, count: start - from, material })
  }
  return { positions, normals, uvs, index, runs, looks, ...(colours ? { colours } : {}), ...(marks ? { marks } : {}), ...(tags && !lost ? { tags } : {}), ...(quads && !lost ? { quads } : {}), ...(crease === undefined ? {} : { crease }), ...(flesh ? { flesh: fleshOf(found, count, flesh) } : {}), open: Object.values(looks).some((look) => look.both), parts: file.parts.map((one) => one.name), ...(lost ? { note: `${lost.toLocaleString('en')} of its triangles ${lost === 1 ? 'is' : 'are'} left out: they have corners that are no numbers` } : {}) }
}

// heldIn is what a body that was frozen (out/glb.js) says of its points and faces: { marks, tags, quads, crease }, where all that was
// found is that one.
function heldIn(found, count) {
  const { marks, tags, quads, crease, triangles } = found[0].held
  if (!Array.isArray(marks) || !triangles || found.some(({ held }) => held.triangles !== triangles)) return {}
  if (found.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? geometry.attributes.position.count) / 3, 0) !== triangles) return {}
  const own = {}
  marks.forEach((name, i) => {
    own[name] = new Float32Array(count)
    let base = 0
    for (const { geometry: { attributes } } of found) {
      const values = attributes[`_mark_${i}`]
      for (let k = 0; values && k < values.count; k++) own[name][base + k] = values.getX(k)
      base += attributes.position.count
    }
  })
  // Another program, or a hand, may have written what is no such range: that is left out.
  const ranges = (list) => (Array.isArray(list) ? list.filter((one) => Array.isArray(one) && one.length === 2 && one.every((n) => Number.isInteger(n) && n >= 0) && one[0] + one[1] <= triangles) : [])
  const named = Object.entries(tags && typeof tags === 'object' ? tags : {}).flatMap(([name, list]) => (ranges(list).length ? [[name, ranges(list)]] : []))
  const fours = ranges(quads)
  return { ...(marks.length ? { marks: own } : {}), ...(named.length ? { tags: Object.fromEntries(named) } : {}), ...(fours.length ? { quads: fours } : {}), ...(typeof crease === 'number' ? { crease } : {}) }
}

// paintOf is what bodies of a file are made of, as a material of a scene: { name, look, pictures }, pictures being those that
// belong in it, by the field that takes each. Or null: for several, for colours at their corners, and for one that has more
// to it than doc/looks.js can say.
export function paintOf(file, meshes) {
  const [material, ...others] = new Set(meshes.flatMap((mesh) => mesh.material))
  if (!material || others.length || meshes.some(({ geometry }) => geometry.attributes.color)) return null
  file.paints ??= new Map()
  if (!file.paints.has(material)) file.paints.set(material, saidOf(material, file.images))
  const said = file.paints.get(material)
  const name = material.name?.trim() || 'Material'
  // Model writes what is made of nothing as Plain: it is made of nothing again.
  return said && (name !== 'Plain' || Object.keys(said.look).length || said.pictures) ? { name, ...said } : null
}

// What three.js knows of a surface and we have no word for has to be as it is anyway.
const UNSAID = { retroreflectivity: 0 }
const SLOTS = { map: 'map', normalMap: 'normalMap', roughnessMap: 'roughnessMap', metalnessMap: 'metalnessMap', aoMap: 'occlusionMap', emissiveMap: 'emissiveMap' } // what three.js calls a picture, and we
const REPEATS = 1000 // how three.js says that a picture goes on beside itself

// saidOf is a material of three.js in the fields of doc/looks.js that are not as they are anyway: { look, pictures }, or
// null where they do not say all of it. world.js draws it from them as it draws the material itself.
function saidOf(material, images) {
  const textures = Object.entries(material).filter(([, value]) => value?.isTexture)
  if (material.alphaTest > material.opacity) return null
  if (textures.some(([slot, one]) => !SLOTS[slot] || !images.has(one) || !PICTURES[images.get(one).mime] || one.wrapS !== REPEATS || one.wrapT !== REPEATS || one.channel)) return null
  // Where it is clear a picture says it, but not that it is so by halves.
  if (material.transparent && material.map && !material.alphaTest && !(material.opacity < 1)) return null
  if (new Set(textures.map(([, one]) => JSON.stringify(laidOf(one)))).size > 1) return null
  const { three, both: _, map: __, maps: ___, own: ____, ...look } = lookOf(material, images)
  if (three && Object.entries(UNSAID).some(([key, of]) => (three[key] ?? of) !== of)) return null
  if (three?.iridescence && Math.abs((three.iridescenceIOR ?? 1.3) - 1.3) > 0.01) return null
  if (look.sheen) {
    // Ours is a part of a lighter kind of its colour, unless it says one.
    const rim = material.color.clone().multiplyScalar(0.6).addScalar(0.3)
    const parts = ['r', 'g', 'b'].map((c) => (three.sheenColor[c] * three.sheen) / rim[c])
    if (Math.max(...parts) - Math.min(...parts) < 0.01 && parts[1] <= 1) {
      look.sheen = parts[1]
      delete look.sheenColor
    }
  }
  const out = {}
  for (const [key, { kind, of, min = 0, max = kind === 'part' ? 1 : Infinity }] of Object.entries(MATERIAL)) {
    const value = typeof look[key] === 'number' ? round(look[key], 4) : look[key]
    if (typeof value === 'number' && !(value >= min && value <= max)) return null
    if (value !== undefined && JSON.stringify(value) !== JSON.stringify(of)) out[key] = value
  }
  if (material.map && out.color === '#ffffff') delete out.color // as it is with a picture
  if (material.emissiveMap && out.emissive === '#ffffff') delete out.emissive
  return { look: out, ...(textures.length ? { pictures: Object.fromEntries(textures.map(([slot, one]) => [SLOTS[slot], images.get(one)])) } : {}) }
}

// PICTURES are the kinds of pictures that a material takes from the project, by what a file calls them.
export const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

// laidOf is how a picture of a file lies on a body: { repeat, offset, turn }, only what is not so anyway. Those of a file
// begin at the top, and ours at the foot.
function laidOf(texture) {
  return (texture.userData.laid ??= (() => {
    const { repeat, offset, rotation } = texture
    const turn = -rotation
    const at = [offset.x - Math.sin(turn) * repeat.y, 1 - Math.cos(turn) * repeat.y - offset.y].map((n) => round(n, 5) || 0)
    return { ...(repeat.x === 1 && repeat.y === 1 ? {} : { repeat: [round(repeat.x, 5), round(repeat.y, 5)] }), ...(at.some((n) => n) ? { offset: at } : {}), ...(turn ? { turn: round((turn * 180) / Math.PI, 3) } : {}) }
  })())
}

// goingThrough is the light that a file lets through thin parts, which three.js does not draw, as what out/glb.js made it of.
function goingThrough({ diffuseTransmissionFactor: part = 0, diffuseTransmissionColorFactor: [r, g, b] = [1, 1, 1] } = {}) {
  return part > 0 ? { scattering: Math.min(1, round(part / THROUGH, 3)), scatterColor: hexOf(new Color().setRGB(r, g, b).getHex()) } : {}
}

// lookOf is a material of three.js as ours: its numbers, and its pictures as they came.
function lookOf(material, images) {
  if (!material?.color) return {}
  const picture = (texture) => (texture ? images.get(texture) : undefined)
  const look = {
    color: hexOf(material.color.getHex()),
    metalness: material.metalness ?? 0,
    roughness: material.roughness ?? 0.62,
    emissive: hexOf(material.emissive?.getHex() ?? 0),
    emissiveIntensity: material.emissiveIntensity ?? 1,
    opacity: material.transparent ? material.opacity : 1,
    transmission: material.transmission ?? 0,
    ior: material.ior ?? 1.5,
    thickness: material.thickness ?? 0,
    clearcoat: material.clearcoat ?? 0,
    ...(material.clearcoat ? { clearcoatRoughness: material.clearcoatRoughness } : {}),
    ...(material.sheen && material.sheenColor.getHex() ? { sheen: material.sheen, sheenColor: hexOf(material.sheenColor.getHex()), sheenRoughness: material.sheenRoughness } : { sheen: 0 }),
    ...(material.isMeshPhysicalMaterial ? { specularIntensity: material.specularIntensity, specularColor: hexOf(material.specularColor.getHex()) } : {}),
    ...(material.iridescence ? { iridescence: material.iridescence, iridescenceThickness: material.iridescenceThicknessMaximum } : {}),
    ...(material.anisotropy ? { anisotropy: material.anisotropy, anisotropyRotation: (material.anisotropyRotation * 180) / Math.PI } : {}),
    ...(material.attenuationDistance && material.attenuationDistance !== Infinity ? { attenuationDistance: material.attenuationDistance, attenuationColor: hexOf(material.attenuationColor.getHex()) } : {}),
    ...(material.dispersion ? { dispersion: material.dispersion } : {}),
    ...(material.alphaTest ? { cutout: material.alphaTest } : {}),
    ...goingThrough(material.userData.gltfExtensions?.KHR_materials_diffuse_transmission),
    ...(material.normalMap && material.normalScale.x !== 1 ? { normalScale: material.normalScale.x } : {}),
    ...laidOf([material.map, material.normalMap, material.roughnessMap, material.emissiveMap].find(Boolean) ?? { userData: { laid: {} } }),
    map: picture(material.map) ?? null,
    both: material.side === 2,
    ...(material.userData.own === true ? { own: true } : {}), // see frozenOf in out/glb.js
  }
  const others = { normal: picture(material.normalMap), rough: picture(material.roughnessMap ?? material.metalnessMap), shade: picture(material.aoMap), glow: picture(material.emissiveMap) }
  if (Object.values(others).some(Boolean)) look.maps = Object.fromEntries(Object.entries(others).filter(([, one]) => one))
  // The one it came as draws all of it, also what is not said here. Its pictures begin at the top, ours at the foot, so
  // each of them is turned over where it lies.
  if (material.isMeshStandardMaterial) {
    for (const map of picturesOn(material)) {
      if (map.userData.turned) continue
      map.userData.turned = true
      map.anisotropy = 8 // so that it stays sharp where it is seen from the side
      map.offset.x += map.repeat.x * Math.sin(map.rotation)
      map.offset.y += map.repeat.y * Math.cos(map.rotation)
      map.repeat.y *= -1
      map.rotation *= -1
      map.needsUpdate = true
    }
    // Where a file says itself which way its bumps lie at each corner, three.js goes by that, and by the picture where it says
    // nothing: then the green goes the other way. A mesh of Model never says it, so the bumps would be lit from the wrong side.
    for (const scale of [material.normalScale, material.clearcoatNormalScale]) if (scale && scale.x * scale.y > 0) scale.y *= -1
    look.three = material
  }
  return look
}
