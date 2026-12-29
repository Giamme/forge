// The data grid the table panels share (runs, tasks, findings, models, worktrees), after ReUI's Data Grid
// (https://github.com/keenthemes/reui, MIT), restyled with Forge tokens: label-small column heads that
// sort on a click and carry a menu (sort, move, hide), widths dragged at their edge, an optional filter
// row, rows in groups that fold, one selected row with the keyboard to move it, and rows drawn only when
// visible once a list is long. A grid with no room for every column leaves out the ones that say they may
// go (GridColumnMeta's drop), so nothing is cut at its right edge. The table itself comes from
// useDataGrid (grid.ts).
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { flexRender, type Cell, type Column, type ColumnSizingState, type Header, type Row } from '@tanstack/react-table'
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
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useOverscan } from '@/lib/finding'
import { arrowsGo, oneStop, plain } from '@/lib/one-stop'
import { cn } from '@/lib/utils'
import { zoomNow } from '@/theme/theme'
import { columnHint, columnName, narrowed, noRoom, type GridFeatures, type GridTable } from './grid'

// GridGroups puts the rows under headings, in the order the rows come, unless it names one.
export interface GridGroups<T extends object> {
  of: (row: T) => string
  head: (group: string, rows: T[]) => ReactNode
  note?: (group: string, rows: T[]) => ReactNode // at the end of the heading: what of the group to know
  order?: readonly string[] // these first, the others after them
  closed?: readonly string[] // folded: the heading stays, its rows go
  onFold?: (group: string, closed: boolean) => void
}

export interface DataGridProps<T extends object> {
  table: GridTable<T>
  label: string // the grid's name for a screen reader
  selected?: string | null // the selected row's id
  onSelect?: (id: string, row: T) => void
  onActivate?: (row: T) => void // Enter, or a double click
  onTick?: (row: T) => void // Space: the box of a grid whose rows are ticked
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void // the rows' menu (workbench/use-row-menu.tsx)
  empty?: ReactNode // what an empty grid says
  filters?: boolean // the filter row under the heads
  groups?: GridGroups<T>
  rowHeight?: number // a row's height before it is measured
  virtualizeOver?: number // draw only the visible rows past this many
  className?: string
}

const domId = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_')
const MIN = 48 // a column's narrowest, when it names no minSize
const UNNAMED = 20 // the minSize that the library gives such a column
const GROW_MIN = 160 // a grow column's
const GUTTER = 12 // what a scroll bar may take of the grid's width

type GridColumnOf<T extends object> = Column<GridFeatures, T, unknown>

// A fixed column is as narrow as it says.
function minOf<T extends object>(column: GridColumnOf<T>): number {
  if (column.columnDef.meta?.fixed) return column.columnDef.size ?? MIN
  const min = column.columnDef.minSize ?? 0
  return Math.max(min, column.columnDef.meta?.grow && min < MIN ? GROW_MIN : MIN)
}

// useExtent is an element's width or height in the page's own pixels, 0 while it has none. It is read before the
// first paint, so a grid does not draw once with every column and then again with fewer.
function useExtent(ref: RefObject<HTMLElement | null>, extent: 'clientWidth' | 'offsetHeight'): number {
  const [size, setSize] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const read = () => setSize(element[extent])
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref, extent])
  return size
}

// A line of a grid in groups: a group's heading, or a row.
type Line<T extends object> = { group: string; rows: Row<GridFeatures, T>[]; closed: boolean } | { row: Row<GridFeatures, T> }

function linesOf<T extends object>(rows: Row<GridFeatures, T>[], groups: GridGroups<T>): Line<T>[] {
  const held = new Map<string, Row<GridFeatures, T>[]>()
  for (const group of groups.order ?? []) held.set(group, [])
  for (const row of rows) {
    const group = groups.of(row.original)
    const list = held.get(group)
    if (list) list.push(row)
    else held.set(group, [row])
  }
  return [...held].flatMap(([group, list]): Line<T>[] => {
    if (!list.length) return []
    const closed = groups.closed?.includes(group) ?? false
    return [{ group, rows: list, closed }, ...(closed ? [] : list.map((row) => ({ row })))]
  })
}

