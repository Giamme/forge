// pictures.js: the pictures that materials lie under: files of the project, or what a 3D file brought.
import { LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Texture } from '../vendor/three.js'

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

  // texture is a picture for three.js, by a path or as { name, bytes, mime }: null until it is there, and the one before it
  // while one that changed is read anew.
  texture(map) {
    if (!this.coming.has(map)) this.bring(map).then(() => this.changed())
    return this.known.get(map) ?? null
  }

  // bring reads a picture: a promise of it, or of null where it cannot be read, and the material keeps its colour.
  bring(map) {
    if (!this.coming.has(map)) {
      let why = null
      const coming = this.read(map)
        .catch((error) => ((why = `${map.name ?? map} ${error.kind === 'unavailable' ? 'is not there' : 'cannot be read as a picture'}`), null))
        .then((texture) => {
          if (this.coming.get(map) !== coming) return texture // its file changed meanwhile
          this.known.get(map)?.dispose()
          this.known.set(map, texture)
          this.wrong.set(map, why)
          return texture
        })
      this.coming.set(map, coming)
    }
    return this.coming.get(map)
  }

  // ready waits for all pictures that a scene's materials name.
  ready = (scene) => Promise.all(Object.values(scene.materials).filter(({ map }) => typeof map === 'string').map(({ map }) => this.bring(map)))

  // missing are the materials of a scene whose pictures cannot be read, once these were asked for: [{ name, why }].
  missing = (scene) => Object.entries(scene.materials).flatMap(([name, { map }]) => (this.wrong.get(map) ? [{ name, why: this.wrong.get(map) }] : []))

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
      this.known.get(map)?.dispose()
      for (const kept of [this.known, this.wrong, this.coming]) kept.delete(map)
    }
  }

  clear() {
    this.keep([])
  }
}

// picturesOf reads the pictures that a scene's materials name, for a file that takes them in: path -> { bytes, mime }.
export async function picturesOf(scene, bytesOf) {
  const out = new Map()
  for (const { map } of Object.values(scene.materials)) {
    if (typeof map !== 'string' || out.has(map)) continue
    try {
      out.set(map, { bytes: await bytesOf(map), mime: mimeOf(map) })
    } catch {
      // The material goes without it, as it is drawn.
    }
  }
  return out
}
