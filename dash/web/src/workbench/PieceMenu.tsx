// The menus the extensions' pieces are in (Contract 10): a menu at a point, a piece's own menu, and pieces as
// entries under their extensions' names.
import { useMemo, useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import type { Piece } from '@/lib/extension-pieces'
import { useCommands } from './context'
import { addressOf, hidePiece, kindOf, titleOf, type Point, type Shown } from './use-pieces'

// PointMenu is a menu open at a point. onClose comes once it has closed: taken away before, it would give the keys back
// after a dialog that one of its entries opens has taken them.
export function PointMenu({ point, onClose, children }: { point: Point; onClose: () => void; children: ReactNode }) {
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) }), [point])
  const [closed, setClosed] = useState<Point | null>(null) // the point it was closed at: another opens it again
  return (
    <DropdownMenu open={closed !== point} onOpenChange={(open) => !open && setClosed(point)} onOpenChangeComplete={(open) => !open && closed === point && onClose()}>
      <DropdownMenuContent side="bottom" align="start" sideOffset={2} sticky anchor={anchor} container={point.at.ownerDocument.body} className="max-w-80 min-w-52">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// OwnEntries is a piece's own menu: whose it is, hiding it, and all that its extension adds.
export function OwnEntries({ piece }: { piece: Piece }) {
  const store = useCommands()
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>From {piece.extensionName}</DropdownMenuLabel>
      <DropdownMenuItem onClick={() => hidePiece(store, piece)}>Hide this {kindOf(piece)}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => store.go(addressOf(piece.extension))}>What {piece.extensionName} adds…</DropdownMenuItem>
    </DropdownMenuGroup>
  )
}

// byExtension groups what a menu lists by the extension it is of, as they come.
function byExtension(shown: readonly Shown[]): Shown[][] {
  const groups = new Map<string, Shown[]>()
  for (const one of shown) groups.set(one.piece.extension, [...(groups.get(one.piece.extension) ?? []), one])
  return [...groups.values()]
}

// PieceEntries are pieces as entries of a menu: several of one extension under its name, a single one beside it.
export function PieceEntries({ shown, press }: { shown: readonly Shown[]; press: (piece: Piece) => void }) {
  const store = useCommands()
  const entry = (one: Shown, of?: string) => (
    <DropdownMenuItem key={one.piece.id} data-piece={one.piece.id} disabled={one.state.disabled} onClick={() => press(one.piece)}>
      <Icon name={one.piece.icon ?? 'puzzle'} size={14} className="text-ink-2" />
      <span className="min-w-0 truncate">{titleOf(one)}</span>
      {(one.state.lamp || of) && (
        <span className="ml-auto flex flex-none items-center gap-2 pl-4 mono-meta text-muted-foreground">
          {one.state.lamp && <Lamp state={one.state.lamp} />}
          {of}
        </span>
      )}
    </DropdownMenuItem>
  )
  return (
    <>
      {byExtension(shown).map((group) =>
        group.length === 1 ? (
          entry(group[0], group[0].piece.extensionName)
        ) : (
          <DropdownMenuGroup key={group[0].piece.extension}>
            <DropdownMenuLabel>{group[0].piece.extensionName}</DropdownMenuLabel>
            {group.map((one) => entry(one))}
          </DropdownMenuGroup>
        ),
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => store.go(addressOf())}>What extensions add…</DropdownMenuItem>
    </>
  )
}
