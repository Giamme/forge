// files.js: 3D files of others: .glb, .gltf and .obj. One is read once and gives a mesh of all that is in it, or of
// one part by its name, with the materials it brings. apart.js makes objects of its parts, and clips of its movements.
import { hexOf } from '../doc/fields.js'
import { determinant } from '../geo/vec.js'
import { GLTFLoader, MeshoptDecoder, OBJLoader, Vector3, mergeVertices } from '../vendor/three.js'

export const KINDS = ['glb', 'gltf', 'obj']
export const kindOfFile = (path) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()

const MOST = 3_000_000 // corners one file may have

// Shelf keeps the files that were read. bytesOf(path) gives a file's bytes, or throws what is wrong.
export class Shelf {
  constructor(bytesOf) {
    this.bytesOf = bytesOf
    this.files = new Map()
    this.there = new Map() // those that were read
  }

  // open reads a file, once: see readFile.
  open(path) {
    if (!this.files.has(path)) {
      const file = this.bytesOf(path).then((bytes) => readFile(bytes, path, this.bytesOf))
      this.files.set(path, file)
      file.then(
        (made) => this.files.get(path) === file && this.there.set(path, made),
        () => this.files.get(path) === file && this.files.delete(path), // it may be there the next time
      )
    }
    return this.files.get(path)
  }

  // known is a file that was read already, or null.
  known = (path) => this.there.get(path) ?? null

  // forget lets go of a file that changed.
  forget(path) {
    this.files.delete(path)
    this.there.delete(path)
  }

  // load is a file, or one part of it, as a mesh: see meshOf.
  async load(path, part = null, alone = false) {
    const file = await this.open(path)
    file.meshes ??= new Map()
    const key = `${alone ? 'alone' : 'whole'} ${part ?? ''}`
    if (!file.meshes.has(key)) file.meshes.set(key, meshOf(file, part, alone))
    return file.meshes.get(key)
  }
}

// isThing says whether a size is one that a thing can have, in metres: files come in every unit.
export const isThing = (size) => size > 0.005 && size < 200

// readFile reads the bytes of a file: { three, images, clips, shares }: what is in it as three.js has it, the pictures of
// its materials, its movements, and the bodies in it that are no parts by themselves. beside(path) gives the bytes of a
// file that it names.
export async function readFile(bytes, path, beside) {
  const kind = kindOfFile(path)
  if (!KINDS.includes(kind)) throw new Error(`${path} is no 3D file: Model reads .glb, .gltf and .obj`)
  if (kind === 'obj') return { three: new OBJLoader().parse(new TextDecoder().decode(bytes)), images: new Map(), clips: [], shares: new Set() }
  const whole = kind === 'gltf' ? await together(new TextDecoder().decode(bytes), path, beside) : bytes
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  let gltf
  try {
    gltf = await loader.parseAsync(whole.slice().buffer, '')
  } catch (error) {
    throw new Error(/draco/i.test(error.message) ? `${path} is packed with Draco, which Model does not read: save it without` : `${path} does not read: ${error.message}`, { cause: error })
  }
  gltf.scene.updateMatrixWorld(true)
  const { associations, json } = gltf.parser
  // One that has several materials comes as a body for each of them.
  const shares = new Set()
  for (const [one, { nodes, meshes }] of associations) {
    if (nodes === undefined) one.isMesh && shares.add(one)
    // A node without a name goes by that of its mesh.
    else one.userData.name ??= json.meshes?.[meshes]?.name ?? ''
  }
  return { three: gltf.scene, images: await imagesOf(gltf.parser), clips: gltf.animations, shares }
}

