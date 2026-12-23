// The columns of the runs table, and the table itself (All runs draws it and its Columns menu).
import { useMemo } from 'react'
import { useDataGrid, type GridColumn, type GridTable } from '@/components/data-grid/grid'
import { isIn } from '@/components/forge/states'
import { Strip } from '@/components/forge/strip'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { reviewOf, verificationOf } from '@/lib/results'
import { STATE_ORDER, type RunGroup } from '@/lib/rungroups'
import { runTitle, tookOf } from '@/lib/runview'
import { runState, stripOf } from '@/lib/status'
import { AgoCell, ModelsCell, RunCell, StateCell, TookCell, VerdictCell } from './run-cells'

export const RUN_GRID = 'runs' // the settings key of its columns
const TASKS_ROOM = 92 // px, the strip of a run

const share = (run: RunSummary) => {
  const tasks = stripOf(run)
  return tasks.length ? tasks.filter(isIn).length / tasks.length : 0
}

// The columns, without the one the headings say already.
function runColumns(group: RunGroup): GridColumn<RunSummary>[] {
  const columns: GridColumn<RunSummary>[] = [
    {
      id: 'run',
      header: 'Run',
      accessorFn: runTitle,
      cell: ({ row }) => <RunCell run={row.original} />,
      size: 320,
      minSize: 200,
      enableHiding: false,
      meta: { grow: true },
    },
    {
      id: 'state',
      header: 'State',
      accessorFn: (run) => STATE_ORDER.indexOf(runState(run)),
      cell: ({ row }) => <StateCell run={row.original} />,
      size: 124,
      sortFn: 'basic',
      sortDescFirst: false,
      meta: { drop: 2 },
    },
    {
      id: 'repo',
      header: 'Repository',
      accessorFn: (run) => repoName(repoOf(run)),
      cell: ({ getValue }) => <span className="block truncate mono-meta text-ink-2">{getValue() as string}</span>,
      size: 132,
      meta: { drop: 3 },
    },
    {
      id: 'tasks',
      header: 'Tasks',
      accessorFn: share,
      cell: ({ row }) => <Strip tasks={stripOf(row.original)} room={TASKS_ROOM} />,
      size: 148,
      sortFn: 'basic',
      meta: { title: 'Tasks, done of all' },
    },
    {
      id: 'review',
      header: 'Review',
      accessorFn: (run) => reviewOf(run)?.word ?? '',
      cell: ({ row }) => <VerdictCell verdict={reviewOf(row.original)} />,
      size: 104,
      meta: { title: 'Final review', drop: 4 },
    },
    {
      id: 'checks',
      header: 'Checks',
      accessorFn: (run) => verificationOf(run)?.word ?? '',
      cell: ({ row }) => <VerdictCell verdict={verificationOf(row.original)} />,
      size: 80,
      meta: { title: 'Checks after the last merge', drop: 5 },
    },
    {
      id: 'models',
      header: 'Models',
      accessorFn: (run) => run.models.join(' '),
      cell: ({ row }) => <ModelsCell specs={row.original.models} />,
      size: 132,
      meta: { drop: 7 },
    },
    {
      id: 'took',
      header: 'Took',
      accessorFn: (run) => tookOf(run, Date.now() / 1000) ?? -1,
      cell: ({ row }) => <TookCell run={row.original} />,
      size: 72,
      sortFn: 'basic',
      meta: { align: 'end', drop: 6 },
    },
    {
      id: 'updated',
      header: 'Changed',
      accessorFn: (run) => run.updated ?? 0,
      cell: ({ row }) => <AgoCell run={row.original} />,
      size: 96,
      sortFn: 'basic',
      meta: { title: 'Last changed', align: 'end' },
    },
  ]
  return columns.filter((column) => column.id !== group)
}

const getRowId = (run: RunSummary) => run.key

// useRunTable is the table of runs under headings of group; id is the settings key of its columns.
export function useRunTable(runs: RunSummary[], group: RunGroup, id = RUN_GRID): GridTable<RunSummary> {
  const columns = useMemo(() => runColumns(group), [group])
  return useDataGrid({ id, columns, data: runs, getRowId })
}
