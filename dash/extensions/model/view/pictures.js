// pictures.js: the pictures that materials lie under: files of the project, what a 3D file brought, or what a texture is
// made of (paint/coats.js).
import { MAPS, filesIn, layersFiles } from '../doc/looks.js'
import { walk } from '../doc/scene.js'
import { RAD } from '../geo/vec.js'
import { Sheet } from '../paint/coats.js'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, Texture, UnsignedByteType } from '../vendor/three.js'

export const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' }
export const mimeOf = (path) => MIMES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'image/png'

export class Pictures {
  // bytesOf(path) gives a file's bytes; changed() is called when a picture has arrived, or is no more.
  constructor(bytesOf, changed) {
    this.bytesOf = bytesOf
    this.changed = changed
    this.known = new Map() // each that was read -> its texture, or null where it cannot be
    this.wrong = new Map() // the same -> why it cannot be read, or null
    this.coming = new Map() // each that was asked for, as its file is now -> a promise of its texture
  }

  // texture is a picture for three.js, by a path, as { name, bytes, mime } or as a Sheet: null until it is there, and the one
  // before it while one that changed is read anew. how says how it lies on a body, and whether it is numbers and no colours.
  texture(map, how) {
    if (map instanceof Sheet) return laid(map.textures, () => drawn(map), how)
    if (!this.coming.has(map)) this.bring(map).then(() => this.changed())
    const whole = this.known.get(map)
    return whole ? laid((whole.userData.others ??= new Map([['', whole]])), () => whole, how) : null
  }

  // bring reads a picture: a promise of it, or of null where it cannot be read, and the material keeps its colour.
  bring(map) {
    if (!this.coming.has(map)) {
      let why = null
      const coming = this.read(map)
        .catch((error) => ((why = `${map.name ?? map} ${error.kind === 'unavailable' ? 'is not there' : 'cannot be read as a picture'}`), null))
        .then((texture) => {
          if (this.coming.get(map) !== coming) return texture // its file changed meanwhile
          gone(this.known.get(map))
          this.known.set(map, texture)
          this.wrong.set(map, why)
          return texture
        })
      this.coming.set(map, coming)
    }
    return this.coming.get(map)
  }

  // ready waits for all pictures that a scene names.
  ready = (scene) => Promise.all([...new Set(namedIn(scene).flatMap(({ files }) => files))].map((file) => this.bring(file)))

  // missing are the materials of a scene, and the objects with paint on them, whose pictures cannot be read, once these were
  // asked for: [{ name, why, object }], object being whether it is one.
  missing = (scene) => namedIn(scene).flatMap(({ name, files, object }) => files.filter((file) => this.wrong.get(file)).slice(0, 1).map((file) => ({ name, why: this.wrong.get(file), ...(object ? { object } : {}) })))

  async read(map) {
    const { bytes, mime } = typeof map === 'string' ? { bytes: await this.bytesOf(map), mime: mimeOf(map) } : map
    const image = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: 'flipY', premultiplyAlpha: 'none' })
    const texture = new Texture(image)
    return Object.assign(texture, { flipY: false, colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true })
  }

  // forget has those of some files read anew that are others now. It answers whether there were any.
  forget = (paths) => paths.filter((path) => this.coming.delete(path)).length > 0

  // keep lets go of all but some. A small picture that is just being drawn goes on with its own: it is off the card, not
  // closed.
  keep(paths) {
    for (const map of [...this.coming.keys(), ...this.known.keys()]) {
      if (paths.includes(map)) continue
      gone(this.known.get(map))
      for (const kept of [this.known, this.wrong, this.coming]) kept.delete(map)
    }
  }

  clear() {
    this.keep([])
  }
}

// namedIn are the materials of a scene and its painted objects, each with the files that it names.
function namedIn(scene) {
  const out = Object.entries(scene.materials).map(([name, look]) => ({ name, files: filesIn(look) }))
  walk(scene, ({ name, paint }) => void (paint && out.push({ name, files: layersFiles(paint.layers), object: true })))
  return out
}

// laid is a texture as it lies on a body: repeated, moved and turned. known are those that were asked for before.
function laid(known, whole, { linear = false, repeat = [1, 1], offset = [0, 0], turn = 0 } = {}) {
  const plain = !turn && repeat.every((n) => n === 1) && !offset.some((n) => n)
  const key = !linear && plain ? '' : [linear, repeat, offset, turn].join(' ')
  let texture = known.get(key)
  if (texture) return texture
  texture = key === '' ? whole() : whole().clone()
  if (linear) texture.colorSpace = '' // as it is
  if (!plain) {
    const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
    texture.matrixAutoUpdate = false
    texture.matrix.set(cos * repeat[0], sin * repeat[1], offset[0], -sin * repeat[0], cos * repeat[1], offset[1], 0, 0, 1)
  }
  known.set(key, texture)
  return Object.assign(texture, sentOf(texture))
}

// sentOf has a texture know whether the graphics card has all of it: only then can a part of it be sent alone (Sheet.patch).
function sentOf(texture) {
  const userData = { ...texture.userData, sent: false }
  texture.addEventListener('dispose', () => void (userData.sent = false))
  return { userData, onUpdate: () => void (userData.sent = true) }
}

function drawn({ data, size }) {
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  return Object.assign(texture, { colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true })
}

function gone(texture) {
  for (const one of texture?.userData.others?.values() ?? []) one.dispose()
  texture?.dispose()
}

// picturesOf reads the pictures that a scene's materials name, for a file that takes them in: path -> { bytes, mime }.
export async function picturesOf(scene, bytesOf) {
  const out = new Map()
  for (const map of new Set(Object.values(scene.materials).flatMap((look) => MAPS.map((key) => look[key])))) {
    if (typeof map !== 'string') continue
    try {
      out.set(map, { bytes: await bytesOf(map), mime: mimeOf(map) })
    } catch {
      // The material goes without it, as it is drawn.
    }
  }
  return out
}
