// Approval (E13, board 4, centre): the plan New run shows, where it stands among the steps, and what to
// do with it. While forge plans: the end of its log, and a key to stop and discard it. When the planner
// made no plan: why, and the log. When the plan waits: its table (each task, its wave, its dwarf and
// reviewer, its files and what it waits for) and Approve and run, which shows `forge run start` first.
// Once started: the run, which Runs lists like any other. With no plan picked: the plans the app started.
import { Lamp } from '@/components/forge/lamp'
import { Readout, ReadoutValue } from '@/components/forge/readout'
import { Spec } from '@/components/forge/spec'
import type { LampState } from '@/components/forge/states'
import { Icon } from '@/components/icons'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Stepper, StepperItem } from '@/components/ui/stepper'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAsk } from '@/lib/ask'
import { repoName } from '@/lib/forge'
import { dwarvesOf, planFailure, planTitle, stepOf, useClearGoal, usePlan, usePlans, type Plan, type PlannedTask } from '@/lib/plans'
import { useScrollFocus } from '@/lib/scroll-focus'
import { duration, span, useNow } from '@/lib/time'
import { useCommands, usePickedPlan } from '@/workbench/context'
import { Note } from './controls-parts'

const STEPS = ['Goal', 'Plan', 'Approve', 'Run', 'Integrate', 'Final review'] as const

export default function ApprovalPanel() {
  const [key] = usePickedPlan()
  if (!key) return <NoPlan />
  return <PlanView key={key} planKey={key} />
}

function PlanView({ planKey }: { planKey: string }) {
  const live = usePlan(planKey)
  const [, selection] = usePickedPlan()
  const plan = live.value
  // Gone wins over what was read before: the plan was discarded, here or elsewhere.
  if (live.error === 'not found') {
    return (
      <Empty>
        <EmptyTitle>This plan is gone</EmptyTitle>
        <EmptyDescription>It was discarded, or its folder was removed.</EmptyDescription>
        <Button variant="outline" onClick={() => selection.pickPlan(null)}>
          Write a new goal
        </Button>
      </Empty>
    )
  }
  if (!plan) return <Note busy={live.loading}>{live.error ? `forge could not read the plan: ${live.error}.` : 'Reading the plan.'}</Note>
  return (
    <div data-slot="approval" className="flex h-full min-h-0 flex-col">
      <Head plan={plan} />
      <Steps plan={plan} />
      {plan.state === 'planning' && <Planning plan={plan} />}
      {(plan.state === 'failed' || plan.state === 'stopped' || plan.state === 'unknown') && <NoTable plan={plan} />}
      {plan.state === 'waiting' && <Waiting plan={plan} />}
      {plan.state === 'started' && <Started plan={plan} />}
    </div>
  )
}

const HEADS: Record<Plan['state'], { word: string; tone: string }> = {
  planning: { word: 'Planning', tone: 'text-warn-ink' },
  waiting: { word: 'Waiting for your approval', tone: 'text-warn-ink' },
  failed: { word: 'No plan', tone: 'text-alert-ink' },
  stopped: { word: 'Planning stopped', tone: 'text-alert-ink' },
  unknown: { word: 'Cannot be read', tone: 'text-alert-ink' },
  started: { word: 'Started', tone: 'text-ink-2' },
}

function Head({ plan }: { plan: Plan }) {
  const now = useNow(plan.state === 'planning' ? 1000 : 60_000)
  const head = HEADS[plan.state]
  const tasks = plan.tasks?.length
  const started = plan.plan?.started
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 px-3.5 pt-3.5 pb-3">
      <div className="min-w-0 flex-[1_1_300px]">
        <div className={`label-small text-[11px] ${head.tone}`}>{head.word}</div>
        <h2 className="m-0 mt-0.5 line-clamp-2 text-[22px] leading-tight font-semibold text-ink-strong">{planTitle(plan)}</h2>
        <div className="mt-1 mono-meta text-muted-foreground">
          {[plan.repo ? repoName(plan.repo) : null, plan.run_id, plan.planner ? `planned by ${plan.planner}` : null].filter(Boolean).join(' · ')}
        </div>
      </div>
      {tasks !== undefined && (
        <Readout aria-label="The plan in numbers">
          <ReadoutValue value={tasks} unit={tasks === 1 ? 'task' : 'tasks'} />
          <ReadoutValue value={plan.waves ?? 0} unit={plan.waves === 1 ? 'wave' : 'waves'} />
          <ReadoutValue value={plan.state === 'started' ? '…' : 0} unit="dispatched" />
        </Readout>
      )}
      {plan.state === 'planning' && started ? (
        <Readout aria-label="Planning for">
          <ReadoutValue value={duration(now / 1000 - started)} unit="planning" />
        </Readout>
      ) : null}
    </div>
  )
}

