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

// loadPicture is a picture file as a canvas, as wide as it is asked to be.
export async function loadPicture(address, width) {
  const answer = await fetch(address)
  if (!answer.ok) throw new Error('The picture cannot be read.')
  return pictureIn(await answer.blob(), width)
}

// pictureIn is that of what a file holds.
export async function pictureIn(blob, width) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    await new Promise((done, failed) => Object.assign(image, { onload: done, onerror: () => failed(new Error('The picture does not read.')), src: url }))
    const [wide, high] = [image.naturalWidth || width, image.naturalHeight || width]
    const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.max(1, Math.round((high * width) / wide)) })
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

// lightBlob is a canvas as a file small enough for a tool's answer.
export async function lightBlob(canvas) {
  const blob = await toBlob(canvas)
  return blob.size <= HEAVY ? blob : toBlob(canvas, 'image/jpeg', 0.86)
}

// scaleFor makes a picture as sharp as an AI can use: twice its size, or as large as it may be.
const scaleFor = (width, height, asked) => Math.min(asked ?? 2, MOST / Math.max(width, height))

const READS = 0.8 // dots a pixel from which small print can be read
const LAP = 24 // px that two slices of a page have in common: a line cut in one is whole in the other
// planOf says how a page, or a part of one, is shown to be read: in one picture where that is sharp enough, and else in slices from
// its top down: {scale, slices: [{y, height}]}. asked is a scale that somebody wants.
export function planOf(width, height, asked = null) {
  const whole = scaleFor(width, height, asked)
  if (whole >= Math.min(READS, asked ?? READS)) return { scale: whole, slices: [{ y: 0, height }] }
  const scale = Math.min(asked ?? 1, MOST / width)
  const high = Math.floor(MOST / scale)
  const slices = []
  for (let y = 0; y < height; y += high - LAP) {
    slices.push({ y, height: Math.min(high, height - y) })
    if (y + high >= height) break
  }
  return { scale, slices }
}
// sayScale is a scale as an answer says it.
export const sayScale = (scale) => `${Math.round(scale * 100) / 100}`

// groundOf is the colour that lies under all of a page.
const groundOf = (view) => [view.paint, view.ground].map((el) => getComputedStyle(el).backgroundColor).find((color) => !/^(transparent|rgba\(.*, 0\))$/.test(color))

