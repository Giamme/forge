// Needs you (E1, board 1 left): everything that waits for you, from every run. A task that asks a
// question, a task forge stopped for your decision, a step outside forge that waits for you to say it
// is done, and a plan that waits for your approval (changed in the last week). Each row has its action
// beside it, and each action asks first: the confirm dialog shows the exact forge command before it
// runs. A row leaves once forge accepted the answer.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import type { CommandRequest } from '@/lib/commands'
import type { SlotContext } from '@/lib/extension-pieces'
import { repoName, repoOf, waitsForApproval, type RunSummary, type Task } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRun, useRuns } from '@/lib/live'
import { usePlans } from '@/lib/plans'
import { questionOf, runTitle } from '@/lib/runview'
import { span, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { PieceKeys } from '@/workbench/Pieces'
import { usePlaced } from '@/workbench/use-pieces'
import { runHref } from '@/workbench/pages'

// The statuses a task waits for you in (lib/forge waitingOnYou counts the same).
const WAITS = new Set(['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL'])

export default function NeedsYouPanel() {
  const runs = useRuns()
  const now = useNow(60_000)
  const list = runs.value?.runs
  if (!list) {
    return (
      <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={runs.loading}>
        {runs.error ? `forge could not list the runs: ${runs.error}.` : 'Reading the runs.'}
      </p>
    )
  }
  const waiting = list.filter((run) => run.task_statuses.some((t) => WAITS.has(t.status)))
  const plans = list.filter((run) => waitsForApproval(run, now / 1000))
  if (waiting.length === 0 && plans.length === 0) {
    return (
      <Empty className="min-h-full">
        <EmptyIcon name="inbox" />
        <EmptyTitle>Nothing waits for you</EmptyTitle>
        <EmptyDescription>
          Questions, decisions and plans to approve land here.
        </EmptyDescription>
      </Empty>
    )
  }
  return (
    <ul aria-label="Waiting for you" className="m-0 list-none p-0">
      {waiting.map((run) => (
        <RunItems key={run.key} summary={run} />
      ))}
      {plans.length > 0 && <Approvals runs={plans} />}
    </ul>
  )
}

// Plans at their approval table. Review plan opens one in New run, where its table is; a plan the app
// planned (`forge run plan`) can be discarded here too, which forge refuses for any other.
function Approvals({ runs }: { runs: RunSummary[] }) {
  const plans = usePlans()
  const mine = new Set((plans.value ?? []).filter((plan) => plan.made !== null && plan.made !== undefined).map((plan) => plan.key))
  return runs.map((run) => <ApprovalItem key={run.key} run={run} discard={mine.has(run.key)} />)
}

function ApprovalItem({ run, discard }: { run: RunSummary; discard: boolean }) {
  const ask = useAsk()
  const store = useCommands()
  const tasks = run.task_count
  return (
    <li className="flex flex-col gap-1.5 border-b border-rule px-3 py-3" data-plan={run.key}>
      <Kind status="APPROVAL" since={run.updated} about={aboutItem(run, '', 'APPROVAL')} />
      <div className="text-[15px] leading-5 font-semibold text-ink-strong">Plan ready: {runTitle(run)}</div>
      <div className="mono-meta text-muted-foreground">
        {tasks} {tasks === 1 ? 'task' : 'tasks'} · {repoName(repoOf(run))}
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => store.openPlan(run.key)}>
          Review plan
        </Button>
        {discard && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              ask({
                title: 'Discard this plan?',
                text: 'forge removes the plan folder. Nothing ran, so nothing else changes.',
                action: 'Discard',
                destructive: true,
                closeOnDone: true,
                request: { kind: 'run.discard', plan: run.key },
              })
            }
          >
            Discard
          </Button>
        )}
      </div>
    </li>
  )
}

// The waiting tasks of one run. Their question and decision texts come with the run's details.
function RunItems({ summary }: { summary: RunSummary }) {
  const live = useRun(summary.key)
  // Tasks answered here, kept out of the list until forge's data moves on (the key holds the attempt).
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set())
  const run = live.value
  if (!run) {
    return summary.task_statuses
      .filter((t) => WAITS.has(t.status))
      .map((t) => (
        <li key={t.id} className="flex flex-col gap-1 border-b border-rule px-3 py-3" aria-busy="true">
          <Kind status={t.status} about={null} />
          <div className="text-[15px] leading-5 font-semibold text-ink-strong">{t.title}</div>
          <div className="mono-meta text-muted-foreground">
            {t.id} · {runTitle(summary)}
          </div>
        </li>
      ))
  }
  const tasks = run.tasks.filter((t) => WAITS.has(t.status) && !sent.has(sentKey(t)))
  const markSent = (task: Task) => setSent((before) => new Set(before).add(sentKey(task)))
  return tasks.map((task) => <Item key={task.id} run={summary} task={task} onSent={() => markSent(task)} />)
}

function sentKey(task: Task): string {
  return `${task.id}:${task.status}:${task.attempts_total}`
}

const KINDS: Record<string, string> = { NEEDS_INPUT: 'Question', NEEDS_DECISION: 'Decision', EXTERNAL: 'Step outside forge', APPROVAL: 'Approval' }

