// fit.js: another file made of a picture: a part of it, at another size, as another kind, with less weight.
import { canvasOf, fileOf, scaled } from './canvas.js'
import { marked } from './mark.js'

// cropOf is the largest box in the shape of width by height that a picture has room for, about the point `at`, which goes
// from 0 to 1 both ways.
export function cropOf(picture, shape, at = { x: 0.5, y: 0.5 }) {
  const scale = Math.min(picture.width / shape.width, picture.height / shape.height)
  const [width, height] = [Math.round(shape.width * scale), Math.round(shape.height * scale)]
  const place = (one, whole, point) => Math.round(Math.min(whole - one, Math.max(0, point * whole - one / 2)))
  return { x: place(width, picture.width, at.x), y: place(height, picture.height, at.y), width, height }
}

// sizeOf is how large a file gets: as wide as is wanted, or as high, or both within what is wanted; never larger than what
// it is made of.
export function sizeOf(box, { width, height }) {
  const scale = Math.min(1, (width ?? Infinity) / box.width, (height ?? Infinity) / box.height)
  return { width: Math.max(1, Math.round(box.width * scale)), height: Math.max(1, Math.round(box.height * scale)) }
}

// fit makes the file, {file (a Blob), width, height}, of a picture: a Blob, or a canvas that was made of it. how is {shape:
// {width, height}, at, width, height, kind: webp | jpg | png, quality: 0 to 1, tool: what drew it, when that is to be said in it}.
export async function fit(picture, { shape = null, at, width, height, kind = 'webp', quality = 0.82, tool = null }) {
  const own = picture instanceof Blob ? await canvasOf({ blob: picture }) : picture
  const box = shape ? cropOf(own, shape, at) : { x: 0, y: 0, width: own.width, height: own.height }
  const size = sizeOf(box, { width, height })
  const same = size.width === own.width && size.height === own.height
  const file = await fileOf(same ? own : await scaled(own, size, box), kind, quality)
  return { file: tool ? await marked(file, size, tool) : file, ...size }
}

const LITTLE = 0.9 // of its weight: what stays heavier than that is not worth another file

// gains says whether a file is so much lighter than what it would stand for that this is worth doing.
export const gains = (after, before) => after < before * LITTLE
