// At work (Home): the plans being made and the runs at work, each a link to its page. The first runs say
// what each of their agents does now, live, and each agent is a link to its task.
import { Lamp } from '@/components/forge/lamp'
import { Clock } from '@/components/forge/readout'
import { Strip } from '@/components/forge/strip'
import { Reading, Say } from '@/components/say'
import { repoName, repoOf, type RunSummary, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { workedOn } from '@/lib/parts'
import { PLAN_LOOKS, planHref, planTitle, type Plan } from '@/lib/plans'
import { runAge, runTag, runTitle } from '@/lib/runview'
import { useHeld } from '@/lib/settled'
import { RUN_STATES, runState, stripOf } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { runHref } from '@/workbench/pages'
import { AddressLink, More, ROW, Section } from './home-parts'
import { WorkClock } from './run-parts'

export const DETAILED = 3 // how many runs say what their agents do: each is read live
const AGENTS = 4 // how many agents of a run show

export function AtWork({ runs, plans, loading, now }: { runs: RunSummary[]; plans: Plan[]; loading: boolean; now: number }) {
  const none = !runs.length && !plans.length
  return (
    <Section title="At work" count={loading ? undefined : runs.length + plans.length} action={<More href="#/runs/all">All runs</More>}>
      {none ? (
        loading ? <Reading what="the runs" /> : <Say>No run is at work.</Say>
      ) : (
        <ul className="m-0 flex list-none flex-col p-1.5">
          {plans.map((plan) => (
            <li key={plan.key}>
              <PlanLink plan={plan} />
            </li>
          ))}
          {runs.map((run, i) => (
            <li key={run.key}>
              <WorkingRun run={run} now={now} detailed={i < DETAILED} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

// PlanLink is a plan being made, a link to New run where it is followed and approved.
function PlanLink({ plan }: { plan: Plan }) {
  const look = PLAN_LOOKS[plan.state]
  const now = useNow(1000) / 1000
  return (
    <AddressLink href={planHref(plan.key)} className={cn(ROW, 'flex flex-col gap-1 px-2 py-1.5')} title={planTitle(plan)}>
      <span className="flex min-w-0 items-center gap-2">
        <Lamp state={look.lamp} label={look.word} />
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{planTitle(plan)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{plan.repo ? repoName(plan.repo) : ''}</span>
        <span className="mono-meta whitespace-nowrap text-ink-2">Being planned</span>
        {plan.made ? <Clock>{duration(Math.max(0, now - plan.made))}</Clock> : null}
      </span>
    </AddressLink>
  )
}

function WorkingRun({ run, now, detailed }: { run: RunSummary; now: number; detailed: boolean }) {
  const store = useCommands()
  const live = useRun(detailed ? run.key : null)
  const state = runState(run)
  const tag = runTag(run)
  const busy = workedOn(live.value?.tasks ?? []).filter((task) => task.now || task.splitting)
  const more = busy.length - AGENTS
  const rows = useHeld(Math.min(busy.length, AGENTS + 1))
  return (
    <>
      <AddressLink href={runHref(run.key)} onOpen={() => store.openRun(run.key)} className={cn(ROW, 'flex flex-col gap-1 px-2 py-1.5')} title={runTitle(run)}>
        <span className="flex min-w-0 items-center gap-2">
          <Lamp state={RUN_STATES[state].lamp} label={RUN_STATES[state].word} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{runTitle(run)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
          <Strip tasks={stripOf(run)} wrap />
          {/* The blocks of a run with many tasks go on to a second row before the name is cut to a letter. */}
          <span className="min-w-[9ch] flex-1 truncate mono-meta text-muted-foreground">{repoName(repoOf(run))}</span>
          {tag && <span className={cn('mono-meta whitespace-nowrap', tag.alert ? 'text-alert-ink' : 'text-ink-2')}>{tag.text}</span>}
          {state === 'running' ? <WorkClock run={run} /> : <span className="mono-meta whitespace-nowrap text-muted-foreground">{runAge(run, false, now)}</span>}
        </span>
      </AddressLink>
      {rows > 0 && (
        <ul
          aria-label={`At work in ${runTitle(run)}`}
          style={{ minHeight: `calc(${rows} * (7 * var(--spacing) + 1px) - 1px)` }}
          className="m-0 mb-1 ml-[25px] flex list-none flex-col gap-px border-l border-rule p-0 pl-1.5"
        >
          {busy.slice(0, AGENTS).map((task) => (
            <li key={task.id}>
              <Agent run={run.key} task={task} />
            </li>
          ))}
          {more > 0 && (
            <li className="flex min-h-7 items-center px-2 text-[12px] text-muted-foreground">
              {more} more {more === 1 ? 'task runs' : 'tasks run'}
            </li>
          )}
        </ul>
      )}
    </>
  )
}

// Agent is what the agent of a task does now, or the planner that splits it, and for how long, in one line: the command
// behind it comes and goes with each step, and a line for it would move the whole page each time. It is in the row's tip,
// and on the run's page.
function Agent({ run, task }: { run: string; task: Task }) {
  const now = useNow(1000) / 1000
  const words = nowText(task, now)
  return (
    <AddressLink href={runHref(run, task.id)} className={cn(ROW, 'flex min-h-7 flex-col justify-center px-2 py-1')} title={[task.title, words.code].filter(Boolean).join('\n')}>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="min-w-0 truncate mono-code text-ink-strong">{task.id}</span>
        <span className="min-w-0 flex-1 truncate mono-meta text-ink-2">
          {words.text}
          {words.detail && <span className="text-muted-foreground"> {words.detail}</span>}
        </span>
        {words.quiet && <span className="flex-none mono-meta text-warn-ink">{upper(words.quiet)}</span>}
      </span>
    </AddressLink>
  )
}
