// sums.js: sums of unknowns, each some whole number of times, and unknowns that follow from others: what a grid (grid.js) has to
// keep so that it closes.

// A sum is a Map: the number of an unknown -> how many times it is in it.
export const plus = (a, b, k = 1) => {
  const out = new Map(a)
  for (const [v, n] of b) {
    const sum = (out.get(v) ?? 0) + n * k
    if (sum) out.set(v, sum)
    else out.delete(v)
  }
  return out
}
export const less = (a) => new Map([...a].map(([v, n]) => [v, -n]))
export const turnedSums = (t, [x, y]) => (t === 0 ? [x, y] : t === 1 ? [less(y), x] : t === 2 ? [less(x), less(y)] : [y, less(x)])

// Relations are unknowns of which some follow from others: `follows` has the sum that each of those is.
export class Relations {
  constructor(isFree) {
    this.follows = new Map()
    this.isFree = isFree // whether an unknown may be any number, or only a whole one
    this.more = -1
  }

  plain(sum) {
    if (![...sum.keys()].some((v) => this.follows.has(v))) return sum
    let out = new Map()
    for (const [v, n] of sum) {
      if (!this.follows.has(v)) out = plus(out, [[v, n]])
      else {
        const own = this.plain(this.follows.get(v))
        this.follows.set(v, own)
        out = plus(out, own, n)
      }
    }
    return out
  }

  // relate has a sum be nothing.
  relate(sum) {
    let rest = this.plain(sum)
    for (;;) {
      if (!rest.size) return
      const all = [...rest]
      const single = all.filter(([, n]) => Math.abs(n) === 1)
      if (single.length) {
        const [v, n] = single.find(([one]) => this.isFree(one)) ?? single.reduce((a, b) => (b[0] > a[0] ? b : a))
        rest.delete(v)
        this.follows.set(v, n > 0 ? less(rest) : rest)
        return
      }
      // No unknown is in it once: with another one for the one that is in it least often it becomes one in the end.
      const [v, n] = all.reduce((a, b) => (Math.abs(b[1]) < Math.abs(a[1]) ? b : a))
      if (all.every(([, m]) => m % n === 0)) rest = new Map(all.map(([u, m]) => [u, m / n]))
      else {
        const other = this.more--
        const own = new Map([[other, 1]])
        for (const [u, m] of all) if (u !== v && Math.round(m / n)) own.set(u, -Math.round(m / n))
        this.follows.set(v, own)
        rest = this.plain(rest)
      }
    }
  }
}