// The heads are one stop of the Tab key, on one column's order, menu and edge at a time, and so are the keys that fold a
// group: Left and Right go from head to head, Up and Down from group to group. The third is what the picked row holds, a
// link or a box: with those of every row, the way out of a long table took as many presses as it has rows. Tab comes to the
// group that the picked row is in, so the table stays where it is.
const HEADS = 'th'
const headsAsOneStop = oneStop(HEADS)
const groupsAsOneStop = oneStop('tr[data-group]')
const rowsAsOneStop = oneStop('tr[data-row]')
const linesAsStops = (body: HTMLElement | null) => {
  const stops = [groupsAsOneStop(body), rowsAsOneStop(body)]
  return () => stops.forEach((stop) => stop?.())
}

export function DataGrid<T extends object>({
  table,
  label,
  selected = null,
  onSelect,
  onActivate,
  onTick,
  onContextMenu,
  empty,
  filters = false,
  groups,
  rowHeight = 36,
  virtualizeOver = 150,
  className,
}: DataGridProps<T>) {
  const base = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const heads = useRef<HTMLTableSectionElement>(null)
  const width = useExtent(box, 'clientWidth')
  // The heads stay over the rows as these scroll: a row the keyboard goes to stops below them, not under them.
  const under = useExtent(heads, 'offsetHeight')
  const all = table.getRowModel().rows
  // The lines the grid draws. rows are the ones among them: a folded group's are out of reach.
  const lines = groups ? linesOf(all, groups) : null
  const rows = lines ? lines.flatMap((line) => ('row' in line ? [line.row] : [])) : all
  const count = lines ? lines.length : rows.length

  const [edge, setEdge] = useState<ColumnSizingState | null>(null) // the widths while an edge is dragged
  const showable = table.getVisibleLeafColumns()
  // A column marked grow takes what the others leave. A grid without one keeps its widths, and the rest
  // of each row stays empty: an edge stays where it is dragged to.
  const grow = showable.find((column) => column.columnDef.meta?.grow)
  const sizeOf = (column: GridColumnOf<T>) => (column === grow ? minOf(column) : Math.max(minOf(column), column.getSize()))
  const out = noRoom(
    showable.map((column) => ({ id: column.id, width: sizeOf(column), drop: column.columnDef.meta?.drop })),
    width - GUTTER,
  )
  const columns = showable.filter((column) => !out.includes(column.id))
  // What stays may still be too wide for a narrow panel. Then the columns that say how narrow they can be give way, but
  // for a width that the person set.
  const given = grow
    ? narrowed(
        columns.map((column) => {
          const least = column.columnDef.minSize ?? UNNAMED
          const gives = column !== grow && least > UNNAMED && !(column.id in table.state.columnSizing)
          return { id: column.id, width: sizeOf(column), least: gives ? minOf(column) : undefined }
        }),
        width - GUTTER,
      )
    : {}
  const widthOf = (column: GridColumnOf<T>) => given[column.id] ?? sizeOf(column)
  const fit = table.options.meta?.fit
  useEffect(() => fit?.set(out)) // the Columns menu says which have no room
  const widths = columns.map((column) => edge?.[column.id] ?? widthOf(column))

  const tree = table.getCoreRowModel().flatRows.some((row) => row.subRows.length > 0)
  const virtual = count > virtualizeOver
  // TanStack Virtual's instance changes in place, so the compiler leaves this component alone; the grid
  // re-renders as it scrolls, which is what it needs.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? count : 0,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan: useOverscan(count, 12),
    // It counts from where the rows begin, which is below the heads, and in heights that are rounded.
    scrollPaddingEnd: under + 4,
  })
  const items = virtual ? virtualizer.getVirtualItems() : []
  const padTop = virtual && items.length ? items[0].start : 0
  const padBottom = virtual && items.length ? virtualizer.getTotalSize() - items[items.length - 1].end : 0
  const shown = virtual ? items.map((item) => item.index) : Array.from({ length: count }, (_, i) => i)
  const index = selected === null ? -1 : rows.findIndex((row) => row.id === selected)
  const rowDomId = (id: string) => `${base}-row-${domId(id)}`
  // The columns, for the rows' memo: a row re-renders when its data, its selection or these change. Their
  // widths are the col elements', so a drag of an edge redraws no row.
  const layout = columns.map((column) => column.id).join(',')

  // Keep the selected row in view when the keyboard moves it or a sort moves it away.
  const [keyed, setKeyed] = useState(0)
  useEffect(() => {
    if (index < 0 || keyed === 0) return
    const line = lines ? lines.findIndex((at) => 'row' in at && at.row === rows[index]) : index
    if (virtual) virtualizer.scrollToIndex(line, { align: 'auto' })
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
    const page = Math.max(1, Math.floor(((scroller.current?.clientHeight ?? rowHeight * 10) - under) / rowHeight) - 1)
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
      case ' ':
        if (!row || !onTick) return
        onTick(row.original)
        break
      default:
        return
    }
    event.preventDefault()
  }

  // The group whose fold is to have the keys. In a long list it may have to be drawn first, so it is wanted for a moment.
  const [wanted, setWanted] = useState<string | null>(null)
  useEffect(() => {
    if (wanted === null) return
    const timer = setTimeout(() => setWanted(null), 500)
    return () => clearTimeout(timer)
  }, [wanted])
  const onLineKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!plain(event)) return
    const line = (event.target as Element).closest<HTMLElement>('tr[data-group], tr[data-row]')?.dataset
    // From a link or a box in a row the arrows go on through the rows.
    if (line?.row !== undefined && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      event.currentTarget.closest('table')?.focus({ preventScroll: true })
      move(rows.findIndex((row) => row.id === line.row) + (event.key === 'ArrowDown' ? 1 : -1))
    }
    const from = line?.group
    if (!lines || from === undefined) return
    const heads = lines.flatMap((line, at) => ('group' in line ? [{ ...line, at }] : []))
    const here = heads.findIndex((head) => head.group === from)
    const to = { ArrowDown: here + 1, ArrowUp: here - 1, Home: 0, End: heads.length - 1 }[event.key]
    if (to !== undefined) {
      const next = heads[Math.max(0, Math.min(heads.length - 1, to))]
      if (virtual) virtualizer.scrollToIndex(next.at, { align: 'auto' })
      setWanted(next.group)
    } else if (event.key === (heads[here]?.closed ? 'ArrowRight' : 'ArrowLeft')) groups?.onFold?.(from, !heads[here].closed)
    else return
    event.preventDefault()
  }

  // What moving a column's right edge changes. Where a growing column stands after the edge, it gives or
  // takes the room. Where it stands before, the next column does, so the edge stays under the pointer and
  // the grid keeps its width.
  const moved = (column: GridColumnOf<T>, by: number, growNow: number): ColumnSizingState => {
    const at = columns.indexOf(column)
    const next = columns[at + 1]
    if (!grow || !next || columns.indexOf(grow) > at) return { [column.id]: Math.max(minOf(column), widthOf(column) + by) }
    const least = column === grow ? minOf(grow) - growNow : minOf(column) - widthOf(column)
    const step = Math.max(Math.min(by, widthOf(next) - minOf(next)), Math.min(0, least))
    return { ...(column !== grow && { [column.id]: widthOf(column) + step }), [next.id]: widthOf(next) - step }
  }
  const resize = (column: GridColumnOf<T>, by: number, growNow: number, end: boolean) => {
    const next = moved(column, by, growNow)
    setEdge(end ? null : next)
    if (end && by !== 0) table.setColumnSizing((old) => ({ ...old, ...next }))
  }

  const filtered = table.state.columnFilters.length > 0
  const span = columns.length + (grow ? 0 : 1) // a whole line
  return (
    <div ref={box} data-slot="data-grid" className={cn('relative flex h-full min-h-0 flex-col', className)}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
        <table
          role={tree ? 'treegrid' : 'grid'}
          aria-label={label}
          aria-rowcount={count + 1}
          aria-colcount={columns.length}
          aria-multiselectable="false"
          aria-activedescendant={index >= 0 ? rowDomId(rows[index].id) : undefined}
          tabIndex={0}
          // Who comes with the keyboard sees the row that it is for: the ring lies around that one.
          onFocus={(event) => event.target.matches('table:focus-visible') && setKeyed((n) => n + 1)}
          onKeyDown={onKeyDown}
          onContextMenu={onContextMenu}
          className="group/grid w-full table-fixed border-separate border-spacing-0 text-left text-body text-ink"
          style={{ minWidth: widths.reduce((sum, size) => sum + size, 0) }}
        >
          <colgroup>
            {columns.map((column, i) => (
              <col key={column.id} style={column === grow ? undefined : { width: widths[i] }} />
            ))}
            {!grow && <col />}
          </colgroup>
          {/* The heads and the fields under them are one block: the rule stands below both. */}
          <thead ref={heads} className={cn('sticky top-0 z-10 bg-module', filters && '[&>tr:first-child>*]:border-transparent')}>
            <tr ref={headsAsOneStop} role="row" aria-rowindex={1} onKeyDown={(event) => arrowsGo(event, HEADS, { across: true })}>
              {columns.map((column, i) => (
                <HeadCell
                  key={column.id}
                  column={column}
                  header={table.getLeafHeaders().find((header) => header.column.id === column.id)}
                  table={table}
                  columns={columns}
                  width={widths[i]}
                  dragged={edge !== null && column.id in edge}
                  // The last edge of a grid that fills its panel is the panel's: only the keyboard moves it.
                  last={!!grow && i === columns.length - 1}
                  onResize={resize}
                />
              ))}
              {!grow && <Rest />}
            </tr>
            {filters && <FilterRow table={table} columns={columns} rest={!grow} />}
          </thead>
          {/* The room is the rows' and their keys', not the scroller's: the heads themselves, which always show, would lie in
              it, and going to one of them would take the table to its top. */}
          <tbody
            ref={linesAsStops}
            onKeyDown={onLineKeyDown}
            className="[&_:is(tr,a,button,input)]:scroll-mt-(--under)"
            style={{ '--under': `${under}px` } as CSSProperties}
          >
            {padTop > 0 && <Gap height={padTop} span={span} />}
            {shown.map((at) => {
              const line = lines?.[at]
              if (line && 'group' in line)
                return (
                  <GroupRow
                    key={`group:${line.group}`}
                    group={line.group}
                    closed={line.closed}
                    count={line.rows.length}
                    head={groups?.head(
                      line.group,
                      line.rows.map((row) => row.original),
                    )}
                    note={groups?.note?.(
                      line.group,
                      line.rows.map((row) => row.original),
                    )}
                    span={span}
                    rowIndex={at + 2}
                    holds={selected !== null && line.rows.some((row) => row.id === selected)}
                    onFold={groups?.onFold}
                    wanted={line.group === wanted}
                    measure={virtual ? virtualizer.measureElement : undefined}
                    virtualIndex={virtual ? at : undefined}
                  />
                )
              const row = line ? line.row : rows[at]
              return (
                <GridRow
                  key={row.id}
                  row={row}
                  id={rowDomId(row.id)}
                  rowIndex={at + 2}
                  selected={row.id === selected}
                  layout={layout}
                  out={out}
                  rest={!grow}
                  expanded={row.getIsExpanded()}
                  tree={tree}
                  onSelect={onSelect}
                  onActivate={onActivate}
                  measure={virtual ? virtualizer.measureElement : undefined}
                  virtualIndex={virtual ? at : undefined}
                  defs={table.options.columns}
                />
              )
            })}
            {padBottom > 0 && <Gap height={padBottom} span={span} />}
          </tbody>
        </table>
        {all.length === 0 && (
          <div data-slot="data-grid-empty" className="py-6">
            {filtered ? (
              <Empty>
                <EmptyIcon name="filter" />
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

// Gap stands for the rows of a long list that are not drawn. It spans the grid's columns and no more: each one
// past them would be a column too, and share the room of the growing one.
function Gap({ height, span }: { height: number; span: number }) {
  return (
    <tr aria-hidden="true">
      <td colSpan={span} style={{ height, padding: 0, border: 0 }} />
    </tr>
  )
}

// Rest is the end of a row in a grid whose columns leave room.
function Rest() {
  return <td aria-hidden="true" className="border-b border-rule p-0" />
}

interface GroupRowProps {
  group: string
  closed: boolean
  count: number
  head: ReactNode
  note?: ReactNode
  span: number
  rowIndex: number
  holds: boolean // the picked row is one of its
  onFold?: (group: string, closed: boolean) => void
  wanted: boolean // its fold takes the keys now
  measure?: (element: Element | null) => void
  virtualIndex?: number
}

// GroupRow is a group's heading: a key that folds it, what it says, and how many rows it holds. The room above it parts it
// from the group before, not a fill.
function GroupRow({ group, closed, count, head, note, span, rowIndex, holds, onFold, wanted, measure, virtualIndex }: GroupRowProps) {
  const fold = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (wanted) fold.current?.focus()
  }, [wanted])
  return (
    <tr ref={measure} role="row" data-index={virtualIndex} data-group={group} data-holds-picked={holds || undefined} aria-rowindex={rowIndex}>
      <td role="gridcell" colSpan={span} aria-colspan={span} className={cn('border-b border-rule px-1.5 pb-1', rowIndex > 2 ? 'pt-3' : 'pt-1')}>
        <button
          ref={fold}
          type="button"
          aria-expanded={!closed}
          onClick={() => onFold?.(group, !closed)}
          className="flex min-h-6 w-full min-w-0 items-center gap-2 rounded-small px-1 text-left text-body font-semibold text-ink-strong hover:bg-module-2"
        >
          <Icon name={closed ? 'chev-r' : 'chev-d'} size={12} className="flex-none text-muted-foreground" />
          <span className="flex min-w-0 items-center gap-2 truncate">{head}</span>{' '}
          <span className="mono-meta font-normal text-muted-foreground">{count}</span>
          {note && <span className="ml-auto flex flex-none items-center gap-3 pl-3 text-[12px] font-normal text-ink-2">{note}</span>}
        </button>
      </td>
    </tr>
  )
}

interface GridRowProps<T extends object> {
  row: Row<GridFeatures, T>
  id: string
  rowIndex: number
  selected: boolean
  layout: string
  out: readonly string[] // the columns with no room: layout changes with them
  rest: boolean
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
    a.rest === b.rest &&
    a.expanded === b.expanded &&
    a.tree === b.tree &&
    a.onSelect === b.onSelect &&
    a.onActivate === b.onActivate &&
    a.measure === b.measure &&
    a.virtualIndex === b.virtualIndex &&
    a.defs === b.defs
  )
}

// drawn is what a column says of a row: its function is called as one. As a component (flexRender) every cell would be put
// up anew when the columns are made again, which a tick in a row or a run that goes on does, and the keys would be lost
// with the box that had them. So a column's function uses no hooks: what needs one is a component that it returns.
function drawn<T extends object>(cell: Cell<GridFeatures, T, unknown>): ReactNode {
  const { cell: says } = cell.column.columnDef
  return typeof says === 'function' ? (says(cell.getContext()) as ReactNode) : says
}

const GridRow = memo(function GridRow<T extends object>({
  row,
  id,
  rowIndex,
  selected,
  out,
  rest,
  tree,
  onSelect,
  onActivate,
  measure,
  virtualIndex,
}: GridRowProps<T>) {
  const canExpand = row.getCanExpand()
  const cells = row.getVisibleCells().filter((cell) => !out.includes(cell.column.id))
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
      // The picked row is a filled tile with a ring around all of it, which is the keyboard's own while the keys are here.
      className={cn(
        'cursor-default [&>td]:border-b [&>td]:border-rule hover:[&>td]:bg-module-2/60',
        selected &&
          'outline-1 -outline-offset-1 outline-rule-2 group-focus-visible/grid:-outline-offset-3 group-focus-visible/grid:[outline:var(--ring-line)] [&>td]:bg-module-2 hover:[&>td]:bg-module-2',
      )}
    >
      {cells.map((cell, i) => {
        const meta = cell.column.columnDef.meta
        return (
          <td
            key={cell.id}
            role="gridcell"
            className={cn('overflow-hidden px-2.5 py-[7px] align-top', meta?.align === 'end' && 'text-right whitespace-nowrap', meta?.cellClassName)}
          >
            {i === 0 && tree ? (
              <span className="flex items-start gap-1" style={{ paddingLeft: row.depth * 16 }}>
                {canExpand ? (
                  <button
                    type="button"
                    data-by-arrows
                    tabIndex={-1}
                    aria-label={row.getIsExpanded() ? 'Hide its parts' : 'Show its parts'}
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
                <span className="min-w-0 flex-1">{drawn(cell)}</span>
              </span>
            ) : (
              drawn(cell)
            )}
          </td>
        )
      })}
      {rest && <Rest />}
    </tr>
  )
}, sameRow) as <T extends object>(props: GridRowProps<T>) => ReactNode

interface HeadCellProps<T extends object> {
  column: GridColumnOf<T>
  header: Header<GridFeatures, T, unknown> | undefined
  table: GridTable<T>
  columns: GridColumnOf<T>[]
  width: number
  dragged: boolean
  last: boolean
  onResize: (column: GridColumnOf<T>, by: number, growNow: number, end: boolean) => void
}

function HeadCell<T extends object>({ column, header, table, columns, width, dragged, last, onResize }: HeadCellProps<T>) {
  const name = columnName(column)
  const hint = columnHint(column)
  const sorted = column.getIsSorted()
  const at = columns.indexOf(column)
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
  const meta = column.columnDef.meta
  const end = meta?.align === 'end'
  const words = header && !header.isPlaceholder ? flexRender(column.columnDef.header, header.getContext()) : null
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
      data-grow={meta?.grow ? '' : undefined}
      className={cn('group/th relative border-b border-rule px-1 py-1 font-normal', end && 'text-right')}
    >
      {/* The column's key never lies over its name. It stands at the right of the cell, where a name without room gives way to
          it; and before a name that stands at the right itself, over the end of the column there if it has to. */}
      <span className={cn('flex w-fit max-w-full items-center', end ? 'relative ml-auto' : 'group-hover/th:pr-6.5 has-[[aria-haspopup]:is(:focus-visible,[data-popup-open])]:pr-6.5')}>
        {column.getCanSort() ? (
          <button
            type="button"
            onClick={column.getToggleSortingHandler()}
            title={hint ? `${hint}. Press to sort.` : `Sort by ${name}`}
            className="inline-flex h-6 min-w-0 items-center gap-1 rounded-small px-1.5 label-small text-muted-foreground hover:text-ink-strong"
          >
            <span className="truncate">{words}</span>
            {sorted && <Icon name="arrow" size={11} className={cn('flex-none', sorted === 'asc' ? '-rotate-90' : 'rotate-90')} />}
          </button>
        ) : (
          <span title={hint} className="truncate px-1.5 label-small text-muted-foreground">
            {words}
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={`${name} column`}
                className={cn(
                  'pointer-events-none absolute top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-small bg-module-2 text-muted-foreground opacity-0 group-hover/th:pointer-events-auto group-hover/th:opacity-100 hover:text-ink-strong focus-visible:opacity-100 data-popup-open:opacity-100',
                  end ? 'right-full' : 'right-1.5',
                )}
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
      {!meta?.fixed && <Edge column={column} width={width} dragged={dragged} last={last} onResize={onResize} />}
    </th>
  )
}

interface EdgeProps<T extends object> {
  column: GridColumnOf<T>
  width: number
  dragged: boolean
  last: boolean
  onResize: HeadCellProps<T>['onResize']
}

// Edge is a column's right edge: drag it, or use the arrow keys on it. A move of the pointer is measured
// on the desk's own scale, so the edge stays under the pointer at every interface size, and the width is
// kept once, when the drag ends. A double click puts the column's own width back.
function Edge<T extends object>({ column, width, dragged, last, onResize }: EdgeProps<T>) {
  const drag = useRef<{ x: number; zoom: number; grow: number; by: number } | null>(null)
  // A growing column's width is what the others leave it: read it from the page.
  const growNow = (edge: HTMLElement) => edge.closest('tr')?.querySelector<HTMLElement>('th[data-grow]')?.offsetWidth ?? 0
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    drag.current = { x: event.clientX, zoom: zoomNow(), grow: growNow(event.currentTarget), by: 0 }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const now = drag.current
    if (!now) return
    now.by = (event.clientX - now.x) / now.zoom
    onResize(column, now.by, now.grow, false)
  }
  const up = () => {
    const now = drag.current
    drag.current = null
    if (now) onResize(column, now.by, now.grow, true)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${columnName(column)}`}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => column.resetSize()}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          onResize(column, event.key === 'ArrowLeft' ? -16 : 16, growNow(event.currentTarget), true)
        }
      }}
      className={cn(
        'absolute top-1 right-0 bottom-1 w-1.5 touch-none rounded-full select-none focus-visible:bg-route',
        last ? 'pointer-events-none' : 'cursor-col-resize hover:bg-rule-2',
        dragged && !last && 'bg-route hover:bg-route',
      )}
    />
  )
}

// The filter row: a field under each head whose column has one.
function FilterRow<T extends object>({ table, columns, rest }: { table: GridTable<T>; columns: GridColumnOf<T>[]; rest: boolean }) {
  return (
    <tr role="row" data-slot="filter-row">
      {columns.map((column) => {
        const kind = column.columnDef.meta?.filter
        const label = `Filter ${columnName(column)}`
        const value = (column.getFilterValue() as string | undefined) ?? ''
        return (
          <td key={column.id} className="border-b border-rule px-1.5 pb-1.5">
            {kind === 'text' && (
              <Input
                size="sm"
                type="search"
                spellCheck={false}
                aria-label={label}
                placeholder="Filter"
                value={value}
                onChange={(event) => column.setFilterValue(event.target.value || undefined)}
                className="w-full"
              />
            )}
            {kind === 'select' && (
              <NativeSelect wide size="sm" aria-label={label} value={value} onChange={(event) => column.setFilterValue(event.target.value || undefined)}>
                <NativeSelectOption value="">Any</NativeSelectOption>
                {[...new Set(table.getCoreRowModel().flatRows.map((row) => String(row.getValue(column.id) ?? '')))]
                  .filter(Boolean)
                  .sort()
                  .map((option) => (
                    <NativeSelectOption key={option} value={option}>
                      {option}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            )}
          </td>
        )
      })}
      {rest && <Rest />}
    </tr>
  )
}
