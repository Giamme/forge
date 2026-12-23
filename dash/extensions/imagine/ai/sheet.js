// sheet.js: pictures as an AI looks at them: one as it is, several on one sheet with their names, two beside each other with
// what differs between them.
import { canvas, canvasOf, scaled, within } from '../pictures/canvas.js'

const GAP = 16
const NAME = 24
const FONT = '500 14px system-ui, sans-serif'
const [GROUND, INK] = ['#f4f4f2', '#1d1d1b']
const CELLS = [[4, 640], [9, 420], [16, 320], [24, 260]] // up to so many pictures: how large each is

function paper(width, height) {
  const own = canvas(width, height)
  const pen = own.getContext('2d')
  pen.fillStyle = GROUND
  pen.fillRect(0, 0, width, height)
  Object.assign(pen, { font: FONT, textBaseline: 'middle', imageSmoothingQuality: 'high' })
  return { own, pen }
}

function write(pen, words, x, y, room) {
  let text = words
  for (let n = words.length; n > 1 && pen.measureText(text).width > room; n--) text = `${words.slice(0, n - 1)}…`
  pen.fillStyle = INK
  pen.fillText(text, x, y)
}

// alone is a picture as large as an AI has use for. What lets something through stands on white.
export async function alone({ blob }, long = 1024) {
  const picture = await canvasOf({ blob })
  const size = within(picture, { width: long, height: long })
  const { own, pen } = paper(size.width, size.height)
  pen.fillStyle = '#ffffff'
  pen.fillRect(0, 0, size.width, size.height)
  pen.drawImage(picture, 0, 0, size.width, size.height)
  return own
}

// sheet is several pictures, each {name, blob}, in rows. One that cannot be read says so in its place.
export async function sheet(pictures) {
  const [, cell] = CELLS.find(([most]) => pictures.length <= most) ?? CELLS.at(-1)
  const across = Math.min(pictures.length, Math.ceil(Math.sqrt(pictures.length)))
  const small = []
  // One at a time: large ones together would take much memory.
  for (const { name, blob } of pictures) small.push({ name, picture: await canvasOf({ blob }).then((whole) => scaled(whole, within(whole, { width: cell, height: cell })), () => null) })
  const rows = Array.from({ length: Math.ceil(small.length / across) }, (_, i) => small.slice(i * across, (i + 1) * across))
  const highs = rows.map((row) => Math.max(...row.map(({ picture }) => picture?.height ?? 0)))
  const { own, pen } = paper(GAP + across * (cell + GAP), highs.reduce((sum, high) => sum + high + NAME + GAP, GAP))
  let y = GAP
  for (const [i, row] of rows.entries()) {
    for (const [j, { name, picture }] of row.entries()) {
      const x = GAP + j * (cell + GAP)
      if (picture) pen.drawImage(picture, x, y + highs[i] - picture.height)
      write(pen, picture ? name : `${name}: it does not read`, x, y + highs[i] + NAME / 2, cell)
    }
    y += highs[i] + NAME + GAP
  }
  return own
}

// side is two pictures beside each other, and under them where they differ: dark is alike, bright is not. It answers
// {picture, differs: the share of the picture that does, from 0 to 1, or null when they have not the same shape}.
export async function side(before, after, long = 640) {
  const [a, b] = await Promise.all([before, after].map(({ blob }) => canvasOf({ blob })))
  const size = within(a, { width: long, height: long })
  const alike = Math.abs(Math.log(a.width / a.height / (b.width / b.height))) < 0.01
  const other = alike ? size : within(b, { width: long, height: long })
  const height = Math.max(size.height, other.height)
  const { own, pen } = paper(3 * GAP + size.width + other.width, GAP + height + NAME + (alike ? GAP + size.height + NAME : 0))
  pen.drawImage(a, GAP, GAP, size.width, size.height)
  pen.drawImage(b, 2 * GAP + size.width, GAP, other.width, other.height)
  write(pen, `before: ${before.name}`, GAP, GAP + height + NAME / 2, size.width)
  write(pen, `after: ${after.name}`, 2 * GAP + size.width, GAP + height + NAME / 2, other.width)
  if (!alike) return { picture: own, differs: null }
  const [one, two] = [a, b].map((picture) => {
    const small = canvas(size.width, size.height)
    const brush = small.getContext('2d', { willReadFrequently: true })
    brush.imageSmoothingQuality = 'high'
    brush.drawImage(picture, 0, 0, size.width, size.height)
    return brush.getImageData(0, 0, size.width, size.height)
  })
  let apart = 0
  const map = new ImageData(size.width, size.height)
  for (let i = 0; i < one.data.length; i += 4) {
    const far = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(one.data[i + c] - two.data[i + c])))
    if (far > 24) apart++
    map.data.set([far * 3, far * 2.2, far, 255], i)
  }
  pen.putImageData(map, GAP, 2 * GAP + height + NAME)
  write(pen, 'where they differ', GAP, 2 * GAP + height + NAME + size.height + NAME / 2, size.width)
  return { picture: own, differs: apart / (size.width * size.height) }
}