function Steps({ plan }: { plan: Plan }) {
  const step = stepOf(plan)
  return (
    <div className="border-y border-rule bg-module-2 px-3.5 py-2">
      <Stepper value={step} aria-label="Steps">
        {STEPS.map((name, index) => (
          <StepperItem key={name} step={index + 1} loading={plan.state === 'planning' && index + 1 === step}>
            {name}
          </StepperItem>
        ))}
      </Stepper>
    </div>
  )
}

function Log({ lines, label }: { lines: readonly string[] | undefined; label: string }) {
  if (!lines?.length) return null
  return (
    <ScrollPre label={label} className="m-0 max-h-[320px] min-h-0 overflow-auto rounded-small border border-rule bg-field px-3 py-2 font-mono text-[12px] leading-[18px] whitespace-pre-wrap text-ink-2">
      {lines.join('\n')}
    </ScrollPre>
  )
}

// Discard throws away a plan `forge run plan` made, after asking: forge stops its planning first.
function DiscardKey({ plan, label = 'Discard' }: { plan: Plan; label?: string }) {
  const ask = useAsk()
  const [, selection] = usePickedPlan()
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
          onDone: () => selection.pickPlan(null),
        })
      }
    >
      {label}
    </Button>
  )
}

function Planning({ plan }: { plan: Plan }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3.5 py-3">
      <p className="m-0 text-[14px] text-ink">
        forge is planning. Only the planner is at work; nothing else runs before you approve the plan. You can close the app: the plan goes on, and
        waits here for you.
      </p>
      <Log lines={plan.log} label="The end of the planning log" />
      <div className="flex flex-wrap items-center gap-2">
        <DiscardKey plan={plan} label="Stop and discard" />
        <span className="mono-meta text-muted-foreground">{plan.plan_dir}</span>
      </div>
    </div>
  )
}

