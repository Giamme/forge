// The inspector (boards 5 and 10, right): the evidence for the picked task and its run, as forge-ui's
// inspector keeps it. Task: every try with its dwarf, its reviewer and any second review, each a press from its
// conversation, with its model, time and tokens; every finding of every review; each try's checks
// against the commands its criteria name. Run: the goal, the totals, the critical path, the final review,
// what the extensions add and the settings. Prompts: the exact prompt of each step, to copy. With no task
// picked it shows the run, so it never opens on an empty tab. Details load when their tab opens.
import { useState, type ReactNode } from 'react'
import { CommandWords } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { ModelPlate } from '@/components/forge/plate'
import { Clock } from '@/components/forge/readout'
import { Severity, SeverityCounts } from '@/components/forge/severity'
import { KeyValue } from '@/components/key-value'
import { Said } from '@/components/said'
import { Reading } from '@/components/say'
import { ScrollPre } from '@/components/scroll-pre'
import { WordKey } from '@/components/word-key'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs'
import {
  cutOff,
  beyondGoal,
  ExecutionDetail,
  filesText,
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
import { diffURL } from '@/lib/diff'
import { aboutRun } from '@/lib/extension-pieces'
import { minutesOf } from '@/lib/controls'
import { useKept } from '@/lib/kept'
import { useRead, useRun } from '@/lib/live'
import { aboutPictures, placesOfReview, reviewPath, screensOfReview, unseenOf } from '@/lib/looks'
import { findTask, homeOf, ownName } from '@/lib/parts'
import { usePref } from '@/lib/prefs'
import { reachOf } from '@/lib/reach'
import { bySeverity, said, sureWord } from '@/lib/results'
import { projectIn } from '@/lib/run-repos'
import { runModel } from '@/lib/runmap'
import { totalsOf } from '@/lib/runtotals'
import { runTitle } from '@/lib/runview'
import { isDone, judgedBy, look, reviewLook, taskLook, verdictLook, verdictOn } from '@/lib/status'
import { providerOf, stopText } from '@/lib/stops'
import { taskTime } from '@/lib/tasknow'
import { capital, ofTheWhole, stepWords } from '@/lib/transcript'
import { ownWord, repairWords, reviewVerdict, triesOf, type Try } from '@/lib/task-story'
import { clock, duration, useNow } from '@/lib/time'
import { compact } from '@/lib/models'
import { cn } from '@/lib/utils'
import { begun, listed, saysMore } from '@/lib/words'
import { useCommands, useOpenConversation, usePickToDraw, useSelection } from '@/workbench/context'
import { copyText } from '@/lib/clipboard'
import { PickTask } from '@/workbench/PickInPlace'
import { PieceSections } from '@/workbench/PieceSections'
import { RunChain } from './chain-parts'
import { Looked } from './looks'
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
  const [picked, selection] = usePickToDraw()
  const commands = useCommands()
  const live = useRun(picked.run)
  const [last, setLast] = usePref<Tab>('inspector.tab', 'task', isTab)
  const [pressed, setPressed] = useKept<Pressed | null>(`inspector:${picked.run}`, null)
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
  const task = findTask(run, picked.task)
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
          <PartTab node={node} onOpen={() => commands.openRun(node.run)} />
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

// findNode is what an older forge says of a part of a task that was split: how it stands, and no more.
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
  if (!findings || !(findings.confirmed || findings.decision)) return null
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {findings.confirmed ? <SeverityCounts counts={bySeverity(findings)} className="flex-wrap" /> : null}
      {findings.decision ? <span className="mono-meta">{findings.decision} for you to decide</span> : null}
    </span>
  )
}

// ---- Task

