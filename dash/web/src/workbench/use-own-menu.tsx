// A piece's own menu, at a right click on it: whose it is, hiding it, and all that its extension adds.
import { useState, type MouseEvent, type ReactNode } from 'react'
import type { Piece } from '@/lib/extension-pieces'
import { OwnEntries, PointMenu } from './PieceMenu'
import { pointOf, type Point } from './use-pieces'

// useOwnMenu is what a right click on a piece does, the menu to draw beside it, and whether it is open.
export function useOwnMenu(): [(piece: Piece) => (event: MouseEvent) => void, ReactNode, boolean] {
  const [open, setOpen] = useState<{ piece: Piece; point: Point } | null>(null)
  const ask = (piece: Piece) => (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
    setOpen({ piece, point: pointOf(event) })
  }
  const menu = open && (
    <PointMenu point={open.point} onClose={() => setOpen(null)}>
      <OwnEntries piece={open.piece} />
    </PointMenu>
  )
  return [ask, menu, !!open]
}
