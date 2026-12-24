// canvas.js: pictures as numbers, as canvases and as files.
export const KINDS = {
  webp: { type: 'image/webp', title: 'WebP', lossy: true },
  jpg: { type: 'image/jpeg', title: 'JPEG', lossy: true },
  png: { type: 'image/png', title: 'PNG', lossy: false },
}
const SMALL = { width: 960, height: 400 } // the most that a picture has on the wall, on a sharp screen

export function canvas(width, height) {
  const own = new OffscreenCanvas(width, height)
  own.getContext('2d') // one without it cannot be written as a file
  return own
}

// canvasOf is what an engine answers, as a canvas: numbers {data, width, height}, or a file {blob}.
export async function canvasOf({ data, width, height, blob }) {
  if (data) {
    const own = canvas(width, height)
    own.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
    return own
  }
  const picture = await createImageBitmap(blob)
  const own = canvas(picture.width, picture.height)
  own.getContext('2d').drawImage(picture, 0, 0)
  picture.close()
  return own
}

// fileOf is a canvas as a file of a kind, a Blob. A browser that cannot write a kind writes a PNG and says nothing of it.
export async function fileOf(own, kind = 'png', quality = 0.82) {
  const { type, title } = KINDS[kind]
  const file = await (kind === 'jpg' ? onWhite(own) : own).convertToBlob({ type, quality })
  if (file.type !== type) throw Object.assign(new Error(`This browser cannot write ${title}: take JPEG or PNG.`), { kind: 'cannot' })
  return file
}

// writable are the kinds that this browser writes. WebKit writes no WebP: neither Safari nor forge's own window on a Mac
// and on Linux.
export const writable = async () => (await Promise.all(Object.keys(KINDS).map((kind) => fileOf(canvas(1, 1), kind).then(() => kind, () => null)))).filter(Boolean)

// usual is the kind of a file where nobody names one: WebP, or what comes next to it where the browser writes none. That is
// PNG for a picture that can be seen through (own, a canvas), since JPEG would put white behind it.
export async function usual(own = null) {
  if ((await writable()).includes('webp')) return 'webp'
  return own && sheer(own) ? 'png' : 'jpg'
}

// sheer says whether a canvas can be seen through anywhere, by a small copy of it.
function sheer(own) {
  const { width, height } = within(own, { width: 256, height: 256 })
  const pen = canvas(width, height).getContext('2d')
  pen.drawImage(own, 0, 0, width, height)
  return pen.getImageData(0, 0, width, height).data.some((one, i) => i % 4 === 3 && one < 250)
}

// onWhite is a canvas with nothing to see through it: JPEG would make it black there.
function onWhite(own) {
  const flat = canvas(own.width, own.height)
  const pen = flat.getContext('2d')
  pen.fillStyle = '#ffffff'
  pen.fillRect(0, 0, own.width, own.height)
  pen.drawImage(own, 0, 0)
  return flat
}

// within is a size in the same shape that fits in another, never larger than it is.
export function within({ width, height }, most) {
  const scale = Math.min(1, (most.width ?? Infinity) / width, (most.height ?? Infinity) / height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

// scaled is a part of a picture (box, all of it when there is none) at another size. The browser halves as often as it
// takes, so nothing is left out of a large picture made small.
export async function scaled(source, { width, height }, box = { x: 0, y: 0, width: source.width, height: source.height }) {
  const one = await createImageBitmap(source, box.x, box.y, box.width, box.height, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
  const own = canvas(width, height)
  own.getContext('2d').drawImage(one, 0, 0)
  one.close()
  return own
}

// smallOf is a picture as the wall shows it: WebP, or JPEG where the browser writes none.
export async function smallOf(source, most = SMALL) {
  const own = await scaled(source, within(source, most))
  return fileOf(own, 'webp').catch(() => fileOf(own, 'jpg'))
}

// addressOf is a file as a text that a picture on a page can load: data:image/webp;base64,…
export async function addressOf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${file.type};base64,${btoa(text)}`
}
