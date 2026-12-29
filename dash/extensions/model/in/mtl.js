// mtl.js: what an .obj is made of. It lies in an .mtl file beside it, with pictures beside that one, and is told here as a
// .gltf tells its materials.
import { baseOf, stemOf } from '../doc/library.js'
import { PLAIN, linear, lit } from '../doc/looks.js'
import { besideOf, mimeOf, taken } from './pack.js'

const PICTURE = /\.(png|jpe?g|webp)$/i
const [STRONG, GLASS] = ['KHR_materials_emissive_strength', 'KHR_materials_transmission']
// Blender writes a few things its own way, and says in the first line that it was the one.
const BLENDER = /^# Blender\b/

// dressed gives the materials of an .obj's document (obj.js) what its .mtl files say of them. beside(path) gives the bytes
// of a file; what cannot be read is told in left.
export async function dressed({ doc, libraries }, path, beside, left) {
  const first = async (places) => {
    for (const place of new Set(places)) {
      try {
        return { place, bytes: await beside(place) }
      } catch {
        // The next place may have it.
      }
    }
    return null
  }

  // An .mtl is where the .obj says, or beside it under that name or its own: one of the two may have another name since.
  const own = `${stemOf(path)}.mtl`
  const named = [...new Set(libraries.flatMap((one) => one.replaceAll('"', '').split(/(?<=\.mtl)\s+/i)))]
  const said = new Map()
  for (const name of named.length ? named : doc.materials.some((one) => one.name) ? [own] : []) {
    const got = await first([name, bareOf(name), own].map((one) => besideOf(path, one)))
    if (got) {
      const text = new TextDecoder().decode(got.bytes)
      for (const one of paintsOf(text)) said.set(one.newmtl, { ...one, place: got.place, blender: BLENDER.test(text) })
    } else if (named.length) left.push(`the colours of ${bareOf(name)}`)
  }

  // picture puts one into the document, once, and answers how a material names it.
  const known = new Map()
  const picture = async (words, place) => {
    if (!words) return null
    const at = besideOf(place, fileOf(words))
    if (!known.has(at)) {
      const got = PICTURE.test(at) ? await first([at, ...['', 'textures/'].map((folder) => besideOf(place, folder + baseOf(at)))]) : null
      if (got) {
        const image = { name: stemOf(got.place) }
        taken(doc, image, got.bytes, mimeOf(got.place))
        known.set(at, { index: (doc.textures ??= []).push({ source: (doc.images ??= []).push(image) - 1 }) - 1 })
      } else {
        known.set(at, null)
        left.push(`the picture ${baseOf(at)}`)
      }
    }
    return known.get(at)
  }

  for (const [i, { name, coloured }] of doc.materials.entries()) {
    const { place, ...one } = said.get(name) ?? {}
    const colour = await picture(one.map_kd, place)
    const glow = await picture(one.map_ke, place)
    // How sharp a shine is lies the other way round than how rough a surface is, but Blender has the second in it.
    const rough = await picture(one.map_pr ?? (one.blender && one.map_ns), place)
    const turns = one.norm ?? [one.map_bump ?? one.bump].find((words) => words && (one.blender || isTurned(words)))
    const bumps = await picture(turns, place)
    const [scale = 1] = before(turns, 'bm')
    if (colour) laid(doc, i, one.map_kd)
    const cut = !!one.map_d && fileOf(one.map_d) === fileOf(one.map_kd ?? '')
    doc.materials[i] = materialOf(name, one, { colour, glow, rough, bumps: bumps && { ...bumps, scale }, cut, coloured })
  }
  const used = new Set(doc.materials.flatMap((one) => Object.keys(one.extensions ?? {})))
  if (used.size) doc.extensionsUsed = [...used]
  return doc
}

// bareOf is the name of a file without the way to it, which is often one on somebody else's disk.
const bareOf = (name) => baseOf(name.replaceAll('\\', '/'))

