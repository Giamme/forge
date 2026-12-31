// Needs you (E1, board 1 left): everything that waits for you, from every run. A task that asks a
// question, a task forge stopped for your decision, a step outside forge that waits for you to say it
// is done, a run that stopped before its work was done, a goal that came to no plan, and a plan that waits
// for your approval (changed in the last week). Each says what it is first, where it comes from small under that, and has its action
// beside it; each action asks first: the confirm dialog shows the exact forge command before it runs. A
// row leaves once forge accepted the answer. With several kinds waiting, NeedKinds shows one.
import { useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { askKey } from '@/lib/asks'
import type { SlotContext } from '@/lib/extension-pieces'
import { repoName, reposText, type RunSummary, type Task } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { itemsOf, NEEDS, useAside, waitsOnYou, type Need } from '@/lib/needs'
import { nextOf } from '@/lib/next'
import { noPlan } from '@/lib/no-plan'
import { withParts } from '@/lib/parts'
import { planHref, planTitle, usePlans, type Plan } from '@/lib/plans'
import { projectOf } from '@/lib/run-repos'
import { runTitle } from '@/lib/runview'
import { useSettled } from '@/lib/settled'
import { notIn, runLook, statusesOf } from '@/lib/status'
import { useNow, waited } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { PieceKeys } from '@/workbench/Pieces'
import { runHref } from '@/workbench/pages'
import { usePlaced } from '@/workbench/use-pieces'
import { AddressLink, More } from './home-parts'
import { ActKeys } from './run-acts'
import { NextWords } from './run-next'
import { TaskAsk } from './task-asks'
import { STOPPED, useNeeds, type Needs } from './use-needs'
import { useDiscardPlan, usePlanAgain } from './use-next-run'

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
  const needs = useNeeds()
  const settled = useSettled(needs.ready)
  const [only, setOnly] = useState<Need | null>(null)
  const several = Object.values(needs.counts).filter(Boolean).length > 1
  if (!settled) return <Reading what="the runs" />
  return (
    <div className="flex h-full min-h-0 flex-col">
      {several && (
        <div className="flex flex-none flex-wrap border-b border-rule px-2.5 py-1.5">
          <NeedKinds counts={needs.counts} value={only} onChange={setOnly} />
        </div>
      )}
      <div data-slot="needs-you" className="flex min-h-0 flex-1 flex-col overflow-auto">
        <NeedsYouList needs={needs} only={only} />
      </div>
    </div>
  )
}

// NeedsYouList is what waits for you: all of it, or one kind while there is any of it.
export function NeedsYouList({ needs, only: asked = null }: { needs: Needs; only?: Need | null }) {
  const now = useNow(60_000) / 1000
  const [aside, putAside] = useAside()
  const list = needs.runs
  if (!list) return <Reading what="the runs" error={needs.error} />
  const only = asked && needs.counts[asked] > 0 ? asked : null
  const { waiting, stopped, failed, plans } = itemsOf(list, now, aside, needs.failed, only)
  if (waiting.length + stopped.length + failed.length + plans.length === 0) {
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
        <StoppedItem key={run.key} run={run} onAside={() => putAside([run], list)} />
      ))}
      {stopped.length > STOPPED && (
        <li className="border-b border-rule px-3 py-2 mono-meta text-muted-foreground">
          {stopped.length - STOPPED} more {stopped.length - STOPPED === 1 ? 'run' : 'runs'} stopped. <More href="#/runs/all">All runs</More>
        </li>
      )}
      {failed.map((plan) => (
        <NoPlanItem key={plan.key} plan={plan} />
      ))}
      {plans.length > 0 && <Approvals runs={plans} onAside={(run) => putAside([run], list)} />}
    </ul>
  )
}

// Keys are the keys of one item. Several items have the same ones: what each is about (of) names their group, for somebody
// who goes from key to key and does not see the words above them.
function Keys({ of, children }: { of: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={of} className="flex flex-wrap items-center gap-1.5 pl-[19px]">
      {children}
    </div>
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
      <Keys of={planTitle(plan)}>
        <Button size="sm" variant="outline" disabled={!again} onClick={() => again?.()}>
          Plan again
        </Button>
        <Button size="sm" variant="ghost" onClick={() => discard(plan)}>
          Discard
        </Button>
      </Keys>
    </li>
  )
}

