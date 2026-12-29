// Models (H2, #341, board 15 top): how each implementer model did, counted by forge-ui's modelstats.js
// from forge-ui's /api/models. A task counts once, for the model of its first try; retries, moves
// up and accepts say what came after. Ranked by the low end of the 95% interval, as forge-ui ranks it,
// so a high rate on few tasks does not jump the table. Picking a row shows it in the Model panel.
import { useAddressPick } from '@/workbench/library-picks'
import { useMemo } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Reading, Say } from '@/components/say'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import {
  compact,
  DIFFICULTY_WORD,
  effortsOf,
  useModelBoard,
  usePickedModel,
  type ImplementerRow,
  type Leaderboard,
  type ModelFacts,
} from '@/lib/models'
import { duration } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { Alias, Filters, Num, Observational, Rate, Share } from './models-parts'

export default function ModelsPanel() {
  const { board, facts, failure, saved, setSaved } = useModelBoard()
  const [picked, setPicked] = usePickedModel()
  useAddressPick('model', (alias) => alias !== picked && setPicked(alias))
  const commands = useCommands()
  const columns = useMemo(() => implementerColumns(board?.facts ?? null, board?.lead.byDifficulty), [board])
  const table = useDataGrid({ id: 'implementers', columns, data: board?.lead.implementers ?? [], getRowId: (row) => row.alias })

  if (!board) return <Reading what="what each model did" error={facts.error} failure={failure} />
  const { choices, lead } = board
  const t = lead.totals
  // With nothing counted yet there is nothing to filter either.
  if (!board.facts.tasks.length && !board.facts.reviews.length)
    return (
      <Empty data-slot="models" className="h-full">
        <EmptyIcon name="chipset" />
        <EmptyTitle>No model has worked here yet</EmptyTitle>
        <EmptyDescription>Once a run has done a task, this page says how each model did: how often its first try passed its review, at which difficulty, and how long it took.</EmptyDescription>
      </Empty>
    )

  return (
    <div data-slot="models" className="flex h-full min-h-0 flex-col">
      <Filters
        value={saved}
        choices={choices}
        onChange={setSaved}
        counted={`${t.tasks} of ${t.allTasks} ${t.allTasks === 1 ? 'task' : 'tasks'} · ${t.attempts} ${t.attempts === 1 ? 'try' : 'tries'} · ${t.runs} ${t.runs === 1 ? 'run' : 'runs'}`}
      >
        <GridColumnsMenu table={table} id="implementers" />
      </Filters>
      <div className="min-h-0 flex-1">
        <DataGrid
          table={table}
          label="Implementers"
          selected={picked || null}
          onSelect={(alias) => setPicked(alias)}
          onActivate={(row) => {
            setPicked(row.alias)
            commands.openPanel('model')
          }}
          empty={<Say>No try with a recorded model matches these filters.</Say>}
        />
      </div>
      <Observational caveats={lead.caveats} />
    </div>
  )
}

// The difficulties with a column of their own: a task that declares none has no say in what to pick for one.
const TIERS = ['low', 'medium', 'high'] as const

function implementerColumns(facts: ModelFacts | null, tiers: Leaderboard['byDifficulty'] | undefined): GridColumn<ImplementerRow>[] {
  const at = (tier: (typeof TIERS)[number], row: ImplementerRow) => tiers?.[tier].find((r) => r.alias === row.alias)
  return [
    {
      id: 'model',
      header: 'Implementer',
      accessorFn: (row) => row.alias,
      size: 176,
      enableHiding: false,
      cell: ({ row }) => <Alias alias={row.original.alias} efforts={facts ? effortsOf(facts, row.original.alias, 'implementer') : undefined} />,
    },
    {
      id: 'tasks',
      header: 'Tasks',
      accessorFn: (row) => row.tasks,
      size: 64,
      meta: { align: 'end', title: 'Tasks this model was the first to try' },
      cell: ({ row }) => <Num>{row.original.tasks}</Num>,
    },
    {
      id: 'first',
      header: 'Passed on the first try',
      accessorFn: (row) => (row.first.n ? (row.first.lo ?? 0) : -1),
      size: 230,
      minSize: 200,
      meta: { grow: true, title: 'First tries that passed review, of those that passed or failed; the band is the 95% interval. Sorts by its low end, as the ranking does' },
      cell: ({ row }) => <Rate rate={row.original.first} few={row.original.small} />,
    },
    ...TIERS.map(
      (tier): GridColumn<ImplementerRow> => ({
        id: tier,
        header: `${DIFFICULTY_WORD[tier]} tasks`,
        accessorFn: (row) => {
          const first = at(tier, row)?.first
          return first?.n ? (first.lo ?? 0) : -1
        },
        size: 118,
        meta: { align: 'end', drop: 3, title: `First tries that passed review on tasks declared ${tier}: how hard the plan said they are` },
        cell: ({ row }) => {
          const here = at(tier, row.original)
          return here ? <Share rate={here.first} few={here.small} what={`first tries passed on ${tier} tasks`} /> : <Num muted>—</Num>
        },
      }),
    ),
    {
      id: 'retries',
      header: 'Retries',
      accessorFn: (row) => row.retries,
      size: 76,
      meta: { align: 'end', drop: 4, title: "Tries of this model after a task's first" },
      cell: ({ row }) => <Num>{row.original.retries}</Num>,
    },
    {
      id: 'moved',
      header: 'Moved up',
      accessorFn: (row) => row.escalationsAway,
      size: 88,
      meta: { align: 'end', drop: 6, title: 'Times forge moved a task from this model to a stronger one' },
      cell: ({ row }) => <Num>{row.original.escalationsAway}</Num>,
    },
    {
      id: 'timeouts',
      header: 'Timeouts',
      accessorFn: (row) => row.timeouts,
      size: 84,
      meta: { align: 'end', drop: 7, title: 'Tries that ran out of time: the model, its reviewer or forge' },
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
        drop: 8,
        title: 'Passed by the severity gate although the reviewer said FAIL, and accepted by you although no try passed',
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
      size: 106,
      meta: { align: 'end', drop: 5, title: 'The median time a try spent in the model' },
      cell: ({ row }) => <Num title={`Median wall time of a try ${duration(row.original.medianDurationS)}`}>{duration(row.original.medianModelS)}</Num>,
    },
    {
      id: 'tokens',
      header: 'Tokens',
      accessorFn: (row) => (row.tokens.attempts ? row.tokens.input + row.tokens.output : -1),
      size: 90,
      meta: { align: 'end', drop: 9, title: 'Input and output tokens, over the tries that recorded them' },
      cell: ({ row }) => {
        const tk = row.original.tokens
        if (!tk.attempts) return <Num muted>—</Num>
        return (
          <Num
            title={`Input ${tk.input.toLocaleString('en')} (cached ${tk.cached.toLocaleString('en')}) · output ${tk.output.toLocaleString('en')} · recorded by ${tk.attempts} of ${row.original.attempts.total} ${row.original.attempts.total === 1 ? 'try' : 'tries'}`}
          >
            {compact(tk.input + tk.output)}
          </Num>
        )
      },
    },
  ]
}
