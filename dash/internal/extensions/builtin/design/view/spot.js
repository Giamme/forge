// spot.js: where in a container something is put. Boxes are {x, y, width, height} on the board.

const AXES = {
  x: { from: 'x', size: 'width', cross: 'y', far: 'height' },
  y: { from: 'y', size: 'height', cross: 'x', far: 'width' },
}

// spotIn is where in a container a point puts something: its child number there, and the line to show.
// kids are its children's boxes, in order; along is 'x' for a row and 'y' for a column; back says it runs
// the other way (rtl, row-reverse).
export function spotIn(box, kids, along, back, p) {
  const { from, size, cross, far } = AXES[along]
  const line = (at, start, length) => (along === 'x' ? { x: at, y: start, width: 0, height: length } : { x: start, y: at, width: length, height: 0 })
  if (!kids.length) return { index: 0, line: null }
  // Children that wrapped stand in lines: the one the point is in, or nearest to. A page may have the last of them stand in the
  // first line (order).
  const rows = []
  kids.forEach((kid, i) => {
    const row = rows.findLast((one) => kid[cross] < one.end && kid[cross] + kid[far] > one.start)
    if (row) {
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
