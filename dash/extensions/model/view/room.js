// room.js: the colours of the app's theme that a model stands in, as a painter takes them (painter.js).
import { hex, rgba } from '../~kit/controls.js'

// coloursOf reads them where an element of the page has them.
export function coloursOf(el) {
  const style = getComputedStyle(el)
  const token = (name, or) => {
    const parts = rgba(style.getPropertyValue(name).trim() || or)
    return parts ? hex([parts[0], parts[1], parts[2], 1]).slice(0, 7) : or
  }
  const back = token('--fd-stage-bg', '#0e1210')
  const light = parseInt(back.slice(3, 5), 16) > 128
  return {
    back,
    grid: token('--fd-muted', '#6f7b74'),
    lines: light ? 0.5 : 1, // how much is seen of the grid: dark lines on light ground are seen sooner
    picked: token('--fd-route', '#8ab4f8'),
    pointed: token('--fd-route', '#8ab4f8'),
    floor: light ? '#dfe2df' : '#7d8581',
    pool: light ? '#ffffff' : '#c9d4ce',
    light: light ? 0.55 : 0.09,
  }
}
