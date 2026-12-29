// pieces.js: which word each piece of a sentence's sounds is of. Most words are one piece. But "API" is three, a dash is
// none, "of the" is said as one (ʌvðə), and "the" sounds another way alone than it does before a word: so the pieces are
// laid beside those that the words are when each stands alone, where they are most alike.
const WIDE = 16 // pieces that one row may be ahead of the other
const LOST = 1 // what it costs to leave one out
const APART = 0.05 // and to take two for one

// The marks of stress are not looked at: they differ with the words around.
const letters = (sound) => [...sound.replace(/[ˈˌ]|\P{L}/gu, '')]

// unlike is how much two sounds differ: 0 is the same, 1 nothing alike.
function unlike(a, b) {
  const most = Math.max(a.length, b.length)
  if (!most) return 0
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  a.forEach((letter, i) => {
    const next = [i + 1]
    b.forEach((other, j) => next.push(Math.min(row[j] + (letter === other ? 0 : 1), row[j + 1] + 1, next[j] + 1)))
    row = next
  })
  return row[b.length] / most
}

// wordsOf answers, for each piece of `sounds`, the words that are said in it: [{word, from, to}], from and to being the part
// of the piece's time, 0 to 1. alone has the pieces that each word is by itself.
export function wordsOf(sounds, alone) {
  const [a, b] = [alone.flatMap((pieces, word) => pieces.map((sound) => ({ word, sound: letters(sound) }))), sounds.map(letters)]
  const [n, m] = [a.length, b.length]
  const wide = m + 1
  const cost = new Float32Array((n + 1) * wide).fill(Infinity)
  const step = new Uint8Array((n + 1) * wide) // how many of a (tens) and of b (ones) go together there
  cost[n * wide + m] = 0
  const slope = n ? m / n : 0
  for (let i = n; i >= 0; i--) {
    const middle = i * slope
    for (let j = Math.min(m, Math.ceil(middle + WIDE)); j >= Math.max(0, Math.floor(middle - WIDE)); j--) {
      const here = i * wide + j
      const go = (many, more, price) => {
        const all = price + cost[(i + many) * wide + j + more]
        if (all < cost[here]) [cost[here], step[here]] = [all, many * 10 + more]
      }
      if (i < n && j < m) {
        go(1, 1, unlike(a[i].sound, b[j]))
        for (let k = 2; k <= 3 && i + k <= n; k++) go(k, 1, unlike(a.slice(i, i + k).flatMap(({ sound }) => sound), b[j]) + APART * (k - 1))
        if (j + 2 <= m) go(1, 2, unlike(a[i].sound, [...b[j], ...b[j + 1]]) + APART)
      }
      if (i < n) go(1, 0, LOST)
      if (j < m) go(0, 1, LOST)
    }
  }
  const out = sounds.map(() => [])
  let [i, j] = [0, 0]
  while (i < n || j < m) {
    const [many, more] = [Math.floor(step[i * wide + j] / 10), step[i * wide + j] % 10]
    if (!many && !more) break
    if (many && more) {
      const some = a.slice(i, i + many)
      const all = some.reduce((sum, { sound }) => sum + Math.max(1, sound.length), 0)
      for (let k = j; k < j + more; k++) {
        let from = 0
        for (const { word, sound } of some) {
          const to = from + Math.max(1, sound.length) / all
          out[k].push({ word, from, to })
          from = to
        }
      }
    } else if (more) out[j].push({ word: a[Math.max(0, i - 1)]?.word ?? 0, from: 0, to: 1 })
    ;[i, j] = [i + many, j + more]
  }
  return out
}
