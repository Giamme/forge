// What the Models panels share (board 15): the filters, a rate with its 95% interval, a verdict split,
// a model's name as its plate, and the line that says the numbers are what happened, not a ranking.
import { useState, type ReactNode } from 'react'
import { ModelPlate } from '@/components/forge/plate'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { DIFFICULTY_WORD, PERIODS, pct, type Difficulty, type Interval, type ModelChoices, type SavedFilter } from '@/lib/models'
import { cn } from '@/lib/utils'
import { Bar, Choices, Say } from './library-parts'

// Track is a share and its 95% Wilson interval on a 0 to 100% line: the band is the interval, the tick the
// share seen.
export function Track({ rate, className }: { rate: Interval; className?: string }) {
  const [lo, p, hi] = [rate.lo, rate.p, rate.hi].map((x) => Math.round((x ?? 0) * 100))
  return (
    <span role="img" aria-label={`${p} percent, 95 percent interval ${lo} to ${hi}`} className={cn('relative h-2 min-w-[60px] flex-1 rounded-[2px] bg-rule', className)}>
      <span className="absolute inset-y-0 rounded-[2px] bg-muted-foreground/70" style={{ left: `${lo}%`, width: `${Math.max(1, hi - lo)}%` }} />
      <span className="absolute -inset-y-0.5 w-0.5 bg-route" style={{ left: `calc(${p}% - 1px)` }} />
    </span>
  )
}

// Rate is a share with its track and its interval in numbers. Too few outcomes to rank: it says so, with
// the count.
export function Rate({ rate, few }: { rate: Interval & { k: number; n: number }; few?: boolean }) {
  if (!rate.n || rate.p === null) return <span className="mono-meta text-muted-foreground">No outcome yet</span>
  const lo = Math.round((rate.lo ?? 0) * 100)
  const hi = Math.round((rate.hi ?? 0) * 100)
  const p = Math.round(rate.p * 100)
  if (few) {
    return (
      <span className="mono-meta text-muted-foreground" title={`${rate.k} of ${rate.n} passed: too few outcomes to rank`}>
        Not enough data · {rate.k}/{rate.n}
      </span>
    )
  }
  return (
    <span className="flex items-center gap-2" title={`${rate.k} of ${rate.n} passed (${p}%); 95% interval ${lo}% to ${hi}%`}>
      <span className="w-9 flex-none text-[13px] tabular-nums text-ink-strong">{p}%</span>
      <Track rate={rate} className="max-w-[260px]" />
      <span className="mono-meta whitespace-nowrap text-muted-foreground">
        {lo} to {hi}
      </span>
    </span>
  )
}

// Share is a rate in a narrow cell: the share, with what it was counted from. Too few outcomes for a share
// show their count alone.
export function Share({ rate, few, what }: { rate: Interval & { k: number; n: number }; few?: boolean; what: string }) {
  if (!rate.n || rate.p === null) return <span className="mono-meta text-muted-foreground">—</span>
  const count = `${rate.k}/${rate.n}`
  if (few)
    return (
      <span className="mono-meta text-muted-foreground" title={`${rate.k} of ${rate.n} ${what}: too few for a share`}>
        {count}
      </span>
    )
  return (
    <span className="inline-flex items-baseline justify-end gap-1.5" title={`${rate.k} of ${rate.n} ${what}; 95% interval ${pct(rate.lo)} to ${pct(rate.hi)}`}>
      <span className="text-[13px] tabular-nums text-ink">{pct(rate.p)}</span>
      <span className="mono-meta text-muted-foreground">{count}</span>
    </span>
  )
}

// Split is the PASS and FAIL verdicts of a reviewer as one bar, PASS first. The bar takes the same share of its
// cell in every row, however long the words beside it are, so the bars of a column can be compared.
export function Split({ pass, fail, other }: { pass: number; fail: number; other: number }) {
  const total = pass + fail + other
  if (!total) return <span className="mono-meta text-muted-foreground">No verdicts</span>
  return (
    <span className="flex min-w-0 items-center gap-2 overflow-hidden" title={`${pass} pass · ${fail} fail${other ? ` · ${other} other` : ''}`}>
      <span role="img" aria-label={`${pass} pass, ${fail} fail`} className="flex h-2 w-1/5 max-w-[160px] min-w-[40px] flex-none overflow-hidden rounded-[2px] bg-rule">
        <span className="bg-plate" style={{ width: `${(100 * pass) / total}%` }} />
      </span>
      <span className="flex-none text-[13px] tabular-nums text-ink">{pass}</span>
      <span className="min-w-0 truncate mono-meta whitespace-nowrap text-muted-foreground">
        pass · {fail} fail{other ? ` · ${other} other` : ''}
      </span>
    </span>
  )
}

