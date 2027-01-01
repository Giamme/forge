// words.js: what is different between two texts, word by word, in pieces that somebody can read: a word that both have by
// chance, between others that they have not, goes with those.

const PART = /\s+|[\p{L}\p{N}_]+(?:['’.\-/][\p{L}\p{N}_]+)*|[^\s]/gu
const MOST = 1_500_000 // pairs of words that are looked at: beyond it all of a text is another

export const partsOf = (text) => text.match(PART) ?? []

// common finds the longest row of words, or of lines, that both have, as pairs of places.
export function common(before, after) {
  let from = 0
  while (from < before.length && from < after.length && before[from] === after[from]) from++
  let end = 0
  while (end < before.length - from && end < after.length - from && before.at(-1 - end) === after.at(-1 - end)) end++
  const [a, b] = [before.slice(from, before.length - end), after.slice(from, after.length - end)]
  const pairs = Array.from({ length: from }, (_, i) => [i, i])
  if (a.length && b.length && a.length * b.length <= MOST) {
    const wide = b.length + 1
    const best = new Uint16Array((a.length + 1) * wide)
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i * wide + j] = a[i] === b[j] ? best[(i + 1) * wide + j + 1] + 1 : Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1])
    for (let i = 0, j = 0; i < a.length && j < b.length; ) {
      if (a[i] === b[j]) pairs.push([from + i++, from + j++])
      else if (best[(i + 1) * wide + j] >= best[i * wide + j + 1]) i++
      else j++
    }
  }
  for (let i = end; i > 0; i--) pairs.push([before.length - i, after.length - i])
  return pairs
}

const long = (text) => text.trim().length

// differences are the pieces of both, in order: [{same}, {gone, come}, …]. gone is what only the first has at that place,
// come what only the second has; either may be ''.
export function differences(before, after) {
  const [a, b] = [partsOf(before), partsOf(after)]
  const rows = []
  let [i, j] = [0, 0]
  const other = (toA, toB) => {
    if (toA > i || toB > j) rows.push({ gone: a.slice(i, toA).join(''), come: b.slice(j, toB).join('') })
  }
  for (const [atA, atB] of common(a, b)) {
    other(atA, atB)
    if (rows.at(-1)?.same !== undefined) rows.at(-1).same += b[atB]
    else rows.push({ same: b[atB] })
    ;[i, j] = [atA + 1, atB + 1]
  }
  other(a.length, b.length)
  return calm(rows)
}

// calm joins two changes that have less between them than either is long itself.
function calm(rows) {
  for (let again = true; again; ) {
    again = false
    for (let i = 1; i + 1 < rows.length; i++) {
      const { same } = rows[i]
      const [one, two] = [rows[i - 1], rows[i + 1]]
      if (same === undefined || one.same !== undefined || two.same !== undefined) continue
      const size = ({ gone, come }) => Math.max(long(gone), long(come))
      if (long(same) > Math.min(size(one), size(two)) && long(same)) continue
      rows.splice(i - 1, 3, { gone: one.gone + same + two.gone, come: one.come + same + two.come })
      again = true
      break
    }
  }
  // A space that both sides of a change begin or end with is no part of it.
  return rows.flatMap((row) => {
    if (row.same !== undefined || !row.gone || !row.come) return [row]
    const [lead] = /^\s*/.exec(row.gone)
    const [tail] = /\s*$/.exec(row.gone)
    const first = lead && row.come.startsWith(lead) ? lead : ''
    const last = tail && row.come.endsWith(tail) && row.gone.length > first.length + tail.length && row.come.length > first.length + tail.length ? tail : ''
    const cut = (text) => text.slice(first.length, text.length - last.length)
    return [first && { same: first }, { gone: cut(row.gone), come: cut(row.come) }, last && { same: last }].filter(Boolean)
  })
}

// alike says which part of two texts both have, from 0 to 1. Of two that have little in common each is read for itself.
export function alike(rows) {
  let [both, all] = [0, 0]
  for (const { same, gone = '', come = '' } of rows) {
    if (same !== undefined) both += long(same)
    all += same === undefined ? Math.max(long(gone), long(come)) : long(same)
  }
  return all ? both / all : 1
}
