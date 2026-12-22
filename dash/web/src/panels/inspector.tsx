// The inspector (boards 5 and 10, right): the evidence for the picked task and its run, as forge-ui's
// inspector keeps it. Task: every attempt with its dwarf, its reviewer and any shadow review; each
// step's model, phases, tokens and verdict; every finding of every review; each attempt's checks
// against the commands its criteria name. Run: the goal, the totals, the critical path, the final review,
// what the extensions add and the settings. Prompts: the exact prompt of each step, to copy. With no task
// picked it shows the run, so it never opens on an empty tab. Details load when their tab opens.
import { useState, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Severity } from '@/components/forge/severity'
import { KeyValue } from '@/components/key-value'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs'
import {
  ExecutionDetail,
  FinalReviewDetail,
  TaskChecks,
  TaskDetail,
  type DecompositionNode,
  type Execution,
  type Finding,
  type FindingsSummary,
  type RunDetail,
  type Task,
} from '@/lib/forge'
import { diffURL, said } from '@/lib/diff'
import { aboutRun } from '@/lib/extension-pieces'
import { useKept } from '@/lib/kept'
import { useRead, useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { useRunModel } from '@/lib/runmap'
import { totalsOf } from '@/lib/runtotals'
import { runTitle } from '@/lib/runview'
import { look, taskLook } from '@/lib/status'
import { taskTime } from '@/lib/tasknow'
import { clock, duration, useNow } from '@/lib/time'
import { compact } from '@/lib/models'
import { cn } from '@/lib/utils'
import { useCommands, useOpenConversation, useSelection } from '@/workbench/context'
import { copyText } from '@/lib/clipboard'
import { PickTask } from '@/workbench/PickInPlace'
import { PieceSections } from '@/workbench/PieceSections'
import { FindingCounts as RunFindings, RunModels, RunStats } from './run-facts'

type Tab = 'task' | 'run' | 'prompts'
const isTab = (value: unknown): value is Tab => value === 'task' || value === 'run' || value === 'prompts'
const enc = encodeURIComponent

// A tab pressed, and the task that was picked then.
interface Pressed {
  tab: Tab
  task: string | null
}

export default function InspectorPanel() {
  const [picked, selection] = useSelection()
  const commands = useCommands()
  const live = useRun(picked.run)
  const [last, setLast] = usePref<Tab>('inspector.tab', 'task', isTab)
  const [pressed, setPressed] = useKept<Pressed | null>(`inspector:${picked.run}`, null)
  const run = live.value
  if (!run) {
    return (
      <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={live.loading}>
        {live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}
      </p>
    )
  }
  const task = run.tasks.find((t) => t.id === picked.task)
  const node = task ? undefined : findNode(run, picked.task)
  // A pressed tab stays until another task is picked. A pick shows the task, or its prompts when those were
  // read last; with none picked the run shows.
  const own: Tab = task ? (last === 'prompts' ? 'prompts' : 'task') : node ? 'task' : 'run'
  const tab = pressed && pressed.task === picked.task ? pressed.tab : own
  const press = (next: Tab, about = picked.task) => {
    setPressed({ tab: next, task: about })
    setLast(next)
  }
  return (
    <Tabs value={tab} onValueChange={(value) => isTab(value) && press(value)} className="h-full">
      <TabsList aria-label="Inspector">
        <TabsTab value="task">Task</TabsTab>
        <TabsTab value="run">Run</TabsTab>
        <TabsTab value="prompts">Prompts</TabsTab>
      </TabsList>
      <TabsPanel value="task">
        {task ? (
          <TaskTab run={run} task={task} />
        ) : node ? (
          <SubtaskTab node={node} onOpen={() => commands.openRun(node.run)} />
        ) : (
          <PickTask run={run} what="Inspector" />
        )}
      </TabsPanel>
      <TabsPanel value="run">
        <RunTab
          run={run}
          onOpenTask={(id) => {
            selection.pickTask(id)
            press('task', id)
          }}
        />
      </TabsPanel>
      <TabsPanel value="prompts">{task ? <PromptsTab run={run} task={task} /> : <PickTask run={run} what="Prompts" />}</TabsPanel>
    </Tabs>
  )
}

function findNode(run: RunDetail, id: string | null): DecompositionNode | undefined {
  if (!id) return undefined
  for (const task of run.tasks) {
    const node = task.decomposition?.nodes.find((n) => n.id === id)
    if (node) return node
  }
  return undefined
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-t border-rule px-3 py-2.5">
      <h3 className="m-0 mb-1.5 flex items-center gap-2 label-small text-muted-foreground">
        <span className="flex-1">{title}</span>
        {aside}
      </h3>
      {children}
    </section>
  )
}