// together makes a .glb of a .gltf: its text and all that it names, its numbers and its pictures, in one.
async function together(text, path, beside) {
  const doc = JSON.parse(text)
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  const read = async (uri) => {
    if (uri.startsWith('data:')) return dataOf(uri)
    const name = tidyPath(folder + decodeURIComponent(uri))
    try {
      return await beside(name)
    } catch (error) {
      throw new Error(`${path} needs ${name}, which cannot be read (${error.message}): save the model as one .glb file`, { cause: error })
    }
  }
  const parts = []
  let size = 0
  // put adds bytes and says where they begin: at a multiple of four, as the format wants it.
  const put = (bytes) => {
    const at = size
    const filled = new Uint8Array(Math.ceil(bytes.length / 4) * 4)
    filled.set(bytes)
    parts.push(filled)
    size += filled.length
    return at
  }
  // All its buffers are one from here on, so what lies in one of them lies further on.
  const starts = []
  for (const { uri } of doc.buffers ?? []) starts.push(uri ? put(await read(uri)) : 0)
  const views = (doc.bufferViews ??= [])
  const lies = (one) => Object.assign(one, { buffer: 0, byteOffset: (one.byteOffset ?? 0) + (starts[one.buffer] ?? 0) })
  for (const view of views) for (const one of [view, ...Object.values(view.extensions ?? {})]) if (one.buffer !== undefined) lies(one)
  for (const image of doc.images ?? []) {
    const { uri } = image
    if (!uri) continue
    const bytes = await read(uri)
    image.mimeType ??= uri.startsWith('data:') ? uri.slice(5, uri.search(/[;,]/)) : (MIMES[kindOfFile(uri)] ?? 'image/png')
    image.bufferView = views.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length }) - 1
    delete image.uri
  }
  if (size) doc.buffers = [{ byteLength: size }]
  if (!views.length) delete doc.bufferViews

  const json = new TextEncoder().encode(JSON.stringify(doc))
  const long = Math.ceil(json.length / 4) * 4
  const out = new Uint8Array(20 + long + (size ? 8 + size : 0))
  const words = new DataView(out.buffer)
  const say = (at, ...list) => list.forEach((n, i) => words.setUint32(at + i * 4, n, true))
  say(0, 0x46546c67, 2, out.length, long, 0x4e4f534a)
  out.fill(32, 20, 20 + long)
  out.set(json, 20)
  if (size) say(20 + long, size, 0x004e4942)
  let at = 28 + long
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' }

function dataOf(uri) {
  const at = uri.indexOf(',')
  const text = uri.slice(at + 1)
  return uri.slice(0, at).endsWith(';base64') ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(text))
}

const tidyPath = (path) => {
  const out = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

// imagesOf are the pictures of a .glb as they lie in it, by the texture that three.js made of each.
async function imagesOf(parser) {
  const { json } = parser
  const images = new Map()
  for (const [texture, { textures }] of parser.associations) {
    if (textures === undefined || !texture.isTexture) continue
    const { source, extensions } = json.textures[textures]
    const at = source ?? extensions?.EXT_texture_webp?.source
    const image = json.images?.[at]
    if (!image) continue
    const bytes = image.uri ? dataOf(image.uri) : new Uint8Array(await parser.getDependency('bufferView', image.bufferView)).slice()
    images.set(texture, { name: image.name || `picture ${at + 1}`, mime: image.mimeType ?? image.uri.slice(5, image.uri.search(/[;,]/)), bytes })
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
// open, parts }. alone leaves out the parts that lie in it. looks are its materials by name, as doc/looks.js has them;
// `three` in one is how three.js draws it. parts are the names of all parts of the file.
export function meshOf(file, part = null, alone = false) {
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
  const go = (one) => {
    if (others.has(one)) return
    if (one.isMesh && one.geometry.attributes.position) {
      let { geometry } = one
      if (!geometry.attributes.normal) {
        geometry = geometry.index ? geometry : mergeVertices(geometry)
        geometry.computeVertexNormals()
      }
      count += geometry.attributes.position.count
      found.push({ geometry, matrix: back ? one.matrixWorld.clone().premultiply(back) : one.matrixWorld, materials: [one.material].flat() })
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
    for (let i = 0; i < position.count; i++) {
      if (colours) for (let k = 0; k < 3; k++) colours[(base + i) * 3 + k] = own[k] * (color ? color.getComponent(i, k) : 1)
      at.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(positions, (base + i) * 3)
      at.fromBufferAttribute(normal, i).transformDirection(matrix).toArray(normals, (base + i) * 3)
      if (uv) {
        uvs[(base + i) * 2] = uv.getX(i)
        uvs[(base + i) * 2 + 1] = 1 - uv.getY(i)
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
  const index = new Uint32Array([...byLook.values()].flat().reduce((sum, list) => sum + list.length, 0))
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
  return { positions, normals, uvs, index, runs, looks, ...(colours ? { colours } : {}), open: Object.values(looks).some((look) => look.both), parts: file.parts.map((one) => one.name) }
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
    sheen: material.sheen ?? 0,
    map: picture(material.map) ?? null,
    both: material.side === 2,
  }
  const others = { normal: picture(material.normalMap), rough: picture(material.roughnessMap ?? material.metalnessMap), shade: picture(material.aoMap), glow: picture(material.emissiveMap) }
  if (Object.values(others).some(Boolean)) look.maps = Object.fromEntries(Object.entries(others).filter(([, one]) => one))
  // The one it came as draws all of it, also what is not said here. Its pictures begin at the top, ours at the foot.
  if (material.isMeshStandardMaterial) {
    for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap, material.aoMap, material.emissiveMap]) {
      if (!map || map.userData.turned) continue
      map.userData.turned = true
      map.repeat.y *= -1
      map.offset.y = 1 - map.offset.y
      map.needsUpdate = true
    }
    look.three = material
  }
  return look
}
