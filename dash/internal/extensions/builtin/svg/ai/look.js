// look.js: drawings as pictures for an AI, to see what it drew: one of them large, with its own units along two sides and,
// if it is an icon, in the sizes that icons have; many on a sheet, each with its name; a picture with the drawing that
// was made of it; and the icon of an app in the places that show it.
import { INK } from '../doc/colors.js'
import { Draft } from '../doc/drawing.js'
import { setView } from '../doc/edit.js'
import { grown, viewOf } from '../doc/measure.js'
import { TAB } from '../doc/tile.js'
import { plain } from '../geo/number.js'
import { drawn, sizeFor } from '../view/picture.js'
import { dots, stamp } from '../view/tile.js'

const GROUND = { light: '#ffffff', dark: '#17191e' }
const DESK = { light: '#eceef1', dark: '#0d0e11' } // around the ground
const FONT = '11px system-ui, sans-serif'
const RULER = 26 // dots along two sides, for the units
const ICON = 128 // what is no larger than this may be an icon
const LARGE = { icon: 480, other: 760 } // dots of the longer side
const SIZES = [16, 20, 24, 32, 48]
const SHARP = 2 // dots of a pixel in these: as a sharp screen has them
const [COLUMN, GAP] = [132, 14]
const CELLS = [[4, 230], [12, 168], [30, 120], [70, 88], [Infinity, 64]] // up to so many on a sheet are so large
const MOST = 160 // on a sheet
const NAME = 18 // dots under each for its name
const SCREEN = { light: '#dce0ea', dark: '#353a47' } // behind the icon of an app
const APP = 96 // dots that it has there
const IN_TAB = [16, 32]

export const isIcon = (drawing) => Math.max(viewOf(drawing).width, viewOf(drawing).height) <= ICON

function sheet(width, height, ground) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(width), height: Math.ceil(height) })
  const pen = canvas.getContext('2d')
  pen.fillStyle = DESK[ground]
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.font = FONT
  pen.fillStyle = INK[ground]
  return { canvas, pen }
}

// clear shows that nothing is behind a picture: a chequer.
function clear(pen, x, y, width, height) {
  pen.save()
  pen.beginPath()
  pen.rect(x, y, width, height)
  pen.clip()
  pen.fillStyle = '#ffffff'
  pen.fillRect(x, y, width, height)
  pen.fillStyle = '#e6e8ec'
  for (let row = 0; row * 8 < height; row++) for (let at = row % 2; at * 8 < width; at += 2) pen.fillRect(x + at * 8, y + row * 8, 8, 8)
  pen.restore()
}

// every is how many units stand between two numbers on a side, for eight of them or so.
function every(long) {
  const ten = 10 ** Math.floor(Math.log10(long / 8))
  return [1, 2, 4, 5, 10].map((one) => one * ten).find((one) => one >= long / 8 - 1e-9)
}

// rule writes a drawing's own units along its left and its upper side.
function rule(pen, view, { width, height }) {
  const step = every(Math.max(view.width, view.height))
  pen.save()
  pen.globalAlpha = 0.75
  pen.strokeStyle = pen.fillStyle
  pen.beginPath()
  for (const [from, long, dots, down] of [[view.x, view.width, width, false], [view.y, view.height, height, true]]) {
    for (let at = Math.ceil(from / step - 1e-9) * step; at <= from + long + 1e-9; at += step) {
      const place = RULER + ((at - from) / long) * dots
      pen.textAlign = down ? 'right' : 'center'
      pen.textBaseline = down ? 'middle' : 'bottom'
      if (down) pen.fillText(plain(at), RULER - 7, place)
      else pen.fillText(plain(at), place, RULER - 7)
      pen.moveTo(...(down ? [RULER - 5, place] : [place, RULER - 5]))
      pen.lineTo(...(down ? [RULER, place] : [place, RULER]))
    }
  }
  pen.stroke()
  pen.restore()
}

// one is a drawing large on a ground, or the part of it around a box.
export async function one(drawing, { ground = 'light', box = null, long } = {}) {
  const draft = new Draft(drawing)
  if (box) {
    const { width, height } = viewOf(drawing)
    setView(draft, grown(box, Math.max(box.width, box.height, Math.max(width, height) / 100) * 0.12))
  }
  const shown = draft.drawing
  const icon = !box && isIcon(drawing)
  const size = sizeFor(shown, long ?? (icon ? LARGE.icon : LARGE.other))
  const high = Math.max(size.height, icon ? SIZES.reduce((sum, px) => sum + px * SHARP + GAP, GAP) : 0)
  const { canvas, pen } = sheet(RULER + size.width + GAP + (icon ? 2 * COLUMN + GAP : 0), RULER + high + GAP, ground)
  rule(pen, viewOf(shown), size)
  pen.drawImage(await drawn(shown, { ...size, scheme: ground, ground: GROUND[ground] }), RULER, RULER)
  for (const [i, scheme] of (icon ? ['light', 'dark'] : []).entries()) {
    const x = RULER + size.width + GAP + i * COLUMN
    pen.fillStyle = GROUND[scheme]
    pen.fillRect(x, RULER, COLUMN, high)
    let y = RULER + GAP
    for (const px of SIZES) {
      const dots = px * SHARP
      pen.drawImage(await drawn(shown, { width: dots, height: dots, scheme }), x + (COLUMN - dots) / 2 + 10, y)
      pen.fillStyle = INK[scheme]
      pen.textAlign = 'left'
      pen.textBaseline = 'middle'
      pen.fillText(px, x + 6, y + dots / 2)
      y += dots + GAP
    }
  }
  return canvas
}

