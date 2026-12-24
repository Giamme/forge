// Reviewers (H2, #341, board 15 bottom): what each model did as a reviewer, as forge-ui's reviewers
// table reports it: its first, second (forge's primary, shadow) and final reviews, its verdicts, the confirmed
// findings per review, how often a second review agreed with the first, and how the work it passed held up (`forge
// dataset reviewers`, over every run: the filters do not reach it). The Models panel's filters apply.
import { useMemo } from 'react'
import { GridColumnsMenu } from '@/components/data-grid/columns-menu'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { Reading, Say } from '@/components/say'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import {
  effortsOf,
  pct,
  useModelBoard,
  usePickedModel,
  useReviewerOutcomes,
  type HeldUp,
  type ModelFacts,
  type ModelStats,
  type ReviewerOutcomes,
  type ReviewerRow,
} from '@/lib/models'
import { useCommands } from '@/workbench/context'
import { Foot } from './library-parts'
import { Alias, Num, Split } from './models-parts'

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

export default function ReviewersPanel() {
  const { board, facts, failure, saved } = useModelBoard()
  const [outcomes] = useReviewerOutcomes()
  const [picked, setPicked] = usePickedModel()
  const commands = useCommands()
  const rows = board?.lead.reviewers ?? []
  const columns = useMemo(() => (board ? reviewerColumns(board.stats, board.facts, outcomes.value ?? null) : []), [board, outcomes.value])
  const table = useDataGrid({ id: 'reviewers', columns, data: rows, getRowId: (row) => row.alias })

  if (!board) return <Reading what="what each model did" error={facts.error} failure={failure} />
  if (!board.facts.reviews.length)
    return (
      <Empty data-slot="reviewers" className="h-full">
        <EmptyIcon name="check" />
        <EmptyTitle>No review yet</EmptyTitle>
        <EmptyDescription>A second model reads what each task changed. How each reviewer judged, how much it found and whether its word held up shows here.</EmptyDescription>
      </Empty>
    )
  const reviewed = rows.reduce((n, r) => n + r.reviews.total, 0)
  const filtered = saved.project !== '' || saved.difficulty !== '' || saved.days !== 0 || saved.exploratoryOnly

  return (
    <div data-slot="reviewers" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <DataGrid
          table={table}
          label="Reviewers"
          selected={picked || null}
          onSelect={(alias) => setPicked(alias)}
          onActivate={(row) => {
            setPicked(row.alias)
            commands.openPanel('model')
          }}
          empty={<Say>No review with a recorded model matches these filters.</Say>}
        />
      </div>
      <Foot>
        <span>
          {reviewed} {reviewed === 1 ? 'review' : 'reviews'}
        </span>
        <span>{filtered ? 'Counted with the filters of the Models panel' : 'Every review forge knows'}</span>
        {outcomes.error && <span>How passed work held up is not known: forge could not read its dataset</span>}
        <span className="flex-1" />
        <span className="-my-1">
          <GridColumnsMenu table={table} id="reviewers" />
        </span>
      </Foot>
    </div>
  )
}

// The app's words for forge's kinds of review, as the run page says them.
const KIND = { primary: 'first', shadow: 'second', final: 'final' } as const

function reviews(r: ReviewerRow): string {
  const parts = (['primary', 'shadow', 'final'] as const).filter((k) => r.reviews[k] > 0).map((k) => `${r.reviews[k]} ${KIND[k]}`)
  return parts.join(' · ') || '—'
}

function perReview(r: ReviewerRow): number | null {
  if (!r.findings.n) return null
  return SEVERITIES.reduce((sum, s) => sum + (r.findings[s] ?? 0), 0)
}

