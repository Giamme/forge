// The facts of a run that more than one panel shows (Selected run, the Inspector's Run tab): its numbers, each over
// its label, its models, its findings by severity, and what the final review and the checks said.
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Stat, Stats } from '@/components/forge/readout'
import { Severity } from '@/components/forge/severity'
import { KeyValue } from '@/components/key-value'
import type { RunDetail } from '@/lib/forge'
import { reviewOf, verificationOf } from '@/lib/results'
import type { Totals } from '@/lib/runtotals'
import { duration } from '@/lib/time'

export function RunStats({ totals, className }: { totals: Totals; className?: string }) {
  return (
    <Stats aria-label="Run totals" className={className}>
      <Stat label={totals.tasks === 1 ? 'task' : 'tasks'} value={totals.tasks} title={`${totals.merged} of ${totals.tasks} merged`} />
      <Stat label={totals.attempts === 1 ? 'try' : 'tries'} value={totals.attempts} title="How many times a dwarf worked on a task of it" />
      <Stat label={totals.found === 1 ? 'finding' : 'findings'} value={totals.found} title="What its reviewers confirmed" />
      <Stat label={totals.atWork ? 'so far' : 'in all'} value={totals.took === null ? '—' : duration(totals.took)} title="How long forge worked on it" />
    </Stats>
  )
}

export function FindingCounts({ totals }: { totals: Totals }) {
  if (!totals.found) return null
  return (
    <KeyValue name="Findings">
      {[...totals.findings, totals.unrated].map((n, p) =>
        n ? (
          <span key={p} className="inline-flex items-center gap-1">
            <Severity p={p < 4 ? (p as 0 | 1 | 2 | 3) : null} />
            <span className="mono-meta">{n}</span>
          </span>
        ) : null,
      )}
    </KeyValue>
  )
}

const MODELS = 6

export function RunModels({ run }: { run: Pick<RunDetail, 'models'> }) {
  if (!run.models.length) return null
  return (
    <KeyValue name="Models">
      {run.models.slice(0, MODELS).map((spec) => {
        const [alias, effort] = spec.split(':')
        return <ModelPlate key={spec} model={alias} effort={effort} />
      })}
      {run.models.length > MODELS && <span className="mono-meta text-muted-foreground">+{run.models.length - MODELS}</span>}
    </KeyValue>
  )
}

export function RunVerdicts({ run }: { run: RunDetail }) {
  const review = reviewOf({ final_review: run.final_review?.published ? (run.final_review.verdict ?? null) : null, final_review_outdated: run.final_review_outdated })
  const checks = verificationOf(run)
  return (
    <>
      {review && (
        <KeyValue name="Review">
          <Lamp state={review.lamp} decorative />
          {review.text}
        </KeyValue>
      )}
      {checks && (
        <KeyValue name="Checks">
          <Lamp state={checks.lamp} decorative />
          {checks.text}
        </KeyValue>
      )}
    </>
  )
}
