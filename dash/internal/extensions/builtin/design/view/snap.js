// snap.js: where things line up. Boxes are {x, y, width, height} on the board.

const AXES = [
  { from: 'x', size: 'width', cross: 'y', far: 'height' },
  { from: 'y', size: 'height', cross: 'x', far: 'width' },
]
const ALL = [0, 0.5, 1] // a box lines up by its edges and by its middle

// union is the box around some boxes; null for none.
export function union(boxes) {
  const list = boxes.filter(Boolean)
  if (!list.length) return null
  const x = Math.min(...list.map((b) => b.x))
  const y = Math.min(...list.map((b) => b.y))
  return { x, y, width: Math.max(...list.map((b) => b.x + b.width)) - x, height: Math.max(...list.map((b) => b.y + b.height)) - y }
}

export const inside = (box, p) => p.x >= box.x && p.y >= box.y && p.x <= box.x + box.width && p.y <= box.y + box.height
export const touch = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
export const middle = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

// snap says how far to move a box, at most reach, for it to line up with others, and the lines it then
// stands on. parts are the parts of the box that may line up on each axis: 0 its start, .5 its middle, 1 its
// end; an axis that does not move has none.
export function snap(box, others, reach, parts = { x: ALL, y: ALL }) {
  const moved = { ...box }
  const by = { x: 0, y: 0 }
  for (const { from, size } of AXES) {
    let best = reach
    for (const other of others) {
      for (const p of parts[from] ?? []) {
        for (const q of ALL) {
          // A middle lines up with a middle only.
          if ((p === 0.5) !== (q === 0.5)) continue
          const far = other[from] + other[size] * q - (box[from] + box[size] * p)
          if (Math.abs(far) < Math.abs(best) || (best === reach && Math.abs(far) <= reach)) {
            best = far
            by[from] = far
          }
        }
      }
    }
    moved[from] += by[from]
  }
  return { ...by, lines: lines(moved, others, parts) }
}

// lines are the guides a box stands on with others: {axis, at, from, to}.
function lines(box, others, parts) {
  const found = new Map()
  for (const { from, size, cross, far } of AXES) {
    for (const p of parts[from] ?? []) {
      const at = box[from] + box[size] * p
      for (const other of others) {
        for (const q of ALL) {
          if ((p === 0.5) !== (q === 0.5) || Math.abs(other[from] + other[size] * q - at) > 0.01) continue
          const key = `${from} ${at.toFixed(2)}`
          const line = found.get(key) ?? { axis: from, at, from: box[cross], to: box[cross] + box[far] }
          line.from = Math.min(line.from, other[cross])
          line.to = Math.max(line.to, other[cross] + other[far])
          found.set(key, line)
        }
      }
    }
  }
  return [...found.values()]
}

// spread says how far to move a box for it to stand as far from the ones on either side of it as they do
// from each other, along a row or a column: {x, y, gaps}. A guide, which has no width or no height, is none of them.
export function spread(box, others, reach) {
  const by = { x: 0, y: 0, gaps: [] }
  const boxes = others.filter((o) => o.width && o.height)
  for (const { from, size, cross, far } of AXES) {
    const row = boxes.filter((o) => o[cross] < box[cross] + box[far] && o[cross] + o[far] > box[cross]).sort((a, b) => a[from] - b[from])
    const before = row.filter((o) => o[from] + o[size] <= box[from] + reach)
    const after = row.filter((o) => o[from] >= box[from] + box[size] - reach)
    const [a, b] = [before.at(-1), after[0]]
    const spots = []
    // Between two of them, in the middle; after two, or before two, as far as they stand apart.
    if (a && b) spots.push((a[from] + a[size] + b[from] - box[size]) / 2)
    if (before.length > 1) spots.push(a[from] + a[size] + (a[from] - before.at(-2)[from] - before.at(-2)[size]))
    if (after.length > 1) spots.push(b[from] - (after[1][from] - b[from] - b[size]) - box[size])
    const near = spots.map((s) => s - box[from]).filter((d) => Math.abs(d) <= reach).sort((m, n) => Math.abs(m) - Math.abs(n))[0]
    if (near === undefined) continue
    by[from] = near
    const own = { ...box, [from]: box[from] + near }
    const all = [...row, own].sort((m, n) => m[from] - n[from])
    const gap = (m, n) => ({ axis: from, from: m[from] + m[size], to: n[from], at: (Math.max(m[cross], n[cross]) + Math.min(m[cross] + m[far], n[cross] + n[far])) / 2 })
    const at = all.indexOf(own)
    const gaps = []
    for (let i = Math.max(0, at - 2); i < Math.min(all.length - 1, at + 2); i++) if (all[i + 1][from] > all[i][from] + all[i][size]) gaps.push(gap(all[i], all[i + 1]))
    const mine = gaps.find((g) => g.to === own[from] || g.from === own[from] + own[size])
    if (mine) by.gaps.push(...gaps.filter((g) => Math.abs(g.to - g.from - (mine.to - mine.from)) < 0.6))
  }
  return by
}

