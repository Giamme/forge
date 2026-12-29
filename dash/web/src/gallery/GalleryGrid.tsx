// The data grid in the gallery: 5,000 rows, to check that sorting, filtering and scrolling stay smooth
// and that every part of the grid reads in both themes.
import { useState } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Toggle } from '@/components/ui/toggle'
import { look } from '@/lib/status'
import { duration } from '@/lib/time'

interface Row {
  id: string
  task: string
  status: string
  wave: number
  model: string
  tries: number
  time: number
}

const STATUSES = ['MERGED', 'RUNNING', 'FAIL', 'PENDING', 'NEEDS_INPUT']
const MODELS = ['sonnet:high', 'sol:high', 'opus:max']

const ROWS: Row[] = Array.from({ length: 5000 }, (_, i) => ({
  id: `t${i}`,
  task: `task-${String(i).padStart(4, '0')}`,
  status: STATUSES[i % STATUSES.length],
  wave: 1 + (i % 7),
  model: MODELS[i % MODELS.length],
  tries: 1 + (i % 4),
  time: (i * 37) % 3600,
}))

const COLUMNS: GridColumn<Row>[] = [
  {
    id: 'task',
    header: 'Task',
    accessorFn: (row) => row.task,
    cell: ({ row }) => {
      const state = look(row.original.status)
      return (
        <span className="flex items-center gap-2">
          <Lamp state={state.lamp} label={state.word} />
          <span className="font-mono text-[13px] text-ink-strong">{row.original.task}</span>
        </span>
      )
    },
    size: 200,
    enableHiding: false,
    meta: { filter: 'text' },
  },
  { id: 'status', header: 'Status', accessorFn: (row) => look(row.status).word, size: 120, meta: { filter: 'select' } },
  { id: 'wave', header: 'Wave', accessorFn: (row) => row.wave, size: 70, sortFn: 'basic', sortDescFirst: false, meta: { align: 'end', filter: 'select' } },
  {
    id: 'model',
    header: 'Model',
    accessorFn: (row) => row.model,
    cell: ({ getValue }) => {
      const [alias, effort] = (getValue() as string).split(':')
      return <ModelPlate model={alias} effort={effort} />
    },
    size: 130,
    meta: { filter: 'select' },
  },
  { id: 'tries', header: 'Tries', accessorFn: (row) => row.tries, size: 70, sortFn: 'basic', meta: { align: 'end' } },
  {
    id: 'time',
    header: 'Time',
    accessorFn: (row) => row.time,
    cell: ({ getValue }) => <span className="mono-meta text-muted-foreground">{duration(getValue() as number)}</span>,
    size: 90,
    sortFn: 'basic',
    meta: { align: 'end' },
  },
]

const getRowId = (row: Row) => row.id

export function GalleryGrid({ theme }: { theme: 'dark' | 'light' }) {
  const id = `gallery-${theme}`
  const table = useDataGrid({ id, columns: COLUMNS, data: ROWS, getRowId })
  const [selected, setSelected] = useState<string | null>(null)
  const [filters, setFilters] = useState(false)
  return (
    <div data-slot="gallery-grid" className="flex h-[360px] flex-col overflow-hidden rounded-panel border border-rule bg-module">
      <div className="flex items-center gap-2 border-b border-rule px-2.5 py-1.5">
        <span className="mono-meta text-muted-foreground">{table.getRowModel().rows.length.toLocaleString('en')} rows</span>
        <span className="flex-1" />
        <Toggle size="sm" pressed={filters} onPressedChange={setFilters} aria-label="Filter row">
          Filter
        </Toggle>
        <GridColumnsMenu table={table} id={id} />
      </div>
      <div className="min-h-0 flex-1">
        <DataGrid table={table} label={`Data grid, ${theme}`} selected={selected} onSelect={setSelected} filters={filters} />
      </div>
    </div>
  )
}