// aboutItem is what the extensions are told of an item: a plan that waits for approval has no task yet.
const aboutItem = (run: RunSummary, task: string, status: string): SlotContext => ({ project: repoOf(run) ?? '', run: run.key, task, status })

function Kind({ status, since, about }: { status: string; since?: number | null; about: SlotContext | null }) {
  const now = useNow(30_000)
  const placed = usePlaced('needs-you.item', about)
  return (
    <div className="flex items-center gap-2">
      <Lamp state="hollow-red" decorative />
      <span className="label-small text-muted-foreground">{KINDS[status] ?? status}</span>
      <span className="flex-1" />
      {since ? (
        <span className="mono-meta text-muted-foreground" title="How long it has waited">
          {span(now / 1000 - since)}
        </span>
      ) : null}
      <PieceKeys placed={placed} className="-my-1" />
    </div>
  )
}

// waitedSince is when a task stopped: the end of its newest step, else when the run last changed.
function waitedSince(task: Task, run: RunSummary): number | null {
  const ends = task.executions.map((e) => e.ended ?? 0).filter((t) => t > 0)
  return ends.length > 0 ? Math.max(...ends) : run.updated
}

const REASONS: Record<string, string> = {
  converging: 'its reviews are not getting closer',
  cap: 'it used every attempt it had',
  split: 'it may be too big for one task',
}

function Item({ run, task, onSent }: { run: RunSummary; task: Task; onSent: () => void }) {
  const store = useCommands()
  const since = waitedSince(task, run)
  const href = runHref(run.key, task.id)
  // A link to the task on its run's page.
  const where = (
    <a
      href={href}
      className="self-start mono-meta text-muted-foreground no-underline hover:text-ink hover:underline"
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        store.openTask(run.key, task.id)
      }}
      title="Show this task on its run's page"
    >
      {task.id} · {runTitle(run)}
    </a>
  )
  return (
    <li className="flex flex-col gap-1.5 border-b border-rule px-3 py-3" data-task={task.id}>
      <Kind status={task.status} since={since} about={aboutItem(run, task.id, task.status)} />
      {task.status === 'NEEDS_INPUT' && <QuestionItem run={run} task={task} where={where} onSent={onSent} />}
      {task.status === 'NEEDS_DECISION' && <DecisionItem run={run} task={task} where={where} onSent={onSent} />}
      {task.status === 'EXTERNAL' && <ExternalItem run={run} task={task} where={where} onSent={onSent} />}
    </li>
  )
}

interface ItemProps {
  run: RunSummary
  task: Task
  where: ReactNode
  onSent: () => void
}

function QuestionItem({ run, task, where, onSent }: ItemProps) {
  const ask = useAsk()
  const [answer, setAnswer] = useKept(`answer:${run.key}:${task.id}`, '')
  const { title, body } = questionOf(task.needs_input)
  const send = (event: FormEvent) => {
    event.preventDefault()
    const text = answer.trim()
    if (!text) return
    ask({
      title: `Send this answer to ${task.id}?`,
      text: "The task's next attempt starts with your answer: at once when the run is live, else when it next runs.",
      action: 'Send',
      request: { kind: 'control.answer', run: run.key, task: task.id, text },
      onDone: () => {
        setAnswer('')
        onSent()
      },
    })
  }
  const field = `answer-${run.key}-${task.id}`
  return (
    <>
      <div className="text-[15px] leading-5 font-semibold text-ink-strong">{title}</div>
      {body && <p className="m-0 line-clamp-3 text-[13px] text-ink-2">{body}</p>}
      {where}
      <form className="mt-1 flex gap-1.5" onSubmit={send}>
        <label htmlFor={field} className="sr-only">
          Your answer to {task.id}
        </label>
        <Input id={field} className="flex-1" placeholder="Answer" value={answer} onChange={(event) => setAnswer(event.target.value)} />
        <Button type="submit" disabled={!answer.trim()}>
          Send
        </Button>
      </form>
    </>
  )
}

type Choice = 'retry' | 'threshold' | 'dwarf' | 'accept'

const CHOICES: { id: Choice; label: string }[] = [
  { id: 'retry', label: 'Retry' },
  { id: 'threshold', label: 'Lower the bar' },
  { id: 'dwarf', label: 'Another dwarf' },
  { id: 'accept', label: 'Accept' },
]

