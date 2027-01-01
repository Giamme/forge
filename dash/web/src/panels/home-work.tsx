// At work (Home): the plans being made and the runs at work. Closed, how far each came; open, each is a link to its page,
// and the first runs say what each of their agents does now, live, each agent a link to its task.
import { Lamp } from '@/components/forge/lamp'
import { Clock } from '@/components/forge/readout'
import { Strip } from '@/components/forge/strip'
import { Reading, Say } from '@/components/say'
import { reposText, type RunSummary, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { workedOn } from '@/lib/parts'
import { placesText, PLAN_LOOKS, planHref, planTitle, type Plan } from '@/lib/plans'
import { runAge, runTag, runTitle } from '@/lib/runview'
import { useHeld } from '@/lib/settled'
import { countTasks, runLook, runState, stripOf } from '@/lib/status'
import { nowText } from '@/lib/tasknow'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { runHref } from '@/workbench/pages'
import { AddressLink, More, ROW } from './home-parts'
import { WorkTip } from './home-run-tip'
import { TipLine, TipPart } from './home-tips'
import { Widget } from './home-widgets'
import { WorkClock } from './run-parts'
import { DETAILED, useAtWork } from './use-at-work'

const AGENTS = 4 // how many agents of a run show
const GLANCED = 3 // how many runs a tile has: how far each came

export function WorkWidget({ open }: { open: boolean }) {
  const { runs, plans, loading } = useAtWork()
  const now = useNow(60_000)
  const none = !runs.length && !plans.length
  const glance = none ? (
    <span className="truncate text-muted-foreground">{loading ? '' : 'No run is at work'}</span>
  ) : (
    <>
      {plans.length > 0 && (
        <span className="inline-flex flex-none items-center gap-1.5">
          <Lamp state="amber" decorative />
          {plans.length === 1 ? 'A plan' : `${plans.length} plans`}
        </span>
      )}
      {runs.slice(0, GLANCED).map((run) => (
        <FarAs key={run.key} run={run} />
      ))}
    </>
  )
  const says = none ? undefined : (
    <>
      {plans.length > 0 && (
        <TipPart title="Being planned">
          {plans.map((plan) => (
            <TipLine key={plan.key} sign={<Lamp state="amber" decorative />} end={placesText(plan)}>
              {planTitle(plan)}
            </TipLine>
          ))}
        </TipPart>
      )}
      {runs.slice(0, GLANCED).map((run) => (
        <WorkTip key={run.key} run={run} />
      ))}
    </>
  )
  return (
    <Widget id="work" name="At work" open={open} count={loading ? undefined : runs.length + plans.length} glance={glance} says={says} action={<More href="#/runs/all">All runs</More>}>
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
    </Widget>
  )
}

// FarAs is how far a run came, as a tile has it.
function FarAs({ run }: { run: RunSummary }) {
  const { done, total } = countTasks(run)
  return (
    <span className="inline-flex flex-none items-center gap-1.5">
      <Strip tasks={stripOf(run)} count={false} room={44} />
      <span className="tabular-nums">
        {done} of {total}
      </span>
    </span>
  )
}

// PlanLink is a plan being made, a link to its page where it is followed and approved.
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
        <span className="min-w-0 flex-1 truncate mono-meta text-muted-foreground">{placesText(plan)}</span>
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
  const look = runLook(run)
  const tag = runTag(run)
  const busy = workedOn(live.value?.tasks ?? []).filter((task) => task.now || task.splitting)
  const more = busy.length - AGENTS
  const rows = useHeld(Math.min(busy.length, AGENTS + 1))
  return (
    <>
      <AddressLink href={runHref(run.key)} onOpen={() => store.openRun(run.key)} className={cn(ROW, 'flex flex-col gap-1 px-2 py-1.5')} title={runTitle(run)}>
        <span className="flex min-w-0 items-center gap-2">
          <Lamp state={look.lamp} label={look.word} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{runTitle(run)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2.5 pl-[17px]">
          <Strip tasks={stripOf(run)} wrap />
          {/* The blocks of a run with many tasks go on to a second row before the name is cut to a letter. */}
          <span className="min-w-[9ch] flex-1 truncate mono-meta text-muted-foreground">{reposText(run)}</span>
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
