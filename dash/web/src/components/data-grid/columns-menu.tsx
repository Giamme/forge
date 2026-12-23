// The Columns menu of a grid's panel: which columns show, which have no room now, and Reset, which puts
// the columns, their widths and the sorting back as the panel first had them. A tick on a column with no
// room keeps it, and the grid scrolls sideways or leaves out one that matters less.
import { useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { usePrefsStore } from '@/lib/prefs'
import { columnHint, columnName, keepColumn, resetColumns, type GridTable } from './grid'

const NONE: readonly string[] = []
const never = () => () => {}

export function GridColumnsMenu<T extends object>({ table, id }: { table: GridTable<T>; id: string }) {
  const prefs = usePrefsStore()
  const fit = table.options.meta?.fit
  const out = useSyncExternalStore(fit?.subscribe ?? never, fit?.get ?? (() => NONE))
  const columns = table.getAllLeafColumns()
  const left = columns.filter((column) => out.includes(column.id)).map((column) => columnName(column))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="sm" title={left.length ? `No room now for ${left.join(', ')}` : undefined}>
            Columns{' '}
            {left.length > 0 && <span className="mono-meta text-muted-foreground">{`${left.length} more`}</span>}
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          {columns
            .filter((column) => column.getCanHide())
            .map((column) => {
              const cut = out.includes(column.id)
              return (
                <DropdownMenuCheckboxItem
                  key={column.id}
                  checked={column.getIsVisible() && !cut}
                  onCheckedChange={(checked) => {
                    // A column that may go for want of room stays once it is asked for.
                    if (!checked || column.columnDef.meta?.drop !== undefined) keepColumn(prefs, id, column.id, checked)
                    if (checked !== column.getIsVisible()) column.toggleVisibility(checked)
                  }}
                  closeOnClick={false}
                  title={columnHint(column)}
                >
                  <span className="min-w-0 truncate">{columnName(column)}</span>
                  {cut && <DropdownMenuShortcut className="flex-none whitespace-nowrap"> No room now</DropdownMenuShortcut>}
                </DropdownMenuCheckboxItem>
              )
            })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => resetColumns(prefs, id)}>Reset columns</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
