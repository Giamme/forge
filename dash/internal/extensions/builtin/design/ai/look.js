// look.js: frames as pictures, for an AI to see what it drew and for a person to keep.
import { nameIn } from '../doc/home.js'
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

// groundOf is the colour that lies under all of a page.
const groundOf = (view) => [view.paint, view.ground].map((el) => getComputedStyle(el).backgroundColor).find((color) => !/^(transparent|rgba\(.*, 0\))$/.test(color))

// frameShot is a frame, or one of its elements with a little around it. On the page of a component, whose frame is about as
// large as it is, what goes past the frame is in the picture too.
export async function frameShot(view, { key = null, scale } = {}) {
  if (!key) return pictureOf(view.view, { scale: scaleFor(view.width, view.height, scale) })
  const box = view.box(key)
  if (!box || box.width < 1 || box.height < 1) throw new Error('It cannot be seen: it is hidden, or has no size.')
  const isPart = nameIn(view.file) !== null
  const [x, y, right, low] = [box.x - AROUND, box.y - AROUND, box.x + box.width + AROUND, box.y + box.height + AROUND]
  const edge = isPart ? { x, y, right, low } : { x: Math.max(0, x), y: Math.max(0, y), right: Math.min(view.width, right), low: Math.min(view.height, low) }
  const part = { x: edge.x, y: edge.y, width: edge.right - edge.x, height: edge.low - edge.y }
  if (part.width < 1 || part.height < 1) throw new Error('It cannot be seen: it stands outside the frame.')
  // The picture ends where the element does that the frame is drawn in, and knows nothing of that one's own words
  // (frame.js): it has as much more room as it takes, and what goes past the frame shows.
  const past = Math.ceil(Math.max(0, -part.x, -part.y, edge.right - view.width, edge.low - view.height))
  const [frame, { width, height }] = [view.view, view.host.style]
  if (past) Object.assign(view.host.style, { width: `${view.width + 2 * past}px`, height: `${view.height + 2 * past}px` })
  Object.assign(frame.style, { margin: `${past}px`, ...(isPart && { overflow: 'visible', contain: 'size layout style' }) })
  try {
    return await pictureOf(frame, { box: part, scale: scaleFor(part.width, part.height, scale), background: past ? groundOf(view) : null })
  } finally {
    Object.assign(view.host.style, { width, height })
    Object.assign(frame.style, { margin: '', overflow: '', contain: '' })
  }
}

const [ROOM, HEAD] = [20, 24] // dots between two pictures of a sheet, and over one for its name

// sheetShot lays pictures out in rows, each with its name over it, as small as it takes: shots are {name, canvas}.
export function sheetShot(shots, { dark = false } = {}) {
  const sheet = document.createElement('canvas')
  const pen = sheet.getContext('2d')
  const font = '15px system-ui, sans-serif'
  pen.font = font
  const all = shots.map((shot) => ({ ...shot, least: Math.ceil(pen.measureText(shot.name).width) }))
  const most = MOST - 2 * ROOM
  const lay = (scale) => {
    const placed = []
    let [x, y, high, wide] = [0, 0, 0, 0]
    for (const shot of all) {
      const width = Math.max(shot.least, shot.canvas.width * scale)
      if (x && x + width > most) [x, y, high] = [0, y + high + ROOM, 0]
      placed.push({ ...shot, x, y })
      high = Math.max(high, HEAD + shot.canvas.height * scale)
      wide = Math.max(wide, x + width)
      x += width + ROOM
    }
    return { placed, width: wide, height: y + high }
  }
  let scale = Math.min(1, ...all.map(({ canvas }) => most / canvas.width))
  while (lay(scale).height > most && scale > 0.1) scale *= 0.85
  const { placed, width, height } = lay(scale)
  Object.assign(sheet, { width: Math.ceil(width) + 2 * ROOM, height: Math.ceil(height) + 2 * ROOM })
  pen.fillStyle = dark ? '#101214' : '#e9eaec'
  pen.fillRect(0, 0, sheet.width, sheet.height)
  pen.font = font
  pen.textBaseline = 'middle'
  pen.fillStyle = dark ? '#c9ccd1' : '#3a3d42'
  for (const { name, canvas, x, y } of placed) {
    pen.fillText(name, ROOM + x, ROOM + y + HEAD / 2 - 2)
    pen.drawImage(canvas, ROOM + x, ROOM + y + HEAD, canvas.width * scale, canvas.height * scale)
  }
  return sheet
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
