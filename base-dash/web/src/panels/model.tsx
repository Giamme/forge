// Model (H2, #341, board 15 right): the model picked in a list of the Models page. Which model of which
// harness here the alias stands for, how it did by declared difficulty (the comparison routing distorts
// least), what came after its tries that did not pass, how it did as a reviewer, and a key that opens its
// runs in the Runs table. The Models panel's filters apply.
import { useMemo, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Reading, Say } from '@/components/say'
import { ScrollBox } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import {
  afterMisses,
  compact,
  DIFFICULTIES,
  DIFFICULTY_WORD,
  effortsOf,
  pct,
  useModelBoard,
  usePickedModel,
  type ImplementerRow,
} from '@/lib/models'
import { countedAs, useModels } from '@/lib/model-scan'
import type { ModelScan } from '@/lib/profile-draft'
import { duration } from '@/lib/time'
import { listed } from '@/lib/words'
import { modelRunsAddress } from '@/workbench/bar-views'
import { useCommands } from '@/workbench/context'
import { Alias, Track } from './models-parts'

export default function ModelPanel() {
  const { board, facts, failure } = useModelBoard()
  const [picked] = usePickedModel()
  const models = useModels()
  const commands = useCommands()
  const view = useMemo(() => {
    if (!board) return null
    const { lead, facts, stats, filter, now } = board
    // Nothing picked yet: show the top of the board rather than an empty panel.
    const alias = picked || lead.implementers[0]?.alias || lead.reviewers[0]?.alias
    if (!alias) return null
    const recommended = (facts.recommended ?? null) as { dwarf?: Record<string, unknown> } | null
    return {
      alias,
      implementer: lead.implementers.find((r) => r.alias === alias) ?? null,
      reviewer: lead.reviewers.find((r) => r.alias === alias) ?? null,
      tiers: DIFFICULTIES.map((d) => ({ d, row: lead.byDifficulty[d].find((r) => r.alias === alias) ?? null, built: recommended?.dwarf?.[d] })),
      after: afterMisses(facts, stats, filter, now, alias),
      efforts: effortsOf(facts, alias),
    }
  }, [board, picked])

  if (!board) return <Reading what="what each model did" error={facts.error} failure={failure} />
  if (!view) return <Say>No model to show yet: the ones your runs use show here once a run ends a task.</Say>
  const { alias, implementer, reviewer, tiers, after, efforts } = view
  const ran = efforts.length > 0 || !!implementer || !!reviewer
  const misses = implementer
    ? [
        { name: 'Retried on the same model', n: after.retried },
        ...after.moved.map((m) => ({ name: `Moved up to ${m.to.split(':').slice(0, 2).join(' ')}`, n: m.n })),
        { name: 'Accepted by the severity gate', n: implementer.gateAccepts },
        { name: 'Accepted by you', n: implementer.humanAccepts },
        { name: 'Timed out', n: implementer.timeouts },
      ]
    : []
  const never = misses.filter((m) => !m.n).map((m) => m.name.toLowerCase())

  return (
    <div data-slot="model" className="flex h-full min-h-0 flex-col">
      <ScrollBox label={`What ${alias} did`} data-scroll-key="model" className="flex min-h-0 flex-1 flex-col overflow-auto">
        <header className="flex flex-col gap-2 px-3 pt-3 pb-3">
          <Alias alias={alias} />
          <OnThisMachine alias={alias} scan={models.scan} />
          {efforts.length > 0 && <span className="text-[12px] text-muted-foreground">Ran at {listed(efforts)} effort</span>}
        </header>
        {implementer ? (
          <>
            <Section title="First try, by difficulty">
              <ul className="m-0 list-none p-0">
                {tiers
                  .filter((tier) => tier.row || typeof tier.built === 'string')
                  .map(({ d, row, built }) => (
                    <Tier key={d} name={DIFFICULTY_WORD[d]} row={row} built={typeof built === 'string' ? builtLine(built, alias) : undefined} />
                  ))}
              </ul>
            </Section>
            <Section title="After a miss">
              {misses
                .filter((m) => m.n > 0)
                .map((m) => (
                  <Line key={m.name} name={m.name} value={String(m.n)} />
                ))}
              {never.length > 0 && <p className="m-0 pt-1.5 text-[12px] text-pretty text-muted-foreground">Never {listed(never, 'or')}.</p>}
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
          <Say>{ran ? `No try of ${alias} matches the filters of the Models panel.` : `No run of forge has used ${alias} for a task yet.`}</Say>
        )}
        {reviewer && (
          <Section title="As a reviewer">
            <Line name="Reviews" value={String(reviewer.reviews.total)} />
            <Line name="Passed" value={`${reviewer.verdicts.PASS} of ${reviewer.verdicts.PASS + reviewer.verdicts.FAIL + reviewer.verdicts.other}`} />
            {reviewer.agreement.n > 0 && <Line name="Agreed with the first reviewer" value={pct(reviewer.agreement.p)} />}
          </Section>
        )}
      </ScrollBox>
      {ran && (
        <div className="flex border-t border-rule px-3 py-2.5">
          <Button variant="outline" size="sm" onClick={() => commands.go(modelRunsAddress(alias))}>
            Open its runs
          </Button>
        </div>
      )}
    </div>
  )
}

