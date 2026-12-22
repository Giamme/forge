// words.js: how the page says a size, a number of things and what a drawing is.
import { viewOf } from '../doc/measure.js'
import { plain } from '../geo/number.js'

export const bytes = (n) => (n < 1000 ? `${n} bytes` : n < 1_000_000 ? `${plain(n / 1000, n < 10_000 ? 1 : 0)} KB` : n < 1_000_000_000 ? `${plain(n / 1_000_000, 1)} MB` : `${plain(n / 1_000_000_000, 1)} GB`)
export const many = (n) => Math.round(n).toLocaleString('en')
export const lasting = (seconds) => (seconds < 60 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`)
export const drawings = (n) => (n === 1 ? 'one drawing' : `${n} drawings`)
export const upper = (text) => text[0].toUpperCase() + text.slice(1)

// sizeAt is how large a drawing is as a picture, by so many times.
export function sizeAt(drawing, by = 1) {
  const { width, height } = viewOf(drawing).size
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) }
}
export const sizeWords = ({ width, height }) => `${plain(width)} × ${plain(height)}`