function Model({ spec }: { spec: string | null | undefined }) {
  if (!spec) return null
  const [alias, effort] = spec.split(':')
  return <ModelPlate model={alias} effort={effort} />
}

function FindingCounts({ findings }: { findings: FindingsSummary | null }) {
  if (!findings || !findings.confirmed) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {(['P0', 'P1', 'P2', 'P3'] as const).map((p, i) =>
        findings[p] ? (
          <span key={p} className="inline-flex items-center gap-0.5">
            <Severity p={i as 0 | 1 | 2 | 3} />
            {findings[p] > 1 && <span className="mono-meta">{findings[p]}</span>}
          </span>
        ) : null,
      )}
    </span>
  )
}

// ---- Task

function TaskTab({ run, task }: { run: RunDetail; task: Task }) {
  const now = useNow(task.status === 'RUNNING' ? 1000 : 3_600_000) / 1000
  const state = taskLook(task)
  const time = taskTime(task, now)
  const detail = useRead(`/api/runs/${run.key}/tasks/${enc(task.id)}`, TaskDetail, task)[0]
  const openConversation = useOpenConversation(run.key)
  const attempts = [...new Set([...task.trail.map((t) => t.attempt), ...task.executions.map((e) => e.attempt ?? 0)])]
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  return (
    <div data-slot="inspector-task">
      <div className="flex flex-col gap-0.5 px-3 pt-3 pb-2.5">
        <div className="flex items-center gap-2">
          <Lamp state={state.lamp} label={state.word} />
          <span className="min-w-0 flex-1 truncate font-mono text-[18px] font-semibold text-ink-strong">{task.id}</span>
          {time !== null && (
            <span data-glass="" className="rounded-small px-1.5 font-mono text-[12px]">
              {duration(time)}
            </span>
          )}
        </div>
        <div className="pl-[17px] mono-meta text-muted-foreground">
          {state.word}
          {task.attempt ? ` · attempt ${task.attempt}${task.attempt_cap ? ` of ${task.attempt_cap}` : ''}` : ''}
          {task.wave !== null ? ` · wave ${task.wave}` : ''}
        </div>
        <p className="m-0 mt-1 pl-[17px] text-body text-ink">{task.summary?.text ?? task.title}</p>
      </div>
      <Section title="Attempts">
        {attempts.length === 0 && <span className="mono-meta text-muted-foreground">No attempt yet.</span>}
        {attempts.map((n) => (
          <Attempt key={n} task={task} n={n} now={now} onConversation={(execution) => openConversation(task.id, execution)} />
        ))}
      </Section>
      <Section title="Findings">
        <Findings run={run.key} task={task.id} detail={detail.value} error={detail.error} loading={detail.loading} />
      </Section>
      <Section title="Checks">
        <Checks run={run} task={task} />
      </Section>
      <Section title="Task">
        <KeyValue name="Difficulty">{task.difficulty ?? '—'}</KeyValue>
        <KeyValue name="Files">
          <span className="mono-meta break-all text-ink">{task.files.length ? task.files.join(', ') : '—'}</span>
        </KeyValue>
        {task.deps.length > 0 && (
          <KeyValue name="After">
            {task.deps.map((dep) => (
              <span key={dep} className="rounded-small border border-rule-2 px-1.5 font-mono text-[12px]">
                {dep}
              </span>
            ))}
          </KeyValue>
        )}
        {task.branch && (
          <KeyValue name="Branch">
            <span className="mono-meta break-all text-ink">{task.branch}</span>
          </KeyValue>
        )}
        {task.merged_at && <KeyValue name="Merged">{clock(task.merged_at)}</KeyValue>}
        {task.header.criteria && (
          <KeyValue name="Criteria">
            <span className="text-[12px] whitespace-pre-wrap text-ink">{task.header.criteria}</span>
          </KeyValue>
        )}
      </Section>
    </div>
  )
}