function TaskTab({ run, task }: { run: RunDetail; task: Task }) {
  const now = useNow(task.status === 'RUNNING' ? 1000 : 3_600_000) / 1000
  const state = taskLook(task)
  const time = taskTime(task, now)
  const home = homeOf(run, task)
  const detail = useRead(`/api/runs/${home.run}/tasks/${enc(home.task)}`, TaskDetail, task)[0]
  const openConversation = useOpenConversation(run.key)
  const tries = triesOf(task, now)
  const read = (execution: string) => openConversation(task.id, execution)
  const about = task.summary?.text ?? saysMore(ownName(task.id), task.title)
  return (
    <div data-slot="inspector-task">
      <div className="flex flex-col gap-0.5 px-3 pt-3 pb-2.5">
        <div className="flex items-center gap-2">
          <Lamp state={state.lamp} label={state.word} />
          <h2 className="m-0 min-w-0 flex-1 truncate font-mono text-panel text-ink-strong">{task.id}</h2>
          {time !== null && (task.status === 'RUNNING' ? <Clock>{duration(time)}</Clock> : <span className="flex-none mono-meta text-muted-foreground">{duration(time)}</span>)}
        </div>
        <div className="pl-[17px] mono-meta text-muted-foreground">
          {[state.word, tryOf(task), task.wave !== null && `wave ${task.wave}`].filter(Boolean).join(' · ')}
        </div>
        {about && <p className="m-0 mt-1 pl-[17px] text-body text-ink">{about}</p>}
      </div>
      <Section title="Tries">
        {tries.length === 0 && <span className="mono-meta text-muted-foreground">No try yet.</span>}
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
          {tries.map((one) => (
            <OneTry key={one.key} task={task} one={one} now={now} onRead={read} />
          ))}
        </ol>
      </Section>
      <Section title="Findings">
        <Findings run={run} task={task} detail={detail.value} error={detail.error} />
      </Section>
      <Section title="Checks">
        <Checks run={run} task={task} />
      </Section>
      <Section title="Task">
        {task.repo && (
          <KeyValue name="Repository">
            <span className="mono-code wrap-anywhere text-ink">{task.repo}</span>
          </KeyValue>
        )}
        <KeyValue name="Difficulty">{task.difficulty ? begun(task.difficulty) : '—'}</KeyValue>
        <KeyValue name="Files">
          {filesText(task.files, task.repo) ?? <span className="mono-code wrap-anywhere text-ink"><PathWords text={task.files.join(', ') || '—'} /></span>}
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
            <span className="mono-code wrap-anywhere text-ink"><PathWords text={task.branch} /></span>
          </KeyValue>
        )}
        {task.merged_at && <KeyValue name="Merged">{clock(task.merged_at)}</KeyValue>}
        {task.header.criteria && (
          <KeyValue name="Criteria">
            <span className="text-[12px] as-written text-ink">{task.header.criteria}</span>
          </KeyValue>
        )}
      </Section>
    </div>
  )
}

// tryOf is how far a task is in its tries: the one it is at, or how many it took once it is in.
function tryOf(task: Task): string | null {
  if (!task.attempt) return null
  if (isDone(task.status)) return task.attempt === 1 ? 'in one try' : `in ${task.attempt} tries`
  return `try ${task.attempt}${task.attempt_cap ? ` of ${task.attempt_cap}` : ''}`
}

const ROLE: Record<string, string> = { dwarf: 'Dwarf', qa: 'Reviewer', solo: 'Solo', verify: 'Checks', task: 'forge' }

