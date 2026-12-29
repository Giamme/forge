// obj.js: an .obj as the document of a .gltf with its numbers in it (pack.js), so that whatever reads one of those reads
// this one too. A large one is read beside the page (aside.js). mtl.js says what it is made of.
import { OBJLoader } from '../vendor/three.js'

const LARGE = 1_000_000 // bytes from which on reading the text would hold up the page
const NUMBERS = { position: 'POSITION', normal: 'NORMAL', uv: 'TEXCOORD_0', color: 'COLOR_0' }
const FLOAT = 5126

// readObj reads the bytes of an .obj: see textOf. aside is what works beside the page.
export const readObj = async (bytes, aside) => (bytes.length > LARGE ? aside.ask('obj', { bytes }) : textOf({ bytes }).made)

// textOf reads the text, as work.js wants it: { doc, libraries }. doc has a body for each object of the file, in as many
// parts as it is made of materials. Of those it has the names, and whether what is made of them has colours of its own:
// { name, coloured }. libraries are the files that the rest of them is in.
export function textOf({ bytes }) {
  const { children, materialLibraries: libraries } = new OBJLoader().parse(new TextDecoder().decode(bytes))
  const doc = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: children.map((_, i) => i) }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] }
  const known = new Map()
  const look = (name, coloured) => {
    const key = `${coloured} ${name}`
    if (!known.has(key)) known.set(key, doc.materials.push({ name, coloured }) - 1)
    return known.get(key)
  }
  // There may be millions of numbers, so they stay where the reader put them.
  const put = (kind, numbers) => {
    // The pictures of an .obj begin at the foot, and those of a .gltf at the top.
    if (kind === 'uv') for (let i = 1; i < numbers.length; i += 2) numbers[i] = 1 - numbers[i]
    if (kind === 'normal') upright(numbers)
    return doc.buffers.push({ byteLength: numbers.byteLength, bytes: new Uint8Array(numbers.buffer) }) - 1
  }
  for (const [i, { name, isMesh, isPoints, geometry, material }] of children.entries()) {
    const { attributes, groups } = geometry
    const looks = [material].flat()
    const by = new Map() // a material -> the runs of corners that are made of it
    for (const { start, count, materialIndex } of looks.length > 1 ? groups : [{ start: 0, count: attributes.position.count, materialIndex: 0 }]) {
      const made = look(looks[materialIndex].name, 'color' in attributes)
      if (!by.has(made)) by.set(made, [])
      by.get(made).push([start, count])
    }
    // What is made of one lies together. A file that goes back and forth between some is laid anew.
    const runs = [...by.values()].flat()
    const kinds = Object.entries(attributes).map(([kind, { array, itemSize }]) => {
      const numbers = runs.length === by.size ? array : laid(array, itemSize, runs)
      return { kind, numbers, itemSize, buffer: put(kind, numbers) }
    })
    let start = 0
    const primitives = [...by].map(([made, own]) => {
      const count = own.reduce((sum, [, many]) => sum + many, 0)
      const accessor = ({ kind, numbers, itemSize, buffer }) => {
        const bufferView = doc.bufferViews.push({ buffer, byteOffset: start * itemSize * 4, byteLength: count * itemSize * 4 }) - 1
        const corners = kind === 'position' ? reach(numbers.subarray(start * 3, (start + count) * 3)) : {}
        return [NUMBERS[kind], doc.accessors.push({ bufferView, componentType: FLOAT, count, type: `VEC${itemSize}`, ...corners }) - 1]
      }
      const primitive = { attributes: Object.fromEntries(kinds.map(accessor)), material: made, mode: isMesh ? 4 : isPoints ? 0 : 1 }
      start += count
      return primitive
    })
    doc.nodes.push({ name, mesh: i })
    doc.meshes.push({ name, primitives })
  }
  return { made: { doc, libraries }, memory: doc.buffers.map((one) => one.bytes.buffer) }
}

// laid puts runs of corners one after the other.
function laid(numbers, size, runs) {
  const out = new Float32Array(numbers.length)
  let at = 0
  for (const [start, count] of runs) {
    out.set(numbers.subarray(start * size, (start + count) * size), at)
    at += count * size
  }
  return out
}

// upright makes every direction one long, as a .gltf has them. That of a side without any area points nowhere: up will do.
function upright(list) {
  for (let i = 0; i < list.length; i += 3) {
    const long = Math.sqrt(list[i] ** 2 + list[i + 1] ** 2 + list[i + 2] ** 2)
    const by = long > 0 ? 1 / long : 0
    list[i] *= by
    list[i + 1] = by ? list[i + 1] * by : 1
    list[i + 2] *= by
  }
}

// reach is how far corners reach, which a .gltf says of them. One that is no number is nowhere.
function reach(corners) {
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]] // prettier-ignore
  for (let k = 0; k < 3; k++) {
    for (let i = k; i < corners.length; i += 3) {
      if (corners[i] < min[k]) min[k] = corners[i]
      if (corners[i] > max[k]) max[k] = corners[i]
    }
  }
  return max.every((n, k) => n >= min[k] && Number.isFinite(n - min[k])) ? { min, max } : {}
}
