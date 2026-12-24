// rows.js: pictures of all shapes in rows that fill the width, each row as high as its pictures make it.
const [NARROW, WIDE] = [0.45, 3] // shapes beyond these are shown cut, or they would leave no room for the others

const shapeOf = ({ width, height, shape = width && height ? width / height : 4 / 3 }) => Math.min(WIDE, Math.max(NARROW, shape))

// rowsOf answers [{height, items: [{item, width}]}] for a width of so many pixels: no row is higher than `high`, and the
// last one is not stretched, nor higher than the one above it.
export function rowsOf(items, { width, high = 210, gap = 8 }) {
  const rows = []
  let row = []
  let sum = 0
  const close = (height) => {
    const left = width - gap * (row.length - 1)
    const full = Math.abs(height * sum - left) < 1
    let at = 0
    rows.push({
      height: Math.round(height),
      // The last picture of a full row takes what rounding left over.
      items: row.map(({ item, shape }, i) => {
        const wide = full && i === row.length - 1 ? left - at : Math.round(shape * height)
        at += wide
        return { item, width: Math.max(1, wide) }
      }),
    })
    row = []
    sum = 0
  }
  for (const item of items) {
    const shape = shapeOf(item)
    row.push({ item, shape })
    sum += shape
    const height = (width - gap * (row.length - 1)) / sum
    if (height <= high) close(height)
  }
  if (row.length) close(Math.min(high, rows.at(-1)?.height ?? high, (width - gap * (row.length - 1)) / sum))
  return rows
}

// beside is the item that an arrow key goes to from the one at `key`: left and right go on over the ends of the rows, up and
// down to what lies above or below its middle.
export function beside(groups, key, way) {
  const rows = groups.flatMap(({ rows: some }) => some)
  const all = rows.flatMap(({ items }) => items.map(({ item }) => item))
  const at = all.findIndex((item) => item.key === key)
  if (at < 0) return all[0]?.key ?? null
  if (way === 'ArrowLeft' || way === 'ArrowRight') return all[Math.min(all.length - 1, Math.max(0, at + (way === 'ArrowRight' ? 1 : -1)))].key
  if (way === 'Home' || way === 'End') return all.at(way === 'Home' ? 0 : -1).key
  const y = rows.findIndex(({ items }) => items.some(({ item }) => item.key === key))
  const next = rows[y + (way === 'ArrowDown' ? 1 : -1)]
  if (!next) return key
  const middles = ({ items }) => {
    let left = 0
    return items.map(({ item, width }) => {
      const middle = left + width / 2
      left += width
      return { item, middle }
    })
  }
  const { middle } = middles(rows[y]).find(({ item }) => item.key === key)
  return middles(next).sort((a, b) => Math.abs(a.middle - middle) - Math.abs(b.middle - middle))[0].item.key
}
