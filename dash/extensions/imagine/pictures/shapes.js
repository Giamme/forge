// shapes.js: the shapes a picture can have, by what it is for. All sizes are multiples of 16, which the model asks for,
// and hold about a million pixels at most, which is what it was made for.
import { BLOCK } from '../engine/about.js'

export const SHAPES = [
  { id: 'square', title: 'Square', width: 1024, height: 1024, for: 'icons, avatars, tiles' },
  { id: 'landscape', title: 'Landscape', width: 1200, height: 800, for: 'articles, cards' },
  { id: 'wide', title: 'Wide', width: 1344, height: 752, for: 'slides, screens' },
  { id: 'banner', title: 'Banner', width: 1536, height: 640, for: 'the top of a page' },
  { id: 'link', title: 'Link preview', width: 1200, height: 624, for: 'what chats show of a link' },
  { id: 'portrait', title: 'Portrait', width: 800, height: 1200, for: 'posters, books' },
  { id: 'tall', title: 'Tall', width: 752, height: 1344, for: 'phones' },
]
export const LEAST = 256
export const MOST = 1920

export const shapeById = (id) => SHAPES.find((one) => one.id === id) ?? null
export const shapeOf = ({ width, height }) => SHAPES.find((one) => one.width === width && one.height === height) ?? null

// sized is a size that the model can draw, near to the one that is wanted.
export function sized({ width, height }) {
  const near = (value) => Math.min(MOST, Math.max(LEAST, Math.round(value / BLOCK) * BLOCK))
  return { width: near(width), height: near(height) }
}

const divisor = (a, b) => (b ? divisor(b, a % b) : a)

// ratioOf is a size as people say its shape: 16 : 9 where it is one of the known ones, else as the numbers have it.
export function ratioOf({ width, height }) {
  const known = [[1, 1], [3, 2], [2, 3], [16, 9], [9, 16], [4, 3], [3, 4], [21, 9], [12, 5], [2, 1], [1, 2], [4, 5], [5, 4], [3, 1], [40, 21]]
  const [near] = known.map((one) => [Math.abs(Math.log(width / height / (one[0] / one[1]))), one]).sort((a, b) => a[0] - b[0])
  if (near[0] < 0.012) return near[1].join(' : ')
  const by = divisor(width, height)
  return `${width / by} : ${height / by}`
}