function NoTable({ plan }: { plan: Plan }) {
  const why =
    plan.state === 'unknown'
      ? (plan.error ?? 'forge could not read it')
      : plan.state === 'stopped'
        ? 'the planning was stopped before it ended'
        : planFailure(plan.plan?.exit)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3.5 py-3">
      <p className="m-0 text-[14px] text-ink">
        No plan: {why}. Change the goal or the settings, then plan again.
      </p>
      <Log lines={plan.log} label="The end of the planning log" />
      <div className="flex flex-wrap items-center gap-2">
        <DiscardKey plan={plan} />
        <span className="mono-meta text-muted-foreground">{plan.plan?.log ?? plan.plan_dir}</span>
      </div>
    </div>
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

function Waiting({ plan }: { plan: Plan }) {
  const ask = useAsk()
  const clearGoal = useClearGoal()
  const tasks = plan.tasks ?? []
  const dwarves = dwarvesOf(tasks, maxParallel(plan))
  const scrollFocus = useScrollFocus<HTMLDivElement>()
  const approve = () =>
    ask({
      title: `Approve and run ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}?`,
      text: `forge starts the run in the background: up to ${dwarves} ${dwarves === 1 ? 'dwarf' : 'dwarves'} at first, each in its own worktree, every task reviewed before it merges. The run shows in Runs.`,
      action: 'Approve and run',
      closeOnDone: true,
      request: { kind: 'run.start', plan: plan.key },
      onDone: () => clearGoal(),
    })
  return (
    <>
      <div ref={scrollFocus} role="region" aria-label="The plan" className="min-h-0 flex-1 overflow-auto outline-offset-[-2px]">
        <Table aria-label="The plan's tasks" className="min-w-[640px]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[30%]">Task</TableHead>
              <TableHead className="w-[7%]">Wave</TableHead>
              <TableHead className="w-[15%]">Dwarf</TableHead>
              <TableHead className="w-[15%]">QA</TableHead>
              <TableHead className="w-[17%]">Files</TableHead>
              <TableHead className="w-[16%]">After</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-t border-rule bg-module-2 px-3.5 py-3">
        <div className="min-w-0 flex-[1_1_260px]">
          <div className="text-[14px] font-semibold text-ink-strong">
            Starts {dwarves} {dwarves === 1 ? 'dwarf' : 'dwarves'} in {dwarves} {dwarves === 1 ? 'worktree' : 'worktrees'}
          </div>
          <div className="truncate mono-meta text-muted-foreground" title={plan.run_command?.line}>
            {plan.run_command?.line}
          </div>
        </div>
        <DiscardKey plan={plan} />
        <Button size="lg" onClick={approve} disabled={tasks.length === 0}>
          Approve and run
          <Icon name="arrow" size={14} />
        </Button>
      </div>
    </>
  )
}

function more(list: readonly string[]): string {
  if (list.length === 0) return ''
  return list.length === 1 ? list[0] : `${list[0]} +${list.length - 1}`
}

function TaskRow({ task }: { task: PlannedTask }) {
  return (
    <TableRow data-task={task.id}>
      <TableCell>
        <div className="font-mono text-[13px] text-ink-strong">{task.id}</div>
        {task.title !== task.id && <div className="mt-0.5 line-clamp-2 text-[12px] leading-4 text-muted-foreground">{task.title}</div>}
      </TableCell>
      <TableCell className="font-mono text-ink">{task.wave ?? '—'}</TableCell>
      <TableCell>
        <Spec spec={task.dwarf} />
      </TableCell>
      <TableCell>
        <Spec spec={task.qa} />
      </TableCell>
      <TableCell className="mono-meta text-muted-foreground" title={task.files.join('\n')}>
        {more(task.files) || '—'}
      </TableCell>
      <TableCell className="mono-meta text-muted-foreground" title={task.deps.join('\n')}>
        {more(task.deps)}
      </TableCell>
    </TableRow>
  )
}

function Started({ plan }: { plan: Plan }) {
  const store = useCommands()
  const run = plan.run
  const ended = run?.exit !== null && run?.exit !== undefined
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3.5 py-3">
      <p className="m-0 text-[14px] text-ink">
        {run === null || run === undefined
          ? 'This plan was run outside New run. Runs lists it.'
          : ended
            ? `The run ended${run.exit === 0 ? ' well' : `: exit ${run.exit}`}. Runs lists it, with what each task did.`
            : 'The run is at work, in the background: Runs lists it like any other, and closing the app does not stop it.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => store.openRun(plan.key)}>
          Open the run
          <Icon name="arrow" size={13} />
        </Button>
        <Button variant="outline" onClick={() => store.openPlan(null)}>
          New run
        </Button>
        {run?.log && <span className="mono-meta text-muted-foreground">{run.log}</span>}
      </div>
    </div>
  )
}

// ---- no plan picked

const LAMPS: Record<Plan['state'], LampState> = {
  planning: 'amber',
  waiting: 'hollow-red',
  failed: 'red',
  stopped: 'hollow-amber',
  unknown: 'red',
  started: 'green',
}

const WORDS: Record<Plan['state'], string> = {
  planning: 'Planning',
  waiting: 'Waits for you',
  failed: 'No plan',
  stopped: 'Stopped',
  unknown: 'Cannot be read',
  started: 'Started',
}

function NoPlan() {
  const plans = usePlans()
  const [, selection] = usePickedPlan()
  const now = useNow(60_000)
  const open = (plans.value ?? []).filter((p) => p.state !== 'started')
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="border-b border-rule bg-module-2 px-3.5 py-2">
        <Stepper value={1} aria-label="Steps">
          {STEPS.map((name, index) => (
            <StepperItem key={name} step={index + 1}>
              {name}
            </StepperItem>
          ))}
        </Stepper>
      </div>
      <Empty>
        <EmptyTitle>Write the goal, then plan it</EmptyTitle>
        <EmptyDescription>
          Plan settings has the goal, the repository and how to plan. forge calls only the planner, and the plan waits here for your approval.
        </EmptyDescription>
      </Empty>
      {open.length > 0 && (
        <section aria-label="Plans you started" className="px-3.5 pb-3">
          <h3 className="m-0 mb-1.5 label-small text-muted-foreground">Plans you started</h3>
          <ul className="m-0 list-none rounded-small border border-rule p-0">
            {open.map((plan, index) => (
              <li key={plan.key} className={index > 0 ? 'border-t border-rule' : undefined}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left hover:bg-module-2"
                  onClick={() => selection.pickPlan(plan.key)}
                >
                  <Lamp state={LAMPS[plan.state]} label={WORDS[plan.state]} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{planTitle(plan)}</span>
                  <span className="mono-meta text-muted-foreground">{plan.repo ? repoName(plan.repo) : ''}</span>
                  <span className="label-small text-ink-2">{WORDS[plan.state]}</span>
                  {plan.made ? <span className="mono-meta text-muted-foreground">{span(Math.max(0, now / 1000 - plan.made))}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