function heldText(h: HeldUp): { text: string; title: string; muted: boolean } {
  const days = 'horizon' in h && h.horizon ? ` within ${h.horizon} days of landing` : ''
  switch (h.state) {
    case 'unavailable':
      return { text: '—', title: 'The run dataset could not be read (forge dataset reviewers)', muted: true }
    case 'none':
      return { text: '—', title: `None of the work it passed has an outcome${days} yet`, muted: true }
    case 'few':
      return {
        text: 'Not enough data',
        title: `${h.reverted} reverted, ${h.rewritten} rewritten, of ${h.n} passed and landed${days}; a rate needs ${h.need ?? 'more'}`,
        muted: true,
      }
    case 'rate':
      return {
        text: `${h.k} of ${h.n}`,
        title: `${pct(h.p)} did not hold: ${h.reverted} reverted, ${h.rewritten} rewritten${days}; 95% interval ${pct(h.lo)} to ${pct(h.hi)}`,
        muted: false,
      }
  }
}

function reviewerColumns(stats: ModelStats, facts: ModelFacts | null, outcomes: ReviewerOutcomes | null): GridColumn<ReviewerRow>[] {
  const held = (r: ReviewerRow) => stats.heldUp(outcomes, r.alias)
  return [
    {
      id: 'model',
      header: 'Reviewer',
      accessorFn: (row) => row.alias,
      size: 150,
      enableHiding: false,
      cell: ({ row }) => <Alias alias={row.original.alias} efforts={facts ? effortsOf(facts, row.original.alias, 'reviewer') : undefined} />,
    },
    {
      id: 'reviews',
      header: 'Reviews',
      accessorFn: (row) => row.reviews.total,
      size: 160,
      meta: { drop: 2, title: 'First reviews of a try, second reviews that check them, and final reviews of a whole run' },
      cell: ({ row }) => <span className="mono-meta whitespace-nowrap text-ink">{reviews(row.original)}</span>,
    },
    {
      id: 'verdicts',
      header: 'Verdicts',
      accessorFn: (row) => {
        const v = row.verdicts
        const total = v.PASS + v.FAIL + v.other
        return total ? v.PASS / total : -1
      },
      size: 290,
      minSize: 260,
      meta: { grow: true },
      cell: ({ row }) => <Split pass={row.original.verdicts.PASS} fail={row.original.verdicts.FAIL} other={row.original.verdicts.other} />,
    },
    {
      id: 'findings',
      header: 'Findings a review',
      accessorFn: (row) => perReview(row) ?? -1,
      size: 146,
      meta: { align: 'end', drop: 1, title: 'Confirmed findings per review, over the reviews whose reply could be read' },
      cell: ({ row }) => {
        const n = perReview(row.original)
        if (n === null) return <Num muted>—</Num>
        const f = row.original.findings
        return (
          <Num title={SEVERITIES.map((s) => `${s} ${(f[s] ?? 0).toFixed(2)}`).join(' · ')}>
            {n.toFixed(1)}
          </Num>
        )
      },
    },
    {
      id: 'agreement',
      header: 'Agreed',
      accessorFn: (row) => (row.agreement.n ? (row.agreement.p ?? 0) : -1),
      size: 80,
      meta: { align: 'end', drop: 4, title: 'How often its second review came to the same verdict as the first' },
      cell: ({ row }) => {
        const a = row.original.agreement
        if (!a.n) return <Num muted>{row.original.reviews.shadow ? '—' : ''}</Num>
        return <Num title={`${a.k} of ${a.n} second reviews agreed with the first; 95% interval ${pct(a.lo)} to ${pct(a.hi)}`}>{pct(a.p)}</Num>
      },
    },
    {
      id: 'held',
      header: 'Later undone',
      accessorFn: (row) => {
        const h = held(row)
        return h.state === 'rate' ? h.p : -1
      },
      size: 130,
      meta: {
        align: 'end',
        drop: 3,
        title: 'Of the work it passed that landed, how much was later reverted or mostly rewritten (forge dataset reviewers, every run: the filters do not apply)',
      },
      cell: ({ row }) => {
        const h = heldText(held(row.original))
        return (
          <Num title={h.title} muted={h.muted}>
            {h.text}
          </Num>
        )
      },
    },
  ]
}
