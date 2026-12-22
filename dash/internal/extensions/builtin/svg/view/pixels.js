// pixels.js: a picture that is to be drawn again: read from a file a person let go of, from one of the project's or from
// one that was kept, and as the pixels that a tracer or a model looks at.
import { squares } from '../trace/cells.js'
import { kindOf as looks } from '../trace/trace.js'

const MOST = { drawing: 1400, ink: 1400, lines: 1400, photo: 1000, pixels: 4096 } // pixels along the longer side
const KEPT = 1024 // the same of a copy, for an AI to look at and for a result to be worked on again

// read answers {name, path, size, blob, bitmap, width, height, address}. from is a File, an entry of the library's
// pictures, or {name, path, address} of a copy.
export async function read(from) {
  const name = from.path?.split('/').at(-1) ?? from.name
  const blob = from instanceof Blob ? from : from.href ? await fetched(`${from.href}?v=${from.modified}`, name) : blobOf(from.address)
  const bitmap = await createImageBitmap(blob).catch(() => null)
  if (!bitmap) throw new Error(`${name} does not read as a picture`)
  const { width, height } = bitmap
  return { name, path: from.path ?? null, size: blob.size, blob, bitmap, width, height, address: URL.createObjectURL(blob), read: new Map(), copies: new Map() }
}

async function fetched(address, name) {
  const answer = await fetch(address)
  if (!answer.ok) throw new Error(`${name} cannot be read`)
  return answer.blob()
}

function blobOf(address) {
  const [head, data] = address.split(',')
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) })
}

export function forget(picture) {
  URL.revokeObjectURL(picture.address)
  picture.bitmap.close()
}

function canvasOf({ bitmap, width, height }, most) {
  const by = Math.min(1, most / Math.max(width, height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) })
  const to = canvas.getContext('2d', { willReadFrequently: true })
  to.imageSmoothingQuality = 'high'
  to.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}

// pixelsOf are a picture's pixels, {width, height, data}, for a kind of drawing: no more of them than are of use.
export function pixelsOf(picture, kind) {
  const by = Math.min(1, MOST[kind] / Math.max(picture.width, picture.height))
  const key = Math.round(picture.width * by)
  if (!picture.read.has(key)) {
    const canvas = canvasOf(picture, MOST[kind])
    picture.read.set(key, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height))
  }
  return picture.read.get(key)
}

// kindOf is what a picture looks like: a drawing, a photo, or pixel art; and how wide a square of that is.
export function kindOf(picture) {
  picture.kind ??= looks(pixelsOf(picture, 'pixels'))
  return picture.kind
}
export const squareOf = (picture) => (picture.square ??= squares(pixelsOf(picture, 'pixels')).size)

// copyOf is a copy of a picture, as a Blob, with no more pixels along its longer side than most.
export function copyOf(picture, most = KEPT) {
  if (!picture.copies.has(most)) picture.copies.set(most, new Promise((done) => canvasOf(picture, most).toBlob(done, 'image/webp', 0.9)))
  return picture.copies.get(most)
}

// addressOfCopy is the same as an address that holds the picture itself.
export async function addressOfCopy(picture, most) {
  const bytes = new Uint8Array(await (await copyOf(picture, most)).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `data:image/webp;base64,${btoa(text)}`
}
