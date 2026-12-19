// Model (H2, #341, board 15 right): the model picked in Models or Reviewers. How it did by declared
// difficulty (the comparison routing distorts least), what came after its attempts that did not pass,
// how it did as a reviewer, and a key that opens its runs in Every run. The Models panel's filters apply.
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { useRuns } from '@/lib/live'
import {
  afterMisses,
  compact,
  DIFFICULTIES,
  DIFFICULTY_WORD,
  effortsOf,
  filterOf,
  pct,
  useModelFacts,
  useModelFilter,
  useModelStats,
  usePickedModel,
} from '@/lib/models'
import { duration, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { Say } from './library-parts'
import { Alias, Loading } from './models-parts'
import { useRunFilter } from './use-run-filter'

export default function ModelPanel() {
  const { stats, failure } = useModelStats()
  const [facts] = useModelFacts()
  const runs = useRuns()
  const [saved] = useModelFilter()
  const [picked] = usePickedModel()
  const [runFilter, setRunFilter] = useRunFilter()
  const commands = useCommands()
  const now = useNow(3_600_000) / 1000
  const runList = runs.value?.runs
  const view = useMemo(() => {
    if (!stats || !facts.value) return null
    const filter = filterOf(saved, stats)
    const lead = stats.leaderboard(facts.value, filter, now, runList)
    // Nothing picked yet: show the top of the board rather than an empty panel.
    const alias = picked || lead.implementers[0]?.alias || lead.reviewers[0]?.alias
    if (!alias) return null
    const recommended = (facts.value.recommended ?? null) as { dwarf?: Record<string, unknown> } | null
    return {
      alias,
      implementer: lead.implementers.find((r) => r.alias === alias) ?? null,
      reviewer: lead.reviewers.find((r) => r.alias === alias) ?? null,
      tiers: DIFFICULTIES.map((d) => ({ d, row: lead.byDifficulty[d].find((r) => r.alias === alias) ?? null, built: recommended?.dwarf?.[d] })),
      after: afterMisses(facts.value, stats, filter, now, alias),
      efforts: effortsOf(facts.value, alias),
    }
  }, [stats, facts.value, saved, now, runList, picked])

  if (!stats || !facts.value) return <Loading failure={failure} error={facts.error} busy={facts.loading} />
  if (!view) return <Say>Pick a model in Models or Reviewers: what it did shows here.</Say>
  const { alias, implementer, reviewer, tiers, after, efforts } = view

  return (
    <div data-slot="model" className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="flex flex-col gap-1 px-3 pt-3 pb-2.5">
        <Alias alias={alias} />
        <span className="mono-meta text-muted-foreground">
          alias {alias}
          {efforts.length > 0 && ` · effort ${efforts.join(', ')}`}
        </span>
      </div>
      {implementer ? (
        <>
          <Section title="By difficulty">
            {tiers
              .filter((tier) => tier.row || typeof tier.built === 'string')
              .map(({ d, row, built }) => (
                <Line
                  key={d}
                  name={DIFFICULTY_WORD[d]}
                  sub={typeof built === 'string' ? builtLine(built, alias) : undefined}
                  count={row ? `${row.tasks} ${row.tasks === 1 ? 'task' : 'tasks'}` : 'not run'}
                  value={row ? pct(row.first.p) : ''}
                />
              ))}
          </Section>
          <Section title="When it did not pass">
            <Line name="Retried on the same model" value={String(after.retried)} />
            {after.moved.map((m) => (
              <Line key={m.to} name={`Moved up to ${m.to.split(':').slice(0, 2).join(' ')}`} value={String(m.n)} />
            ))}
            <Line name="Accepted by the severity gate" value={String(implementer.gateAccepts)} />
            <Line name="Accepted by you" value={String(implementer.humanAccepts)} />
            <Line name="Timed out" value={String(implementer.timeouts)} />
          </Section>
          <Section title="Time and tokens">
            <Line name="Median time in the model" value={duration(implementer.medianModelS)} />
            <Line name="Median wall time" value={duration(implementer.medianDurationS)} />
            <Line
              name="Tokens in · out"
              value={implementer.tokens.attempts ? `${compact(implementer.tokens.input)} · ${compact(implementer.tokens.output)}` : '—'}
            />
          </Section>
        </>
      ) : (
        <Say>No attempt of {alias} matches the filters of the Models panel.</Say>
      )}
      {reviewer && (
        <Section title="As a reviewer">
          <Line name="Reviews" value={String(reviewer.reviews.total)} />
          <Line name="Passed" value={`${reviewer.verdicts.PASS} of ${reviewer.verdicts.PASS + reviewer.verdicts.FAIL + reviewer.verdicts.other}`} />
          {reviewer.agreement.n > 0 && <Line name="Agreed with the primary" value={pct(reviewer.agreement.p)} />}
        </Section>
      )}
      <span className="flex-1" />
      <div className="flex border-t border-rule px-3 py-2.5">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setRunFilter({ ...runFilter, model: alias })
            commands.openPanel('every-run')
          }}
        >
          Open its runs
        </Button>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-rule px-3 py-2.5">
      <h3 className="m-0 mb-1 label-small text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

// builtLine says what the built-in profile picks for a difficulty, so it does not read as that model's score.
function builtLine(built: string, alias: string): string {
  const [model, effort] = built.split(':')
  if (model === alias) return effort ? `the built-in profile picks it here, at ${effort}` : 'the built-in profile picks it here'
  return `the built-in profile picks ${built} here`
}

function Line({ name, sub, count, value }: { name: string; sub?: string; count?: string; value: string }) {
  return (
    <div className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body text-ink">{name}</span>
        {sub && <span className="mono-meta [overflow-wrap:anywhere] text-muted-foreground">{sub}</span>}
      </span>
      {count && <span className="whitespace-nowrap mono-meta text-muted-foreground">{count}</span>}
      <span className="min-w-12 whitespace-nowrap text-right mono-value text-ink-strong">{value}</span>
    </div>
  )
}
