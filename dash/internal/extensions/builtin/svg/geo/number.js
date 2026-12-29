// number.js: numbers as a drawing's file writes them: rounded, with nothing that says nothing.

// number writes a number with at most that many decimals: 0.50 is .5, -0 is 0.
export function number(value, digits = 3) {
  const text = (Math.round(value * 10 ** digits) / 10 ** digits || 0).toFixed(digits)
  const short = text.includes('.') ? text.replace(/\.?0+$/, '') : text
  return short === '-0' ? '0' : short.replace(/^(-?)0\./, '$1.')
}

// plain is the same with its zero, for a place people read.
export const plain = (value, digits = 2) => String(Math.round(value * 10 ** digits) / 10 ** digits || 0)

// digitsFor is how many decimals a drawing of that size needs, so that rounding moves nothing a person sees: a
// step is a few thousandths of the drawing's larger side at most.
export function digitsFor(size) {
  if (!(size > 0)) return 3
  return Math.min(5, Math.max(0, Math.ceil(Math.log10(4000 / size))))
}

const NUMBER = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|rem|ex|%)?\s*$/i
const UNITS = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, rem: 16, ex: 8 }

// length reads a length as pixels, a percentage of whole; undefined for one that is none.
export function length(text, whole) {
  const found = NUMBER.exec(String(text ?? ''))
  if (!found) return undefined
  if (found[2] === '%') return whole === undefined ? undefined : (Number(found[1]) / 100) * whole
  return Number(found[1]) * (UNITS[found[2]?.toLowerCase() ?? 'px'] ?? 1)
}