const VERDICT: Record<string, string> = { PASS: 'Review passed', FAIL: 'Review failed' }

// Attempt is one try at the task: its verdict, and each step it took (the dwarf, the reviewer, shadow
// reviews), with the model, the phases, the tokens and what came of it.
function Attempt({ task, n, now, onConversation }: { task: Task; n: number; now: number; onConversation: (execution: string) => void }) {
  const trail = task.trail.find((t) => t.attempt === n)
  const all = task.executions.filter((e) => (e.attempt ?? 0) === n)
  // The runner's own process around an attempt has nothing to say beside the dwarf and the reviewer in it.
  const whole = all.find((e) => e.role === 'task')
  const steps = all.length > 1 ? all.filter((e) => e !== whole) : all
  const shadows = task.shadow.filter((s) => s.attempt === n)
  const running = steps.some((e) => e.state === 'running')
  const verdict = trail?.verdict ?? null
  const lamp = running ? 'amber' : verdict === 'PASS' ? 'green' : verdict ? look(verdict).lamp : 'off'
  const words = running ? 'Running' : verdict ? (VERDICT[verdict] ?? look(verdict).word) : trail?.reason || 'No verdict'
  const took = (e: Execution) => e.duration_s ?? (e.state === 'running' && e.started ? now - e.started : 0)
  const time = whole ? took(whole) : steps.reduce((sum, e) => sum + took(e), 0)
  return (
    <div data-slot="attempt" className="flex gap-2 border-b border-rule py-2 last:border-b-0">
      <Lamp state={lamp} label={words} className="mt-[5px]" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[13px] text-ink-strong">{n}</span>
          <Model spec={trail?.dwarf ?? steps.find((e) => e.role === 'dwarf')?.model?.spec} />
          <span className="flex-1" />
          <span className="mono-meta text-muted-foreground">{time ? duration(time) : ''}</span>
        </div>
        <div className={cn('label-small', verdict && verdict !== 'PASS' ? 'text-alert-ink' : running ? 'text-warn-ink' : 'text-ink-2')}>{words}</div>
        {trail && <FindingCounts findings={trail.findings} />}
        {steps.map((step) => (
          <Step key={step.id} step={step} now={now} onConversation={step.role === 'dwarf' || step.role === 'qa' ? () => onConversation(step.id) : undefined} />
        ))}
        {shadows.map((shadow) => (
          <div key={`${shadow.attempt}-${shadow.k}`} className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span className="label-small text-muted-foreground">Shadow</span>
            <Model spec={shadow.spec} />
            <span>{shadow.verdict ?? shadow.status ?? 'running'}</span>
            <span className="text-muted-foreground">{shadow.agreement === 'agree' ? 'agrees' : shadow.agreement === 'disagree' ? 'disagrees' : ''}</span>
            <FindingCounts findings={shadow.findings} />
          </div>
        ))}
      </div>
    </div>
  )
}

const ROLE: Record<string, string> = { dwarf: 'Dwarf', qa: 'QA', solo: 'Solo', verify: 'Verify', task: 'Runner' }

// A link in the inspector's small print: a step's conversation, a check's place in it.
function SmallLink({ children, label, onClick }: { children: ReactNode; label?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="cursor-pointer border-0 bg-transparent p-0 label-small text-ink-2 underline underline-offset-2 hover:text-ink-strong"
    >
      {children}
    </button>
  )
}

// PHASE_WORD shortens the runner's phase names for the step's one line of times.
const PHASE_WORD: Record<string, string> = { preparation: 'prep', finalization: 'final', verification: 'verify' }