// many are drawings on a sheet, {name, drawing} each; those past the most are left out.
export async function many(list, { ground = 'light' } = {}) {
  const all = list.slice(0, MOST)
  const [, cell] = CELLS.find(([most]) => all.length <= most)
  const across = Math.min(all.length, Math.max(1, Math.round(Math.sqrt(all.length * 1.5))))
  const { canvas, pen } = sheet(GAP + across * (cell + GAP), GAP + Math.ceil(all.length / across) * (cell + NAME + GAP), ground)
  for (const [i, { name, drawing }] of all.entries()) {
    const [x, y] = [GAP + (i % across) * (cell + GAP), GAP + Math.floor(i / across) * (cell + NAME + GAP)]
    const room = Math.round(cell * 0.12)
    pen.fillStyle = GROUND[ground]
    pen.fillRect(x, y, cell, cell)
    pen.textAlign = 'center'
    pen.textBaseline = 'top'
    if (drawing.problem) {
      pen.fillStyle = '#d64545'
      pen.fillText(fitting(pen, 'does not read', cell - 8), x + cell / 2, y + cell / 2 - 6)
    } else pen.drawImage(await drawn(drawing, { width: cell - 2 * room, height: cell - 2 * room, scheme: ground }), x + room, y + room)
    pen.fillStyle = INK[ground]
    pen.fillText(fitting(pen, name, cell + GAP - 4), x + cell / 2, y + cell + 4)
  }
  return canvas
}

function fitting(pen, words, room) {
  if (pen.measureText(words).width <= room) return words
  let n = words.length
  while (n > 1 && pen.measureText(`${words.slice(0, n)}…`).width > room) n--
  return `${words.slice(0, n)}…`
}

// raster is a picture as it is, on a chequer where nothing is in it.
export function raster({ bitmap, width, height }, long = 1024) {
  const by = Math.min(1, long / Math.max(width, height))
  const size = [Math.max(1, Math.round(width * by)), Math.max(1, Math.round(height * by))]
  const { canvas, pen } = sheet(...size, 'light')
  clear(pen, 0, 0, ...size)
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(bitmap, 0, 0, ...size)
  return canvas
}

// beside is a picture and the drawing that was made of it, equally large.
export async function beside(picture, drawing) {
  const by = Math.min(560 / Math.max(picture.width, picture.height), 8)
  const [width, height] = [picture.width, picture.height].map((v) => Math.max(1, Math.round(v * by)))
  const { canvas, pen } = sheet(3 * GAP + 2 * width, GAP + height + NAME + GAP / 2, 'light')
  for (const [i, [words, image]] of [['the picture', picture.bitmap], ['the drawing', await drawn(drawing, { width, height })]].entries()) {
    const x = GAP + i * (width + GAP)
    clear(pen, x, GAP, width, height)
    pen.imageSmoothingEnabled = by <= 2 // pixel art stays what it is
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(image, x, GAP, width, height)
    pen.fillStyle = INK.light
    pen.textAlign = 'center'
    pen.textBaseline = 'top'
    pen.fillText(words, x + width / 2, GAP + height + 4)
  }
  return canvas
}

// inPlaces is the icon of an app where people meet it (doc/places.js): a row for each place. Of a browser's tab it shows
// the dots that are left of the drawing there.
export async function inPlaces(places) {
  const rows = []
  for (const { id, title, screens } of places) {
    const cells = []
    for (const screen of screens) {
      if (id !== 'tab') cells.push({ title: screen.title, ground: SCREEN[screen.scheme], shown: await stamp(screen, APP) })
      else for (const px of IN_TAB) cells.push({ title: `${px} px, ${screen.title.toLowerCase()}`, ground: TAB[screen.scheme], shown: await dots(screen.look, px) })
    }
    rows.push({ title, cells })
  }
  const across = Math.max(...rows.map(({ cells }) => cells.length))
  const row = NAME + COLUMN + NAME + GAP
  const { canvas, pen } = sheet(GAP + across * (COLUMN + GAP), GAP + rows.length * row, 'light')
  pen.imageSmoothingEnabled = false
  pen.textBaseline = 'top'
  for (const [i, { title, cells }] of rows.entries()) {
    const y = GAP + i * row
    pen.fillStyle = INK.light
    pen.textAlign = 'left'
    pen.fillText(title, GAP, y)
    pen.textAlign = 'center'
    for (const [k, cell] of cells.entries()) {
      const x = GAP + k * (COLUMN + GAP)
      pen.fillStyle = cell.ground
      pen.fillRect(x, y + NAME, COLUMN, COLUMN)
      pen.drawImage(cell.shown, x + (COLUMN - APP) / 2, y + NAME + (COLUMN - APP) / 2, APP, APP)
      pen.fillStyle = INK.light
      pen.fillText(cell.title, x + COLUMN / 2, y + NAME + COLUMN + 4)
    }
  }
  return canvas
}
