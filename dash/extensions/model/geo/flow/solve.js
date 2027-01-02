// solve.js: many equations of few unknowns each, solved at once and to the last bit alike each time: a sum of squares whose
// least is looked for. The unknowns are put in an order in which little is added to them (the surface is cut in halves again
// and again, and what lies on the cut comes last), and then the matrix becomes L D Lᵀ.

const FEW = 48 // unknowns that are not divided any more

// Sums is a matrix that is the same on both sides of its middle, while it is put together: add(i, j, n) for i and j both ways
// at once.
export class Sums {
  constructor(size, room = 1 << 16) {
    this.size = size
    this.many = 0
    this.rows = new Int32Array(room)
    this.columns = new Int32Array(room)
    this.numbers = new Float64Array(room)
  }

  add(i, j, n) {
    if (n === 0) return
    if (this.many === this.rows.length) {
      for (const key of ['rows', 'columns', 'numbers']) {
        const more = new this[key].constructor(this.many * 2)
        more.set(this[key])
        this[key] = more
      }
    }
    const k = this.many++
    this.rows[k] = i < j ? i : j
    this.columns[k] = i < j ? j : i
    this.numbers[k] = n
  }

  // nearer solves it step by step from a guess, for one in which what stands in the middle counts for much: a few steps do then.
  nearer() {
    const { size: n, many, rows, columns, numbers } = this
    const middle = new Float64Array(n)
    const start = new Int32Array(n + 1)
    for (let k = 0; k < many; k++) {
      if (rows[k] === columns[k]) middle[rows[k]] += numbers[k]
      else {
        start[rows[k] + 1]++
        start[columns[k] + 1]++
      }
    }
    for (let i = 0; i < n; i++) start[i + 1] += start[i]
    const fill = start.slice()
    const [at, much] = [new Int32Array(start[n]), new Float64Array(start[n])]
    for (let k = 0; k < many; k++) {
      const [i, j] = [rows[k], columns[k]]
      if (i === j) continue
      at[fill[i]] = j
      much[fill[i]++] = numbers[k]
      at[fill[j]] = i
      much[fill[j]++] = numbers[k]
    }
    const by = (x, out) => {
      for (let i = 0; i < n; i++) {
        let sum = middle[i] * x[i]
        for (let p = start[i]; p < start[i + 1]; p++) sum += much[p] * x[at[p]]
        out[i] = sum
      }
      return out
    }
    return (right, guess) => {
      const x = Float64Array.from(guess)
      const way = new Float64Array(n)
      const moved = new Float64Array(n)
      const left = by(x, new Float64Array(n))
      let [was, first] = [0, 0]
      for (let i = 0; i < n; i++) {
        left[i] = right[i] - left[i]
        first += (right[i] * right[i]) / middle[i]
      }
      for (let step = 0; step < 200; step++) {
        let now = 0
        for (let i = 0; i < n; i++) now += (left[i] * left[i]) / middle[i]
        if (now <= first * 1e-12) break
        const share = step ? now / was : 0
        for (let i = 0; i < n; i++) way[i] = left[i] / middle[i] + way[i] * share
        by(way, moved)
        let bend = 0
        for (let i = 0; i < n; i++) bend += way[i] * moved[i]
        const far = now / bend
        for (let i = 0; i < n; i++) {
          x[i] += way[i] * far
          left[i] -= moved[i] * far
        }
        was = now
      }
      return x
    }
  }

  // solver is what solves it. places says where the unknowns lie, three numbers for each group of `wide` that follow one another.
  solver(places, wide = 1) {
    return new Solver(this, places, wide)
  }
}