// distances are the straight ways from a box to another one: to the edges of one around it, and to the
// nearest edge of one beside it. {axis, from, to, at}
export function distances(box, other) {
  const list = []
  for (const { from, size, cross, far } of AXES) {
    const [a, b] = [box[from], box[from] + box[size]]
    const [c, d] = [other[from], other[from] + other[size]]
    const low = Math.max(box[cross], other[cross])
    const high = Math.min(box[cross] + box[far], other[cross] + other[far])
    const at = low < high ? (low + high) / 2 : box[cross] + box[far] / 2
    if (a >= c && b <= d) list.push({ axis: from, from: c, to: a, at }, { axis: from, from: b, to: d, at })
    else if (b <= c) list.push({ axis: from, from: b, to: c, at })
    else if (d <= a) list.push({ axis: from, from: d, to: a, at })
  }
  return list.filter((l) => l.to - l.from > 0.4)
}

// spotIn is where in a container a point puts something: its child number there, and the line to show.
// kids are its children's boxes, in order; along is 'x' for a row and 'y' for a column; back says it runs
// the other way (rtl, row-reverse).
export function spotIn(box, kids, along, back, p) {
  const { from, size, cross, far } = AXES.find((a) => a.from === along)
  const line = (at, start, length) => (along === 'x' ? { x: at, y: start, width: 0, height: length } : { x: start, y: at, width: length, height: 0 })
  if (!kids.length) return { index: 0, line: null }
  // Children that wrapped stand in lines: the one the point is in, or nearest to.
  const rows = []
  kids.forEach((kid, i) => {
    const row = rows.at(-1)
    if (row && kid[cross] < row.end && kid[cross] + kid[far] > row.start) {
      row.kids.push(i)
      row.start = Math.min(row.start, kid[cross])
      row.end = Math.max(row.end, kid[cross] + kid[far])
    } else rows.push({ kids: [i], start: kid[cross], end: kid[cross] + kid[far] })
  })
  const away = (row) => Math.max(row.start - p[cross], p[cross] - row.end, 0)
  const row = rows.reduce((a, b) => (away(b) < away(a) ? b : a))
  const after = (kid) => (back ? p[from] < kid[from] + kid[size] / 2 : p[from] > kid[from] + kid[size] / 2)
  const n = row.kids.filter((i) => after(kids[i])).length
  const [last, next] = [kids[row.kids[n - 1]], kids[row.kids[n]]]
  const [low, high] = back ? [next, last] : [last, next]
  const at = low && high ? (low[from] + low[size] + high[from]) / 2 : low ? Math.min(low[from] + low[size] + 4, Math.max(box[from] + box[size] - 1, low[from] + low[size])) : Math.max(high[from] - 4, Math.min(box[from] + 1, high[from]))
  return { index: n < row.kids.length ? row.kids[n] : row.kids.at(-1) + 1, line: line(at, row.start, row.end - row.start) }
}
