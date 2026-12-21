// Models (H2, #341, board 15 top): how each implementer model did, counted by forge-ui's modelstats.js
// from forge-ui's /api/models. A task counts once, for the model of its first attempt; retries, moves
// up and accepts say what came after. Ranked by the low end of the 95% interval, as forge-ui ranks it,
// so a high rate on few tasks does not jump the table. Picking a row shows it in the Model panel.
import { useAddressPick } from '@/workbench/library-picks'
import { useMemo } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { useRuns } from '@/lib/live'
import {
  compact,
  effortsOf,
  filterOf,
  useModelFacts,
  useModelFilter,
  useModelStats,
  usePickedModel,
  type ImplementerRow,
  type ModelFacts,
} from '@/lib/models'
import { duration, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { Say } from './library-parts'
import { Alias, Filters, Loading, Num, Observational, Rate } from './models-parts'

export default function ModelsPanel() {
  const { stats, failure } = useModelStats()
  const [facts] = useModelFacts()
  const runs = useRuns()
  const [saved, setSaved] = useModelFilter()
  const [picked, setPicked] = usePickedModel()
  useAddressPick('model', (alias) => alias !== picked && setPicked(alias))
  const commands = useCommands()
  const now = useNow(3_600_000) / 1000
  const runList = runs.value?.runs
  const board = useMemo(() => {
    if (!stats || !facts.value) return null
    const filter = filterOf(saved, stats)
    return {
      choices: stats.options(facts.value, runList),
      lead: stats.leaderboard(facts.value, filter, now, runList),
    }
  }, [stats, facts.value, saved, now, runList])
  const columns = useMemo(() => implementerColumns(facts.value ?? null), [facts.value])
  const table = useDataGrid({ id: 'implementers', columns, data: board?.lead.implementers ?? [], getRowId: (row) => row.alias })

  if (!stats || !facts.value || !board) return <Loading failure={failure} error={facts.error} busy={facts.loading} />
  const { choices, lead } = board
  const t = lead.totals
  const nothing = !facts.value.tasks.length && !facts.value.reviews.length

  return (
    <div data-slot="models" className="flex h-full min-h-0 flex-col">
      <Filters
        value={saved}
        choices={choices}
        onChange={setSaved}
        counted={`${t.tasks} of ${t.allTasks} tasks · ${t.attempts} attempts · ${t.runs} runs`}
      />
      <div className="min-h-0 flex-1">
        {nothing ? (
          <Say>No attempts or reviews to count yet: a run's tasks record them as they go.</Say>
        ) : (
          <DataGrid
            table={table}
            label="Implementers"
            selected={picked || null}
            onSelect={(alias) => setPicked(alias)}
            onActivate={(row) => {
              setPicked(row.alias)
              commands.openPanel('model')
            }}
            empty={<Say>No attempt with a recorded model matches these filters.</Say>}
          />
        )}
      </div>
      <Observational caveats={lead.caveats} />
    </div>
  )
}

function implementerColumns(facts: ModelFacts | null): GridColumn<ImplementerRow>[] {
  return [
    {
      id: 'model',
      header: 'Implementer',
      accessorFn: (row) => row.alias,
      size: 190,
      enableHiding: false,
      cell: ({ row }) => <Alias alias={row.original.alias} efforts={facts ? effortsOf(facts, row.original.alias, 'implementer') : undefined} />,
    },
    {
      id: 'tasks',
      header: 'Tasks',
      accessorFn: (row) => row.tasks,
      size: 70,
      meta: { align: 'end', title: 'Tasks whose first attempt this model ran' },
      cell: ({ row }) => <Num>{row.original.tasks}</Num>,
    },
    {
      id: 'first',
      header: 'Passed on the first try',
      accessorFn: (row) => (row.first.n ? (row.first.lo ?? 0) : -1),
      size: 250,
      meta: { title: 'First attempts that passed review, of those that passed or failed; the band is the 95% interval. Sorts by its low end, as the ranking does' },
      cell: ({ row }) => <Rate rate={row.original.first} few={row.original.small} />,
    },
    {
      id: 'retries',
      header: 'Retries',
      accessorFn: (row) => row.retries,
      size: 76,
      meta: { align: 'end', title: "Attempts this model ran after a task's first" },
      cell: ({ row }) => <Num>{row.original.retries}</Num>,
    },
    {
      id: 'moved',
      header: 'Moved up',
      accessorFn: (row) => row.escalationsAway,
      size: 84,
      meta: { align: 'end', title: 'Times forge moved a task from this model to a stronger one' },
      cell: ({ row }) => <Num>{row.original.escalationsAway}</Num>,
    },
    {
      id: 'timeouts',
      header: 'Timeouts',
      accessorFn: (row) => row.timeouts,
      size: 84,
      meta: { align: 'end', title: 'Attempts that ran out of time: the model, its reviewer or forge' },
      cell: ({ row }) => {
        const k = row.original.timeoutKinds
        return (
          <Num title={row.original.timeouts ? `model ${k.implementer} · reviewer ${k.reviewer} · forge ${k.forge}` : undefined}>
            {row.original.timeouts}
          </Num>
        )
      },
    },
    {
      id: 'accepted',
      header: 'Accepted',
      accessorFn: (row) => row.gateAccepts + row.humanAccepts,
      size: 120,
      meta: {
        align: 'end',
        title: 'Passed by the severity gate although the reviewer said FAIL, and accepted by you although no attempt passed',
      },
      cell: ({ row }) => (
        <span className="mono-meta whitespace-nowrap text-ink">
          {row.original.gateAccepts} gate · {row.original.humanAccepts} you
        </span>
      ),
    },
    {
      id: 'time',
      header: 'Median time',
      accessorFn: (row) => row.medianModelS ?? -1,
      size: 100,
      meta: { align: 'end', title: 'The median time an attempt spent in the model' },
      cell: ({ row }) => <Num title={`median wall time per attempt ${duration(row.original.medianDurationS)}`}>{duration(row.original.medianModelS)}</Num>,
    },
    {
      id: 'tokens',
      header: 'Tokens',
      accessorFn: (row) => (row.tokens.attempts ? row.tokens.input + row.tokens.output : -1),
      size: 90,
      meta: { align: 'end', title: 'Input and output tokens, over the attempts that recorded them' },
      cell: ({ row }) => {
        const tk = row.original.tokens
        if (!tk.attempts) return <Num muted>—</Num>
        return (
          <Num
            title={`input ${tk.input.toLocaleString()} (cached ${tk.cached.toLocaleString()}) · output ${tk.output.toLocaleString()} · recorded by ${tk.attempts} of ${row.original.attempts.total} attempts`}
          >
            {compact(tk.input + tk.output)}
          </Num>
        )
      },
    },
  ]
}
