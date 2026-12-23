// files.js: 3D files of others: .glb, .gltf and .obj. One is read once and gives a mesh of all that is in it, or of
// one part by its name, with the materials it brings. Its movements, bones and lights are left out.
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
  }

  // open reads a file: { three, parts }, or the promise of it.
  open(path) {
    if (!this.files.has(path)) {
      const file = this.bytesOf(path).then((bytes) => readFile(bytes, path, this.bytesOf))
      file.catch(() => this.files.delete(path)) // it may be there the next time
      this.files.set(path, file)
    }
    return this.files.get(path)
  }

  // forget lets go of a file that changed.
  forget = (path) => this.files.delete(path)

  // load is a file, or one part of it, as a mesh: see meshOf.
  async load(path, part = null) {
    const file = await this.open(path)
    file.meshes ??= new Map()
    if (!file.meshes.has(part)) file.meshes.set(part, meshOf(file, part))
    return file.meshes.get(part)
  }
}

// readFile reads the bytes of a file. beside(path) gives those of a file that it names.
export async function readFile(bytes, path, beside) {
  const kind = kindOfFile(path)
  if (!KINDS.includes(kind)) throw new Error(`${path} is no 3D file: Model reads .glb, .gltf and .obj`)
  if (kind === 'obj') return { three: new OBJLoader().parse(new TextDecoder().decode(bytes)), images: new Map() }
  let whole = bytes
  if (kind === 'gltf') whole = await complete(new TextDecoder().decode(bytes), path, beside)
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  let gltf
  try {
    gltf = await loader.parseAsync(typeof whole === 'string' ? whole : whole.slice().buffer, '')
  } catch (error) {
    throw new Error(/draco/i.test(error.message) ? `${path} is packed with Draco, which Model does not read: save it without` : `${path} does not read: ${error.message}`, { cause: error })
  }
  gltf.scene.updateMatrixWorld(true)
  return { three: gltf.scene, images: await imagesOf(gltf.parser) }
}

// complete puts into a .gltf what lies beside it: its numbers and its pictures.
async function complete(text, path, beside) {
  const doc = JSON.parse(text)
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''
  for (const one of [...(doc.buffers ?? []), ...(doc.images ?? [])]) {
    if (!one.uri || one.uri.startsWith('data:')) continue
    const name = tidyPath(folder + decodeURIComponent(one.uri))
    let bytes
    try {
      bytes = await beside(name)
    } catch (error) {
      throw new Error(`${path} needs ${name}, which cannot be read (${error.message}): save the model as one .glb file`, { cause: error })
    }
    one.uri = `data:${one.mimeType ?? 'application/octet-stream'};base64,${base64(bytes)}`
  }
  return JSON.stringify(doc)
}

export const tidyPath = (path) => {
  const out = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

export function base64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768))
  return btoa(text)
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
    let bytes
    if (image.bufferView !== undefined) bytes = new Uint8Array(await parser.getDependency('bufferView', image.bufferView)).slice()
    else if (image.uri?.startsWith('data:')) bytes = Uint8Array.from(atob(image.uri.slice(image.uri.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    if (bytes) images.set(texture, { name: image.name || `picture ${at + 1}`, mime: image.mimeType ?? image.uri?.slice(5, image.uri.indexOf(';')), bytes })
  }
  return images
}

// The loader writes names anew that have a space or a dot; the file's own is kept beside.
const nameOf = (node) => String(node.userData?.name ?? node.name ?? '').trim()

// isHelp says whether a node only holds the place of one copy, or its body turned, as our own .glb files have it (out/glb.js).
const isHelp = (node) => (node.children.length === 1 && nameOf(node) === `${nameOf(node.children[0])} place`) || (Boolean(node.parent) && nameOf(node) === `${nameOf(node.parent)} turned`)

// partsOf lists what a file is made of, by the names it gives: [{ name, depth, meshes, node }].
export function partsOf({ three }) {
  const parts = []
  const used = new Set()
  const go = (node, depth) => {
    const own = nameOf(node)
    let name = own
    const named = Boolean(name) && node !== three && !isHelp(node)
    if (named) {
      for (let i = 2; used.has(name); i++) name = `${own} ${i}`
      used.add(name)
      let meshes = 0
      node.traverse((one) => void (one.isMesh && meshes++))
      if (meshes) parts.push({ name, depth, meshes, node, own: Boolean(node.isMesh) || node.children.some((one) => one.isMesh && (!nameOf(one) || isHelp(one))) })
    }
    for (const child of node.children) go(child, depth + (named ? 1 : 0))
  }
  go(three, 0)
  return parts
}

// meshOf makes one mesh of a file, or of a part of it, in its own place: { positions, normals, uvs, index, runs, looks,
// open }. looks are its materials by name, as doc/looks.js has them; `three` in one is how three.js draws it.
export function meshOf(file, part = null) {
  let root = file.three
  if (part) {
    root = partsOf(file).find((one) => one.name === part)?.node
    if (!root) throw new Error(`there is no part called ${part} in the file: it has ${partsOf(file).map((one) => one.name).slice(0, 40).join(', ') || 'no names'}`)
  }
  root.updateWorldMatrix(true, true)
  const back = root === file.three ? null : root.matrixWorld.clone().invert()
  const found = []
  let count = 0
  root.traverse((one) => {
    if (!one.isMesh || !one.geometry.attributes.position) return
    let { geometry } = one
    if (!geometry.attributes.normal) {
      geometry = geometry.index ? geometry : mergeVertices(geometry)
      geometry.computeVertexNormals()
    }
    count += geometry.attributes.position.count
    found.push({ geometry, matrix: back ? one.matrixWorld.clone().premultiply(back) : one.matrixWorld, materials: [one.material].flat() })
  })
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
  return { positions, normals, uvs, index, runs, looks, ...(colours ? { colours } : {}), open: Object.values(looks).some((look) => look.both) }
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
