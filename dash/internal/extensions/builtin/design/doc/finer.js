// finer.js: looks that take a value of several parts, read and written as CSS: filters, the shape something is cut to, where it
// fades out, how it goes from one state to the next, and how much of a text shows. What is said in another way stays as it is.

// ---- filters

// FILTERS are the functions of a filter with what each is where nobody says it, in percent or degrees. A blur is paint.js's.
export const FILTERS = [
  { name: 'brightness', title: 'Brightness', first: 100, most: 200, unit: '%' },
  { name: 'contrast', title: 'Contrast', first: 100, most: 200, unit: '%' },
  { name: 'saturate', title: 'Saturation', first: 100, most: 200, unit: '%' },
  { name: 'grayscale', title: 'Grey', first: 0, most: 100, unit: '%' },
  { name: 'sepia', title: 'Sepia', first: 0, most: 100, unit: '%' },
  { name: 'hue-rotate', title: 'Turn the hue', first: 0, most: 360, unit: '°' },
  { name: 'invert', title: 'Negative', first: 0, most: 100, unit: '%' },
]
const callOf = (name) => new RegExp(`(^|\\s)${name}\\(\\s*((?:[^()]|\\([^()]*\\))*?)\\s*\\)`, 'i')

// readFilter is how much of one a filter does: first where it does not, null where it says that in another way.
export function readFilter(text, { name, first, unit }) {
  const [, , said] = callOf(name).exec(text ?? '') ?? []
  if (said === undefined) return first
  const [, n, by] = /^(-?[\d.]+)(%|deg)?$/.exec(said) ?? []
  if (n === undefined || (unit === '°' && by !== 'deg' && Number(n))) return null
  return unit === '°' || by === '%' ? Number(n) : Number(n) * 100
}
// writeFilter is the filter with so much of it, and all else that it does; null when it does nothing any more.
export function writeFilter(text, { name, first, unit }, to) {
  const had = !text || text === 'none' ? '' : text
  const said = to === first || to === null ? '' : `${name}(${unit === '°' ? `${to}deg` : `${to}%`})`
  const next = callOf(name).test(had) ? had.replace(callOf(name), (_, before) => (said ? before + said : before)) : `${had} ${said}`
  return next.replace(/\s+/g, ' ').trim() || null
}

// ---- shapes and edges