// Plans at their approval table. Review plan opens one in New run, where its table is; a plan the app
// planned (`forge run plan`) can be discarded here too, which forge refuses for any other.
function Approvals({ runs, onAside }: { runs: RunSummary[]; onAside: (run: RunSummary) => void }) {
  const plans = usePlans()
  const mine = new Map((plans.value ?? []).filter((plan) => plan.made !== null && plan.made !== undefined).map((plan) => [plan.key, plan]))
  return runs.map((run) => <ApprovalItem key={run.key} run={run} mine={mine.get(run.key)} onAside={() => onAside(run)} />)
}

function ApprovalItem({ run, mine, onAside }: { run: RunSummary; mine?: Plan; onAside: () => void }) {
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
            {tasks} {tasks === 1 ? 'task' : 'tasks'} · {reposText(run)}
          </From>
        </div>
      </div>
      <Keys of={runTitle(run)}>
        <Button size="sm" variant="outline" onClick={() => store.openPlan(run.key)}>
          Review plan
        </Button>
        <Button size="sm" variant="ghost" onClick={onAside} title="Take it off this list: Runs still has it">
          Not now
        </Button>
        {mine && (
          <Button size="sm" variant="ghost" onClick={() => discard(mine)}>
            Discard
          </Button>
        )}
      </Keys>
    </li>
  )
}

// StoppedItem is a run that stopped before its work was done, or that did not get into the branch it was wanted in: what
// stopped it, and the key that goes on.
function StoppedItem({ run: summary, onAside }: { run: RunSummary; onAside: () => void }) {
  const store = useCommands()
  const live = useRun(summary.key)
  const now = useNow(30_000) / 1000
  const next = live.value ? nextOf(live.value, now, null) : null
  const state = runLook(summary)
  return (
    <li className={ITEM} data-needs={summary.key} aria-busy={(!live.value && live.loading) || undefined}>
      <NextWords
        next={next ?? { lamp: state.lamp, text: runTitle(summary), also: [] }}
        now={now}
        small={
          <From kind={notIn(summary) ? 'Not taken in' : 'Stopped'} since={summary.updated} about={aboutItem(summary, '', 'STOPPED')}>
            <AddressLink href={runHref(summary.key)} onOpen={() => store.openRun(summary.key)} title="Show this run">
              {next ? `${runTitle(summary)} · ${reposText(summary)}` : reposText(summary)}
            </AddressLink>
          </From>
        }
      />
      <Keys of={runTitle(summary)}>
        {live.value && next && <ActKeys run={live.value} next={next} main="outline" />}
        <Button size="sm" variant="ghost" onClick={onAside} title="Take it off this list until the run changes">
          Not now
        </Button>
      </Keys>
    </li>
  )
}

// The waiting tasks of one run. Their question and decision texts come with the run's details.
function RunItems({ summary, only }: { summary: RunSummary; only: Need | null }) {
  const store = useCommands()
  const live = useRun(summary.key)
  // Tasks answered here, kept out of the list until forge's data moves on.
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set())
  const run = live.value
  if (!run) {
    return statusesOf(summary)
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
  const tasks = withParts(run.tasks).filter((t) => waitsOnYou(t.status, only) && !sent.has(askKey(run, t)))
  return tasks.map((task) => (
    <li key={task.id} className={ITEM} data-task={task.id}>
      <TaskAsk
        run={run}
        task={task}
        onSent={() => setSent((before) => new Set(before).add(askKey(run, task)))}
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

const KINDS: Record<string, string> = { NEEDS_INPUT: 'Question', NEEDS_DECISION: 'Decision', EXTERNAL: 'Step outside forge' }

// aboutItem is what the extensions are told of an item: a plan that waits for approval, or a run that stopped, has no
// task here.
const aboutItem = (run: RunSummary, task: string, status: string): SlotContext => ({ project: projectOf(run, task), run: run.key, task, status })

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
          {waited(now / 1000 - since)}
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
