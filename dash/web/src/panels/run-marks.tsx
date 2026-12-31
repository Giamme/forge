// Where a talk led to runs, marked in it: the run whose page the talk is on stands there as the one that is picked, and any
// other as a link to its page. In an agent's session that is the message in which it began, in a planning chat the goal
// that it was planned from.
import { Lamp } from '@/components/forge/lamp'
import { useRuns } from '@/lib/live'
import { planHref } from '@/lib/plans'
import { runTitle } from '@/lib/runview'
import { runLook, runState } from '@/lib/status'
import { clock } from '@/lib/time'
import { cn } from '@/lib/utils'
import { runHref } from '@/workbench/pages'
import { AddressLink } from './home-parts'

// RunMarks names the runs with these keys. Forge does not list one that was removed since.
export function RunMarks({ runs, here }: { runs: readonly string[]; here?: string }) {
  const all = useRuns().value?.runs
  const marked = runs.flatMap((key) => all?.find((run) => run.key === key) ?? [])
  if (!marked.length) return null
  return (
    <ul className="m-0 flex list-none flex-col items-start gap-1 p-0">
      {marked.map((run) => {
        const look = runLook(run)
        const own = run.key === here
        const title = runTitle(run)
        return (
          <li
            key={run.key}
            data-run-mark={run.key}
            className={cn('flex max-w-full min-h-key-small items-center gap-2 rounded-small px-2.5 py-0.5 text-[12.5px] text-ink-2', own ? 'tile-on' : 'bg-chip')}
          >
            <Lamp of={run.key} state={look.lamp} label={look.word} />
            {own ? (
              <span>This run started here</span>
            ) : (
              <AddressLink
                href={runState(run) === 'planned' ? planHref(run.key) : runHref(run.key)}
                title={title}
                className="min-w-0 truncate text-ink-2 underline decoration-rule-2 underline-offset-3 hover:text-ink-strong hover:decoration-ink"
              >
                {title}
              </AddressLink>
            )}
            <span className="mono-meta flex-none text-muted-foreground">{clock(run.created)}</span>
          </li>
        )
      })}
    </ul>
  )
}

// RunsOfGoal are the runs that were planned from a goal of a planning chat.
export function RunsOfGoal({ chat, goal, here }: { chat: string; goal: number; here?: string }) {
  const all = useRuns().value?.runs
  const runs = all?.filter(({ origin }) => origin?.kind === 'chat' && origin.key === chat && origin.message === goal)
  return runs?.length ? <RunMarks runs={runs.map((run) => run.key)} here={here} /> : null
}
