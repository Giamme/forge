// The cells of the runs table (run-columns.tsx).
import { useRef } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { aboutRun } from '@/lib/extension-pieces'
import { working, type RunSummary } from '@/lib/forge'
import type { Verdict } from '@/lib/results'
import { runTitle, takenIn, tookOf } from '@/lib/runview'
import { notIn, runLook, runState, runWaitingWord, type RunState } from '@/lib/status'
import { ago, span, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { RowPieces } from '@/workbench/Pieces'
import { useRowSlot } from '@/workbench/use-pieces'

const TITLE = 185 // px of the cell for the lamp and enough of the title to tell the run by

export function RunCell({ run }: { run: RunSummary }) {
  const cell = useRef<HTMLSpanElement>(null)
  const placed = useRowSlot('runs.row', aboutRun(run), cell)
  const look = runLook(run)
  return (
    <span ref={cell} className="@container relative flex min-w-0 items-center gap-2">
      <Lamp of={run.key} state={look.lamp} label={look.word} />
      <span className="min-w-0 flex-1 truncate font-semibold text-ink-strong" title={runTitle(run)}>
        {runTitle(run)}
      </span>
      <RowPieces placed={placed} beside={TITLE} />
    </span>
  )
}

export function VerdictCell({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return null
  return (
    // "Checks fail" is the heading over it and its word.
    <span className={cn('block truncate text-[13px]', verdict.alert ? 'text-alert-ink' : 'text-ink-2')} title={verdict.text.split(' ').length > 2 ? verdict.text : verdict.word}>
      {verdict.word}
    </span>
  )
}

const ALERTS: readonly RunState[] = ['needs-you', 'planned', 'failed']

// StateCell is where a run is. One that is done is in the user's branch, waits to be taken there, or did not get in: that
// tells them apart.
export function StateCell({ run }: { run: RunSummary }) {
  const word = runWaitingWord(run) ?? takenIn(run) ?? runLook(run).word
  const alert = ALERTS.includes(runState(run)) || notIn(run)?.lamp === 'red'
  return (
    <span className={cn('block truncate text-[13px]', alert ? 'text-alert-ink' : 'text-ink-2')} title={word}>
      {word}
    </span>
  )
}

// TookCell is how long a run took, or has worked so far.
export function TookCell({ run }: { run: RunSummary }) {
  const live = working(run)
  const now = useNow(live ? 1000 : 3_600_000) / 1000
  const took = tookOf(run, now)
  return <span className="mono-meta text-muted-foreground">{took === null ? '' : span(took)}</span>
}

export function AgoCell({ run }: { run: RunSummary }) {
  const now = useNow(60_000)
  return <span className="mono-meta text-muted-foreground">{run.updated ? ago(now - run.updated * 1000) : ''}</span>
}

// ModelsCell is the models a run used: the first by name, and how many more.
export function ModelsCell({ specs }: { specs: string[] }) {
  const names = [...new Set(specs.map((spec) => spec.split(':')[0]))]
  if (!names.length) return null
  return (
    <span className="flex min-w-0 items-center gap-1.5" title={specs.join(', ')}>
      <ModelPlate model={names[0]} />
      {names.length > 1 && <span className="mono-meta text-muted-foreground">+{names.length - 1}</span>}
    </span>
  )
}
