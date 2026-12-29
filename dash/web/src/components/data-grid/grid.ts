// The data grid's table: TanStack Table 9 with the features the grid draws, after ReUI's Data Grid
// (https://github.com/keenthemes/reui, MIT; its free primitive). Each grid keeps its columns (order,
// which are shown, widths) and its sorting in the settings under its own id, so they survive a restart.
import { useCallback, useMemo, useState } from 'react'
import {
  columnFilteringFeature,
  columnOrderingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createExpandedRowModel,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_equalsString,
  filterFn_includesString,
  functionalUpdate,
  metaHelper,
  rowExpandingFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type ColumnOrderState,
  type ColumnSizingState,
  type ColumnVisibilityState,
  type ExpandedState,
  type ReactTable,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import { usePref, usePrefsStore, type PrefsStore } from '@/lib/prefs'

export interface GridColumnMeta {
  title?: string // what the column shows, in a sentence; its name too, when its header is not plain text
  align?: 'start' | 'end'
  cellClassName?: string
  filter?: 'text' | 'select' // a field for it in the filter row
  grow?: boolean // takes the width the others leave, down to its minSize, until the user sizes it
  fixed?: boolean // its width never changes: a row of checkboxes
  drop?: number // left out while the grid has no room for it, unless the user keeps it: the lower, the sooner it gets some, and those of one number go together
}

// What a table carries beside its rows: which of its columns have no room now. The grid says so and the
// Columns menu reads it.
export interface GridTableMeta {
  fit: Fit
}

// Fit holds the columns a grid leaves out for want of room.
export class Fit {
  private out: readonly string[] = []
  private readonly listeners = new Set<() => void>()

  get = () => this.out

  set(next: readonly string[]) {
    if (next.length === this.out.length && next.every((id, i) => id === this.out[i])) return
    this.out = next
    for (const listener of [...this.listeners]) listener()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

// noRoom picks the columns to leave out so that the others fit in width. The ones that may go get the room the
// others leave, from the lowest drop to the highest and all of one number together: one that is too wide for it does
// not keep out a narrower one after it. None is left out while the width is not known (0).
export function noRoom(columns: readonly { id: string; width: number; drop?: number }[], width: number): string[] {
  if (width <= 0) return []
  const wide = (some: typeof columns) => some.reduce((sum, column) => sum + column.width, 0)
  const drops = [...new Set(columns.flatMap((column) => column.drop ?? []))].sort((a, b) => a - b)
  const out: string[] = []
  let room = width - wide(columns.filter((column) => column.drop === undefined))
  for (const drop of drops) {
    const together = columns.filter((column) => column.drop === drop)
    if (wide(together) <= room) room -= wide(together)
    else out.push(...together.map((column) => column.id))
  }
  return out
}

// narrowed is the widths of what gives way where even the columns that have to stay are wider than the panel: each goes
// towards the narrowest it says it can be (least), all by the same part of what they can spare, before the grid scrolls
// sideways.
export function narrowed(columns: readonly { id: string; width: number; least?: number }[], width: number): ColumnSizingState {
  const over = columns.reduce((sum, column) => sum + column.width, 0) - width
  const spares = columns.flatMap(({ id, width, least = width }) => (least < width ? [{ id, width, spare: width - least }] : []))
  if (width <= 0 || over <= 0 || !spares.length) return {}
  const part = Math.min(1, over / spares.reduce((sum, { spare }) => sum + spare, 0))
  return Object.fromEntries(spares.map(({ id, width, spare }) => [id, Math.floor(width - spare * part)]))
}

export const gridFeatures = tableFeatures({
  columnVisibilityFeature,
  columnOrderingFeature,
  columnSizingFeature,
  columnFilteringFeature,
  rowSortingFeature,
  rowExpandingFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  expandedRowModel: createExpandedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString, equalsString: filterFn_equalsString },
  columnMeta: metaHelper<GridColumnMeta>(),
  tableMeta: metaHelper<GridTableMeta>(),
})

export type GridFeatures = typeof gridFeatures
export type GridColumn<T extends object> = ColumnDef<GridFeatures, T>
export type GridTable<T extends object> = ReactTable<GridFeatures, T>

// What a grid keeps in the settings.
export interface SavedColumns {
  order?: ColumnOrderState
  hidden?: string[]
  sizes?: ColumnSizingState
  sort?: SortingState
  keep?: string[] // shown even where there is no room for it: the grid scrolls sideways then
}

function isSaved(value: unknown): value is SavedColumns {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface DataGridOptions<T extends object> {
  id: string // the settings key is grid.<id>
  columns: GridColumn<T>[]
  data: T[]
  getRowId: (row: T) => string
  getSubRows?: (row: T) => T[] | undefined
  opened?: (row: T) => boolean // a row with rows under it that is open until the user closes it
  sort?: SortingState // until the user sorts
  hidden?: string[] // columns hidden until the user shows them
}

type Named<T extends object> = { id: string; columnDef: GridColumn<T> }

// A column is called by its header's words, in its menus and for screen readers. A header that is not plain
// text leaves the name to `meta.title`.
export function columnName<T extends object>({ id, columnDef: { header, meta } }: Named<T>): string {
  return (typeof header === 'string' && header) || meta?.title || id
}

// What a column shows, in a sentence, where its name alone does not say it.
export function columnHint<T extends object>(column: Named<T>): string | undefined {
  const title = column.columnDef.meta?.title
  return title === columnName(column) ? undefined : title
}

// useDataGrid makes a grid's table, with its saved columns and sorting.
export function useDataGrid<T extends object>({ id, columns, data, getRowId, getSubRows, opened, sort, hidden }: DataGridOptions<T>): GridTable<T> {
  const [saved] = usePref<SavedColumns>(gridKey(id), {}, isSaved)
  const prefs = usePrefsStore()
  const [folds, setFolds] = useState<Record<string, boolean>>({}) // the rows the user opened or closed
  const [filters, setFilters] = useState<ColumnFiltersState>([])
  const [meta] = useState<GridTableMeta>(() => ({ fit: new Fit() }))

  // A filter field's kind picks how it matches: words anywhere, or one value. A column the user keeps
  // never leaves for want of room.
  const kept = saved.keep
  const defs = useMemo(
    () =>
      columns.map((column) => {
        const filtered =
          column.meta?.filter && !('filterFn' in column && column.filterFn)
            ? { ...column, filterFn: column.meta.filter === 'select' ? ('equalsString' as const) : ('includesString' as const) }
            : column
        return column.id && kept?.includes(column.id) ? { ...filtered, meta: { ...filtered.meta, drop: undefined } } : filtered
      }),
    [columns, kept],
  )

  const expanded = useMemo(() => {
    const open = (rows: T[]): string[] => rows.flatMap((row) => [...(opened?.(row) ? [getRowId(row)] : []), ...open(getSubRows?.(row) ?? [])])
    return { ...Object.fromEntries((opened ? open(data) : []).map((row) => [row, true])), ...folds }
  }, [data, getRowId, getSubRows, opened, folds])

  const state = useMemo(() => {
    const visibility: ColumnVisibilityState = {}
    for (const name of saved.hidden ?? hidden ?? []) visibility[name] = false
    return {
      columnOrder: saved.order ?? [],
      columnVisibility: visibility,
      columnSizing: saved.sizes ?? {},
      sorting: saved.sort ?? sort ?? [],
      expanded,
      columnFilters: filters,
    }
  }, [saved, hidden, sort, expanded, filters])

  // Each change is merged into what the settings hold now, so two in a row both stay.
  const keep = useCallback((change: Partial<SavedColumns>) => keepColumns(prefs, id, change), [prefs, id])

  return useTable({
    features: gridFeatures,
    columns: defs,
    data,
    getRowId,
    getSubRows,
    state,
    meta,
    enableSortingRemoval: true,
    autoResetExpanded: false, // else every change of the data closes the rows that are open
    onColumnOrderChange: (updater: Updater<ColumnOrderState>) => keep({ order: functionalUpdate(updater, state.columnOrder) }),
    onColumnVisibilityChange: (updater: Updater<ColumnVisibilityState>) => {
      const next = functionalUpdate(updater, state.columnVisibility)
      keep({ hidden: Object.keys(next).filter((name) => next[name] === false) })
    },
    onColumnSizingChange: (updater: Updater<ColumnSizingState>) => keep({ sizes: functionalUpdate(updater, state.columnSizing) }),
    onSortingChange: (updater: Updater<SortingState>) => keep({ sort: functionalUpdate(updater, state.sorting) }),
    onExpandedChange: (updater: Updater<ExpandedState>) => {
      const next = functionalUpdate(updater, expanded)
      const isOpen = (row: string) => next === true || !!next[row]
      const rows = Object.keys({ ...expanded, ...(next === true ? {} : next) }).filter((row) => isOpen(row) !== !!expanded[row])
      setFolds((now) => ({ ...now, ...Object.fromEntries(rows.map((row) => [row, isOpen(row)])) }))
    },
    onColumnFiltersChange: (updater: Updater<ColumnFiltersState>) => setFilters((old) => functionalUpdate(updater, old)),
  })
}

export function gridKey(id: string): string {
  return `grid.${id}`
}

function keepColumns(prefs: PrefsStore, id: string, change: Partial<SavedColumns>) {
  const now = prefs.get(gridKey(id))
  void prefs.set(gridKey(id), { ...(isSaved(now) ? now : {}), ...change })
}

// keepColumn has a grid show a column even where there is no room for it, or no longer.
export function keepColumn(prefs: PrefsStore, id: string, column: string, on: boolean) {
  const now = prefs.get(gridKey(id))
  const keep = (isSaved(now) ? now.keep : undefined) ?? []
  if (keep.includes(column) === on) return
  keepColumns(prefs, id, { keep: on ? [...keep, column] : keep.filter((other) => other !== column) })
}

// resetColumns puts a grid's columns and sorting back as its panel first had them.
export function resetColumns(prefs: PrefsStore, id: string) {
  void prefs.set(gridKey(id), {})
}