// OneTry is a try at the task in the words of the Task panel (lib/task-story.ts), and under it each step it took: the
// dwarf, the reviewer, second reviews.
function OneTry({ task, one, now, onRead }: { task: Task; one: Try; now: number; onRead: (execution: string) => void }) {
  const all = task.executions.filter((step) => (one.n === null ? step.purpose === 'merge' : step.attempt === one.n && !step.purpose))
  // forge's own process around a try has nothing to say beside the agents in it.
  const agents = all.filter((step) => step.role !== 'task')
  const trail = task.trail.find((t) => t.attempt === one.n)
  return (
    <li data-slot="try" className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-2 text-[13px] leading-5">
        <Lamp state={one.lamp} decorative />
        <span className="min-w-0 truncate text-ink">
          {capital(one.name)} {one.words}
        </span>
        {trail && <FindingCounts findings={trail.findings} />}
        <span className="ml-auto flex-none mono-meta text-muted-foreground">{one.time ? duration(one.time) : ''}</span>
      </div>
      <ul aria-label={`Steps of ${one.name}`} className="m-0 flex list-none flex-col gap-1 p-0 pl-[17px]">
        {(agents.length ? agents : all).map((step) => (
          <Step key={step.id} step={step} now={now} judged={verdictOn(task, one.n)} onRead={step.role === 'task' ? undefined : () => onRead(step.id)} />
        ))}
        {task.shadow
          .filter((shadow) => shadow.attempt === one.n)
          .map((shadow) => (
            <li key={`${shadow.attempt}-${shadow.k}`} title="A second review: it checks the first, and holds nothing back" className="flex flex-wrap items-center gap-1.5 px-2 text-[12.5px] text-ink-2">
              Second review
              <Model spec={shadow.spec} />
              <span className="text-muted-foreground">
                {shadow.agreement === 'agree' ? 'agrees' : shadow.agreement === 'disagree' ? 'disagrees' : shadow.verdict ? verdictLook(shadow.verdict).word : 'at work'}
              </span>
              <FindingCounts findings={shadow.findings} />
            </li>
          ))}
      </ul>
    </li>
  )
}

// The runner's names for the phases of a step, as a person says them.
const PHASE: Record<string, string> = { preparation: 'getting ready', finalization: 'wrapping up', verification: 'checks', model: 'the model' }

// Step is one agent's part in a try: its model, its time, its tokens and how it ended. A press reads its conversation.
// judged is what forge took the try's review for.
function Step({ step, now, judged, onRead }: { step: Execution; now: number; judged: string | null; onRead?: () => void }) {
  const model = step.model
  const phases = Object.entries(step.phases ?? {}).sort((a, b) => b[1] - a[1])
  const long = phases.filter(([, seconds]) => seconds >= 1)
  const phase = ([name, seconds]: [string, number]) => `${PHASE[name] ?? name} ${duration(seconds)}`
  const time = step.duration_s ?? (step.started && step.state === 'running' ? now - step.started : null)
  const tokens = step.tokens
  const count = (n: number | null | undefined, what: string, say: (n: number) => string = compact) => n !== null && n !== undefined && `${say(n)} ${what}`
  const all = (n: number) => n.toLocaleString('en')
  const facts = [
    // The model's own name, when it says more than its alias does.
    model?.model && model.model.toLowerCase() !== model.alias?.toLowerCase() && model.model,
    model?.clamped && `asked for ${model.clamped}`,
    [count(tokens?.input, 'in'), count(tokens?.output, 'out')].filter(Boolean).join(', '),
    long.length > 1 && long.slice(0, 2).map(phase).join(', '),
  ].filter(Boolean)
  const about = [
    model?.harness && `on ${model.harness}`,
    ...phases.map(phase),
    [count(tokens?.input, 'tokens in', all), count(tokens?.cached, 'of them cached', all), count(tokens?.output, 'out', all)].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n')
  const cut = cutOff(step)
  const broke = cut ? 'It was cut off.' : step.timed_out ? 'It ran out of time.' : step.infra_class ? stopText(step.infra_class, providerOf({ harness: model?.harness ?? null, model: model?.alias ?? null })) : step.exit_code ? `It ended with an error (exit ${step.exit_code}).` : null
  const [repaired, own] = [repairWords(step), ownWord(step, judged)]
  const row = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="flex-none text-[12.5px] text-ink-2">{step.shadow ? 'Second review' : (ROLE[step.role] ?? step.role)}</span>
        {model?.alias && <ModelPlate model={model.alias} effort={model.effort ?? undefined} />}
        <span className="ml-auto flex-none mono-meta text-muted-foreground">{time !== null ? duration(time) : ''}</span>
      </span>
      {facts.length > 0 && <span className="mono-meta wrap-anywhere text-muted-foreground">{facts.join(' · ')}</span>}
      {broke && <span className={cn('text-[12.5px]', cut ? 'text-ink-2' : 'text-alert-ink')}>{broke}</span>}
      {repaired && <span className="text-[12.5px] text-pretty text-ink-2">{repaired}</span>}
      {own && <span className="text-[12.5px] text-ink-2">{own}</span>}
    </>
  )
  const box = 'flex w-full min-w-0 flex-col gap-0.5 rounded-small bg-module-2 px-2 py-1.5 text-left'
  return (
    <li data-slot="step">
      {onRead ? (
        <button type="button" title={['Read its conversation', about].filter(Boolean).join('\n')} onClick={onRead} className={cn(box, 'cursor-pointer border-0 hover:bg-key-hover')}>
          {row}
        </button>
      ) : (
        <div title={about || undefined} className={box}>
          {row}
        </div>
      )}
    </li>
  )
}

