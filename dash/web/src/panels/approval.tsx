// Approval (E13, board 4, centre): the plan New run shows, where it stands among the steps, and what to do
// with it. While forge plans: what the planner does, and a key to stop and discard it. When the planner made
// no plan: why, its log, and the ways on. When the plan waits: its tasks to read, each with what its agent
// will be told (plan-read.tsx), and Approve and run, which shows `forge run start` first. Once started: the
// run, which Runs lists like any other. With no plan picked: the plans that wait.
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import type { LampState } from '@/components/forge/states'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { toast } from '@/components/ui/toast'
import { useAsk } from '@/lib/ask'
import { beyondGoal, repoName, type RunDetail } from '@/lib/forge'
import { useAppStatus, useRun, useRuns } from '@/lib/live'
import { draftProblem, dwarvesOf, forgeSaid, goalOf, PLAN_LOOKS, planFailure, plannerOf, planTitle, useDraft, usePlan, usePlans, type Plan } from '@/lib/plans'
import { usePrefsStore } from '@/lib/prefs'
import { useScrollFocus } from '@/lib/scroll-focus'
import { runState } from '@/lib/status'
import { ago, duration, useNow } from '@/lib/time'
import { useCommands, usePickedPlan } from '@/workbench/context'
import { Note } from './controls-parts'
import { PlanRead } from './plan-read'
import { PlannerLog } from './planner'
import { useNextRun, usePlanIt } from './use-next-run'

export default function ApprovalPanel() {
  const [key] = usePickedPlan()
  if (!key) return <NoPlan />
  return <PlanView key={key} planKey={key} />
}

