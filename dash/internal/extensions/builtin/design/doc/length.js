// length.js: what a length comes to in pixels, a calc() or a clamp() too, for who can hold no more than a number: a design tool, or
// a file that knows only px and rem.
const UNITS = { px: 1, rem: 16, em: 16, vw: 12.8, vh: 8, dvw: 12.8, dvh: 8, svw: 12.8, svh: 8, lvw: 12.8, lvh: 8, cqw: 12.8, pt: 4 / 3, '': 1 } // of a window of 1280 by 800
const WORD = /\s*([\d.]+)([a-z%]*)|\s*([a-z]+)\(|\s*([-+*/(),])/iy

// pxOf counts a length without tokens in it; null where it cannot, as with a percentage. It rounds to thousandths.
export function pxOf(text) {
  const words = []
  WORD.lastIndex = 0
  while (WORD.lastIndex < text.trimEnd().length) {
    const found = WORD.exec(text)
    if (!found) return null
    const [, n, unit = '', fn, sign] = found
    if (n !== undefined && UNITS[unit.toLowerCase()] === undefined) return null
    words.push(n !== undefined ? Number(n) * UNITS[unit.toLowerCase()] : fn ? { fn: fn.toLowerCase() } : sign)
  }
  let at = 0
  const list = () => {
    const all = [sum()]
    while (words[at] === ',') {
      at++
      all.push(sum())
    }
    if (words[at++] !== ')') throw new Error('open')
    return all
  }
  const one = () => {
    const word = words[at++]
    if (typeof word === 'number') return word
    if (word === '-') return -one()
    if (word === '+') return one()
    if (word === '(') return list()[0]
    const all = word?.fn && list()
    if (word?.fn === 'calc') return all[0]
    if (word?.fn === 'min' || word?.fn === 'max') return Math[word.fn](...all)
    if (word?.fn === 'clamp' && all.length === 3) return Math.max(all[0], Math.min(all[1], all[2]))
    throw new Error('unknown')
  }
  const product = () => {
    let n = one()
    while (words[at] === '*' || words[at] === '/') n = words[at++] === '*' ? n * one() : n / one()
    return n
  }
  const sum = () => {
    let n = product()
    while (words[at] === '+' || words[at] === '-') n = words[at++] === '+' ? n + product() : n - product()
    return n
  }
  try {
    const n = sum()
    return at === words.length && Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null
  } catch {
    return null
  }
}
