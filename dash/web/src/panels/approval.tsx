// Approval (E13, board 4, centre): one plan, how it stands, and what to do
// with it. While forge plans: what the planner does, and a key to stop and discard it. When the planner made
// no plan: why, and the ways on (plan-failed.tsx). When the plan waits: its tasks to read, each with what its agent
// will be told (plan-read.tsx), and Approve and run, which shows `forge run start` first. Once started: the
// run, which Runs lists like any other. With no plan picked: the plans that wait.
import { Fragment, useMemo, useState } from 'react'
import { CommandWords } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import type { LampState } from '@/components/forge/states'
import { Icon } from '@/components/icons'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useAsk } from '@/lib/ask'
import { pathsIn } from '@/lib/checkout'
import { beyondGoal, type RunDetail, type RunSummary } from '@/lib/forge'
import { useAppStatus, useRun, useRuns } from '@/lib/live'
import { messageBox } from '@/lib/message-boxes'
import { plansBeside, useAside } from '@/lib/needs'
import { workedOn } from '@/lib/parts'
import { afterOf, dwarvesOf, goalOf, placesText, PLAN_LOOKS, plannerOf, planTitle, useDraft, usePlan, usePlans, type Plan } from '@/lib/plans'
import { usePrefsStore } from '@/lib/prefs'
import { sameFolder, worksIn } from '@/lib/projects'
import { rootOf } from '@/lib/run-repos'
import { useScrollFocus } from '@/lib/scroll-focus'
import { runState } from '@/lib/status'
import { ago, duration, useNow } from '@/lib/time'
import { listed } from '@/lib/words'
import { useCommands, usePickedPlan } from '@/workbench/context'
import { chatHref } from '@/workbench/pages'
import { PlanFailed } from './plan-failed'
import { FromChat, GoesOnFrom } from './chain-parts'
import { PlanPages } from './nobody-looked'
import { NotSeen } from './not-seen'
import { DiscardKey, EditGoal } from './plan-keys'
import { PlanRead } from './plan-read'
import { PlannerLog } from './planner'
import { CommittedFirst } from './task-extensions'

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
        <EmptyTitle role="heading" aria-level={2}>
          This plan is gone
        </EmptyTitle>
        <EmptyDescription>It was discarded, or its folder was removed.</EmptyDescription>
        <EmptyContent>
          <Button variant="outline" onClick={() => store.showPlan(null, { replace: true })}>
            Write a new goal
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  if (!plan) return <Reading what="the plan" error={live.error} />
  return (
    <div data-slot="approval" className="flex h-full min-h-0 flex-col">
      <Head plan={plan} run={run} />
      {plan.state === 'planning' && <Planning plan={plan} />}
      {(plan.state === 'failed' || plan.state === 'stopped' || plan.state === 'unknown') && <PlanFailed plan={plan} />}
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
  const after = afterOf(plan)
  const where = placesText(plan)
  const { origin } = plan
  return (
    <div className="flex flex-col gap-2.5 border-b border-rule px-3.5 py-3">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
          <h2 className="m-0 line-clamp-2 own-way text-[18px] leading-6 font-semibold text-ink-strong">{planTitle(plan)}</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mono-meta text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-ink-2">
              <Lamp state={head.lamp} decorative />
              {head.word}
              {plan.state === 'planning' && started ? <span className="font-mono text-ink-strong">{duration(now / 1000 - started)}</span> : null}
            </span>
            {where && <span>{where}</span>}
            {tasks !== undefined && <span>{tasks === 1 ? 'one task' : `${tasks} tasks in ${many(plan.waves ?? 0, 'wave')}`}</span>}
            {planner ? (
              <span className="inline-flex items-center gap-1.5">
                planned by <Spec spec={planner} />
              </span>
            ) : (
              tasks === 1 && <span>no planner asked: the goal goes to its dwarf as it is</span>
            )}
            {plan.state !== 'planning' && plan.made ? <span>{ago(now - plan.made * 1000)}</span> : null}
            {after && <GoesOnFrom run={after} />}
            {origin?.kind === 'chat' ? (
              <FromChat run={{ key: plan.key, origin }} href={chatHref(origin.key)} />
            ) : (
              // An agent's session shows on the run's page, which is there once forge has the plan.
              run && <FromChat run={run} />
            )}
          </div>
          <Stages plan={plan} />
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

// Stages says that the plan is a part of its goal, and which parts come after it: each is planned once the one before
// it is done.
function Stages({ plan }: { plan: Plan }) {
  const later = plan.later ?? []
  const stage = plan.follows?.stage ?? (later.length ? 1 : null)
  if (stage === null) return null
  return (
    <p className="m-0 text-body text-ink-2">
      {`Stage ${stage}${plan.later ? ` of ${stage + later.length}` : ''} of its goal.`}
      {later.length > 0 && ` Planned after it: ${listed(later.slice(0, 4).map((one) => one.title.replace(/[.\s]+$/, '')))}${later.length > 4 ? ` and ${later.length - 4} more` : ''}.`}
    </p>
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

// Foot is the row of keys under a plan: on the left what they do in words, and under it a note, or what
// forge itself said or would run. A notice does not come over it. needs is the plan that waits for one of its keys.
function Foot({ children, title, note, line, needs }: { children: React.ReactNode; title: string; note?: string; line?: string; needs?: string }) {
  return (
    <div ref={messageBox} data-needs={needs} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-rule bg-module-2 px-3.5 py-2.5">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="text-[13px] font-semibold text-ink-strong">{title}</div>
        {note && <div className="mt-0.5 text-[12px] text-muted-foreground">{note}</div>}
        {line && (
          <code className="line-clamp-2 mono-code wrap-anywhere text-muted-foreground" title={line}>
            <CommandWords text={line} />
          </code>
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

// maxParallel is how many tasks the run starts at once: the --max-parallel its command gives, else
// forge's default.
function maxParallel(plan: Plan): number {
  const argv = plan.run_command?.argv ?? []
  const at = argv.lastIndexOf('--max-parallel')
  const n = at >= 0 ? Number(argv[at + 1]) : NaN
  return Number.isInteger(n) && n > 0 ? n : 3
}

const NONE: RunSummary[] = []

// beside says what becomes of the other plans of a goal once one of them is approved.
function beside(others: number): string {
  if (!others) return ''
  return others === 1 ? ' The other plan of this goal no longer asks for you, and stays in Runs until you discard it.' : ` The ${others} other plans of this goal no longer ask for you, and stay in Runs until you discard them.`
}

// goesFirst says what the approval puts in the person's branch before anything runs.
function goesFirst(plan: Plan): string {
  const first = plan.extensions?.first ?? []
  return first.length ? `forge first commits ${listed(first.map(({ repo, path }) => (repo ? `${path} in ${repo}` : path)))} to your branch. Then ` : ''
}

const UNDER = 'border-t border-rule px-3.5 py-2' // a line on the plan, under its tasks

interface Place {
  name?: string // where there are several
  path: string
  inside: boolean // it is a folder inside its repository
  screens?: Plan['screens']
}

// placesIn are the repositories that a plan works in, with what is said of each alone.
function placesIn(plan: Plan, run?: RunDetail): Place[] {
  if (!plan.repos?.length) return plan.repo ? [{ path: plan.repo, inside: !!run?.repo_root && run.repo_root !== plan.repo, screens: plan.screens }] : []
  return plan.repos.map(({ name, path, screens }) => {
    const known = run?.repos?.find((repo) => repo.name === name)
    return { name, path, inside: !!known && !sameFolder(rootOf(known), path), screens }
  })
}

function Waiting({ plan, run }: { plan: Plan; run?: RunDetail }) {
  const ask = useAsk()
  const store = useCommands()
  const runs = useRuns().value?.runs ?? NONE
  const [, putAside] = useAside()
  const others = plansBeside(runs, plan)
  const before = plan.follows && runs.find(({ key }) => key === plan.follows?.key)
  const [draft, change] = useDraft()
  const readOnly = useAppStatus()?.read_only ?? false
  const prefs = usePrefsStore()
  const tasks = plan.tasks ?? []
  const names = useMemo(() => pathsIn(goalOf(prefs, plan, run?.request), plan.tasks?.flatMap((task) => task.files)), [prefs, plan, run?.request])
  const all = (run ? workedOn(run.tasks) : tasks).length
  const dwarves = dwarvesOf(tasks, maxParallel(plan), run)
  const crew = many(dwarves, 'dwarf').replace('dwarfs', 'dwarves')
  const alone = all === 1
  // How it goes on after its first tasks. One that comes after another waits, so all of them are never at work at once.
  const most = Math.min(maxParallel(plan), all - 1)
  const then = plan.waves === all && tasks.length === all ? ', one after the other' : most > dwarves ? `, then up to ${most} at once` : ''
  const begins = dwarves < all ? `Starts with ${dwarves} of ${all} tasks${then}` : `Starts ${crew} in ${many(dwarves, 'worktree')}`
  const work = alone
    ? 'one dwarf in a worktree of its own, and a reviewer reads what it did before it merges'
    : `${dwarves === 1 ? 'one dwarf' : `up to ${crew}`} at first, each task in its own worktree and reviewed before it merges`
  const approve = () =>
    ask({
      title: `Approve and run ${many(tasks.length, 'task')}?`,
      text: `${goesFirst(plan)}forge starts the run in the background: ${work}. The run shows in Runs.${beside(others.length)}`,
      action: 'Approve and run',
      closeOnDone: true,
      request: { kind: 'run.start', plan: plan.key },
      // The composer keeps what it holds, unless that is this plan's own goal.
      onDone: () => {
        if (plan.goal && draft.goal.trim().startsWith(plan.goal)) change({ goal: '', also: [], after: null })
        putAside(others, runs)
        for (const { key } of [plan, ...others]) store.planOver(key)
      },
      // What starts is seen in its tasks, whatever was looked at last of another run.
      goOn: () => store.openRun(plan.key, 'tasks'),
    })
  return (
    <>
      <PlanRead plan={plan} run={run} />
      <CommittedFirst all={plan.extensions} className={UNDER} />
      {placesIn(plan, run).map(({ name, path, inside, screens }) => (
        <Fragment key={path}>
          {/* Work to go on from stands in for the last commit, in the repositories that have some. */}
          {(!plan.follows || (before && !worksIn(before, path))) && <NotSeen all folder={path} inside={inside} names={names} first={plan.extensions?.first} repo={name} className={UNDER} />}
          {screens && <PlanPages folder={path} screens={screens} className={UNDER} />}
        </Fragment>
      ))}
      <Foot title={begins} line={plan.run_command?.line} needs={plan.key}>
        <DiscardKey plan={plan} />
        <Button size="lg" onClick={approve} disabled={readOnly || tasks.length === 0} data-goes-on>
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
  const works = run?.alive && run.exit === null
  return (
    <Empty>
      <EmptyIcon name="list" />
      <EmptyTitle>{works ? 'The run is at work' : 'This plan was run'}</EmptyTitle>
      <EmptyDescription>{works ? 'Its page shows what each dwarf does. Closing the app does not stop it.' : 'Its page says how it went, and what comes next.'}</EmptyDescription>
      <EmptyContent>
        <Button onClick={() => store.openRun(plan.key, 'tasks')}>
          Open the run
          <Icon name="arrow" size={13} />
        </Button>
        <Button variant="outline" onClick={() => store.openPlan(null)}>
          A new goal
        </Button>
      </EmptyContent>
    </Empty>
  )
}

// ---- no plan picked

interface Waits {
  key: string
  title: string
  where: string // the repositories it works in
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
    .map((plan) => ({ key: plan.key, title: planTitle(plan), where: placesText(plan), ...PLAN_LOOKS[plan.state], since: plan.made ?? null }))
  const here = new Set(made.map((plan) => plan.key))
  const listed: Waits[] = (runs.value?.runs ?? [])
    .filter((run) => runState(run) === 'planned' && !here.has(run.key))
    .map((run) => ({ key: run.key, title: run.goal?.trim() || run.run_id || run.key, where: placesText(run), ...PLAN_LOOKS.waiting, since: run.created ?? null }))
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
          <ul aria-label="Plans that did not run" className="m-0 mt-5 grid w-full max-w-[640px] list-none grid-cols-[minmax(0,1fr)_auto_auto_auto] divide-y divide-rule rounded-small border border-rule p-0 text-left">
            {open.map((plan) => (
              <li key={plan.key} className="col-span-full grid grid-cols-subgrid">
                <button
                  type="button"
                  className="col-span-full grid cursor-pointer grid-cols-subgrid items-center gap-x-3.5 border-0 bg-transparent px-3 py-2.5 text-left hover:bg-module-2"
                  onClick={() => store.showPlan(plan.key)}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Lamp state={plan.lamp} decorative />
                    <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{plan.title}</span>
                  </span>{' '}
                  <span className="text-[12px] text-ink-2">{plan.word}</span>{' '}
                  <span className="mono-meta text-muted-foreground">{plan.where}</span>{' '}
                  <span className="text-right mono-meta whitespace-nowrap text-muted-foreground">{plan.since ? ago(now - plan.since * 1000) : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Empty>
    </div>
  )
}