function Step({ step, now, onConversation }: { step: Execution; now: number; onConversation?: () => void }) {
  const model = step.model
  // The phases that took a second or more, longest first; all of them on hover.
  const phases = step.phases ? Object.entries(step.phases) : []
  const timed = phases.filter(([, seconds]) => seconds >= 1).sort((a, b) => b[1] - a[1])
  const time = step.duration_s ?? (step.started && step.state === 'running' ? now - step.started : null)
  // The model's own name, when it says more than its alias does.
  const modelName = model?.model && model.model.toLowerCase() !== model.alias?.toLowerCase() ? model.model : null
  const tokens = step.tokens
  return (
    <div data-slot="step" className="flex flex-col gap-0.5 rounded-small bg-module-2 px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="label-small text-muted-foreground">{ROLE[step.role] ?? step.role}</span>
        {model?.alias && <ModelPlate model={model.alias} effort={model.effort ?? undefined} />}
        {model?.harness && <span className="mono-meta text-muted-foreground">{model.harness}</span>}
        <span className="flex-1" />
        {step.verdict && <span className={cn('label-small', step.verdict === 'PASS' ? 'text-ink-2' : 'text-alert-ink')}>{look(step.verdict).word}</span>}
        <span className="mono-meta text-muted-foreground">{time !== null ? duration(time) : ''}</span>
      </div>
      {(modelName || model?.clamped) && (
        <div className="mono-meta text-muted-foreground">
          {modelName ?? model?.alias}
          {model?.clamped ? ` · effort clamped from ${model.clamped}` : ''}
        </div>
      )}
      {(timed.length > 0 || tokens) && (
        <div className="flex flex-wrap gap-x-3 mono-meta text-muted-foreground">
          {timed.length > 0 && (
            <span title={phases.map(([phase, seconds]) => `${phase} ${duration(seconds)}`).join('\n')}>
              {timed
                .slice(0, 2)
                .map(([phase, seconds]) => `${PHASE_WORD[phase] ?? phase} ${duration(seconds)}`)
                .join(' · ')}
              {timed.length > 2 && ` · ${timed.length - 2} more`}
            </span>
          )}
          {tokens && (
            <span
              title={[
                tokens.input !== null && `${tokens.input.toLocaleString()} in`,
                tokens.cached !== null && `${tokens.cached.toLocaleString()} cached`,
                tokens.output !== null && `${tokens.output.toLocaleString()} out`,
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              {[
                tokens.input !== null && `${compact(tokens.input)} in`,
                tokens.cached !== null && `${compact(tokens.cached)} cached`,
                tokens.output !== null && `${compact(tokens.output)} out`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
      )}
      {onConversation && (
        <span>
          <SmallLink onClick={onConversation} label={`Conversation of attempt ${step.attempt ?? '?'}'s ${step.role === 'qa' ? 'reviewer' : 'dwarf'}`}>
            Conversation
          </SmallLink>
        </span>
      )}
      {(step.exit_code !== null && step.exit_code !== 0) || step.timed_out || step.infra_class ? (
        <div className="label-small text-alert-ink">
          {step.timed_out ? 'timed out' : step.infra_class ? `stopped by the provider: ${step.infra_class}` : `exit ${step.exit_code}`}
        </div>
      ) : null}
    </div>
  )
}

const SEVERITY_INDEX: Record<string, 0 | 1 | 2 | 3> = { P0: 0, P1: 1, P2: 2, P3: 3 }

// FindingList lists a review's findings; with onOpen each opens the diff that review read at it (its
// location is the link).
function FindingList({ findings, onOpen }: { findings: Finding[]; onOpen?: (index: number) => void }) {
  if (!findings.length) return <span className="mono-meta text-muted-foreground">No findings.</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {findings.map((finding, i) => (
        <li key={i} className="flex items-start gap-2">
          {finding.severity ? <Severity p={SEVERITY_INDEX[finding.severity]} className="flex-none" /> : <span className="w-[26px] flex-none" />}
          <span className="flex min-w-0 flex-col">
            <span className="text-[13px] text-ink-strong">{said(finding)}</span>
            <span className="mono-meta text-muted-foreground">
              {finding.status.toLowerCase()}
              {onOpen ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => onOpen(i)}
                    aria-label={`Open ${finding.location ?? 'this finding'} in the diff`}
                    className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[12px] break-all text-ink-2 underline underline-offset-2 hover:text-ink-strong"
                  >
                    {finding.location ?? 'in the diff'}
                  </button>
                </>
              ) : (
                finding.location && ` · ${finding.location}`
              )}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

// useOpenDiff shows a diff of the run in the Diff panel, at one of its findings.
function useOpenDiff(run: string) {
  const commands = useCommands()
  const [, selection] = useSelection()
  return (url: string, finding: string) => {
    selection.pickDiff({ run, url, finding })
    commands.openPanel('diff')
  }
}

function Findings({ run, task, detail, error, loading }: { run: string; task: string; detail?: TaskDetail; error?: string; loading: boolean }) {
  const open = useOpenDiff(run)
  if (!detail) return <span className="mono-meta text-muted-foreground">{error ? `Could not read them: ${error}.` : loading ? 'Reading.' : ''}</span>
  if (!detail.reviews.length) return <span className="mono-meta text-muted-foreground">No review yet.</span>
  return (
    <div className="flex flex-col gap-3">
      {detail.reviews.map((review, i) => (
        <div key={`${review.execution ?? review.kind}-${i}`} className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span className="label-small text-muted-foreground">{review.kind === 'shadow' ? 'Shadow review' : 'Review'}</span>
            {review.attempt !== null && <span className="mono-meta">attempt {review.attempt}</span>}
            <Model spec={review.spec} />
            {review.verdict && <span className={cn('label-small', review.verdict === 'PASS' ? 'text-ink-2' : 'text-alert-ink')}>{look(review.verdict).word}</span>}
            {review.tests && <span className="mono-meta text-muted-foreground">tests {review.tests.status.replace(/_/g, ' ')}</span>}
          </div>
          {review.findings ? (
            <FindingList
              findings={review.findings}
              onOpen={(index) =>
                open(review.execution ? diffURL.execution(run, review.execution) : diffURL.task(run, task), `${review.execution ?? review.kind}:${index}`)
              }
            />
          ) : (
            <span className="mono-meta text-muted-foreground">Not done.</span>
          )}
        </div>
      ))}
    </div>
  )
}

function Checks({ run, task }: { run: RunDetail; task: Task }) {
  const [checks] = useRead(`/api/runs/${run.key}/tasks/${enc(task.id)}/checks`, TaskChecks, task)
  const openConversation = useOpenConversation(run.key)
  const value = checks.value
  if (!value) return <span className="mono-meta text-muted-foreground">{checks.error ? `Could not read them: ${checks.error}.` : 'Reading.'}</span>
  if (!value.attempts.length) return <span className="mono-meta text-muted-foreground">No checks ran yet.</span>
  return (
    <div className="flex flex-col gap-3">
      {value.attempts.map((attempt, i) => (
        <div key={attempt.attempt ?? `a${i}`} className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">{attempt.attempt ? `Attempt ${attempt.attempt}` : 'Checks'}</span>
          {attempt.executions.flatMap((execution) =>
            execution.checks.map((check) => (
              <div key={`${execution.execution}-${check.index}`} className="flex gap-2">
                <Lamp
                  state={check.running ? 'amber' : check.failed ? 'red' : check.exit === 0 ? 'green' : 'off'}
                  label={check.running ? 'running' : check.failed ? 'failed' : 'passed'}
                  className="mt-[4px]"
                />
                <span className="flex min-w-0 flex-col">
                  <button
                    type="button"
                    onClick={() => openConversation(task.id, execution.execution, check.index)}
                    aria-label={`${check.command}: open it in the conversation`}
                    className="cursor-pointer border-0 bg-transparent p-0 text-left mono-value break-all text-ink hover:text-ink-strong hover:underline hover:underline-offset-2"
                  >
                    {check.command}
                  </button>
                  <span className="mono-meta text-muted-foreground">
                    {[
                      ROLE[execution.role] ?? execution.role,
                      check.exit !== null && `exit ${check.exit}`,
                      check.counts && Object.entries(check.counts).map(([k, v]) => `${v} ${k}`).join(' · '),
                      check.duration_s !== null && duration(check.duration_s),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </div>
            )),
          )}
          {attempt.criteria.map((criterion) => (
            <div key={criterion.command} className="flex items-center gap-2">
              <Lamp state={criterion.status === 'ran' ? 'green' : criterion.status === 'similar' ? 'hollow-green' : 'hollow-red'} decorative />
              <span className="mono-meta min-w-0 flex-1 break-all text-ink">{criterion.command}</span>
              <span className="label-small text-muted-foreground">
                {criterion.status === 'ran' ? 'ran' : criterion.status === 'similar' ? 'similar ran' : 'not run'}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function SubtaskTab({ node, onOpen }: { node: DecompositionNode; onOpen: () => void }) {
  const state = look(node.status)
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="font-mono text-[18px] font-semibold text-ink-strong">{node.task}</span>
      </div>
      <p className="m-0 text-body text-ink">{node.title}</p>
      <div>
        <KeyValue name="Status">{state.word}</KeyValue>
        <KeyValue name="Level">{node.level}</KeyValue>
        <KeyValue name="Model">
          <Model spec={node.model} />
        </KeyValue>
        <KeyValue name="Attempts">{node.attempts ?? 0}</KeyValue>
      </div>
      <div>
        <Button variant="outline" size="sm" onClick={onOpen}>
          Open its sub-plan
        </Button>
      </div>
    </div>
  )
}

// ---- Run

function RunTab({ run, onOpenTask }: { run: RunDetail; onOpenTask: (task: string) => void }) {
  const now = useNow(60_000) / 1000
  const settings = run.settings
  const totals = totalsOf(run, now)
  const review = run.final_review
  const verification = run.verification
  // What the request says beyond the goal, which often is its first line.
  const goal = run.goal?.trim() ?? ''
  const request = run.request?.trim() ?? ''
  const more = request.startsWith(goal) ? request.slice(goal.length).trim() : request
  return (
    <div data-slot="inspector-run">
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2.5">
        <p className="m-0 text-[14px] leading-5 font-semibold text-ink-strong">{runTitle(run)}</p>
        {more && <p className="m-0 text-body whitespace-pre-wrap text-ink-2">{more}</p>}
        <RunStats totals={totals} />
        <div>
          <RunFindings totals={totals} />
          <RunModels run={run} />
          {verification?.status && (
            <KeyValue name="Checks">
              <Lamp state={look(verification.status).lamp} decorative />
              {look(verification.status).word}
              {verification.command && <span className="mono-meta break-all text-muted-foreground">{verification.command}</span>}
            </KeyValue>
          )}
        </div>
      </div>
      <CriticalPath run={run} now={now} onOpenTask={onOpenTask} />
      <Section title="Final review">
        {review ? (
          <FinalReview run={run} name={review.name} outdated={review.outdated} mergedSince={review.merged_since} />
        ) : (
          <span className="mono-meta text-muted-foreground">No final review yet.</span>
        )}
      </Section>
      {run.warnings.length > 0 && (
        <Section title="Warnings">
          <ul className="m-0 list-none p-0 mono-meta text-warn-ink">
            {run.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Section>
      )}
      <PieceSections slot="run.sections" context={aboutRun(run)} />
      <Section title="Settings">
        <KeyValue name="Timeout">{settings.timeout ? duration(settings.timeout) : "each model's own"}</KeyValue>
        <KeyValue name="At once">{settings.max_parallel ? `${settings.max_parallel} ${settings.max_parallel === 1 ? 'task' : 'tasks'}` : '—'}</KeyValue>
        <KeyValue name="Gate">{settings.qa_threshold ? `${settings.qa_threshold} blocks` : '—'}</KeyValue>
        <KeyValue name="Final QA">{settings.final_qa ?? '—'}</KeyValue>
        <KeyValue name="Explore">{settings.explore ?? '—'}</KeyValue>
        {settings.profile && (
          <KeyValue name="Profile">
            {settings.profile.name}
            <span className="mono-meta text-muted-foreground">{settings.profile.level}</span>
          </KeyValue>
        )}
      </Section>
    </div>
  )
}

// CriticalPath: the chain of tasks that bounded the run's wall time, each waiting on the one before, as
// forge-ui's run model finds it (runmodel.js criticalPath); a wait of more than 30 seconds between two
// is named. Before anything ran it is the heaviest chain by difficulty. A task opens in the Task tab.
function CriticalPath({ run, now, onOpenTask }: { run: RunDetail; now: number; onOpenTask: (task: string) => void }) {
  const model = useRunModel().module
  if (!model || run.tasks.length < 2) return null
  const path = model.criticalPath(run, { now })
  if (path.ids.length < 2) return null
  const waits = new Map(path.waits.map((w) => [w.to, w.seconds]))
  return (
    <Section title={path.mode === 'exec' ? 'Critical path' : 'Critical path, as planned'} aside={<span className="mono-meta">{path.ids.length} tasks</span>}>
      <ol aria-label="The critical path" className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0">
        {path.ids.map((id, i) => (
          <li key={id} className="flex items-center gap-1.5">
            {i > 0 && (
              <span className="mono-meta text-muted-foreground" aria-hidden={!waits.has(id)}>
                {waits.has(id) ? `→ waited ${model.fmtDur(waits.get(id)!)} →` : '→'}
              </span>
            )}
            <SmallLink onClick={() => onOpenTask(id)} label={`Open ${id} in the Task tab`}>
              {id}
            </SmallLink>
          </li>
        ))}
      </ol>
    </Section>
  )
}

function FinalReview({ run, name, outdated, mergedSince }: { run: RunDetail; name: string; outdated: boolean | null; mergedSince: string[] }) {
  const [detail] = useRead(`/api/runs/${run.key}/final-reviews/${enc(name)}`, FinalReviewDetail, run.final_review)
  const open = useOpenDiff(run.key)
  const openConversation = useOpenConversation(run.key)
  const review = detail.value
  if (!review) return <span className="mono-meta text-muted-foreground">{detail.error ? `Could not read it: ${detail.error}.` : 'Reading.'}</span>
  const state = review.verdict ? look(review.verdict) : look(review.state === 'running' ? 'RUNNING' : null)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="text-[13px] text-ink-strong">{review.verdict ? state.word : review.state}</span>
        <Model spec={review.spec} />
        {review.threshold && <span className="mono-meta text-muted-foreground">{review.threshold} blocks</span>}
        {review.duration_s !== null && <span className="mono-meta text-muted-foreground">{duration(review.duration_s)}</span>}
        {review.execution && (
          <SmallLink onClick={() => review.execution && openConversation(null, review.execution)} label="Conversation of the final reviewer">
            Conversation
          </SmallLink>
        )}
      </div>
      {outdated && (
        <span className="label-small text-warn-ink">
          Outdated{mergedSince.length ? `: ${mergedSince.join(', ')} merged since` : ''}
        </span>
      )}
      {review.findings ? (
        <FindingList findings={review.findings} onOpen={(index) => open(diffURL.review(run.key, name), `${review.execution ?? 'final'}:${index}`)} />
      ) : null}
    </div>
  )
}

// ---- Prompts

function PromptsTab({ run, task }: { run: RunDetail; task: Task }) {
  const [detail] = useRead(`/api/runs/${run.key}/tasks/${enc(task.id)}`, TaskDetail, task)
  return (
    <div data-slot="inspector-prompts" className="flex flex-col">
      <Section title="The task's prompt">
        {detail.value?.texts.prompt ? <PromptText text={detail.value.texts.prompt} /> : <span className="mono-meta text-muted-foreground">{detail.loading ? 'Reading.' : 'None.'}</span>}
      </Section>
      {task.executions.map((step) => (
        <StepPrompt key={step.id} run={run} step={step} />
      ))}
    </div>
  )
}

function StepPrompt({ run, step }: { run: RunDetail; step: Execution }) {
  const [open, setOpen] = useState(false)
  const title = `${ROLE[step.role] ?? step.role}${step.attempt ? ` · attempt ${step.attempt}` : ''}${step.shadow ? ' · shadow' : ''}`
  return (
    <Section
      title={title}
      aside={
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {step.model?.alias && <ModelPlate model={step.model.alias} effort={step.model.effort ?? undefined} />}
        <span className="mono-meta text-muted-foreground">{step.id}</span>
      </div>
      {open && <StepPromptText run={run} step={step} />}
    </Section>
  )
}

function StepPromptText({ run, step }: { run: RunDetail; step: Execution }) {
  const [detail] = useRead(`/api/runs/${run.key}/executions/${enc(step.id)}`, ExecutionDetail, step)
  if (!detail.value) return <p className="m-0 mt-1 mono-meta text-muted-foreground">{detail.error ? `Could not read it: ${detail.error}.` : 'Reading.'}</p>
  return detail.value.prompt ? <PromptText text={detail.value.prompt} /> : <p className="m-0 mt-1 mono-meta text-muted-foreground">No prompt recorded.</p>
}

function PromptText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void copyText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1600)
      },
      () => {},
    )
  }
  return (
    <div className="mt-1.5 flex flex-col gap-1">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={copy} aria-label={copied ? 'Copied the prompt' : 'Copy the prompt'}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <ScrollPre label="The prompt" className="m-0 max-h-[420px] overflow-auto rounded-small bg-field px-2.5 py-2 font-mono text-[12px] leading-[1.5] whitespace-pre-wrap text-ink">
        {text}
      </ScrollPre>
    </div>
  )
}