// paintsOf reads the text of an .mtl: a list of its materials, each with its lines by their first word in small letters.
function paintsOf(text) {
  const all = []
  for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const [, word, rest] = /^\s*([^\s#]\S*)\s*(.*?)\s*$/.exec(line) ?? []
    if (word?.toLowerCase() === 'newmtl') all.push({})
    if (word && all.length) all.at(-1)[word.toLowerCase()] = rest
  }
  return all
}

// fileOf is the name of a picture without the words before it, which say how it lies: each begins with a dash and has its
// numbers after it, or a word.
const fileOf = (words) => words.replace(/^(-[a-z]+\s+((-?[\d.]+\s+)+|\w+\s+))*/i, '').replaceAll('"', '')

// before gives the numbers after one of those words.
const before = (words, key) => new RegExp(`(?:^|\\s)-${key}((?:\\s+-?[\\d.]+)+)`).exec(words)?.[1].trim().split(/\s+/).map(Number) ?? []

// A picture of bumps says how the surface turns, or how high it is. Only the first is something for us, and the name alone
// tells.
const isTurned = (words) => /norm|nrm|[-_. ]n(or)?\.\w+$/i.test(words)

// laid has the corners of what is made of a material lie where a picture is as large, and as far to the side, as it is said.
function laid(doc, material, words) {
  const [wide = 1, high = 1] = before(words, 's')
  const [aside = 0, up = 0] = before(words, 'o')
  if (wide === 1 && high === 1 && !aside && !up) return
  for (const { attributes, material: own } of doc.meshes.flatMap((mesh) => mesh.primitives)) {
    if (own !== material || attributes.TEXCOORD_0 === undefined) continue
    const { buffer, byteOffset, byteLength } = doc.bufferViews[doc.accessors[attributes.TEXCOORD_0].bufferView]
    const corners = new Float32Array(doc.buffers[buffer].bytes.buffer, byteOffset, byteLength / 4)
    for (let i = 0; i < corners.length; i += 2) {
      corners[i] = corners[i] * wide + aside
      corners[i + 1] = 1 - ((1 - corners[i + 1]) * high + up)
    }
  }
}

const numberOf = (text) => [parseFloat(text)].find(Number.isFinite)

// colourOf reads a colour: three numbers, or one for all three.
function colourOf(text = '') {
  const [r, g = r, b = r] = text.split(/\s+/).map((one) => parseFloat(one))
  return [r, g, b].every(Number.isFinite) ? [r, g, b].map((n) => Math.max(0, n)) : null
}

// materialOf is a material as a .gltf has it, of its lines in an .mtl. cut says that its picture has holes in it, and
// coloured that what is made of it has colours of its own.
function materialOf(name, one, { colour, glow, rough, bumps, cut, coloured }) {
  const [body, shine, glows, around] = [one.kd, one.ks, one.ke, one.ka].map(colourOf)
  // An older kind of drawing knew how sharp a shine is, and no metal. Blender writes both this way, and reads them so.
  const isBlack = (paint) => !!paint && !Math.max(...paint)
  const sharp = numberOf(one.ns)
  const metal = numberOf(one.pm) ?? (around && ['3', '6'].includes(one.illum) ? Math.min(1, around[0]) : 0)
  const roughness = numberOf(one.pr) ?? (isBlack(shine) ? 1 : sharp === undefined ? PLAIN.roughness : 1 - Math.sqrt(Math.min(1000, Math.max(0, sharp)) / 1000))
  // A metal has its colour in its shine, and some write it there alone. Blender's colours are the light that they give, and
  // those of others what a screen shows.
  const paint = metal && isBlack(body) ? shine : body
  const light = one.blender ? (n) => n : lit
  // Beside a picture a grey says nothing: programs write one there that nobody chose.
  const grey = !paint || Math.max(...paint) - Math.min(...paint) < 0.02
  const base = grey && (colour || coloured) ? [1, 1, 1] : (paint?.map((n) => light(Math.min(1, n))) ?? linear(PLAIN.color))
  // What could not be seen at all is glass, or was meant the other way round. Blender can say how clear a glass is, in a word
  // that others write of everything.
  const seen = numberOf(one.d) ?? 1 - (numberOf(one.tr) ?? 0)
  const opacity = seen > 0 ? Math.min(1, seen) : 1
  const clear = !(seen > 0) && ['4', '6', '7', '9'].includes(one.illum) ? 1 : one.blender ? Math.min(1, numberOf(one.tf) ?? 0) : 0
  const strength = Math.max(1, ...(glows ?? []))
  const extensions = { ...(strength > 1 ? { [STRONG]: { emissiveStrength: strength } } : {}), ...(clear ? { [GLASS]: { transmissionFactor: clear } } : {}) }
  return {
    name: name || 'Plain',
    doubleSided: true, // an .obj does not say which of its sides show
    pbrMetallicRoughness: {
      baseColorFactor: [...base, opacity],
      metallicFactor: metal,
      roughnessFactor: rough && !metal ? 1 : roughness,
      ...(colour ? { baseColorTexture: colour } : {}),
      ...(rough && !metal ? { metallicRoughnessTexture: rough } : {}),
    },
    ...(bumps ? { normalTexture: bumps } : {}),
    ...(glow ? { emissiveTexture: glow } : {}),
    ...(glows?.some(Boolean) ? { emissiveFactor: glows.map((n) => light(n / strength)) } : glow ? { emissiveFactor: [1, 1, 1] } : {}),
    ...(strength > 1 || clear ? { extensions } : {}),
    ...(opacity < 1 ? { alphaMode: 'BLEND' } : cut ? { alphaMode: 'MASK' } : {}),
  }
}
