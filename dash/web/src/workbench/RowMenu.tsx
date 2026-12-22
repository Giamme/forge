// The menu of a row in one of the app's lists: what the app does with the thing first, then what the
// extensions add to its slot (Contract 10). A list opens it through use-row-menu.tsx.
import { Icon, type IconName } from '@/components/icons'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import type { SlotContext, SlotName } from '@/lib/extension-pieces'
import { PieceEntries, PointMenu } from './PieceMenu'
import { pressable, usePlaced, usePress, type Point } from './use-pieces'

// RowEntry is something the app itself does with a row.
export interface RowEntry {
  title: string
  icon?: IconName
  keys?: string // the key that does the same in the list
  run: () => void
}

// RowThing is what a row is about.
export interface RowThing {
  context: SlotContext
  own: readonly RowEntry[]
}

export function RowMenu({ slot, thing, point, onClose }: { slot: SlotName; thing: RowThing; point: Point; onClose: () => void }) {
  const placed = usePlaced(slot, thing.context)
  const press = usePress(placed.context)
  // A mark the pointer can press is an entry here, for the keyboard.
  const shown = [...placed.marks.filter(({ piece }) => pressable(piece)), ...placed.keys, ...placed.more]
  return (
    <PointMenu point={point} onClose={onClose}>
      {thing.own.map((entry) => (
        <DropdownMenuItem key={entry.title} onClick={entry.run}>
          {entry.icon && <Icon name={entry.icon} size={14} className="text-ink-2" />}
          <span className="min-w-0 truncate">{entry.title}</span>
          {entry.keys && <DropdownMenuShortcut>{entry.keys}</DropdownMenuShortcut>}
        </DropdownMenuItem>
      ))}
      {thing.own.length > 0 && shown.length > 0 && <DropdownMenuSeparator />}
      {shown.length > 0 && <PieceEntries shown={shown} press={press} />}
    </PointMenu>
  )
}