const SEVERITY_INDEX: Record<string, 0 | 1 | 2 | 3> = { P0: 0, P1: 1, P2: 2, P3: 3 }

// FindingList lists a review's findings (whole: of a whole run); with onOpen each opens the diff that review read at it (its
// location is the link).
function FindingList({ findings, onOpen, whole = false }: { findings: Finding[]; onOpen?: (index: number) => void; whole?: boolean }) {
  if (!findings.length) return <span className="mono-meta text-muted-foreground">No findings.</span>
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
      {findings.map((finding, i) => (
        <li key={i} className="flex items-start gap-2">
          <Severity p={finding.severity ? SEVERITY_INDEX[finding.severity] : null} className="flex-none" />
          <span className="flex min-w-0 flex-col">
            <span className="text-[13px] text-ink-strong">
              <Said text={said(finding)} />
            </span>
            <span className="mono-meta text-muted-foreground">
              {sureWord(finding.status)}
              {onOpen ? (
                <>
                  {' · '}
                  <WordKey
                    onClick={() => onOpen(i)}
                    aria-label={`Open ${finding.location ?? 'this finding'} in the diff`}
                    className={cn('text-left', finding.location ? 'mono-code wrap-anywhere' : 'mono-meta')}
                  >
                    {finding.location ?? 'in the diff'}
                  </WordKey>
                </>
              ) : (
                finding.location && ` · ${finding.location}`
              )}
              {whole && <ReachWord of={finding} />}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

// ReachWord says what a finding of the review of a whole run takes to happen, where that is not ordinary use.
function ReachWord({ of }: { of: Finding }) {
  const reach = reachOf(of)
  return reach && <span title={reach.about}> · {reach.word}</span>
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

// Verdict is what a review came to, in red when it held the work back.
function Verdict({ of }: { of: string | null }) {
  return of && <span className={judgedBy(of) === 'changes' ? 'text-alert-ink' : 'text-ink-2'}>{verdictLook(of).word}</span>
}

function Findings({ run, task, detail, error }: { run: RunDetail; task: Task; detail?: TaskDetail; error?: string }) {
  const open = useOpenDiff(run.key)
  const home = homeOf(run, task)
  if (!detail) return <Reading small what="the findings" error={error} />
  if (!detail.reviews.length) return <span className="mono-meta text-muted-foreground">No review yet.</span>
  return (
    <div className="flex flex-col gap-3">
      {detail.reviews.map((review, i) => (
        <div key={`${review.execution ?? review.kind}-${i}`} className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-2">
            <span>{stepWords({ role: 'qa', attempt: review.attempt, shadow: review.kind === 'shadow' }, task)}</span>
            <Model spec={review.spec} />
            <Verdict of={reviewVerdict(review, task)} />
            {review.tests && <span className="mono-meta text-muted-foreground">tests {review.tests.status.replace(/_/g, ' ')}</span>}
          </div>
          {review.findings ? (
            <FindingList
              findings={review.findings}
              onOpen={(index) =>
                open(review.execution ? diffURL.execution(home.run, review.execution) : diffURL.task(home.run, home.task), `${review.execution ?? review.kind}:${index}`)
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
  const home = homeOf(run, task)
  const [checks] = useRead(`/api/runs/${home.run}/tasks/${enc(home.task)}/checks`, TaskChecks, task)
  const openConversation = useOpenConversation(run.key)
  const value = checks.value
  if (!value) return <Reading small what="the checks" error={checks.error} />
  const tries = value.attempts.filter((attempt) => attempt.criteria.length || attempt.executions.some((execution) => execution.checks.length))
  if (!tries.length) return <span className="mono-meta text-muted-foreground">No checks ran yet.</span>
  return (
    <div className="flex flex-col gap-3">
      {tries.map((attempt, i) => (
        <div key={attempt.attempt ?? `a${i}`} className="flex flex-col gap-1">
          <span className="label-small text-muted-foreground">{attempt.attempt ? `Try ${attempt.attempt}` : 'Checks'}</span>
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
                    className="cursor-pointer border-0 bg-transparent p-0 text-left mono-value wrap-anywhere text-ink hover:text-ink-strong hover:underline hover:underline-offset-2"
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
              <span className="mono-code min-w-0 flex-1 wrap-anywhere text-ink">{criterion.command}</span>
              <span className="label-small text-muted-foreground">
                {criterion.status === 'ran' ? 'Ran' : criterion.status === 'similar' ? 'One like it ran' : 'Not run'}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function PartTab({ node, onOpen }: { node: DecompositionNode; onOpen: () => void }) {
  const state = look(node.status)
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <h2 className="m-0 font-mono text-panel text-ink-strong">{node.task}</h2>
      </div>
      <p className="m-0 text-body text-ink">{node.title}</p>
      <div>
        <KeyValue name="State">{state.word}</KeyValue>
        <KeyValue name="Level">{node.level}</KeyValue>
        <KeyValue name="Model">
          <Model spec={node.model} />
        </KeyValue>
        <KeyValue name="Tries">{node.attempts ?? 0}</KeyValue>
      </div>
      <div>
        <Button variant="outline" size="sm" onClick={onOpen}>
          Open its own plan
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
  const more = beyondGoal(run)
  return (
    <div data-slot="inspector-run">
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2.5">
        <h2 className="m-0 own-way text-panel text-ink-strong">{runTitle(run)}</h2>
        {more && <p className="m-0 text-body as-written text-ink-2">{more}</p>}
        <RunStats totals={totals} />
        <div>
          <RunChain run={run} />
          <RunFindings totals={totals} />
          <RunModels run={run} />
          {verification?.status && (
            <KeyValue name="Checks">
              <Lamp state={look(verification.status).lamp} decorative />
              {begun(look(verification.status).word)}
              {verification.command && (
                <span className="mono-code wrap-anywhere text-muted-foreground">
                  <CommandWords text={verification.command} />
                </span>
              )}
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
      <Section title="How it runs">
        {settings.profile && (
          <KeyValue name="Profile">
            {settings.profile.name}
            {settings.profile.overridden.length > 0 && <span className="mono-meta text-muted-foreground">with its own {listed(settings.profile.overridden)}</span>}
          </KeyValue>
        )}
        <KeyValue name="Time limit">{settings.timeout ? `${minutesOf(settings.timeout)} min` : "Each model's own"}</KeyValue>
        {settings.max_parallel !== null && <KeyValue name="At once">{settings.max_parallel === 1 ? 'One task' : `${settings.max_parallel} tasks`}</KeyValue>}
        {settings.qa_threshold && <KeyValue name="Sent back">For findings from {settings.qa_threshold} up</KeyValue>}
        {settings.final_qa && (
          <KeyValue name="Final review">
            <Model spec={settings.final_qa} />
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
  if (run.tasks.length < 2) return null
  const path = runModel.criticalPath(run, { now })
  if (path.ids.length < 2) return null
  const waits = new Map(path.waits.map((w) => [w.to, w.seconds]))
  return (
    <Section title={path.mode === 'exec' ? 'Critical path' : 'Critical path, as planned'} aside={<span className="mono-meta">{path.ids.length} tasks</span>}>
      <ol aria-label="The critical path" className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0">
        {path.ids.map((id, i) => (
          <li key={id} className="flex items-center gap-1.5">
            {i > 0 && (
              <span className="mono-meta text-muted-foreground" aria-hidden={!waits.has(id)}>
                {waits.has(id) ? `→ waited ${runModel.fmtDur(waits.get(id)!)} →` : '→'}
              </span>
            )}
            <WordKey onClick={() => onOpenTask(id)} aria-label={`Open ${id} in the Task tab`} className="mono-code">
              {id}
            </WordKey>
          </li>
        ))}
      </ol>
    </Section>
  )
}

function FinalReview({ run, name, outdated, mergedSince }: { run: RunDetail; name: string; outdated: boolean | null; mergedSince: string[] }) {
  const [detail] = useRead(reviewPath(run.key, name), FinalReviewDetail, run.final_review)
  const open = useOpenDiff(run.key)
  const openConversation = useOpenConversation(run.key)
  const review = detail.value
  if (!review) return <Reading small what="the review" error={detail.error} />
  const state = reviewLook(review)
  const { screens, wanted } = screensOfReview(run.key, name, review)
  const unseen = unseenOf(review)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="text-[13px] text-ink-strong">{begun(state.word)}</span>
        <Model spec={review.spec} />
        {review.threshold && <span className="mono-meta text-muted-foreground">{review.threshold} blocks</span>}
        {review.duration_s !== null && <span className="mono-meta text-muted-foreground">{duration(review.duration_s)}</span>}
        {review.execution && (
          <WordKey onClick={() => review.execution && openConversation(null, review.execution)} aria-label="Conversation of the final reviewer" className="mono-meta">
            Conversation
          </WordKey>
        )}
      </div>
      {outdated && (
        <span className="mono-meta text-warn-ink">
          Outdated{mergedSince.length ? `: ${mergedSince.join(', ')} merged since` : ''}
        </span>
      )}
      {review.findings ? (
        <FindingList whole findings={review.findings} onOpen={(index) => open(diffURL.review(run.key, name), `${review.execution ?? 'final'}:${index}`)} />
      ) : null}
      <Looked folder={projectIn(run, unseen?.repo)} screens={[...screens, ...wanted]} unseen={unseen} about={aboutPictures(review, placesOfReview(review))} />
    </div>
  )
}

// ---- Prompts

function PromptsTab({ run, task }: { run: RunDetail; task: Task }) {
  const home = homeOf(run, task)
  const [detail] = useRead(`/api/runs/${home.run}/tasks/${enc(home.task)}`, TaskDetail, task)
  return (
    <div data-slot="inspector-prompts" className="flex flex-col">
      <Section title="The task's prompt">
        {detail.value?.texts.prompt ? <PromptText text={detail.value.texts.prompt} /> : detail.loading ? <Reading small what="the prompt" /> : <span className="mono-meta text-muted-foreground">None.</span>}
      </Section>
      {task.executions
        .filter((step) => step.role !== 'task')
        .map((step) => (
          <StepPrompt key={step.id} run={home.run} task={task} step={step} />
        ))}
    </div>
  )
}

function StepPrompt({ run, task, step }: { run: string; task: Task; step: Execution }) {
  const [open, setOpen] = useState(false)
  const title = `${step.shadow ? 'Second review' : (ROLE[step.role] ?? step.role)}${step.attempt ? ` of ${ofTheWhole(step, task) ? 'the whole' : `try ${step.attempt}`}` : ''}`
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

function StepPromptText({ run, step }: { run: string; step: Execution }) {
  const [detail] = useRead(`/api/runs/${run}/executions/${enc(step.id)}`, ExecutionDetail, step)
  if (!detail.value) return <Reading small what="the prompt" error={detail.error} className="mt-1" />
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
