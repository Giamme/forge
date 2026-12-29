// align.js: which words were spoken for each word that was written. "87%" is spoken as "eighty seven percent", and
// "src/lib/app.ts" as eight words or so.

const MOST = 4_000_000 // pairs of words that are compared: past it the words are shared out evenly

const plain = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// align answers, for each written word that is heard, {at, end (its characters in the text), first, last (its words among
// the spoken ones)}. said answers how a piece of the text is read out, and so how many words it is good for.
export function align(text, spoken, said = (word) => word) {
  const written = [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => ({ word, at: index, end: index + word.length }))
  const [a, b] = [written.map(({ word }) => plain(word)), spoken.map(plain)]
  const out = []
  // share gives the spoken words from j to j2 to the written ones from i to i2, each as many as it is good for.
  const share = (i, i2, j, j2) => {
    if (j === j2) return
    if (i === i2) {
      // Words that nobody wrote go with the one before them.
      if (out.length) out.at(-1).last = j2 - 1
      return
    }
    const worth = written.slice(i, i2).map(({ word }) => said(word).split(/\s+/).filter(plain).length)
    const all = worth.reduce((sum, n) => sum + n, 0)
    if (!all) return
    let sum = 0
    let from = j
    worth.forEach((n, k) => {
      sum += n
      const to = j + Math.round(((j2 - j) * sum) / all)
      if (to > from) out.push({ at: written[i + k].at, end: written[i + k].end, first: from, last: to - 1 })
      from = to
    })
  }
  let [i, j] = [0, 0]
  for (const [p, q] of common(a, b)) {
    share(i, p, j, q)
    out.push({ at: written[p].at, end: written[p].end, first: q, last: q })
    ;[i, j] = [p + 1, q + 1]
  }
  share(i, a.length, j, b.length)
  return out
}

// common is the longest run of words that both have in the same order, as pairs of their places.
function common(a, b) {
  const [n, m] = [a.length, b.length]
  if (n * m > MOST) return []
  const wide = m + 1
  const most = new Uint16Array((n + 1) * wide)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      most[i * wide + j] = a[i] && a[i] === b[j] ? most[(i + 1) * wide + j + 1] + 1 : Math.max(most[(i + 1) * wide + j], most[i * wide + j + 1])
  const pairs = []
  for (let [i, j] = [0, 0]; i < n && j < m; ) {
    if (a[i] && a[i] === b[j]) pairs.push([i++, j++])
    else if (most[(i + 1) * wide + j] >= most[i * wide + j + 1]) i++
    else j++
  }
  return pairs
}
