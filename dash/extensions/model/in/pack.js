// pack.js: a 3D model with all that belongs to it. A .gltf is a document that names its numbers (.bin) and its pictures,
// which lie beside it, and a .glb has them in it. Here a document has them with it, as `bytes` of its buffers, wherever
// they came from, and can be written as a .glb.
import { folderOf } from '../doc/library.js'

const [GLTF, JSON_, BIN] = [0x46546c67, 0x4e4f534a, 0x004e4942] // the words that a .glb and its two parts begin with
const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' }

export const kindOfFile = (path) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()
export const mimeOf = (path) => MIMES[kindOfFile(path)] ?? 'image/png'

// besideOf is where something lies that a file names by the way from its own folder.
export function besideOf(file, name) {
  const out = []
  for (const part of `${folderOf(file)}/${name.replaceAll('\\', '/')}`.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

// opened is the document of a .glb or of a .gltf, whichever the bytes are. The numbers in a .glb are with it already.
export function opened(bytes) {
  const words = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (words.getUint32(0, true) !== GLTF) return JSON.parse(new TextDecoder().decode(bytes))
  if (words.getUint32(4, true) < 2) throw new Error('it is of the first glTF, which nothing writes any more')
  let doc
  for (let at = 12; at < words.getUint32(8, true); at += 8 + words.getUint32(at, true)) {
    const part = bytes.subarray(at + 8, at + 8 + words.getUint32(at, true))
    if (words.getUint32(at + 4, true) === JSON_) doc = JSON.parse(new TextDecoder().decode(part))
    else if (words.getUint32(at + 4, true) === BIN && doc.buffers?.[0] && !doc.buffers[0].uri) doc.buffers[0].bytes = part
  }
  return doc
}

// gathered has a document take in what it names and has not with it. beside(path) gives the bytes of a file: its error is
// of the kind unavailable where there is none, or says itself what to do, as lost. Without its numbers nothing can be read;
// pictures that cannot be read are taken off its materials, and told in left.
export async function gathered(doc, path, beside, left) {
  const read = (uri) => (uri.startsWith('data:') ? dataOf(uri) : beside(besideOf(path, plain(uri))))
  for (const buffer of doc.buffers ?? []) {
    const { uri } = buffer
    if (!uri) continue
    try {
      buffer.bytes = await read(uri)
    } catch (error) {
      const why = error.lost ?? `${error.kind === 'unavailable' ? 'is not there: add it' : `cannot be read (${error.message}): mend it`}, or save the model as one .glb file`
      throw Object.assign(new Error(`${path} needs ${called(uri, 'the numbers that are written in it')}, which ${why}`, { cause: error }), { folder: !!error.lost })
    }
    delete buffer.uri
  }
  const lost = new Set()
  for (const [i, image] of (doc.images ?? []).entries()) {
    const { uri } = image
    if (!uri) continue
    try {
      taken(doc, image, await read(uri), uri.startsWith('data:') ? uri.slice(5, uri.search(/[;,]/)) : mimeOf(uri))
    } catch {
      lost.add(i)
      left.push(`the picture ${called(uri, 'that is written in it')}`)
    }
  }
  if (lost.size) bare(doc, lost)
  return doc
}

// taken puts the bytes of a picture into a document.
export function taken(doc, image, bytes, mime) {
  const buffer = (doc.buffers ??= []).push({ byteLength: bytes.length, bytes }) - 1
  image.bufferView = (doc.bufferViews ??= []).push({ buffer, byteLength: bytes.length }) - 1
  image.mimeType ??= mime
  delete image.uri
}

// bare takes pictures that are lost off a document's materials.
function bare(doc, lost) {
  const from = ({ source, extensions = {} }) => [source, ...Object.values(extensions).map((one) => one.source)].filter((one) => one !== undefined)
  const gone = new Set((doc.textures ?? []).flatMap((texture, i) => (from(texture).every((one) => lost.has(one)) ? [i] : [])))
  const look = (one) => {
    for (const [key, value] of Object.entries(one)) {
      if (key.endsWith('Texture') && gone.has(value?.index)) delete one[key]
      else if (value && typeof value === 'object') look(value)
    }
  }
  look(doc.materials ?? [])
}

// packed is a document as a .glb.
export function packed(doc) {
  // All that it has with it lies in one buffer from here on, so what lay in one of them lies further on. One without bytes
  // only says how much room something takes that is packed smaller elsewhere.
  const parts = []
  const rest = []
  let size = 0
  const places = (doc.buffers ?? []).map(({ bytes, ...buffer }) => {
    if (!bytes) return { buffer: rest.push(buffer), start: 0 }
    const start = size
    parts.push([start, bytes])
    size += Math.ceil(bytes.length / 4) * 4
    return { buffer: 0, start }
  })
  const moved = (one) => (places[one.buffer] ? { ...one, buffer: places[one.buffer].buffer, byteOffset: (one.byteOffset ?? 0) + places[one.buffer].start } : one)
  const views = (doc.bufferViews ?? []).map((view) => ({
    ...moved(view),
    ...(view.extensions ? { extensions: Object.fromEntries(Object.entries(view.extensions).map(([name, one]) => [name, moved(one)])) } : {}),
  }))
  const json = new TextEncoder().encode(JSON.stringify({ ...doc, buffers: size ? [{ byteLength: size }, ...rest] : undefined, bufferViews: views.length ? views : undefined }))
  const long = Math.ceil(json.length / 4) * 4
  const out = new Uint8Array(20 + long + (size ? 8 + size : 0))
  const words = new DataView(out.buffer)
  const say = (at, ...list) => list.forEach((n, i) => words.setUint32(at + i * 4, n, true))
  say(0, GLTF, 2, out.length, long, JSON_)
  out.fill(32, 20, 20 + long)
  out.set(json, 20)
  if (size) say(20 + long, size, BIN)
  for (const [start, bytes] of parts) out.set(bytes, 28 + long + start)
  return out
}

// called is how a person is told of what a .gltf names: as it is written there, or in words where all of it is.
const called = (uri, words) => (uri.startsWith('data:') ? words : plain(uri).replace(/^(\.\/)+/, ''))

// plain is a name as a .gltf writes it, without its signs for blanks and the like.
function plain(uri) {
  try {
    return decodeURIComponent(uri)
  } catch {
    return uri
  }
}

function dataOf(uri) {
  const at = uri.indexOf(',')
  const text = uri.slice(at + 1)
  return uri.slice(0, at).endsWith(';base64') ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(text))
}
