// rows.js: a file line by line, held against how it was before: which lines came, which went, and which say something else now.
import { codeIn, linesOf } from './paper.js'
import { pairsOf } from './pairs.js'
import { common } from './words.js'

const MANY = 400 // lines on both sides of a place that are looked at to find which became which

// inFile are the lines of a file, without the empty one that its last line end makes.
function inFile(text) {
  const all = linesOf(text)
  return all.at(-1) === '' ? all.slice(0, -1) : all
}

// rowsIn are its lines with those that went: [{text, was, n, head}]. was is undefined where the file is not held against any
// other, the same text for a line that is as it was, and null for one that came; text is null for one that went. n is the
// number of a line, and head says that it is a heading.
export function rowsIn(text, before = undefined) {
  const now = inFile(text)
  const code = codeIn(now)
  const rowOf = (i, was) => ({ text: now[i], was, n: i + 1, head: !code[i] && /^ {0,3}#{1,6}\s/.test(now[i]) })
  if (before === undefined) return now.map((_, i) => rowOf(i, undefined))
  const old = inFile(before)
  const rows = []
  let [i, j] = [0, 0]
  const other = (toOld, toNow) => {
    const [gone, come] = [old.slice(i, toOld).map((line) => ({ text: line })), now.slice(j, toNow).map((line, k) => ({ text: line, i: j + k }))]
    const says = (one, two) => !!one.text.trim() && !!two.text.trim()
    const pairs = gone.length * come.length > MANY ? [...gone.map((one) => [one, null]), ...come.map((one) => [null, one])] : pairsOf(gone, come, says)
    for (const [one, two] of pairs) rows.push(two ? rowOf(two.i, one?.text ?? null) : { text: null, was: one.text, n: null, head: false })
  }
  for (const [atOld, atNow] of common(old, now)) {
    other(atOld, atNow)
    rows.push(rowOf(atNow, old[atOld]))
    ;[i, j] = [atOld + 1, atNow + 1]
  }
  other(old.length, now.length)
  return rows
}