export class Solver {
  constructor({ size: n, many, rows, columns, numbers }, places, wide) {
    const order = halved(n, wide, many, rows, columns, places)
    const place = new Int32Array(n)
    order.forEach((i, k) => (place[i] = k))
    // The upper half, column after column, in the new order, each place once.
    const start = new Int32Array(n + 1)
    const [low, high] = [new Int32Array(many), new Int32Array(many)]
    for (let k = 0; k < many; k++) {
      const [a, b] = [place[rows[k]], place[columns[k]]]
      low[k] = a < b ? a : b
      high[k] = a < b ? b : a
      start[high[k] + 1]++
    }
    for (let i = 0; i < n; i++) start[i + 1] += start[i]
    const fill = start.slice()
    const [at, much] = [new Int32Array(many), new Float64Array(many)]
    for (let k = 0; k < many; k++) {
      const o = fill[high[k]]++
      at[o] = low[k]
      much[o] = numbers[k]
    }
    Object.assign(this, { n, order, place })
    this.factor(start, at, much)
  }

  // factor makes L and D: first how many numbers each column of L has, then those.
  factor(start, at, much) {
    const { n } = this
    const up = new Int32Array(n).fill(-1)
    const flag = new Int32Array(n).fill(-1)
    const count = new Int32Array(n)
    for (let k = 0; k < n; k++) {
      flag[k] = k
      for (let p = start[k]; p < start[k + 1]; p++) {
        for (let i = at[p]; i < k && flag[i] !== k; i = up[i]) {
          if (up[i] < 0) up[i] = k
          count[i]++
          flag[i] = k
        }
      }
    }
    const first = new Int32Array(n + 1)
    for (let k = 0; k < n; k++) first[k + 1] = first[k] + count[k]
    const row = new Int32Array(first[n])
    const low = new Float64Array(first[n])
    const middle = new Float64Array(n)
    const now = new Float64Array(n)
    const list = new Int32Array(n)
    const path = new Int32Array(n)
    count.fill(0)
    flag.fill(-1)
    for (let k = 0; k < n; k++) {
      let top = n
      flag[k] = k
      for (let p = start[k]; p < start[k + 1]; p++) {
        let i = at[p]
        now[i] += much[p]
        let many = 0
        for (; flag[i] !== k; i = up[i]) {
          path[many++] = i
          flag[i] = k
        }
        while (many > 0) list[--top] = path[--many]
      }
      let d = now[k]
      now[k] = 0
      for (; top < n; top++) {
        const i = list[top]
        const y = now[i]
        now[i] = 0
        const end = first[i] + count[i]
        for (let p = first[i]; p < end; p++) now[row[p]] -= low[p] * y
        const l = y / middle[i]
        d -= l * y
        row[end] = k
        low[end] = l
        count[i]++
      }
      middle[k] = d
    }
    Object.assign(this, { first, row, low, middle, up })
  }

  // solve gives the unknowns for what stands on the right.
  solve(right) {
    const { n, order, first, row, low, middle } = this
    const x = new Float64Array(n)
    for (let k = 0; k < n; k++) x[k] = right[order[k]]
    for (let k = 0; k < n; k++) {
      const y = x[k]
      if (y !== 0) for (let p = first[k]; p < first[k + 1]; p++) x[row[p]] -= low[p] * y
    }
    for (let k = n - 1; k >= 0; k--) {
      let y = x[k] / middle[k]
      for (let p = first[k]; p < first[k + 1]; p++) y -= low[p] * x[row[p]]
      x[k] = y
    }
    const out = new Float64Array(n)
    for (let k = 0; k < n; k++) out[order[k]] = x[k]
    return out
  }