export const SHAPES = [
  { value: 'circle(50%)', title: 'Circle' },
  { value: 'ellipse(50% 50%)', title: 'Ellipse' },
  { value: 'polygon(50% 0, 100% 100%, 0 100%)', title: 'Triangle' },
  { value: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)', title: 'Diamond' },
  { value: 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)', title: 'Hexagon' },
  { value: 'polygon(0 0, 100% 0, 100% 88%, 0 100%)', title: 'Slanted below' },
  { value: 'polygon(8% 0, 100% 0, 92% 100%, 0 100%)', title: 'Leaning' },
  { value: 'polygon(0 0, 88% 0, 100% 50%, 88% 100%, 0 100%)', title: 'Arrow' },
]
const fade = (to) => `linear-gradient(${to}, #000 70%, transparent)`
export const FADES = [
  { value: fade('to bottom'), title: 'Below' },
  { value: fade('to top'), title: 'Above' },
  { value: fade('to right'), title: 'At the right' },
  { value: fade('to left'), title: 'At the left' },
  { value: 'linear-gradient(to right, transparent, #000 12%, #000 88%, transparent)', title: 'At both sides' },
  { value: 'radial-gradient(closest-side, #000 60%, transparent)', title: 'All around' },
]
// plain is a value without what two ways of writing the same thing differ in, for one of a list to be found.
export const plain = (value) =>
  (value ?? '')
    .toLowerCase()
    .replace(/rgba?\(0, 0, 0, 0\)/g, 'transparent')
    .replace(/rgb\(0, 0, 0\)|\bblack\b/g, '#000')
    .replace(/\b0(px|%)/g, '0')
    .replace(/ at 50% 50%/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// ---- how it changes

export const CHANGES = [
  { value: 'all', title: 'All that changes' },
  { value: 'background-color, border-color, color, fill, stroke', title: 'Its colours' },
  { value: 'opacity', title: 'How solid it is' },
  { value: 'transform, translate, scale, rotate', title: 'Where it is, its size and turn' },
  { value: 'box-shadow', title: 'Its shadow' },
]
// parts cuts at the commas that stand in no brackets.
const parts = (text, mark = /,/) => {
  const list = ['']
  let deep = 0
  for (const letter of text) {
    if (letter === '(') deep++
    if (letter === ')') deep--
    if (!deep && mark.test(letter)) list.push('')
    else list[list.length - 1] += letter
  }
  return list.map((one) => one.trim()).filter(Boolean)
}
const isTime = (word) => /^[\d.]+m?s$/.test(word)
const isEase = (word) => /^(ease|linear|step-|cubic-bezier\(|steps\()/.test(word)

// readTransition reads how something goes from one state to the next, {what, time, ease, wait}: what are the properties, as CHANGES
// has them. null for none, and undefined where each property goes in a way of its own. kindOf says of a token's name whether
// it is a 'time' or an 'ease'.
export function readTransition(text, kindOf = () => null) {
  if (!text || /^(none|all 0s.*)$/.test(text.trim())) return null
  const list = parts(text).map((one) => {
    const said = { what: 'all', time: '0s', ease: 'ease', wait: '' }
    let times = 0
    for (const word of parts(one, /\s/)) {
      const kind = isTime(word) ? 'time' : isEase(word) ? 'ease' : /^var\(/.test(word) ? kindOf(/--[\w-]+/.exec(word)[0]) : null
      if (kind === 'time') said[times++ ? 'wait' : 'time'] = word
      else if (kind === 'ease') said.ease = word
      else said.what = word
    }
    return said
  })
  const [first] = list
  if (list.some((one) => ['time', 'ease', 'wait'].some((part) => one[part] !== first[part]))) return undefined
  return { ...first, what: list.map(({ what }) => what).join(', ') }
}
export const writeTransition = ({ what = 'all', time, ease = 'ease', wait = '' }) =>
  what
    .split(', ')
    .map((one) => [one, time, ...(ease === 'ease' ? [] : [ease]), ...(wait ? [wait] : [])].join(' '))
    .join(', ')

// ---- how much of a text shows

// WRAPS are the ways that a text goes on in the next line, or does not.
export const WRAPS = [
  { value: 'wrap', title: 'Lines break as they come' },
  { value: 'balance', title: 'Lines of one length, for a heading' },
  { value: 'pretty', title: 'No word alone at the end' },
  { value: 'one', title: 'On one line, whatever comes' },
  { value: 'cut', title: 'On one line, cut off with …' },
]
// linesOf reads that from what a browser says, look(name) being one property: {wrap, most}, most being how many lines show, or null.
export function linesOf(look) {
  const clamp = Number.parseInt(look('-webkit-line-clamp'), 10)
  const isOne = /^(nowrap|pre)$/.test(look('white-space')) || look('text-wrap-mode') === 'nowrap'
  const style = /balance|pretty/.exec(`${look('text-wrap-style')} ${look('text-wrap')}`)?.[0]
  return { wrap: isOne ? (look('text-overflow') === 'ellipsis' ? 'cut' : 'one') : (style ?? 'wrap'), most: Number.isFinite(clamp) ? clamp : null }
}
const NONE = { display: null, '-webkit-box-orient': null, '-webkit-line-clamp': null, overflow: null }
// sayLines is what to write for so many lines, null for all of them; sayWrap for a way to wrap. gone(name, first) is what takes a
// property away.
export const sayLines = (most, gone) => (most ? { display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': String(most), overflow: 'hidden' } : Object.fromEntries(Object.keys(NONE).map((name) => [name, gone(name, { display: 'block', overflow: 'visible' }[name] ?? 'initial')])))
export function sayWrap(wrap, gone) {
  const none = { 'white-space': gone('white-space', 'normal'), 'text-wrap': gone('text-wrap', 'wrap'), 'text-overflow': gone('text-overflow', 'clip') }
  if (wrap === 'one') return { ...none, 'white-space': 'nowrap' }
  if (wrap === 'cut') return { ...none, 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis' }
  return wrap === 'wrap' ? none : { ...none, 'text-wrap': wrap }
}

// ---- a picture in its box

// focusOf is the point of a picture that stays in sight, as parts of its width and height, from an object-position or a
// background-position; null for one that says it in lengths.
export function focusOf(text) {
  const words = { left: 0, top: 0, center: 50, right: 100, bottom: 100 }
  const said = (text ?? '').trim().split(/\s+/)
  const [x, y = '50%'] = said.length === 1 && /^(top|bottom)$/.test(said[0]) ? ['50%', said[0]] : said
  const of = (one) => words[one] ?? (/^-?[\d.]+%$/.test(one) ? parseFloat(one) : /^0(px)?$/.test(one) ? 0 : null)
  const [a, b] = [of(x), of(y)]
  return a === null || b === null || said.length > 2 ? null : { x: a, y: b }
}
export const saysFocus = ({ x, y }) => (x === 50 && y === 50 ? null : `${x}% ${y}%`)

// inSight is the part of a picture that a box shows which it covers, in parts of the picture's own size.
export function inSight(picture, box, { x, y }) {
  const by = Math.max(box.width / picture.width, box.height / picture.height)
  const [width, height] = [box.width / by / picture.width, box.height / by / picture.height]
  return { x: ((1 - width) * x) / 100, y: ((1 - height) * y) / 100, width, height }
}
// focusFor is the point for such a part to begin at x, y: where nothing sticks out there is no other.
export const focusFor = ({ x, y, width, height }) => ({ x: width >= 0.999 ? 50 : within((x / (1 - width)) * 100), y: height >= 0.999 ? 50 : within((y / (1 - height)) * 100) })
const within = (n) => Math.round(Math.min(100, Math.max(0, n)))
