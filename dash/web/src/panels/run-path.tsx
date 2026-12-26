// RunPath says how a run goes, from the goal to shipped work: the stages of the run page's strip
// (lib/stage.ts), what happens in each, and which two are yours. For a page with no run to show yet; where
// the goal is being written, what comes after it.
import { STAGE_TITLES, STAGES, type Stage } from '@/lib/stage'
import { cn } from '@/lib/utils'

const WHAT: Record<Stage, { text: string; yours?: boolean }> = {
  goal: { text: 'You say what should change, in a sentence or a short spec.', yours: true },
  plan: { text: 'forge makes one task of it, or several when a planner splits it, and picks a model for each. Nothing else runs.' },
  approval: { text: 'You read the plan, change what you like and approve it.', yours: true },
  work: { text: 'Each task gets an agent in a worktree of its own. Tasks that can, run side by side.' },
  review: { text: 'A reviewer reads every real diff. What fails goes back with the findings.' },
  shipped: { text: 'What passes is merged, checked and reviewed as a whole, ready for you to take in.' },
}

export function RunPath({ afterGoal = false, className }: { afterGoal?: boolean; className?: string }) {
  return (
    <ol aria-label="How a run goes" start={afterGoal ? 2 : undefined} className={cn('m-0 flex list-none flex-col p-0', className)}>
      {STAGES.map((stage, i) => {
        const { text, yours } = WHAT[stage]
        if (afterGoal && i === 0) return null
        return (
          <li key={stage} className="relative flex gap-3 pb-3.5 last:pb-0">
            {i < STAGES.length - 1 && <span aria-hidden="true" className="absolute top-6 bottom-0 left-[11px] border-l border-rule-2" />}
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex size-6 flex-none items-center justify-center rounded-full border text-[12px] tabular-nums',
                yours ? 'border-route bg-module-2 text-ink-strong' : 'border-rule-2 bg-module text-ink-2',
              )}
            >
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
              <span className="flex items-center gap-2">
                <span className="text-[13px] leading-5 font-semibold text-ink-strong">{STAGE_TITLES[stage]}</span>
                {yours && <span className="label-small rounded-small border border-rule-2 px-1.5 text-ink-2">You</span>}
              </span>
              <span className="text-[13px] leading-5 text-ink-2">{text}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