function PlanView({ planKey }: { planKey: string }) {
  const live = usePlan(planKey)
  const store = useCommands()
  const plan = live.value
  // The run list has a plan once it is made: with it, what each task will be told.
  const run = useRun(plan?.state === 'waiting' ? planKey : null).value
  // Gone wins over what was read before: the plan was discarded, here or elsewhere.
  if (live.error === 'not found') {
    return (
      <Empty className="h-full">
        <EmptyIcon name="list" />
        <EmptyTitle>This plan is gone</EmptyTitle>
        <EmptyDescription>It was discarded, or its folder was removed.</EmptyDescription>
        <EmptyContent>
          <Button variant="outline" onClick={() => store.showPlan(null, { replace: true })}>
            Write a new goal
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  if (!plan) return <Note busy={live.loading}>{live.error ? `forge could not read the plan: ${live.error}.` : 'Reading the plan.'}</Note>
  return (
    <div data-slot="approval" className="flex h-full min-h-0 flex-col">
      <Head plan={plan} run={run} />
      {plan.state === 'planning' && <Planning plan={plan} />}
      {(plan.state === 'failed' || plan.state === 'stopped' || plan.state === 'unknown') && <NoTable plan={plan} />}
      {plan.state === 'waiting' && <Waiting plan={plan} run={run} />}
      {plan.state === 'started' && <Started plan={plan} />}
    </div>
  )
}

const HEADS: Record<Plan['state'], { word: string; lamp: LampState }> = {
  planning: { word: 'Planning', lamp: 'amber' },
  waiting: { word: 'Waits for your approval', lamp: 'hollow-red' },
  failed: { word: 'No plan', lamp: 'red' },
  stopped: { word: 'Planning stopped', lamp: 'hollow-amber' },
  unknown: { word: 'Cannot be read', lamp: 'red' },
  started: { word: 'Started', lamp: 'green' },
}

const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

// Head names the plan by its goal, says where it stands, and opens the whole goal when it says more than its
// first line: what the plan is read against.
function Head({ plan, run }: { plan: Plan; run?: RunDetail }) {
  const now = useNow(plan.state === 'planning' ? 1000 : 60_000)
  const prefs = usePrefsStore()
  const [open, setOpen] = useState(false)
  const head = HEADS[plan.state]
  const more = beyondGoal({ goal: plan.goal ?? '', request: goalOf(prefs, plan, run?.request) })
  const planner = plannerOf(plan)
  const started = plan.plan?.started
  const tasks = plan.tasks?.length
  return (
    <div className="flex flex-col gap-2.5 border-b border-rule px-3.5 py-3">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
          <h2 className="m-0 line-clamp-2 text-[18px] leading-6 font-semibold text-ink-strong">{planTitle(plan)}</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mono-meta text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-ink-2">
              <Lamp state={head.lamp} decorative />
              {head.word}
              {plan.state === 'planning' && started ? <span className="font-mono text-ink-strong">{duration(now / 1000 - started)}</span> : null}
            </span>
            {plan.repo && <span>{repoName(plan.repo)}</span>}
            {tasks !== undefined && (
              <span>
                {many(tasks, 'task')} in {many(plan.waves ?? 0, 'wave')}
              </span>
            )}
            {planner && (
              <span className="inline-flex items-center gap-1.5">
                planned by <Spec spec={planner} />
              </span>
            )}
            {plan.state !== 'planning' && plan.made ? <span>{ago(now - plan.made * 1000)}</span> : null}
          </div>
        </div>
        <span className="flex flex-none flex-wrap gap-1.5">
          {more && (
            <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide the goal' : 'The whole goal'}
            </Button>
          )}
          {plan.state !== 'started' && plan.state !== 'planning' && <EditGoal plan={plan} request={run?.request} />}
        </span>
      </div>
      {more && open && <WholeGoal text={more} />}
    </div>
  )
}

function WholeGoal({ text }: { text: string }) {
  const scroll = useScrollFocus<HTMLDivElement>()
  return (
    <div ref={scroll} role="region" aria-label="The whole goal" className="max-h-[220px] overflow-auto rounded-small border border-rule bg-module-2 px-3.5 py-3">
      <Markdown text={text} className="max-w-[80ch] text-[13px] leading-[1.55] text-ink-2" />
    </div>
  )
}

// EditGoal puts the plan's goal back in the composer on Describe, to change it and plan it anew. What was
// being written there comes back with Undo.
function EditGoal({ plan, request }: { plan: Plan; request?: string | null }) {
  const { draft, write } = useNextRun()
  const prefs = usePrefsStore()
  const store = useCommands()
  const edit = () => {
    const before = draft
    const goal = goalOf(prefs, plan, request)
    write(goal, plan.repo)
    store.openPlan(null)
    if (before.goal.trim() && before.goal.trim() !== goal) {
      toast.add({ title: 'This goal took the place of the one you were writing', actionProps: { children: 'Undo', onClick: () => write(before.goal, before.repo) } })
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={edit}>
      Edit the goal
    </Button>
  )
}

// Discard throws away a plan `forge run plan` made, after asking: forge stops its planning first.
function DiscardKey({ plan, label = 'Discard' }: { plan: Plan; label?: string }) {
  const ask = useAsk()
  const store = useCommands()
  if (plan.made === null || plan.made === undefined) return null
  return (
    <Button
      variant="outline"
      onClick={() =>
        ask({
          title: plan.state === 'planning' ? 'Stop planning and discard this plan?' : 'Discard this plan?',
          text: 'forge removes the plan folder. Nothing ran, so nothing else changes.',
          action: label,
          destructive: true,
          closeOnDone: true,
          request: { kind: 'run.discard', plan: plan.key },
          // Nothing leads back to the plan that is gone.
          onDone: () => store.showPlan(null, { replace: true }),
        })
      }
    >
      {label}
    </Button>
  )
}

// Foot is the row of keys under a plan: on the left what they do in words, and under it a note, or what
// forge itself said or would run.
function Foot({ children, title, note, line }: { children: React.ReactNode; title: string; note?: string; line?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-rule bg-module-2 px-3.5 py-2.5">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="text-[13px] font-semibold text-ink-strong">{title}</div>
        {note && <div className="mt-0.5 text-[12px] text-muted-foreground">{note}</div>}
        {line && (
          <div className="truncate mono-meta text-muted-foreground" title={line}>
            {line}
          </div>
        )}
      </div>
      {children}
    </div>
  )
}

function Planning({ plan }: { plan: Plan }) {
  return (
    <>
      <PlannerLog plan={plan} />
      <Foot title="Only the planner is at work: nothing else runs before you approve the plan" note="You can close the app. The planning goes on, and the plan waits here.">
        <DiscardKey plan={plan} label="Stop and discard" />
      </Foot>
    </>
  )
}

function NoTable({ plan }: { plan: Plan }) {
  const [draft] = useDraft()
  const prefs = usePrefsStore()
  const planIt = usePlanIt()
  const readOnly = useAppStatus()?.read_only ?? false
  const why =
    plan.state === 'unknown'
      ? (plan.error ?? 'forge could not read it')
      : plan.state === 'stopped'
        ? 'the planning was stopped before it ended'
        : planFailure(plan.plan?.exit)
  const whole = { ...draft, goal: goalOf(prefs, plan), repo: plan.repo ?? '' }
  return (
    <>
      <PlannerLog plan={plan} />
      <Foot title={`No plan: ${why}`} line={forgeSaid(plan).at(-1) ?? plan.plan?.log ?? plan.plan_dir}>
        <DiscardKey plan={plan} />
        <Button disabled={readOnly || draftProblem(whole) !== null} onClick={() => planIt(whole, { again: true })}>
          Plan again
          <Icon name="arrow" size={13} />
        </Button>
      </Foot>
    </>
  )
}

// maxParallel is how many tasks the run starts at once: the --max-parallel its command gives, else
// forge's default.
function maxParallel(plan: Plan): number {
  const argv = plan.run_command?.argv ?? []
  const at = argv.lastIndexOf('--max-parallel')
  const n = at >= 0 ? Number(argv[at + 1]) : NaN
  return Number.isInteger(n) && n > 0 ? n : 3
}

function Waiting({ plan, run }: { plan: Plan; run?: RunDetail }) {
  const ask = useAsk()
  const store = useCommands()
  const [draft, change] = useDraft()
  const readOnly = useAppStatus()?.read_only ?? false
  const tasks = plan.tasks ?? []
  const dwarves = dwarvesOf(tasks, maxParallel(plan))
  const crew = many(dwarves, 'dwarf').replace('dwarfs', 'dwarves')
  const approve = () =>
    ask({
      title: `Approve and run ${many(tasks.length, 'task')}?`,
      text: `forge starts the run in the background: up to ${crew} at first, each in its own worktree, every task reviewed before it merges. The run shows in Runs.`,
      action: 'Approve and run',
      closeOnDone: true,
      request: { kind: 'run.start', plan: plan.key },
      // Approved: the app goes to the run's page. The composer keeps what it holds, unless that is this
      // plan's own goal.
      onDone: () => {
        if (plan.goal && draft.goal.trim().startsWith(plan.goal)) change({ goal: '' })
        store.planStarted(plan.key)
        store.openRun(plan.key)
      },
    })
  return (
    <>
      <PlanRead plan={plan} run={run} />
      <Foot title={`Starts ${crew} in ${many(dwarves, 'worktree')}`} line={plan.run_command?.line}>
        <DiscardKey plan={plan} />
        <Button size="lg" onClick={approve} disabled={readOnly || tasks.length === 0}>
          Approve and run
          <Icon name="arrow" size={14} />
        </Button>
      </Foot>
    </>
  )
}

function Started({ plan }: { plan: Plan }) {
  const store = useCommands()
  const run = plan.run
  const ended = run?.exit !== null && run?.exit !== undefined
  return (
    <Empty>
      <EmptyIcon name="list" />
      <EmptyTitle>{!run ? 'This plan was run outside New run' : ended ? `The run ended${run.exit === 0 ? ' well' : `: exit ${run.exit}`}` : 'The run is at work'}</EmptyTitle>
      <EmptyDescription>
        {!run || ended ? 'Runs lists it, with what each task did.' : 'It runs in the background: Runs lists it like any other, and closing the app does not stop it.'}
      </EmptyDescription>
      <EmptyContent>
        <Button onClick={() => store.openRun(plan.key)}>
          Open the run
          <Icon name="arrow" size={13} />
        </Button>
        <Button variant="outline" onClick={() => store.openPlan(null)}>
          New run
        </Button>
      </EmptyContent>
      {run?.log && <span className="mt-1 max-w-full truncate mono-meta text-muted-foreground">{run.log}</span>}
    </Empty>
  )
}

// ---- no plan picked

interface Waits {
  key: string
  title: string
  repo: string | null
  lamp: LampState
  word: string
  since: number | null // epoch seconds
}

// NoPlan: the plans there are to go to, made here or by a command, and the way to a new one.
function NoPlan() {
  const plans = usePlans()
  const runs = useRuns()
  const store = useCommands()
  const now = useNow(60_000)
  const made: Waits[] = (plans.value ?? [])
    .filter((plan) => plan.state !== 'started')
    .map((plan) => ({ key: plan.key, title: planTitle(plan), repo: plan.repo ?? null, ...PLAN_LOOKS[plan.state], since: plan.made ?? null }))
  const here = new Set(made.map((plan) => plan.key))
  const listed: Waits[] = (runs.value?.runs ?? [])
    .filter((run) => runState(run) === 'planned' && !here.has(run.key))
    .map((run) => ({ key: run.key, title: run.goal?.trim() || run.run_id || run.key, repo: run.repo, ...PLAN_LOOKS.waiting, since: run.created ?? null }))
  const open = [...made, ...listed]
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <Empty>
        <EmptyIcon name="list" />
        <EmptyTitle>{open.length ? 'Pick the plan to read' : 'No plan waits for you'}</EmptyTitle>
        <EmptyDescription>Write a goal and plan it: the plan opens here, to read and to approve. Nothing runs before that.</EmptyDescription>
        <EmptyContent>
          <Button variant="outline" onClick={() => store.openPlan(null)}>
            Write a goal
          </Button>
        </EmptyContent>
        {open.length > 0 && (
          <ul aria-label="Plans that did not run" className="m-0 mt-5 w-full max-w-[640px] list-none divide-y divide-rule rounded-small border border-rule p-0 text-left">
            {open.map((plan) => (
              <li key={plan.key}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 py-2.5 text-left hover:bg-module-2"
                  onClick={() => store.showPlan(plan.key)}
                >
                  <Lamp state={plan.lamp} decorative />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{plan.title}</span>{' '}
                  <span className="flex-none text-[12px] text-ink-2">{plan.word}</span>{' '}
                  <span className="flex-none mono-meta text-muted-foreground">{plan.repo ? repoName(plan.repo) : ''}</span>{' '}
                  {plan.since ? <span className="flex-none mono-meta text-muted-foreground">{ago(now - plan.since * 1000)}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Empty>
    </div>
  )
}
