// look.js: frames as pictures, for an AI to see what it drew and for a person to keep.
import { pictureOf, toBlob } from '../~kit/picture.js'

const MOST = 1560 // dots of the longer side of a picture for an AI: more is only made smaller for it
const HEAVY = 1_900_000 // bytes from which a picture goes as a JPEG
const AROUND = 16 // px shown around an element
const LOADING = 3000 // ms a frame's pictures and fonts have

// loaded waits for the pictures and fonts of a frame that was just drawn.
export async function loaded(view) {
  const pictures = [...view.root.querySelectorAll('img')].filter((image) => image.getAttribute('src') && !image.complete)
  const waits = pictures.map((image) => new Promise((done) => ['load', 'error'].forEach((name) => image.addEventListener(name, done, { once: true }))))
  if (document.fonts?.status === 'loading') waits.push(document.fonts.ready)
  if (waits.length) await Promise.race([Promise.all(waits), new Promise((done) => setTimeout(done, LOADING))])
}

// lightBlob is a canvas as a file small enough for a tool's answer.
export async function lightBlob(canvas) {
  const blob = await toBlob(canvas)
  return blob.size <= HEAVY ? blob : toBlob(canvas, 'image/jpeg', 0.86)
}

// scaleFor makes a picture as sharp as an AI can use: twice its size, or as large as it may be.
const scaleFor = (width, height, asked) => Math.min(asked ?? 2, MOST / Math.max(width, height))

// frameShot is a frame, or one of its elements with a little around it.
export async function frameShot(view, { key = null, scale } = {}) {
  if (!key) return pictureOf(view.view, { scale: scaleFor(view.width, view.height, scale) })
  const box = view.box(key)
  if (!box || box.width < 1 || box.height < 1) throw new Error('It cannot be seen: it is hidden, or has no size.')
  const [x, y] = [Math.max(0, box.x - AROUND), Math.max(0, box.y - AROUND)]
  const part = { x, y, width: Math.min(view.width, box.x + box.width + AROUND) - x, height: Math.min(view.height, box.y + box.height + AROUND) - y }
  if (part.width < 1 || part.height < 1) throw new Error('It cannot be seen: it stands outside the frame.')
  return pictureOf(view.view, { box: part, scale: scaleFor(part.width, part.height, scale) })
}

const LABEL = 22 // dots over a frame for its name

// boardShot is every frame where it stands on the board, with its name over it. draw(frame) answers its view.
export async function boardShot(frames, draw, { dark = false } = {}) {
  const [left, top] = [Math.min(...frames.map((f) => f.x)), Math.min(...frames.map((f) => f.y))]
  const [right, bottom] = [Math.max(...frames.map((f) => f.x + f.width)), Math.max(...frames.map((f) => f.y + f.height))]
  const scale = Math.min(1, (MOST - 2 * LABEL) / Math.max(right - left, bottom - top))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil((right - left) * scale) + 2 * LABEL, height: Math.ceil((bottom - top) * scale) + 2 * LABEL })
  const pen = canvas.getContext('2d')
  pen.fillStyle = dark ? '#101214' : '#e9eaec'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.font = '12px system-ui, sans-serif'
  pen.textBaseline = 'bottom'
  for (const frame of frames) {
    const [x, y] = [LABEL + (frame.x - left) * scale, LABEL + (frame.y - top) * scale]
    pen.fillStyle = dark ? '#c9ccd1' : '#3a3d42'
    pen.fillText(frame.id, x, y - 4, Math.max(40, frame.width * scale))
    const view = await draw(frame)
    pen.drawImage(await pictureOf(view.view, { scale }), x, y, frame.width * scale, frame.height * scale)
  }
  return canvas
}