// frameShot is a frame, or one of its elements with a little around it. On the page of a component, whose frame is about as
// large as it is, what goes past the frame is in the picture too. area is a part of the frame instead, in its pixels.
export async function frameShot(view, { key = null, area = null, scale } = {}) {
  if (area) return pictureOf(view.view, { box: area, scale: scaleFor(area.width, area.height, scale) })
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

// tableShot lays pictures out as a table, with what each column and each row is over and beside it: cells[row][column] is a canvas, or
// null for none.
export function tableShot(rows, columns, cells, { dark = false } = {}) {
  const sheet = document.createElement('canvas')
  const pen = sheet.getContext('2d')
  const font = '15px system-ui, sans-serif'
  pen.font = font
  const wide = (text) => Math.ceil(pen.measureText(text).width)
  const beside = Math.max(0, ...rows.map(wide)) + (rows.some(Boolean) ? ROOM : 0)
  const lay = (scale) => {
    const widths = columns.map((name, c) => Math.max(wide(name), ...cells.map((row) => (row[c]?.width ?? 0) * scale)))
    const heights = cells.map((row) => Math.max(HEAD, ...row.map((canvas) => (canvas?.height ?? 0) * scale)))
    const sum = (list) => list.reduce((all, one) => all + one + ROOM, 0)
    return { widths, heights, width: beside + sum(widths) + ROOM, height: HEAD + sum(heights) + ROOM }
  }
  let scale = 1
  while (Math.max(lay(scale).width, lay(scale).height) > MOST && scale > 0.1) scale *= 0.9
  const { widths, heights, width, height } = lay(scale)
  Object.assign(sheet, { width: Math.ceil(width), height: Math.ceil(height) })
  pen.fillStyle = dark ? '#101214' : '#e9eaec'
  pen.fillRect(0, 0, sheet.width, sheet.height)
  pen.font = font
  pen.textBaseline = 'middle'
  pen.fillStyle = dark ? '#c9ccd1' : '#3a3d42'
  let x = ROOM + beside
  columns.forEach((name, c) => {
    pen.fillText(name, x, ROOM / 2 + HEAD / 2)
    let y = ROOM / 2 + HEAD
    cells.forEach((row, r) => {
      if (!c) pen.fillText(rows[r], ROOM, y + Math.min(heights[r] / 2, 400))
      if (row[c]) pen.drawImage(row[c], x, y, row[c].width * scale, row[c].height * scale)
      y += heights[r] + ROOM
    })
    x += widths[c] + ROOM
  })
  return { canvas: sheet, scale }
}

const TALL = 1.9 // times its width that a page goes down in the picture of all frames
const EACH = 24 // frames in one such picture at most

const LABEL = 22 // dots over a frame for its name

// boardShot is every frame where it stands on the board, with its name over it, in one picture: for a message that a person attaches a
// board to. draw(frame) answers its view.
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

// boardShots are all frames of a board, small and with their names, for an overview: a row for each row that they stand in, as many
// pictures as it takes. groups are [name, frames], draw(frame) answers a view, and called(frame) what stands over one. Of a long
// page there is the top.
export async function boardShots(groups, draw, called, { dark = false, most = 7 } = {}) {
  const pages = [[]]
  for (const [name, frames] of groups) {
    for (const [i, frame] of frames.entries()) {
      if (pages.at(-1).length >= EACH) pages.push([])
      pages.at(-1).push({ frame, group: i ? null : name })
    }
  }
  const sheets = []
  for (const list of pages.slice(0, most)) {
    const shots = []
    for (const { frame, group } of list) {
      const view = await draw(frame)
      const high = Math.min(frame.height, Math.round(frame.width * TALL))
      const scale = Math.min(1, 480 / frame.width)
      shots.push({ name: `${group ? `${group}: ` : ''}${called(frame)}${high < frame.height ? ' …' : ''}`, canvas: await pictureOf(view.view, { box: { x: 0, y: 0, width: frame.width, height: high }, scale }) })
    }
    sheets.push({ canvas: sheetShot(shots, { dark }), frames: list.map(({ frame }) => frame) })
  }
  return { sheets, left: pages.slice(most).flat().map(({ frame }) => frame) }
}

// ---- two pictures beside one another

const CELL = 8 // dots of a side of the squares that are looked at as one
const FAR = 26 // apart, of 255 in a colour, from which a dot is another

// apartOf lays two pictures over each other: {canvas, share, places}. canvas is the second one, pale, with what is another in it
// in one strong colour; share how much of it is, from 0 to 1; and places the boxes around that, the largest first.
export function apartOf(one, other) {
  const [width, height] = [Math.max(one.width, other.width), Math.max(one.height, other.height)]
  const read = (canvas) => {
    const full = Object.assign(document.createElement('canvas'), { width, height })
    const pen = full.getContext('2d', { willReadFrequently: true })
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, width, height)
    pen.drawImage(canvas, 0, 0)
    return pen.getImageData(0, 0, width, height).data
  }
  const [a, b] = [read(one), read(other)]
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const pen = canvas.getContext('2d')
  const out = pen.createImageData(width, height)
  const [across, down] = [Math.ceil(width / CELL), Math.ceil(height / CELL)]
  const cells = new Uint8Array(across * down)
  let n = 0
  for (let i = 0; i < a.length; i += 4) {
    const isOther = Math.abs(a[i] - b[i]) > FAR || Math.abs(a[i + 1] - b[i + 1]) > FAR || Math.abs(a[i + 2] - b[i + 2]) > FAR
    if (isOther) {
      n++
      const dot = i / 4
      cells[Math.floor(Math.floor(dot / width) / CELL) * across + Math.floor((dot % width) / CELL)] = 1
    }
    const grey = 255 - (255 - (b[i] * 0.3 + b[i + 1] * 0.59 + b[i + 2] * 0.11)) * 0.35
    out.data.set(isOther ? [226, 0, 122, 255] : [grey, grey, grey, 255], i)
  }
  pen.putImageData(out, 0, 0)
  return { canvas, share: n / (width * height), places: boxesOf(cells, across, down).map((box) => ({ x: box.x * CELL, y: box.y * CELL, width: box.width * CELL, height: box.height * CELL })) }
}

// boxesOf are the boxes around the squares that are on and near one another.
function boxesOf(cells, across, down) {
  const seen = new Uint8Array(cells.length)
  const boxes = []
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || seen[i]) continue
    const stack = [i]
    const box = { left: across, top: down, right: 0, low: 0, n: 0 }
    seen[i] = 1
    while (stack.length) {
      const at = stack.pop()
      const [x, y] = [at % across, Math.floor(at / across)]
      Object.assign(box, { left: Math.min(box.left, x), top: Math.min(box.top, y), right: Math.max(box.right, x), low: Math.max(box.low, y), n: box.n + 1 })
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy]
          const next = ny * across + nx
          if (nx < 0 || ny < 0 || nx >= across || ny >= down || !cells[next] || seen[next]) continue
          seen[next] = 1
          stack.push(next)
        }
      }
    }
    boxes.push({ x: box.left, y: box.top, width: box.right - box.left + 1, height: box.low - box.top + 1, n: box.n })
  }
  return boxes.sort((a, b) => b.n - a.n)
}
