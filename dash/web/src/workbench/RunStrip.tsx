// The run page's strip (Z12, the Run board): the run's name, project, branch and state, and the stage
// strip Goal, Plan, Approval, Work, Review, Shipped. Under the page's tabs, so it stays on screen
// whichever tab shows. Follow in Terminals shows the Terminals view that follows the run (Z22).
import { useEffect } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Lamp } from '@/components/forge/lamp'
import { aboutRun } from '@/lib/extension-pieces'
import { repoName, repoOf, working, type RunSummary } from '@/lib/forge'
import { useRun, useRuns } from '@/lib/live'
import { runAge, runTitle } from '@/lib/runview'
import { STAGE_TITLES, STAGES, stageOf } from '@/lib/stage'
import { RUN_STATES, runState } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { RunNext } from '@/panels/run-next'
import { useCommands } from './context'
import { PieceKeys, PieceMarks } from './Pieces'
import { usePlaced } from './use-pieces'

export function RunStrip({ runKey }: { runKey: string }) {
  const commands = useCommands()
  const runs = useRuns()
  const live = useRun(runKey)
  const now = useNow(30_000)
  // The list's answer has what the strip needs; the run's own answer comes when the list has not.
  const detail = live.value
  const listed = runs.value?.runs.find((r) => r.key === runKey)
  // A run the list does not hold is newer than the list, or gone: its own answer says which.
  const gone = !listed && live.error === 'not found'
  useEffect(() => {
    if (gone) commands.runGone(runKey)
  }, [gone, commands, runKey])
  const summary: RunSummary | undefined = listed ?? (detail ? { ...detail, final_review: detail.final_review?.published ? detail.final_review.verdict : null } : undefined)
  const placed = usePlaced('run.header', summary ? aboutRun(summary) : null)
  if (!summary) {
    return (
      <div data-slot="run-strip" className="border-t border-rule px-3.5 py-2.5 mono-meta text-muted-foreground" aria-busy={runs.loading || live.loading}>
        {runs.loading || live.loading ? 'Reading the run.' : 'forge does not list this run.'}
      </div>
    )
  }
  const state = runState(summary)
  const look = RUN_STATES[state]
  const at = stageOf(summary)
  const now_ = STAGES.indexOf(at.stage)
  const branch = summary.repo_branch
  return (
    <section data-slot="run-strip" aria-label="This run" className="flex flex-col gap-2 border-t border-rule px-3.5 pt-2.5 pb-3">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <Lamp state={look.lamp} label={look.word} />
        <h1 className="m-0 min-w-0 flex-[1_1_300px] truncate text-[17px] leading-[1.3] font-semibold text-ink-strong" title={runTitle(summary)}>
          {runTitle(summary)}
        </h1>
        <PieceMarks placed={placed} />
        <span data-glass="" className="rounded-small px-2 font-mono text-[12px]">
          {runAge(summary, working(summary), now)}
        </span>
        <PieceKeys placed={placed} look="words" />
        <Tip label="A Terminals view whose tiles are this run's tasks at work">
          <Button variant="outline" size="sm" onClick={() => commands.followRun(runKey, runTitle(summary))}>
            <Icon name="term" size={14} />
            Follow in Terminals
          </Button>
        </Tip>
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 mono-meta text-muted-foreground">
        <span>{repoName(repoOf(summary))}</span>
        {branch && <span>{branch}</span>}
        <span>{look.word.toLowerCase()}</span>
        {summary.run_id && <span>{summary.run_id}</span>}
      </div>
      <ol aria-label="Stages of this run" className="m-0 flex list-none gap-1 p-0">
        {STAGES.map((stage, i) => {
          // Shipped is the end of the way: with nothing left to say of it, it is done.
          const done = i < now_ || (at.stage === 'shipped' && !at.note)
          const current = i === now_
          return (
            <li key={stage} aria-current={current ? 'step' : undefined} className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span
                aria-hidden="true"
                className={cn('h-1 rounded-full', done ? 'bg-lamp-green' : current ? (at.alert ? 'bg-lamp-red' : 'bg-lamp-amber') : 'bg-rule-2')}
              />
              <span className={cn('flex items-center gap-1.5 overflow-hidden text-[12px] whitespace-nowrap', current ? 'text-ink-strong' : done ? 'text-ink-2' : 'text-muted-foreground')}>
                {STAGE_TITLES[stage]}
                {done && <Icon name="check" size={12} className="text-lamp-green" />}
                {current && at.note && <span className={cn('font-mono', at.alert ? 'text-alert-ink' : 'text-muted-foreground')}>{at.note}</span>}
                {done && <span className="sr-only">, done</span>}
              </span>
            </li>
          )
        })}
      </ol>
      <RunNext runKey={runKey} />
    </section>
  )
}
