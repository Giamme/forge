// pictures.js: the pictures that materials lie under: files of the project, or what a 3D file brought.
import { LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Texture } from '../vendor/three.js'

export const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' }
export const mimeOf = (path) => MIMES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'image/png'

export class Pictures {
  // bytesOf(path) gives a file's bytes; changed() is called when a picture has arrived.
  constructor(bytesOf, changed) {
    this.bytesOf = bytesOf
    this.changed = changed
    this.known = new Map()
    this.coming = new Map()
  }

  // texture is a picture for three.js, by a path or as { name, bytes, mime }; null until it is there.
  texture(map) {
    if (!this.known.has(map)) this.bring(map).then((texture) => texture && this.changed())
    return this.known.get(map)
  }

  // bring reads a picture: a promise of it, or of null where it cannot be read, and the material keeps its colour.
  bring(map) {
    if (this.known.get(map)) return Promise.resolve(this.known.get(map))
    if (!this.coming.has(map)) {
      this.known.set(map, null)
      const coming = this.read(map).then(
        (texture) => {
          this.known.set(map, texture)
          return texture
        },
        () => null,
      )
      this.coming.set(map, coming)
    }
    return this.coming.get(map)
  }

  // ready waits for all pictures that a scene's materials name.
  ready = (scene) => Promise.all(Object.values(scene.materials).filter(({ map }) => typeof map === 'string').map(({ map }) => this.bring(map)))

  async read(map) {
    const { bytes, mime } = typeof map === 'string' ? { bytes: await this.bytesOf(map), mime: mimeOf(map) } : map
    const image = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: 'flipY', premultiplyAlpha: 'none' })
    const texture = new Texture(image)
    return Object.assign(texture, { flipY: false, colorSpace: SRGBColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, anisotropy: 8, needsUpdate: true })
  }

  forget() {
    for (const texture of this.known.values()) {
      texture?.image?.close?.()
      texture?.dispose()
    }
    this.known.clear()
    this.coming.clear()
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