// OnThisMachine is the model the alias stands for, and the harnesses here that run it.
function OnThisMachine({ alias, scan }: { alias: string; scan: ModelScan | null | undefined }) {
  const rows = (scan?.catalog ?? []).filter((row) => countedAs(row) === alias)
  if (!rows.length) return null
  const here = rows.filter((row) => row.here)
  const away = [...new Set(rows.filter((row) => !row.here).map((row) => row.harness))]
  return (
    <div data-slot="model-here" className="flex flex-col gap-1 text-[12px]">
      {here.map((row) => (
        <span key={row.key} className="flex min-w-0 items-center gap-2">
          <Lamp state="green" decorative />
          <span className="min-w-0 truncate font-mono text-ink" title={row.model}>
            {row.model}
          </span>
          <span className="flex-none text-muted-foreground">on {row.harness}</span>
        </span>
      ))}
      {!here.length && (
        <span className="flex min-w-0 items-center gap-2">
          <Lamp state="off" decorative />
          <span className="min-w-0 truncate font-mono text-ink-2" title={rows[0].model}>
            {rows[0].model}
          </span>
        </span>
      )}
      {away.length > 0 && <span className="text-pretty text-muted-foreground">{here.length ? `Also runs on ${listed(away)}, not on this machine.` : `Runs on ${listed(away)}, not on this machine.`}</span>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-rule px-3 py-2.5">
      <h2 className="m-0 mb-1 label-small text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

// builtLine says what the built-in profile picks for a difficulty, so it does not read as that model's score.
function builtLine(built: string, alias: string): string {
  const [model, effort] = built.split(':')
  if (model === alias) return effort ? `The built-in profile picks it here, at ${effort}.` : 'The built-in profile picks it here.'
  return `The built-in profile picks ${built} here.`
}

// Tier is how its first tries did on the tasks of one difficulty.
function Tier({ name, row, built }: { name: string; row: ImplementerRow | null; built?: string }) {
  const first = row?.first
  return (
    <li className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 gap-y-0.5 border-b border-rule py-1.5 last:border-b-0">
      <span className="text-body text-ink">{name}</span>
      {!row || !first?.n || first.p === null ? (
        <span className="text-body text-muted-foreground">{row ? 'No outcome yet' : 'Not run'}</span>
      ) : row.small ? (
        <span className="text-body text-muted-foreground">
          {first.k} of {first.n} passed, too few for a share
        </span>
      ) : (
        <span className="flex min-w-0 items-center gap-2.5">
          <Track rate={first} />
          <span className="flex-none text-right text-[13px] tabular-nums text-ink-strong">{pct(first.p)}</span>
          <span className="w-12 flex-none text-right mono-meta text-muted-foreground" title={`${first.k} of ${first.n} first tries passed`}>
            {first.k}/{first.n}
          </span>
        </span>
      )}
      {built && <span className="col-start-2 text-[12px] text-pretty text-muted-foreground">{built}</span>}
    </li>
  )
}

function Line({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex min-h-8 items-center gap-2 border-b border-rule last:border-b-0">
      <span className="min-w-0 flex-1 truncate text-body text-ink">{name}</span>
      <span className="text-right text-[13px] tabular-nums whitespace-nowrap text-ink-strong">{value}</span>
    </div>
  )
}
