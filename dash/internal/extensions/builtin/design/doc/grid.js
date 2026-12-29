// grid.js: the columns that a frame is laid out on, kept with it in board.json: how many, the gap between them, the margin
// at the sides, and the width that they take together at most. Things on the frame line up with their edges.
const LIMITS = { columns: [1, 24], gap: [0, 400], margin: [0, 4000], width: [16, 20000] }
const within = (name, value) => Math.min(LIMITS[name][1], Math.max(LIMITS[name][0], Math.round(value)))

// gridOf is the grid of a frame {columns, gap, margin, width}, null for none; width only where one is said.
export function gridOf(frame) {
  const said = frame?.grid
  if (!(said?.columns >= 1)) return null
  const of = (name) => within(name, Number.isFinite(said[name]) ? said[name] : 0)
  return { columns: of('columns'), gap: of('gap'), margin: of('margin'), ...(Number.isFinite(said.width) && { width: of('width') }) }
}

// setGrid gives a frame of a draft its grid; with null, board.json says nothing of one.
export const setGrid = (draft, id, grid) => draft.set(id, { grid: gridOf({ grid }) ?? undefined })

// gridFor is one to begin with, as wide as frames of its kind have them.
export const gridFor = ({ width }) => (width < 600 ? { columns: 4, gap: 16, margin: 16 } : width < 1100 ? { columns: 8, gap: 24, margin: 32 } : { columns: 12, gap: 24, margin: 40 })

// columnsOf are the columns of a frame, {x, width} in px from its left; none where there is no room for them.
export function columnsOf(frame) {
  const grid = gridOf(frame)
  if (!grid) return []
  const all = Math.min(frame.width - grid.margin * 2, grid.width ?? Infinity)
  const width = (all - grid.gap * (grid.columns - 1)) / grid.columns
  return width > 0 ? Array.from({ length: grid.columns }, (_, i) => ({ x: (frame.width - all) / 2 + i * (width + grid.gap), width })) : []
}