  // half goes half of that way: with it for b and for c, the sum of their products is what b · A⁻¹ c is. entries are pairs of
  // an unknown and its number; it gives { at, much } of those that are not nothing.
  half(entries) {
    const { place, first, row, low, middle, up } = this
    this.work ??= new Float64Array(this.n)
    this.seen ??= new Uint8Array(this.n)
    const { work, seen } = this
    const list = []
    for (let k = 0; k < entries.length; k += 2) {
      const i = place[entries[k]]
      work[i] += entries[k + 1]
      for (let j = i; j >= 0 && !seen[j]; j = up[j]) {
        seen[j] = 1
        list.push(j)
      }
    }
    const at = Int32Array.from(list).sort()
    const much = new Float64Array(at.length)
    for (let k = 0; k < at.length; k++) {
      const i = at[k]
      const y = work[i]
      work[i] = 0
      seen[i] = 0
      if (y === 0) continue
      for (let p = first[i]; p < first[i + 1]; p++) work[row[p]] -= low[p] * y
      much[k] = y / Math.sqrt(middle[i])
    }
    return { at, much }
  }
}

// besideOf lists for each group of `wide` unknowns those that it is in a sum with: { start, beside }.
function besideOf(groups, wide, many, rows, columns) {
  const start = new Int32Array(groups + 1)
  const each = (work) => {
    for (let k = 0; k < many; k++) {
      const [a, b] = [(rows[k] / wide) | 0, (columns[k] / wide) | 0]
      if (a !== b) work(a, b)
    }
  }
  each((a, b) => {
    start[a + 1]++
    start[b + 1]++
  })
  for (let i = 0; i < groups; i++) start[i + 1] += start[i]
  const fill = start.slice()
  const beside = new Int32Array(start[groups])
  each((a, b) => {
    beside[fill[a]++] = b
    beside[fill[b]++] = a
  })
  return { start, beside }
}

// middleOf is where some places are cut across, where they are longest: { axis, middle }.
function middleOf(list, places) {
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (const i of list) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], places[i * 3 + k])
      high[k] = Math.max(high[k], places[i * 3 + k])
    }
  }
  const far = high.map((h, k) => h - low[k])
  const axis = far[0] >= far[1] && far[0] >= far[2] ? 0 : far[1] >= far[2] ? 1 : 2
  const along = Float64Array.from(list, (i) => places[i * 3 + axis]).sort()
  return { axis, middle: along[along.length >> 1] }
}

// halved is an order of the unknowns: those of the one half of a surface, those of the other, and then those that lie between.
// Each half is halved again. places are three numbers for each group of them.
function halved(n, wide, many, rows, columns, places) {
  const groups = Math.ceil(n / wide)
  const { start, beside } = besideOf(groups, wide, many, rows, columns)
  // What comes last is put in first here, and all of it turned round at the end.
  const order = new Int32Array(groups)
  let done = 0
  const put = (list) => {
    for (const i of list) order[done++] = i
  }
  const side = new Int32Array(groups).fill(-1)
  const touches = (i, other) => {
    for (let p = start[i]; p < start[i + 1]; p++) if (side[beside[p]] === other) return true
    return false
  }
  const stack = [Int32Array.from({ length: groups }, (_, i) => i)]
  // cut is the number of the side below, cut + 1 that of the one above.
  for (let cut = 0; stack.length; cut += 2) {
    const list = stack.pop()
    if (list.length <= FEW) {
      put(list)
      continue
    }
    const { axis, middle } = middleOf(list, places)
    for (const i of list) side[i] = places[i * 3 + axis] < middle ? cut : cut + 1
    // Of those with one on the other side beside them the ones of the side that has fewer such lie between.
    const edge = [cut, cut + 1].map((own) => list.filter((i) => side[i] === own && touches(i, own === cut ? cut + 1 : cut)))
    const between = edge[0].length <= edge[1].length ? edge[0] : edge[1]
    put(between)
    for (const i of between) side[i] = -1
    const parts = [cut, cut + 1].map((own) => list.filter((i) => side[i] === own))
    // All in one place: there is nothing to cut across.
    if (!between.length && parts.some((part) => !part.length)) put(list)
    else stack.push(...parts.filter((part) => part.length))
  }
  order.reverse()
  const out = new Int32Array(n)
  let k = 0
  for (const g of order) for (let i = g * wide; i < Math.min(n, g * wide + wide); i++) out[k++] = i
  return out
}
