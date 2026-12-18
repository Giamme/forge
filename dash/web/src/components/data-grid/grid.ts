// The data grid's table: TanStack Table 9 with the features the grid draws, after ReUI's Data Grid
// (https://github.com/keenthemes/reui, MIT; its free primitive). Each grid keeps its columns (order,
// which are shown, widths) and its sorting in the settings under its own id, so they survive a restart.
import { useCallback, useMemo, useState } from 'react'
import {
  columnFilteringFeature,
  columnOrderingFeature,
  columnResizingFeature,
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
  title?: string // the column's name in menus and for screen readers, when its header is not plain text
  align?: 'start' | 'end'
  cellClassName?: string
  filter?: 'text' | 'select' // a field for it in the filter row
  grow?: boolean // takes the width the others leave, down to its minSize, until the user sizes it
}

export const gridFeatures = tableFeatures({
  columnVisibilityFeature,
  columnOrderingFeature,
  columnSizingFeature,
  // columnResizingFeature needs columnSizingFeature, declared above.
  columnResizingFeature,
  columnFilteringFeature,
  rowSortingFeature,
  rowExpandingFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  expandedRowModel: createExpandedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString, equalsString: filterFn_equalsString },
  columnMeta: metaHelper<GridColumnMeta>(),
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
  sort?: SortingState // until the user sorts
  hidden?: string[] // columns hidden until the user shows them
}

export function columnTitle<T extends object>(column: { id: string; columnDef: GridColumn<T> }): string {
  const header = column.columnDef.header
  return column.columnDef.meta?.title ?? (typeof header === 'string' ? header : column.id)
}

// useDataGrid makes a grid's table, with its saved columns and sorting.
export function useDataGrid<T extends object>({ id, columns, data, getRowId, getSubRows, sort, hidden }: DataGridOptions<T>): GridTable<T> {
  const [saved] = usePref<SavedColumns>(gridKey(id), {}, isSaved)
  const prefs = usePrefsStore()
  const [expanded, setExpanded] = useState<ExpandedState>({})
  const [filters, setFilters] = useState<ColumnFiltersState>([])

  // A filter field's kind picks how it matches: words anywhere, or one value.
  const defs = useMemo(
    () =>
      columns.map((column) =>
        column.meta?.filter && !('filterFn' in column && column.filterFn)
          ? { ...column, filterFn: column.meta.filter === 'select' ? ('equalsString' as const) : ('includesString' as const) }
          : column,
      ),
    [columns],
  )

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
    columnResizeMode: 'onEnd',
    enableSortingRemoval: true,
    onColumnOrderChange: (updater: Updater<ColumnOrderState>) => keep({ order: functionalUpdate(updater, state.columnOrder) }),
    onColumnVisibilityChange: (updater: Updater<ColumnVisibilityState>) => {
      const next = functionalUpdate(updater, state.columnVisibility)
      keep({ hidden: Object.keys(next).filter((name) => next[name] === false) })
    },
    onColumnSizingChange: (updater: Updater<ColumnSizingState>) => keep({ sizes: functionalUpdate(updater, state.columnSizing) }),
    onSortingChange: (updater: Updater<SortingState>) => keep({ sort: functionalUpdate(updater, state.sorting) }),
    onExpandedChange: (updater: Updater<ExpandedState>) => setExpanded((old) => functionalUpdate(updater, old)),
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

// resetColumns puts a grid's columns and sorting back as its panel first had them.
export function resetColumns(prefs: PrefsStore, id: string) {
  void prefs.set(gridKey(id), {})
}