// Alias is a model as the tables count it: its name, every effort together.
export function Alias({ alias, efforts }: { alias: string; efforts?: string[] }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <ModelPlate model={alias} />
      {efforts && efforts.length > 0 && <span className="truncate mono-meta text-muted-foreground">{efforts.join(' · ')}</span>}
    </span>
  )
}

export function Num({ children, title, muted }: { children: ReactNode; title?: string; muted?: boolean }) {
  return (
    <span title={title} className={cn('text-[13px] tabular-nums', muted ? 'text-muted-foreground' : 'text-ink')}>
      {children}
    </span>
  )
}

// Filters are the board's four: project, difficulty, period and exploratory picks only.
export function Filters({
  value,
  choices,
  onChange,
  counted,
  children,
}: {
  value: SavedFilter
  choices: ModelChoices
  onChange: (value: SavedFilter) => void
  counted: ReactNode
  children?: ReactNode // the table's own keys, at the end
}) {
  const projects = choices.projects
  const known = value.project === '' || projects.some((p) => p.repo === value.project)
  const difficulties: { value: '' | Difficulty; label: string; count?: number }[] = [
    { value: '', label: 'All' },
    ...(['low', 'medium', 'high', 'none'] as const)
      .filter((d) => d !== 'none' || choices.difficulties.some((c) => c.value === 'none'))
      .map((d) => ({ value: d, label: DIFFICULTY_WORD[d], count: choices.difficulties.find((c) => c.value === d)?.tasks ?? 0 })),
  ]
  return (
    <Bar>
      <label className="flex items-center gap-1.5">
        <span className="label-small text-muted-foreground">Project</span>
        <NativeSelect size="sm" value={value.project} onChange={(e) => onChange({ ...value, project: e.target.value })}>
          <NativeSelectOption value="">all projects</NativeSelectOption>
          {projects.map((p) => (
            <NativeSelectOption key={p.repo} value={p.repo}>
              {p.name}
            </NativeSelectOption>
          ))}
          {!known && <NativeSelectOption value={value.project}>{value.project}</NativeSelectOption>}
        </NativeSelect>
      </label>
      <span className="flex items-center gap-1.5">
        <span className="label-small text-muted-foreground">Difficulty</span>
        <Choices label="Difficulty" value={value.difficulty} options={difficulties} onChange={(difficulty) => onChange({ ...value, difficulty })} />
      </span>
      <span className="flex items-center gap-1.5">
        <span className="label-small text-muted-foreground">Period</span>
        <Choices
          label="Period"
          value={String(value.days)}
          options={PERIODS.map((p) => ({ value: String(p.days), label: p.label }))}
          onChange={(days) => onChange({ ...value, days: Number(days) })}
        />
      </span>
      <label className="flex items-center gap-1.5 text-body text-ink" title="The tasks where forge drew the model at random: the fairest comparison">
        <input
          type="checkbox"
          checked={value.exploratoryOnly}
          onChange={(e) => onChange({ ...value, exploratoryOnly: e.target.checked })}
          className="accent-[var(--fd-route)]"
        />
        Exploratory picks only <span className="mono-meta text-muted-foreground">{choices.explored}</span>
      </label>
      <span className="ml-auto flex min-w-0 items-center gap-2">
        <span className="mono-meta text-muted-foreground">{counted}</span>
        {children}
      </span>
    </Bar>
  )
}

// Observational is the board's foot: forge picks models on purpose, so these are not a fair race. One
// line; forge-ui's caveats (greyed rows, attempts left out) open under it on request.
export function Observational({ caveats }: { caveats: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-none flex-col gap-1 border-t border-rule px-3 py-1.5">
      <span className="flex items-center gap-2 text-body text-ink-2">
        <Lamp state="amber" decorative />
        Not a fair race: forge picks models on purpose.
        {caveats.length > 0 && (
          <Button variant="link" size="sm" aria-expanded={open} onClick={() => setOpen(!open)} className="text-muted-foreground">
            {open ? 'Fewer notes' : caveats.length === 1 ? '1 note' : `${caveats.length} notes`}
          </Button>
        )}
      </span>
      {open &&
        caveats.map((caveat) => (
          <span key={caveat} className="mono-meta text-muted-foreground">
            {caveat}
          </span>
        ))}
    </div>
  )
}

// Loading says what the Models panels wait for, or why they cannot count.
export function Loading({ failure, error, busy }: { failure: string | null; error?: string | null; busy: boolean }) {
  if (failure) return <Say alert>{`forge-ui's model counting did not load: ${failure}.`}</Say>
  if (error) return <Say alert>{`forge could not read the model facts: ${error}.`}</Say>
  return <Say busy={busy}>Counting what each model did.</Say>
}

