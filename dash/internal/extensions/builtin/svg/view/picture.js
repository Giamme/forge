// picture.js: a drawing as a picture: for an <img> on a light or a dark ground, and as pixels. A picture stands alone,
// so what a page would give it is written into it: the colour of the text, and which scheme it is.
import { INK } from '../doc/colors.js'
import { Drawing } from '../doc/drawing.js'
import { viewOf } from '../doc/measure.js'
import { attr } from '../doc/xml.js'

const NAMES = 'xmlns="http://www.w3.org/2000/svg"'
const KEPT = 1500

// asked answers what a drawing's own styles ask of the scheme, as the ground is and not as the app's page is.
export const asked = (text, scheme) => text.replace(/\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/g, (_, to) => (to === scheme ? '(min-width: 0)' : '(max-width: 0)'))

// alone is a drawing's text as a picture needs it: it says that it is SVG, and has a colour for currentColor. size makes
// it that large.
export function alone(text, { scheme = 'light', ink = INK[scheme], size = null } = {}) {
  const drawing = text instanceof Drawing ? text : new Drawing(text)
  const { root } = drawing
  if (!root || drawing.problem) return null
  const own = drawing.text
  const more = []
  if (!attr(root, 'xmlns')) more.push(NAMES)
  if (attr(root, 'color') === undefined) more.push(`color="${ink}"`)
  const cut = []
  if (size) {
    for (const name of ['width', 'height']) {
      const said = root.attrs.find((one) => one.name === name)
      if (said) cut.push([said.from, said.to])
    }
    const view = viewOf(drawing)
    if (!view.said) more.push(`viewBox="${view.x} ${view.y} ${view.width} ${view.height}"`)
    more.push(`width="${size.width}" height="${size.height}"`)
  }
  let head = own.slice(root.from, root.head)
  for (const [from, to] of cut.sort((a, b) => b[0] - a[0])) head = head.slice(0, from - root.from) + head.slice(to - root.from)
  const at = 1 + root.name.length
  // Of what stands before it only the names for texts are of use, which drawing programs give their addresses: what an
  // <?xml …?> says of its encoding does not hold for a text.
  const names = own.slice(0, root.from).match(/<!ENTITY\s[^<>]*>/g)
  return asked((names ? `<!DOCTYPE svg [${names.join('')}]>` : '') + head.slice(0, at) + more.map((one) => ` ${one}`).join('') + head.slice(at) + own.slice(root.head, root.to), scheme)
}

const kept = new Map()

// addressOf is an address of a drawing's picture for an <img>; null for one that does not read. The same text has the
// same one, until many others were asked for.
export function addressOf(text, scheme = 'light', ink = INK[scheme]) {
  const key = `${scheme} ${ink} ${text}`
  let address = kept.get(key)
  if (address === undefined) {
    const picture = alone(text, { scheme, ink })
    address = picture && URL.createObjectURL(new Blob([picture], { type: 'image/svg+xml' }))
  } else kept.delete(key)
  kept.set(key, address)
  if (kept.size > KEPT) {
    const [[old, was]] = kept
    kept.delete(old)
    if (was) URL.revokeObjectURL(was)
  }
  return address
}

// dataOf is the same as an address that holds the picture itself.
export const dataOf = (picture) => `data:image/svg+xml,${encodeURIComponent(picture)}`

// drawn is a drawing on a canvas, width by height, its page in the middle: on a ground, or on nothing. filled has the page
// take all of it, where the two are of one shape but for a rounded side.
export async function drawn(text, { width, height, scheme = 'light', ink, ground = null, smooth = 1, filled = false }) {
  const drawing = text instanceof Drawing ? text : new Drawing(text)
  const view = drawing.root ? viewOf(drawing) : null
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const to = canvas.getContext('2d', { willReadFrequently: true })
  if (ground) {
    to.fillStyle = ground
    to.fillRect(0, 0, width, height)
  }
  if (!view) return canvas
  const by = Math.min(width / view.width, height / view.height)
  const size = { width: view.width * by, height: view.height * by }
  const large = { width: Math.max(1, Math.round(size.width * smooth)), height: Math.max(1, Math.round(size.height * smooth)) }
  const picture = alone(drawing, { scheme, ink: ink ?? INK[scheme], size: large })
  if (!picture) throw new Error('This drawing does not read')
  const image = new Image()
  image.src = dataOf(picture)
  await image.decode()
  to.imageSmoothingQuality = 'high'
  if (filled) to.drawImage(image, 0, 0, width, height)
  else to.drawImage(image, (width - size.width) / 2, (height - size.height) / 2, size.width, size.height)
  return canvas
}

// sizeFor is how large a picture of a drawing is whose longer side is so long.
export function sizeFor(drawing, long) {
  const { width, height } = viewOf(drawing)
  const by = long / Math.max(width, height)
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) }
}

const LOOKS = 90 // of 765: how much two colours have to be apart for somebody to see it at a glance

// unlike is how much of a picture, {width, height, data}, a drawing of it does not show as it is: 0 to 1. ground is the
// colour that was left out of it.
export async function unlike(text, { width, height, data }, ground = null) {
  const back = ground ?? '#ffffff'
  const canvas = await drawn(text, { width, height, ground: back, filled: true })
  const to = canvas.getContext('2d')
  const mine = to.getImageData(0, 0, width, height).data
  to.fillStyle = back
  to.fillRect(0, 0, 1, 1)
  const under = to.getImageData(0, 0, 1, 1).data
  let off = 0
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255
    let apart = 0
    for (let k = 0; k < 3; k++) apart += Math.abs(data[i + k] * a + under[k] * (1 - a) - mine[i + k])
    if (apart > LOOKS) off++
  }
  return off / (width * height)
}

// alike says whether two drawings look the same: drawn large, and no part of them differs by more than a hair.
export async function alike(one, other, { long = 640, most = 0.0006 } = {}) {
  const size = sizeFor(one instanceof Drawing ? one : new Drawing(one), long)
  for (const scheme of ['light', 'dark']) {
    const [a, b] = await Promise.all([one, other].map((text) => drawn(text, { ...size, scheme, ink: '#7a3b12', ground: scheme === 'light' ? '#ffffff' : '#000000' })))
    const [p, q] = [a, b].map((canvas) => canvas.getContext('2d').getImageData(0, 0, size.width, size.height).data)
    let off = 0
    for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > LOOKS) off++
    if (off > (p.length / 4) * most) return false
  }
  return true
}
