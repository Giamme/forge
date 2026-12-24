// places.js: where a comment on lines of a change stands. The author may push again while somebody reviews: a line has
// another number then, or is gone, and GitHub takes no review that has a comment on a line which the changes lack. So a
// comment that waits keeps a digest of what its lines say, of the one before them and of the one after.
import { digest } from './diff.js'

const WORD = /[\p{L}\p{N}]/u
const sides = new WeakMap() // file -> its lines on either side, hunk by hunk: {at, says, bare, on}

// linesIn are the lines of a file's hunks as they were (old) or are (new). bare is one without a word, and on says that
// a comment can be on it: as it was, only on one that goes.
function linesIn(file, side) {
  const known = sides.get(file) ?? {}
  sides.set(file, known)
  const has = ({ kind }) => kind !== (side === 'old' ? '+' : '-')
  return (known[side] ??= file.hunks.map(({ lines }) => lines.filter(has).map((line) => ({ at: line[side], says: digest([line.text]), bare: !WORD.test(line.text), on: side === 'new' || line.kind === '-' }))))
}

// rangeOf are the lines from one to another, as far as they stand in one piece of the changes: GitHub takes no comment
// that goes on beyond it.
export function rangeOf(file, side, began, to) {
  const all = linesIn(file, side).find((lines) => lines.some(({ at }) => at === began))?.filter(({ on }) => on).map(({ at }) => at) ?? [began]
  const end = Math.max(all[0], Math.min(all.at(-1), to))
  return { from: Math.min(began, end), to: Math.max(began, end) }
}

// saysOf is what a comment keeps of its lines.
export function saysOf(file, { side, line, from = line }) {
  const lines = linesIn(file, side).find((all) => all.some(({ at }) => at === line)) ?? []
  const first = lines.findIndex(({ at }) => at === line) - (line - from)
  return Array.from({ length: line - from + 3 }, (_none, i) => lines[first - 1 + i]?.says ?? '')
}

// placeOf finds the lines of a comment in a file as it is now: {line, from}, or null. Of several that say the same it is
// those with the same around them, then those with their number still, then the nearest. Where none of that fits, one is
// sure enough only if there is no other like it and it holds a word.
export function placeOf(file, { side, line, from = line, says }) {
  const long = line - from
  const [before, own, after] = says ? [says[0], says.slice(1, -1), says.at(-1)] : []
  const found = []
  for (const lines of linesIn(file, side)) {
    lines.forEach(({ at, on }, end) => {
      const first = end - long
      if (!on || first < 0 || (own ? own.some((one, i) => one !== lines[first + i].says) : at !== line)) return
      const around = [before && before === lines[first - 1]?.says, after && after === lines[end + 1]?.says].filter(Boolean).length
      const fits = 2 * around + (at === line ? 1 : 0)
      found.push({ at, fits, bare: lines.slice(first, end + 1).every(({ bare }) => bare) })
    })
  }
  const sure = found.filter(({ fits, bare }) => fits || (found.length === 1 && !bare))
  const [best] = sure.sort((a, b) => b.fits - a.fits || Math.abs(a.at - line) - Math.abs(b.at - line))
  return best ? { line: best.at, from: best.at - long } : null
}

// placed is a comment as it stands in the changes now. lost says that they lack its lines, gone that they lack its file.
export function placed(files, one) {
  const file = files.find(({ path }) => path === one.path) ?? files.find(({ kind, from }) => kind === 'renamed' && from === one.path)
  const at = file && placeOf(file, one)
  return { ...one, ...(file && { path: file.path }), ...at, gone: !file, lost: !at }
}

// spanOf names the lines of a comment.
export const spanOf = ({ line, from = line }) => (from !== line ? `lines ${from} to ${line}` : `line ${line}`)
