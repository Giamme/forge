// draco.js: unpacks bodies that were packed with Draco, as Blender and many tools for the web do it to make a .glb small.
// Its decoder is in vendor/draco.wasm.
import Decoder from '../vendor/draco.js'

// What the numbers of a corner are, by the array that holds them.
const KINDS = {
  Float32Array: [Float32Array, 'DT_FLOAT32'],
  Int8Array: [Int8Array, 'DT_INT8'],
  Int16Array: [Int16Array, 'DT_INT16'],
  Uint8Array: [Uint8Array, 'DT_UINT8'],
  Uint16Array: [Uint16Array, 'DT_UINT16'],
  Uint32Array: [Uint32Array, 'DT_UINT32'],
}

let ready = null
const start = async () => Decoder({ wasmBinary: await (await fetch(new URL('../vendor/draco.wasm', import.meta.url))).arrayBuffer() })

// unpacked takes the packed bytes of one body, the number that each of its attributes has in there (ids) and the array that
// each goes into (types), both by three.js's names for them. What it made is { index, numbers: { position: [array, 3], … } }.
export async function unpacked({ bytes, ids, types }) {
  const draco = await (ready ??= start())
  const own = []
  const make = (kind) => {
    const one = new draco[kind]()
    own.push(one)
    return one
  }
  // read has the decoder write into memory of its own, and answers a copy of that.
  const read = (Kind, length, write) => {
    const size = length * Kind.BYTES_PER_ELEMENT
    const at = draco._malloc(size)
    try {
      write(size, at)
      return new Kind(draco.HEAPU8.buffer, at, length).slice()
    } finally {
      draco._free(at)
    }
  }
  try {
    const [reader, body, packed] = [make('Decoder'), make('Mesh'), new Int8Array(bytes)]
    if (!reader.DecodeArrayToMesh(packed, packed.length, body).ok()) throw new Error('one of its bodies is packed with Draco, and not all of it is there')
    const numbers = {}
    for (const [name, id] of Object.entries(ids)) {
      const [Kind, kind] = KINDS[types[name]] ?? KINDS.Float32Array
      const attribute = reader.GetAttributeByUniqueId(body, id)
      const many = attribute.num_components()
      numbers[name] = [read(Kind, body.num_points() * many, (size, at) => reader.GetAttributeDataArrayForAllPoints(body, attribute, draco[kind], size, at)), many]
    }
    const index = read(Uint32Array, body.num_faces() * 3, (size, at) => reader.GetTrianglesUInt32Array(body, size, at))
    return { made: { index, numbers }, memory: [index, ...Object.values(numbers).map(([array]) => array)].map(({ buffer }) => buffer) }
  } finally {
    for (const one of own) draco.destroy(one)
  }
}
