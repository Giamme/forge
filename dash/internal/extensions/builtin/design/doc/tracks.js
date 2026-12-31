// tracks.js: the columns and rows of a grid as CSS writes them, read as a list and written as short as it goes: repeat(3, 1fr),
// 240px 1fr, repeat(auto-fit, minmax(200px, 1fr)); its named areas; and which cells something in it takes. What it cannot read, a
// subgrid or lines with names, stays as somebody wrote it.
const SIZE = /^(auto|min-content|max-content|0|[\d.]+(fr|px|rem|em|ch|%|v[wh])|var\(--[\w-]+\)|(minmax|fit-content|clamp|min|max|calc)\(.+\))$/
const FITS = /^repeat\(\s*(auto-fit|auto-fill)\s*,\s*minmax\(\s*(?:min\(\s*)?([^(),]+)(?:\s*,\s*100%\s*\))?\s*,\s*1fr\s*\)\s*\)$/

// parted cuts a list at its spaces, or at another mark, but for those in brackets.
function parted(text, mark = ' ') {
  const list = ['']
  let deep = 0
  for (const letter of text.trim()) {
    if (letter === '(') deep++
    if (letter === ')') deep--
    if (!deep && (mark === ' ' ? /\s/.test(letter) : letter === mark)) list.push('')
    else list[list.length - 1] += letter
  }
  return list.map((one) => one.trim()).filter(Boolean)
}

// tracksIn are the sizes that a value names one after another, null for a value that is no such list.
export function tracksIn(value) {
  if (!value || value === 'none') return []
  const list = []
  for (const part of parted(value)) {
    const [, n, said] = /^repeat\(\s*(\d+)\s*,([\s\S]+)\)$/.exec(part) ?? []
    const sizes = n ? parted(said) : [part]
    if (!sizes.every((size) => SIZE.test(size)) || n > 60) return null
    for (let i = 0; i < (n ?? 1); i++) list.push(...sizes)
  }
  return list.length <= 60 ? list : null
}

// saysTracks writes a list, those that are the same as one.
export function saysTracks(list) {
  if (list.length > 2 && list.every((one) => one === list[0])) return `repeat(${list.length}, ${list[0]})`
  return list.join(' ') || 'none'
}

// asManyAs is how a grid takes as many columns as fit: {least, fill}, null for one that does not. fill leaves the room of those
// that are not there, fit gives it to the others.
export function asManyAs(value) {
  const [, how, least] = FITS.exec(value?.trim() ?? '') ?? []
  return how ? { least: least.trim(), fill: how === 'auto-fill' } : null
}
// saysMany never has a column wider than the grid itself: on a phone it is the whole of it.
export const saysMany = ({ least, fill = false }) => `repeat(${fill ? 'auto-fill' : 'auto-fit'}, minmax(min(${least}, 100%), 1fr))`

// pulled is what a list says once the line after track i went by so many px: is are the px that each track has. Two that share
// what there is go on sharing it; any other gets a size of its own.
export function pulled(list, i, by, is) {
  const next = [...list]
  const [a, b] = [Math.max(8, is[i] + by), is[i + 1] === undefined ? 0 : is[i + 1] - by]
  const [mine, its] = [list[i], list[i + 1]].map((one) => (/^[\d.]+fr$/.test(one ?? '') ? parseFloat(one) : null))
  if (mine !== null && its !== null) {
    const [all, wide] = [mine + its, is[i] + is[i + 1]]
    const share = Math.min(all * 0.95, Math.max(all * 0.05, (all * a) / wide))
    const [one, other] = [round(share), round(all - share)]
    return Object.assign(next, { [i]: `${one}fr`, [i + 1]: `${other}fr` })
  }
  // The one that takes what is left is not what somebody means to make so wide: the one beside it is.
  if (mine !== null && list[i + 1] !== undefined) next[i + 1] = `${Math.round(Math.max(8, b))}px`
  else next[i] = `${Math.round(a)}px`
  return next
}
const round = (n) => Number((Math.round(n * 20) / 20).toFixed(2))

// ---- areas

// areasIn are the names in the cells of a grid, a list for each row; [] for one without.
export function areasIn(value) {
  return [...(value ?? '').matchAll(/"([^"]*)"|'([^']*)'/g)].map(([, a, b]) => (a ?? b).trim().split(/\s+/))
}
export const saysAreas = (rows) => (rows.some((row) => row.some((name) => name !== '.')) ? rows.map((row) => `"${row.join(' ')}"`).join(' ') : 'none')

// named gives an area to a block of cells, {column, row, columns, rows} counted from 0: it goes from wherever else it was, and
// what the block cuts in two loses its name.
export function named(rows, name, block, { columns, rows: high }) {
  const inBlock = (x, y) => x >= block.column && x < block.column + block.columns && y >= block.row && y < block.row + block.rows
  const all = Array.from({ length: Math.max(high, block.row + block.rows) }, (_, y) => Array.from({ length: columns }, (__, x) => rows[y]?.[x] ?? '.'))
  const cut = new Set(all.flatMap((row, y) => row.filter((is, x) => inBlock(x, y) && is !== '.')))
  return all.map((row, y) => row.map((is, x) => (inBlock(x, y) ? (name ?? '.') : is === name || cut.has(is) ? '.' : is)))
}
// stacked has the areas of a grid stand under one another, each as wide as all of so many columns: what they are at a width where the
// grid has another number of them.
export const stacked = (rows, columns) => namesIn(rows).map((name) => Array.from({ length: columns }, () => name))
export const isStacked = (rows) => rows.every((row) => row.every((name) => name === row[0]))
export const namesIn = (rows) => [...new Set(rows.flat())].filter((name) => name !== '.')

// ---- what a thing takes of it

// placeIn reads where something stands along one axis from what a browser says of it: {at, span}, at null where the grid puts it.
export function placeIn(start, end) {
  const spanOf = (said) => Number(/^span (\d+)$/.exec(said ?? '')?.[1] ?? 0)
  const lineOf = (said) => (/^-?\d+$/.test(said ?? '') ? Number(said) : null)
  const [from, to] = [lineOf(start), lineOf(end)]
  return { at: from ?? (to !== null && spanOf(start) ? to - spanOf(start) : null), span: from !== null && to !== null && to > from ? to - from : spanOf(end) || spanOf(start) || 1, isWhole: from === 1 && to === -1 }
}
// saysPlace writes it; null for where the grid puts everything by itself.
export function saysPlace({ at = null, span = 1, isWhole = false }) {
  if (isWhole) return '1 / -1'
  if (at === null) return span > 1 ? `span ${span}` : null
  return span > 1 ? `${at} / span ${span}` : String(at)
}
