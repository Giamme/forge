// Reviewers (H2, #341, board 15 bottom): what each model did as a reviewer, as forge-ui's reviewers
// table reports it: its primary, shadow and final reviews, its verdicts, the confirmed findings per
// review, how often a shadow review agreed with the primary, and how the work it passed held up (`forge
// dataset reviewers`, over every run: the filters do not reach it). The Models panel's filters apply.
import { useMemo } from 'react'
import { DataGrid } from '@/components/data-grid/data-grid'
import { useDataGrid, type GridColumn } from '@/components/data-grid/grid'
import { useRuns } from '@/lib/live'
import {
  effortsOf,
  filterOf,
  pct,
  useModelFacts,
  useModelFilter,
  useModelStats,
  usePickedModel,
  useReviewerOutcomes,
  type HeldUp,
  type ModelFacts,
  type ModelStats,
  type ReviewerOutcomes,
  type ReviewerRow,
} from '@/lib/models'
import { useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { Foot, Say } from './library-parts'
import { Alias, Loading, Num, Split } from './models-parts'

const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

export default function ReviewersPanel() {
  const { stats, failure } = useModelStats()
  const [facts] = useModelFacts()
  const [outcomes] = useReviewerOutcomes()
  const runs = useRuns()
  const [saved] = useModelFilter()
  const [picked, setPicked] = usePickedModel()
  const commands = useCommands()
  const now = useNow(3_600_000) / 1000
  const runList = runs.value?.runs
  const rows = useMemo(
    () => (stats && facts.value ? stats.leaderboard(facts.value, filterOf(saved, stats), now, runList).reviewers : []),
    [stats, facts.value, saved, now, runList],
  )
  const columns = useMemo(() => (stats ? reviewerColumns(stats, facts.value ?? null, outcomes.value ?? null) : []), [stats, facts.value, outcomes.value])
  const table = useDataGrid({ id: 'reviewers', columns, data: rows, getRowId: (row) => row.alias })

  if (!stats || !facts.value) return <Loading failure={failure} error={facts.error} busy={facts.loading} />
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
          empty={<Say>{facts.value.reviews.length ? 'No review with a recorded model matches these filters.' : 'No review to count yet.'}</Say>}
        />
      </div>
      <Foot>
        <span>{rows.reduce((n, r) => n + r.reviews.total, 0)} reviews</span>
        <span>{filtered ? 'counted with the filters of the Models panel' : 'every review forge knows'}</span>
        {outcomes.error && <span>how passed work held up is not known: forge could not read its dataset</span>}
      </Foot>
    </div>
  )
}

function reviews(r: ReviewerRow): string {
  const parts = (['primary', 'shadow', 'final'] as const).filter((k) => r.reviews[k] > 0).map((k) => `${r.reviews[k]} ${k}`)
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
      size: 190,
      enableHiding: false,
      cell: ({ row }) => <Alias alias={row.original.alias} efforts={facts ? effortsOf(facts, row.original.alias, 'reviewer') : undefined} />,
    },
    {
      id: 'reviews',
      header: 'Reviews',
      accessorFn: (row) => row.reviews.total,
      size: 190,
      meta: { title: 'Primary reviews of an attempt, shadow reviews beside them, final reviews of a whole run' },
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
      size: 230,
      cell: ({ row }) => <Split pass={row.original.verdicts.PASS} fail={row.original.verdicts.FAIL} other={row.original.verdicts.other} />,
    },
    {
      id: 'findings',
      header: 'Findings',
      accessorFn: (row) => perReview(row) ?? -1,
      size: 130,
      meta: { title: 'Confirmed findings per review, over the reviews whose reply could be read' },
      cell: ({ row }) => {
        const n = perReview(row.original)
        if (n === null) return <Num muted>—</Num>
        const f = row.original.findings
        return (
          <Num title={SEVERITIES.map((s) => `${s} ${(f[s] ?? 0).toFixed(2)}`).join(' · ')}>
            {n.toFixed(1)} per review
          </Num>
        )
      },
    },
    {
      id: 'agreement',
      header: 'Agreed with primary',
      accessorFn: (row) => (row.agreement.n ? (row.agreement.p ?? 0) : -1),
      size: 130,
      meta: { align: 'end', title: "How often its shadow verdict matched the primary reviewer's" },
      cell: ({ row }) => {
        const a = row.original.agreement
        if (!a.n) return <Num muted>{row.original.reviews.shadow ? '—' : ''}</Num>
        return <Num title={`${a.k} of ${a.n} shadow verdicts matched; 95% interval ${pct(a.lo)} to ${pct(a.hi)}`}>{pct(a.p)}</Num>
      },
    },
    {
      id: 'held',
      header: 'Passed, later undone',
      accessorFn: (row) => {
        const h = held(row)
        return h.state === 'rate' ? h.p : -1
      },
      size: 150,
      meta: {
        align: 'end',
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