function DecisionItem({ run, task, where, onSent }: ItemProps) {
  const ask = useAsk()
  const key = `decide:${run.key}:${task.id}`
  const [choice, setChoice] = useKept<Choice | null>(key, null)
  const [more, setMore] = useKept(`${key}:more`, '2')
  const [level, setLevel] = useKept(`${key}:level`, 'P1')
  const [spec, setSpec] = useKept(`${key}:dwarf`, '')
  const [reason, setReason] = useKept(`${key}:why`, '')
  const reasons = (task.decision?.reasons ?? []).map((r) => REASONS[r] ?? r)
  const text = (task.decision?.text ?? '')
    .split('\n')
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .filter((line) => line !== '')
    .join(' ')
  const ready = !!choice && reason.trim() !== '' && (choice !== 'dwarf' || spec.trim() !== '')

  const decide = (event: FormEvent) => {
    event.preventDefault()
    if (!choice || !ready) return
    const why = reason.trim()
    const base = { run: run.key, task: task.id, reason: why }
    let request: CommandRequest
    let title: string
    switch (choice) {
      case 'retry':
        request = { kind: 'control.decide', ...base, choice: `retry=${more}` }
        title = `Give ${task.id} ${more} more ${more === '1' ? 'attempt' : 'attempts'}?`
        break
      case 'threshold':
        request = { kind: 'control.decide', ...base, choice: `threshold=${level}` }
        title = `Let only ${level} and worse findings fail ${task.id}'s reviews?`
        break
      case 'dwarf':
        request = { kind: 'control.decide', ...base, dwarf: spec.trim() }
        title = `Retry ${task.id} with ${spec.trim()}?`
        break
      case 'accept':
        request = { kind: 'control.accept', ...base }
        title = `Accept ${task.id}'s work as it is?`
        break
    }
    ask({
      title,
      text: 'forge records your decision and its reason with the task, and the run goes on from there.',
      action: 'Decide',
      request,
      onDone: () => {
        setChoice(null)
        setMore('2')
        setLevel('P1')
        setSpec('')
        setReason('')
        onSent()
      },
    })
  }

  const id = `${run.key}-${task.id}`
  return (
    <>
      <div className="text-[15px] leading-5 font-semibold text-ink-strong">{task.title}</div>
      {(reasons.length > 0 || text) && (
        <p className="m-0 line-clamp-3 text-[13px] text-ink-2">{[reasons.length > 0 ? `Stopped: ${reasons.join(', ')}.` : '', text].filter(Boolean).join(' ')}</p>
      )}
      {where}
      <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label={`Decide ${task.id}`}>
        {CHOICES.map((c) => (
          <Button key={c.id} variant="outline" size="sm" aria-pressed={choice === c.id} onClick={() => setChoice(choice === c.id ? null : c.id)}>
            {c.label}
          </Button>
        ))}
      </div>
      {choice && (
        <form className="mt-1 flex flex-col gap-1.5" onSubmit={decide}>
          {choice === 'retry' && (
            <label className="flex items-center gap-2 text-[12px] text-ink-2">
              More attempts
              <NativeSelect value={more} onChange={(event) => setMore(event.target.value)} className="w-20">
                {['1', '2', '3', '5'].map((n) => (
                  <NativeSelectOption key={n} value={n}>
                    {n}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          )}
          {choice === 'threshold' && (
            <label className="flex items-center gap-2 text-[12px] text-ink-2">
              Fail reviews only from
              <NativeSelect value={level} onChange={(event) => setLevel(event.target.value)} className="w-20">
                {['P0', 'P1', 'P2', 'P3'].map((p) => (
                  <NativeSelectOption key={p} value={p}>
                    {p}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          )}
          {choice === 'dwarf' && (
            <>
              <label htmlFor={`spec-${id}`} className="sr-only">
                The dwarf for {task.id}
              </label>
              <Input id={`spec-${id}`} className="font-mono" placeholder="Model spec, e.g. sol:xhigh" value={spec} onChange={(event) => setSpec(event.target.value)} />
            </>
          )}
          <div className="flex gap-1.5">
            <label htmlFor={`reason-${id}`} className="sr-only">
              Why
            </label>
            <Input
              id={`reason-${id}`}
              className="flex-1"
              placeholder="Why (forge records it)"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <Button type="submit" disabled={!ready}>
              Decide
            </Button>
          </div>
        </form>
      )}
    </>
  )
}

function ExternalItem({ run, task, where, onSent }: ItemProps) {
  const ask = useAsk()
  const [evidence, setEvidence] = useKept(`evidence:${run.key}:${task.id}`, '')
  const done = (event: FormEvent) => {
    event.preventDefault()
    const text = evidence.trim()
    if (!text) return
    ask({
      title: `Mark ${task.id} done?`,
      text: 'forge records your evidence with the run, and the tasks that wait on this step start.',
      action: 'Mark done',
      request: { kind: 'control.done', run: run.key, task: task.id, evidence: text },
      onDone: () => {
        setEvidence('')
        onSent()
      },
    })
  }
  const field = `evidence-${run.key}-${task.id}`
  return (
    <>
      <div className="text-[15px] leading-5 font-semibold text-ink-strong">{task.title}</div>
      {task.header.goal && <p className="m-0 line-clamp-3 text-[13px] text-ink-2">{task.header.goal}</p>}
      {where}
      <form className="mt-1 flex gap-1.5" onSubmit={done}>
        <label htmlFor={field} className="sr-only">
          Evidence that {task.id} is done
        </label>
        <Input id={field} className="flex-1" placeholder="A link, a path or what was decided" value={evidence} onChange={(event) => setEvidence(event.target.value)} />
        <Button type="submit" variant="outline" disabled={!evidence.trim()}>
          Mark done
        </Button>
      </form>
    </>
  )
}
