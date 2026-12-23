// dockview keeps the size each tile is drawn at, and lays tiles out again from those as if they were their whole
// parts of the page. With a gap between the tiles they add up to less than the page, so it shares out what is
// missing by size: a tile grew or shrank a little at each visit of its page, and at each Undo. withWholeSizes gives
// every tile its part of the gaps back before a layout is kept.
import type { SerializedDockview } from 'dockview-react'

type Grid = SerializedDockview['grid']

interface Node {
  data: unknown
  size?: number
  visible?: boolean
}

export function withWholeSizes(grid: Grid): Grid {
  // length is the room of a row or a column along its tiles, breadth the room across them.
  const walk = (node: Node, length: number, breadth: number) => {
    if (!Array.isArray(node.data)) return
    const parts = node.data as Node[]
    for (const part of parts) walk(part, breadth, part.size ?? 0)
    // A hidden tile is kept at the whole size it had.
    const shown = parts.filter((part) => part.visible !== false)
    const missing = length - shown.reduce((sum, part) => sum + (part.size ?? 0), 0)
    if (missing > 0) for (const part of shown) part.size = (part.size ?? 0) + missing / shown.length
  }
  const across = grid.orientation === 'HORIZONTAL'
  walk(grid.root as Node, across ? grid.width : grid.height, across ? grid.height : grid.width)
  return grid
}
