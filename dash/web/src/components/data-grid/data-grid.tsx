// The data grid the table panels share (tasks, findings, models, worktrees), after ReUI's Data Grid
// (https://github.com/keenthemes/reui, MIT), restyled with Forge tokens: label-small column heads that
// sort on a click and carry a menu (sort, move, hide), widths dragged at their edge, an optional filter
// row, one selected row with the keyboard to move it, and rows drawn only when visible once a list is
// long. The table itself comes from useDataGrid (grid.ts).
import { memo, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { flexRender, type Header, type Row } from '@tanstack/react-table'
import { Icon } from '@/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'
import { columnTitle, type GridFeatures, type GridTable } from './grid'

export interface DataGridProps<T extends object> {
  table: GridTable<T>
  label: string // the grid's name for a screen reader
  selected?: string | null // the selected row's id
  onSelect?: (id: string, row: T) => void
  onActivate?: (row: T) => void // Enter, or a double click
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void // the rows' menu (workbench/use-row-menu.tsx)
  empty?: ReactNode // what an empty grid says
  filters?: boolean // the filter row under the heads
  rowHeight?: number // a row's height before it is measured
  virtualizeOver?: number // draw only the visible rows past this many
  className?: string
}

const domId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_')
const GROW_MIN = 160 // a grow column's narrowest, when it names no minSize

export function DataGrid<T extends object>({
  table,
  label,
  selected = null,
  onSelect,
  onActivate,
  onContextMenu,
  empty,
  filters = false,
  rowHeight = 36,
  virtualizeOver = 150,
  className,
}: DataGridProps<T>) {
  const base = useId().replace(/:/g, '')
  const scroller = useRef<HTMLDivElement>(null)
  const rows = table.getRowModel().rows
  const columns = table.getVisibleLeafColumns()
  const tree = table.getCoreRowModel().flatRows.some((row) => row.subRows.length > 0)
  const virtual = rows.length > virtualizeOver
  // TanStack Virtual's instance changes in place, so the compiler leaves this component alone; the grid
  // re-renders as it scrolls, which is what it needs.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? rows.length : 0,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  })
  const items = virtual ? virtualizer.getVirtualItems() : []
  const padTop = virtual && items.length ? items[0].start : 0
  const padBottom = virtual && items.length ? virtualizer.getTotalSize() - items[items.length - 1].end : 0
  const shown = virtual ? items.map((item) => rows[item.index]) : rows
  const index = selected === null ? -1 : rows.findIndex((row) => row.id === selected)
  const rowDomId = (id: string) => `${base}-row-${domId(id)}`
  // The columns' look, for the rows' memo: a row re-renders when its data, its selection or these change.
  const layout = columns.map((c) => `${c.id}:${c.getSize()}`).join(',')
  // A column marked grow fills what the others leave, so a narrow panel shows every column; once the
  // user drags its edge it keeps that width like any other.
  const sized = table.state.columnSizing
  const grow = columns.find((c) => c.columnDef.meta?.grow && sized[c.id] === undefined)

  // Keep the selected row in view when the keyboard moves it or a sort moves it away.
  const [keyed, setKeyed] = useState(0)
  useEffect(() => {
    if (index < 0 || keyed === 0) return
    if (virtual) virtualizer.scrollToIndex(index, { align: 'auto' })
    else document.getElementById(rowDomId(rows[index].id))?.scrollIntoView?.({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the keyboard moved the row
  }, [keyed])

  const move = (to: number) => {
    if (!rows.length || !onSelect) return
    const next = rows[Math.max(0, Math.min(rows.length - 1, to))]
    onSelect(next.id, next.original)
    setKeyed((n) => n + 1)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return // a field in the filter row, a head's menu
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? rowHeight * 10) / rowHeight) - 1)
    const row = index >= 0 ? rows[index] : undefined
    switch (event.key) {
      case 'ArrowDown':
        move(index + 1)
        break
      case 'ArrowUp':
        move(index < 0 ? 0 : index - 1)
        break
      case 'PageDown':
        move(index + page)
        break
      case 'PageUp':
        move(index - page)
        break
      case 'Home':
        move(0)
        break
      case 'End':
        move(rows.length - 1)
        break
      case 'ArrowRight':
        if (!row) return
        if (row.getCanExpand() && !row.getIsExpanded()) row.toggleExpanded(true)
        else if (row.getIsExpanded() && row.subRows.length) move(index + 1)
        else return
        break
      case 'ArrowLeft':
        if (!row) return
        if (row.getIsExpanded()) row.toggleExpanded(false)
        else if (row.depth > 0) move(rows.findIndex((r) => r.id === row.getParentRow()?.id))
        else return
        break
      case 'Enter':
        if (!row || !onActivate) return
        onActivate(row.original)
        break
      default:
        return
    }
    event.preventDefault()
  }

  const filtered = table.state.columnFilters.length > 0
  return (
    <div data-slot="data-grid" className={cn('relative flex h-full min-h-0 flex-col', className)}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
        <table
          role={tree ? 'treegrid' : 'grid'}
          aria-label={label}
          aria-rowcount={rows.length + 1}
          aria-colcount={columns.length}
          aria-multiselectable="false"
          aria-activedescendant={index >= 0 ? rowDomId(rows[index].id) : undefined}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onContextMenu={onContextMenu}
          className="w-full table-fixed border-separate border-spacing-0 text-left text-body text-ink outline-offset-[-2px]"
          style={{ minWidth: grow ? table.getTotalSize() - grow.getSize() + (grow.columnDef.minSize ?? GROW_MIN) : table.getTotalSize() }}
        >
          <colgroup>
            {columns.map((column) => (
              <col key={column.id} style={column === grow ? undefined : { width: column.getSize() }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-10 bg-module">
            <tr role="row" aria-rowindex={1}>
              {table.getHeaderGroups()[0]?.headers.map((header) => (
                <HeadCell key={header.id} header={header} table={table} />
              ))}
            </tr>
            {filters && <FilterRow table={table} />}
          </thead>
          <tbody>
            {padTop > 0 && (
              <tr aria-hidden="true">
                <td colSpan={columns.length} style={{ height: padTop, padding: 0, border: 0 }} />
              </tr>
            )}
            {shown.map((row, i) => (
              <GridRow
                key={row.id}
                row={row}
                id={rowDomId(row.id)}
                rowIndex={(virtual ? items[i].index : i) + 2}
                selected={row.id === selected}
                layout={layout}
                expanded={row.getIsExpanded()}
                tree={tree}
                onSelect={onSelect}
                onActivate={onActivate}
                measure={virtual ? virtualizer.measureElement : undefined}
                virtualIndex={virtual ? items[i].index : undefined}
                defs={table.options.columns}
              />
            ))}
            {padBottom > 0 && (
              <tr aria-hidden="true">
                <td colSpan={columns.length} style={{ height: padBottom, padding: 0, border: 0 }} />
              </tr>
            )}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div data-slot="data-grid-empty" className="py-6">
            {filtered ? (
              <Empty>
                <EmptyTitle>No row matches the filters</EmptyTitle>
                <Button variant="outline" size="sm" onClick={() => table.setColumnFilters([])}>
                  Clear the filters
                </Button>
              </Empty>
            ) : (
              (empty ?? (
                <Empty>
                  <EmptyDescription>Nothing to show.</EmptyDescription>
                </Empty>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}

interface GridRowProps<T extends object> {
  row: Row<GridFeatures, T>
  id: string
  rowIndex: number
  selected: boolean
  layout: string
  expanded: boolean
  tree: boolean
  onSelect?: (id: string, row: T) => void
  onActivate?: (row: T) => void
  measure?: (element: Element | null) => void
  virtualIndex?: number
  defs: unknown // the column definitions: a cell drawn another way redraws every row
}

// A row re-renders only when its data (forge's answer keeps the identity of what did not change), its
// selection, its expansion or the columns change: a live update redraws the rows it touched. TanStack
// makes new row objects for every new list, so rows are compared by what they hold.
function sameRow<T extends object>(a: GridRowProps<T>, b: GridRowProps<T>): boolean {
  return (
    a.row.original === b.row.original &&
    a.row.id === b.row.id &&
    a.row.depth === b.row.depth &&
    a.row.subRows.length === b.row.subRows.length &&
    a.id === b.id &&
    a.rowIndex === b.rowIndex &&
    a.selected === b.selected &&
    a.layout === b.layout &&
    a.expanded === b.expanded &&
    a.tree === b.tree &&
    a.onSelect === b.onSelect &&
    a.onActivate === b.onActivate &&
    a.measure === b.measure &&
    a.virtualIndex === b.virtualIndex &&
    a.defs === b.defs
  )
}

const GridRow = memo(function GridRow<T extends object>({ row, id, rowIndex, selected, tree, onSelect, onActivate, measure, virtualIndex }: GridRowProps<T>) {
  const canExpand = row.getCanExpand()
  return (
    <tr
      ref={measure}
      id={id}
      role="row"
      data-index={virtualIndex}
      data-row={row.id}
      aria-rowindex={rowIndex}
      aria-selected={selected}
      aria-level={tree ? row.depth + 1 : undefined}
      aria-expanded={tree && canExpand ? row.getIsExpanded() : undefined}
      onClick={() => onSelect?.(row.id, row.original)}
      onDoubleClick={() => onActivate?.(row.original)}
      className={cn(
        'cursor-default [&>td]:border-b [&>td]:border-rule hover:[&>td]:bg-module-2/60',
        selected && '[&>td]:bg-module-2 [&>td:first-child]:shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
      )}
    >
      {row.getVisibleCells().map((cell, i) => {
        const meta = cell.column.columnDef.meta
        return (
          <td
            key={cell.id}
            role="gridcell"
            className={cn('overflow-hidden px-2.5 py-[7px] align-top', meta?.align === 'end' && 'text-right', meta?.cellClassName)}
          >
            {i === 0 && tree ? (
              <span className="flex items-start gap-1" style={{ paddingLeft: row.depth * 16 }}>
                {canExpand ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={row.getIsExpanded() ? 'Hide its subtasks' : 'Show its subtasks'}
                    onClick={(event) => {
                      event.stopPropagation()
                      row.toggleExpanded()
                    }}
                    className="mt-0.5 inline-flex size-4 flex-none items-center justify-center rounded-small text-muted-foreground hover:text-ink-strong"
                  >
                    <Icon name={row.getIsExpanded() ? 'chev-d' : 'chev-r'} size={12} />
                  </button>
                ) : (
                  <span className="size-4 flex-none" />
                )}
                <span className="min-w-0 flex-1">{flexRender(cell.column.columnDef.cell, cell.getContext())}</span>
              </span>
            ) : (
              flexRender(cell.column.columnDef.cell, cell.getContext())
            )}
          </td>
        )
      })}
    </tr>
  )
}, sameRow) as <T extends object>(props: GridRowProps<T>) => ReactNode

function HeadCell<T extends object>({ header, table }: { header: Header<GridFeatures, T>; table: GridTable<T> }) {
  const column = header.column
  const title = columnTitle(column)
  const sorted = column.getIsSorted()
  const columns = table.getVisibleLeafColumns()
  const at = columns.findIndex((c) => c.id === column.id)
  const order = () => (table.state.columnOrder.length ? table.state.columnOrder : table.getAllLeafColumns().map((c) => c.id))
  const moveTo = (step: -1 | 1) => {
    const neighbour = columns[at + step]
    if (!neighbour) return
    const ids = [...order()]
    const from = ids.indexOf(column.id)
    const to = ids.indexOf(neighbour.id)
    ids.splice(from, 1)
    ids.splice(to, 0, column.id)
    table.setColumnOrder(ids)
  }
  const resize = (by: number) =>
    table.setColumnSizing((old) => ({ ...old, [column.id]: Math.max(column.columnDef.minSize ?? 48, column.getSize() + by) }))
  const meta = column.columnDef.meta
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
      className={cn('group/th relative border-b border-rule px-1 py-1 font-normal', meta?.align === 'end' && 'text-right')}
    >
      <span className={cn('flex items-center gap-0.5', meta?.align === 'end' && 'justify-end')}>
        {column.getCanSort() ? (
          <button
            type="button"
            onClick={column.getToggleSortingHandler()}
            title={`Sort by ${title}`}
            className="inline-flex h-6 min-w-0 items-center gap-1 rounded-small px-1.5 label-small text-muted-foreground hover:text-ink-strong"
          >
            <span className="truncate">{header.isPlaceholder ? null : flexRender(column.columnDef.header, header.getContext())}</span>
            {sorted && <Icon name="arrow" size={11} className={cn('flex-none', sorted === 'asc' ? '-rotate-90' : 'rotate-90')} />}
          </button>
        ) : (
          <span className="truncate px-1.5 label-small text-muted-foreground">
            {header.isPlaceholder ? null : flexRender(column.columnDef.header, header.getContext())}
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={`${title} column`}
                className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-small bg-module-2 text-muted-foreground opacity-0 group-hover/th:opacity-100 hover:text-ink-strong focus-visible:opacity-100 data-popup-open:opacity-100"
              />
            }
          >
            <Icon name="chev-d" size={11} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            {column.getCanSort() && (
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => column.toggleSorting(false)}>Sort ascending</DropdownMenuItem>
                <DropdownMenuItem onClick={() => column.toggleSorting(true)}>Sort descending</DropdownMenuItem>
                {sorted && <DropdownMenuItem onClick={() => column.clearSorting()}>Clear sorting</DropdownMenuItem>}
              </DropdownMenuGroup>
            )}
            {column.getCanSort() && <DropdownMenuSeparator />}
            <DropdownMenuItem disabled={at <= 0} onClick={() => moveTo(-1)}>
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem disabled={at >= columns.length - 1} onClick={() => moveTo(1)}>
              Move right
            </DropdownMenuItem>
            {column.getCanHide() && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => column.toggleVisibility(false)}>Hide column</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
      {column.getCanResize() && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={`Width of ${title}`}
          aria-valuenow={column.getSize()}
          tabIndex={0}
          onMouseDown={header.getResizeHandler()}
          onTouchStart={header.getResizeHandler()}
          onDoubleClick={() => column.resetSize()}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              resize(event.key === 'ArrowLeft' ? -16 : 16)
            }
          }}
          className={cn(
            'absolute top-1 right-0 bottom-1 w-1.5 cursor-col-resize touch-none rounded-full select-none hover:bg-rule-2 focus-visible:bg-route',
            column.getIsResizing() && 'bg-route',
          )}
        />
      )}
    </th>
  )
}

// The filter row: a field under each head whose column has one.
function FilterRow<T extends object>({ table }: { table: GridTable<T> }) {
  const columns = table.getVisibleLeafColumns()
  return (
    <tr role="row" data-slot="filter-row">
      {columns.map((column) => {
        const kind = column.columnDef.meta?.filter
        const title = columnTitle(column)
        const value = (column.getFilterValue() as string | undefined) ?? ''
        return (
          <td key={column.id} className="border-b border-rule px-1.5 pb-1.5">
            {kind === 'text' && (
              <input
                type="search"
                aria-label={`Filter ${title}`}
                placeholder="Filter"
                value={value}
                onChange={(event) => column.setFilterValue(event.target.value || undefined)}
                className="h-6 w-full rounded-small border border-rule-2 bg-field px-1.5 text-[12px] text-ink placeholder:text-muted-foreground"
              />
            )}
            {kind === 'select' && (
              <select
                aria-label={`Filter ${title}`}
                value={value}
                onChange={(event) => column.setFilterValue(event.target.value || undefined)}
                className="h-6 w-full rounded-small border border-rule-2 bg-field px-1 text-[12px] text-ink"
              >
                <option value="">Any</option>
                {[...new Set(table.getCoreRowModel().flatRows.map((row) => String(row.getValue(column.id) ?? '')))]
                  .filter(Boolean)
                  .sort()
                  .map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
              </select>
            )}
          </td>
        )
      })}
    </tr>
  )
}
