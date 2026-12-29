// letters.js: how large words are, as this browser sets them, for all that measures a drawing (measure.js).
import { measure } from '../doc/measure.js'

const LARGE = 100 // px the letters are measured at: small ones are set to whole pixels
const pen = new OffscreenCanvas(1, 1).getContext('2d')

measure.text = (words, { family, size, weight, style, spacing }) => {
  const k = size / LARGE
  pen.font = `${LARGE}px serif` // stays where the next is none
  pen.font = `${style} ${weight} ${LARGE}px ${family || 'serif'}`
  pen.letterSpacing = `${spacing / k}px`
  const { width, fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = pen.measureText(words)
  return { width: width * k, ascent: ascent * k, descent: descent * k }
}
