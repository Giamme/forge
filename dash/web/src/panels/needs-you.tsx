// Needs you (E1, board 1 left): everything that waits for you, from every run. A task that asks a
// question, a task forge stopped for your decision, a step outside forge that waits for you to say it
// is done, a run that stopped before its work was done, a goal that came to no plan, and a plan that waits
// for your approval (changed in the last week). Each says what it is first, where it comes from small under that, and has its action
// beside it; each action asks first: the confirm dialog shows the exact forge command before it runs. A
// row leaves once forge accepted the answer. With several kinds waiting, NeedKinds shows one.
import { useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { SlotContext } from '@/lib/extension-pieces'
import { repoName, repoOf, waitsForApproval, type RunSummary, type Task } from '@/lib/forge'
import { useRun, useRuns } from '@/lib/live'
import { needsOf, NEEDS, stoppedOnYou, useAside, useFailedPlans, waitsOnYou, type Need } from '@/lib/needs'
import { nextOf } from '@/lib/next'
import { noPlan } from '@/lib/no-plan'
import { planHref, planTitle, usePlans, type Plan } from '@/lib/plans'
import { runTitle } from '@/lib/runview'
import { RUN_STATES, runState } from '@/lib/status'
import { span, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { PieceKeys } from '@/workbench/Pieces'
import { runHref } from '@/workbench/pages'
import { usePlaced } from '@/workbench/use-pieces'
import { AddressLink, More } from './home-parts'
import { ActKeys } from './run-acts'
import { NextWords } from './run-next'
import { TaskAsk } from './task-asks'
import { useDiscardPlan, usePlanAgain } from './use-next-run'

// How many runs that stopped the list has: each is read whole. All runs has the others.
const STOPPED = 3
const ITEM = 'flex flex-col gap-2 border-b border-rule px-3 py-3'
const SMALL = 'min-w-0 truncate mono-meta text-muted-foreground'

// NeedKinds picks the kind of thing to show, while more than one kind waits.
export function NeedKinds({ counts, value, onChange }: { counts: Record<Need, number>; value: Need | null; onChange: (need: Need | null) => void }) {
  const there = NEEDS.filter(({ need }) => counts[need] > 0)
  if (there.length < 2) return null
  return (
    <ToggleGroup size="sm" aria-label="What waits for you" value={[value ?? 'all']} onValueChange={(v) => v[0] && onChange(v[0] === 'all' ? null : (v[0] as Need))}>
      <ToggleGroupItem value="all">All</ToggleGroupItem>
      {there.map(({ need, many }) => (
        <ToggleGroupItem key={need} value={need}>
          {many} <span className="mono-meta text-muted-foreground">{counts[need]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export default function NeedsYouPanel() {
  const runs = useRuns()
  const now = useNow(60_000)
  const [aside] = useAside()
  const [only, setOnly] = useState<Need | null>(null)
  const counts = needsOf(runs.value?.runs ?? [], now / 1000, aside, useFailedPlans(now / 1000))
  const several = Object.values(counts).filter(Boolean).length > 1
  return (
    <div className="flex h-full min-h-0 flex-col">
      {several && (
        <div className="flex flex-none flex-wrap border-b border-rule px-2.5 py-1.5">
          <NeedKinds counts={counts} value={only} onChange={setOnly} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <NeedsYouList only={only} />
      </div>
    </div>
  )
}

// NeedsYouList is what waits for you: all of it, or one kind while there is any of it.
export function NeedsYouList({ only: asked = null }: { only?: Need | null }) {
  const runs = useRuns()
  const now = useNow(60_000)
  const [aside, putAside] = useAside()
  const failed = useFailedPlans(now / 1000)
  const list = runs.value?.runs
  if (!list) {
    return (
      <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={runs.loading}>
        {runs.error ? `forge could not list the runs: ${runs.error}.` : 'Reading the runs.'}
      </p>
    )
  }
  const only = asked && needsOf(list, now / 1000, aside, failed)[asked] > 0 ? asked : null
  const waiting = only === 'stopped' || only === 'plan' ? [] : list.filter((run) => run.task_statuses.some((t) => waitsOnYou(t.status, only)))
  const isPlan = new Set(failed.map((plan) => plan.key))
  const stopped = only && only !== 'stopped' ? [] : list.filter((run) => stoppedOnYou(run, now / 1000, aside) && !isPlan.has(run.key)).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  const plans = only && only !== 'plan' ? [] : list.filter((run) => waitsForApproval(run, now / 1000))
  const none = only && only !== 'plan' ? [] : failed
  if (waiting.length + stopped.length + plans.length + none.length === 0) {
    return (
      <Empty>
        <EmptyIcon name="inbox" />
        <EmptyTitle>Nothing waits for you</EmptyTitle>
        <EmptyDescription>Questions, decisions, runs that stopped and plans to approve land here.</EmptyDescription>
      </Empty>
    )
  }
  return (
    <ul aria-label="Waiting for you" className="m-0 list-none p-0 *:last:border-b-0">
      {waiting.map((run) => (
        <RunItems key={run.key} summary={run} only={only} />
      ))}
      {stopped.slice(0, STOPPED).map((run) => (
        <StoppedItem key={run.key} run={run} onAside={() => putAside(run, list)} />
      ))}
      {stopped.length > STOPPED && (
        <li className="border-b border-rule px-3 py-2 mono-meta text-muted-foreground">
          {stopped.length - STOPPED} more {stopped.length - STOPPED === 1 ? 'run' : 'runs'} stopped. <More href="#/runs/all">All runs</More>
        </li>
      )}
      {none.map((plan) => (
        <NoPlanItem key={plan.key} plan={plan} />
      ))}
      {plans.length > 0 && <Approvals runs={plans} />}
    </ul>
  )
}

// NoPlanItem is a goal that came to no plan: why, and the key that plans it again.
function NoPlanItem({ plan }: { plan: Plan }) {
  const now = useNow(30_000) / 1000
  const again = usePlanAgain(plan)
  const discard = useDiscardPlan()
  const { text, passes, why, words } = noPlan(plan, now)
  return (
    <li className={ITEM} data-plan={plan.key}>
      <NextWords
        next={{ lamp: passes ? 'hollow-amber' : 'red', text, why, words, also: [] }}
        now={now}
        small={
          <From kind="No plan" since={plan.made} about={null}>
            <AddressLink href={planHref(plan.key)} title="Show it in New run">
              {[planTitle(plan), plan.repo && repoName(plan.repo)].filter(Boolean).join(' · ')}
            </AddressLink>
          </From>
        }
      />
      <div className="flex flex-wrap gap-1.5 pl-[19px]">
        <Button size="sm" variant="outline" disabled={!again} onClick={() => again?.()}>
          Plan again
        </Button>
        <Button size="sm" variant="ghost" onClick={() => discard(plan)}>
          Discard
        </Button>
      </div>
    </li>
  )
}

// Plans at their approval table. Review plan opens one in New run, where its table is; a plan the app
// planned (`forge run plan`) can be discarded here too, which forge refuses for any other.
function Approvals({ runs }: { runs: RunSummary[] }) {
  const plans = usePlans()
  const mine = new Map((plans.value ?? []).filter((plan) => plan.made !== null && plan.made !== undefined).map((plan) => [plan.key, plan]))
  return runs.map((run) => <ApprovalItem key={run.key} run={run} mine={mine.get(run.key)} />)
}

function ApprovalItem({ run, mine }: { run: RunSummary; mine?: Plan }) {
  const discard = useDiscardPlan()
  const store = useCommands()
  const tasks = run.task_count
  return (
    <li className={ITEM} data-plan={run.key}>
      <div className="flex min-w-0 items-start gap-2.5">
        <Lamp state="hollow-red" decorative className="mt-[6px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="m-0 text-panel text-ink-strong">Plan ready: {runTitle(run)}</p>
          <From kind="Plan to approve" since={run.updated} about={aboutItem(run, '', 'APPROVAL')}>
            {tasks} {tasks === 1 ? 'task' : 'tasks'} · {repoName(repoOf(run))}
          </From>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 pl-[19px]">
        <Button size="sm" variant="outline" onClick={() => store.openPlan(run.key)}>
          Review plan
        </Button>
        {mine && (
          <Button size="sm" variant="ghost" onClick={() => discard(mine)}>
            Discard
          </Button>
        )}
      </div>
    </li>
  )
}

// StoppedItem is a run that stopped before its work was done: what stopped it, and the key that goes on.
function StoppedItem({ run: summary, onAside }: { run: RunSummary; onAside: () => void }) {
  const store = useCommands()
  const live = useRun(summary.key)
  const now = useNow(30_000) / 1000
  const next = live.value ? nextOf(live.value, now, null) : null
  const state = RUN_STATES[runState(summary)]
  return (
    <li className={ITEM} data-stopped={summary.key} aria-busy={(!live.value && live.loading) || undefined}>
      <NextWords
        next={next ?? { lamp: state.lamp, text: runTitle(summary), also: [] }}
        now={now}
        small={
          <From kind="Stopped" since={summary.updated} about={aboutItem(summary, '', 'STOPPED')}>
            <AddressLink href={runHref(summary.key)} onOpen={() => store.openRun(summary.key)} title="Show this run">
              {next ? `${runTitle(summary)} · ${repoName(repoOf(summary))}` : repoName(repoOf(summary))}
            </AddressLink>
          </From>
        }
      />
      <div className="flex flex-wrap items-center gap-1.5 pl-[19px]">
        {live.value && next && <ActKeys run={live.value} next={next} main="outline" />}
        <Button size="sm" variant="ghost" onClick={onAside} title="Take it off this list until the run changes">
          Not now
        </Button>
      </div>
    </li>
  )
}

// The waiting tasks of one run. Their question and decision texts come with the run's details.
function RunItems({ summary, only }: { summary: RunSummary; only: Need | null }) {
  const store = useCommands()
  const live = useRun(summary.key)
  // Tasks answered here, kept out of the list until forge's data moves on (the key holds the attempt).
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set())
  const run = live.value
  if (!run) {
    return summary.task_statuses
      .filter((t) => waitsOnYou(t.status, only))
      .map((t) => (
        <li key={t.id} className={ITEM} aria-busy="true">
          <div className="flex min-w-0 items-start gap-2.5">
            <Lamp state="hollow-red" decorative className="mt-[6px]" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="m-0 text-panel text-ink-strong">{t.title}</p>
              <From kind={KINDS[t.status] ?? t.status} about={null}>
                {t.id} · {runTitle(summary)}
              </From>
            </div>
          </div>
        </li>
      ))
  }
  const tasks = run.tasks.filter((t) => waitsOnYou(t.status, only) && !sent.has(sentKey(t)))
  return tasks.map((task) => (
    <li key={task.id} className={ITEM} data-task={task.id}>
      <TaskAsk
        run={run}
        task={task}
        onSent={() => setSent((before) => new Set(before).add(sentKey(task)))}
        small={
          <From kind={KINDS[task.status] ?? task.status} since={waitedSince(task, summary)} about={aboutItem(summary, task.id, task.status)}>
            <AddressLink href={runHref(summary.key, task.id)} onOpen={() => store.openTask(summary.key, task.id)} title="Show this task on its run's page">
              {task.id} · {runTitle(summary)}
            </AddressLink>
          </From>
        }
      />
    </li>
  ))
}

function sentKey(task: Task): string {
  return `${task.id}:${task.status}:${task.attempts_total}`
}

const KINDS: Record<string, string> = { NEEDS_INPUT: 'Question', NEEDS_DECISION: 'Decision', EXTERNAL: 'Step outside forge' }

// aboutItem is what the extensions are told of an item: a plan that waits for approval, or a run that stopped, has no
// task here.
const aboutItem = (run: RunSummary, task: string, status: string): SlotContext => ({ project: repoOf(run) ?? '', run: run.key, task, status })

// From is an item's small line: what kind it is, where it comes from, and how long it has waited.
function From({ kind, since, about, children }: { kind: string; since?: number | null; about: SlotContext | null; children: ReactNode }) {
  const now = useNow(30_000)
  const placed = usePlaced('needs-you.item', about)
  return (
    <div className="flex min-w-0 items-center gap-2 mono-meta text-muted-foreground">
      <span className="flex-none text-ink-2">{kind}</span>
      <span className={SMALL}>{children}</span>
      {since ? (
        <span className="flex-none" title="How long it has waited">
          {span(now / 1000 - since)}
        </span>
      ) : null}
      <span className="flex-1" />
      <PieceKeys placed={placed} className="-my-1" />
    </div>
  )
}

// waitedSince is when a task stopped: the end of its newest step, else when the run last changed.
function waitedSince(task: Task, run: RunSummary): number | null {
  const ends = task.executions.map((e) => e.ended ?? 0).filter((t) => t > 0)
  return ends.length > 0 ? Math.max(...ends) : run.updated
}
