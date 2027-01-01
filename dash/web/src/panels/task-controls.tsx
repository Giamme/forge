// Task: what the picked task is about and what to do with it, in the order one asks. What happened, in a sentence; the
// ways on when it stopped; what its last review found, each finding a way into the diff; its tries, with what each agent
// said. Folded under it are what it was asked to do and how forge runs it, which is changed there: the findings that
// send it back, its retries, its next model, its agents and skills. Each change asks first. With no task picked it is the
// one that asks something, broke or is at work, else the run itself.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Clamp } from '@/components/clamp'
import { Fold } from '@/components/fold'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { PathWords } from '@/components/forge/path-words'
import { Severity } from '@/components/forge/severity'
import { KeyValue } from '@/components/key-value'
import { Said } from '@/components/said'
import { Reading, Say } from '@/components/say'
import { WordKey } from '@/components/word-key'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { askKey, askOf, questionOf } from '@/lib/asks'
import type { CommandRequest } from '@/lib/commands'
import {
  blocking,
  countOf,
  LEVELS,
  list,
  modelLabel,
  ROLE_LABEL,
  roleAgent,
  ROLES,
  runLevel,
  skillLines,
  skillOf,
  taskLevel,
  useAgentList,
  usePlanControls,
  type Level,
  type Role,
} from '@/lib/controls'
import { diffURL } from '@/lib/diff'
import { aboutRun, aboutTask } from '@/lib/extension-pieces'
import {
  beyondGoal,
  filesText,
  GroupDetail,
  SkillNames,
  TaskDetail,
  type Answered,
  type Controls,
  type Finding,
  type PlanGroup,
  type RunDetail,
  type Task,
} from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useRead, useRun } from '@/lib/live'
import { aboutPictures, groupPath, pictured, placesOf, placesOfGroup, screensOf, screensOfGroup, seenWith, unseenIn, unseenOf } from '@/lib/looks'
import { nextOf } from '@/lib/next'
import { findTask, homeOf, ownName, partsOf, wholeOf } from '@/lib/parts'
import { said, sureWord } from '@/lib/results'
import { projectIn, projectOf } from '@/lib/run-repos'
import { totalsOf } from '@/lib/runtotals'
import { runTitle } from '@/lib/runview'
import { useSettled } from '@/lib/settled'
import { isDone, taskLook } from '@/lib/status'
import { lastReview, storyOf, taskToShow, triesOf, type Try } from '@/lib/task-story'
import { nowText, partsNow, taskTime, type NowText } from '@/lib/tasknow'
import { clock, duration, useNow } from '@/lib/time'
import { atWork, capital } from '@/lib/transcript'
import { cn } from '@/lib/utils'
import { begun, ended, listed, saysMore, upper } from '@/lib/words'
import { useAddress, useCommands, useOpenConversation, usePickToDraw, useSelection } from '@/workbench/context'
import { PieceKeys } from '@/workbench/Pieces'
import { PieceSections } from '@/workbench/PieceSections'
import { usePlaced } from '@/workbench/use-pieces'
import { Bank, Labelled, SetField, Spec, Why } from './controls-parts'
import { OneModel } from './one-model'
import { RunChain } from './chain-parts'
import { Looked, RunLookTiles } from './looks'
import { NobodyLooked } from './nobody-looked'
import { FindingCounts, RunModels, RunStats, RunVerdicts } from './run-facts'
import { TaskAsk } from './task-asks'
import { ExtensionSigns, TaskExtensions } from './task-extensions'
import { TaskLine } from './task-line'
import { TaskWays } from './task-ways'

const enc = encodeURIComponent

export default function TaskControlsPanel() {
  const [picked] = usePickToDraw()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
  // A run of one task is about that one from its first moment to its last, with what came of the run under it.
  const only = run.tasks.length === 1 ? run.tasks[0] : null
  const task = picked.task ? findTask(run, picked.task) : (taskToShow(run) ?? only)
  return (
    <div data-slot="task-controls" className="h-full min-h-0 overflow-auto">
      {task ? (
        <>
          <TaskPage key={`${run.key}:${task.id}`} run={run} task={task} />
          {task.id === only?.id && <RunFacts run={run} />}
        </>
      ) : picked.task ? (
        <Say>{picked.task} is not a task of this run.</Say>
      ) : (
        <RunPage run={run} />
      )}
    </div>
  )
}

// Part is one part of the page: a small title, and what it has to say.
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h3 className="m-0 text-row text-ink">{title}</h3>
      {children}
    </section>
  )
}

const NAME = 72 // characters: the page's header may cut a longer name of a run

// RunPage is the run itself: what was asked for, its numbers and what came of it, and what extensions say of it.
function RunPage({ run }: { run: RunDetail }) {
  const now = useNow(60_000) / 1000
  const totals = totalsOf(run, now)
  const long = runTitle(run).length > NAME
  const more = long ? run.request?.trim() || runTitle(run) : beyondGoal(run)
  const said = more && (
    <Clamp lines={8} className="text-body">
      <Markdown text={more} className="gap-1.5 leading-[1.55] text-ink-2" />
    </Clamp>
  )
  if (!run.tasks.length) return <Say>This run has no task yet: they come with its plan.</Say>
  return (
    <div data-slot="details-run">
      <div className="flex flex-col gap-4 p-3">
        {long ? <Part title="What was asked">{said}</Part> : said}
        <RunLooks run={run} />
        <RunStats totals={totals} />
        <div>
          <RunChain run={run} />
          <RunVerdicts run={run} />
          <FindingCounts totals={totals} />
          <RunModels run={run} />
        </div>
        <p className="m-0 mono-meta text-muted-foreground">Pick a task to see what happened to it.</p>
      </div>
      <PieceSections slot="run.sections" context={aboutRun(run)} />
    </div>
  )
}

// RunLooks are the pages of a whole run, and those that nobody saw.
function RunLooks({ run }: { run: RunDetail }) {
  const seen = pictured(run).length > 0
  const unseen = unseenIn(run)
  if (!seen && !unseen.length) return null
  return (
    <Part title="How it looks">
      {seen && <RunLookTiles run={run} />}
      {unseen.map(({ repo, tasks, reason, offer }) => (
        <NobodyLooked key={`${repo} ${reason} ${offer}`} folder={projectIn(run, repo)} tasks={tasks} reason={reason} />
      ))}
    </Part>
  )
}

// RunFacts is what there is to say of a run beside its only task: the runs around it, its checks and its final review, and
// what extensions say of it.
function RunFacts({ run }: { run: RunDetail }) {
  return (
    <div data-slot="run-facts">
      <div className="px-3 pb-3 empty:hidden">
        <RunChain run={run} />
        <RunVerdicts run={run} />
      </div>
      <PieceSections slot="run.sections" context={aboutRun(run)} />
    </div>
  )
}

type Change = (request: CommandRequest, title: string, text: string, action?: string, done?: () => void) => void

function TaskPage({ run, task }: { run: RunDetail; task: Task }) {
  const busy = atWork(task)
  const now = useNow(busy || task.splitting ? 1000 : 3_600_000) / 1000
  const commands = useCommands()
  const [, selection] = useSelection()
  const placed = usePlaced('task.actions', aboutTask(projectOf(run, task.id), run.key, task))
  const home = homeOf(run, task)
  const [read] = useRead(`/api/runs/${enc(home.run)}/tasks/${enc(home.task)}`, TaskDetail, task)
  const detail = read.value
  const group = seenWith(run, task)
  const [together] = useRead(group ? groupPath(run.key, group.id) : null, GroupDetail, group)
  const [settings, again] = usePlanControls(run, home.run)
  const controls = settings.value
  const whole = wholeOf(task.id)
  const parts = partsOf(task)
  // How it looks and what its review found stand over its tries, and an answer in them: all of it comes together, so that
  // nothing moves.
  const waits = !!task.screens || task.trail.some((entry) => entry.verdict) || task.attempts?.some((one) => one.status === 'NEEDS_INPUT')
  const settled = useSettled((!waits || !!detail || !!read.error) && (!group || !!together.value || !!together.error))
  const state = taskLook(task)
  const tries = triesOf(task, now)
  const time = taskTime(task, now)
  const found = lastReview(detail, task)
  const done = isDone(task.status)
  // forge keeps what a try changed as it goes to its review. One with nothing to change left nothing to see.
  const changed = done ? task.status !== 'NOCHANGES' && !task.unchanged : task.trail.some((entry) => entry.verdict) || tries.some((one) => one.qa)
  const removed = controls?.removed
  const see = (finding: string | null = null, url = diffURL.task(home.run, home.task)) => {
    selection.pickDiff({ run: run.key, url, finding })
    commands.openRun(run.key, 'changes')
  }
  return (
    <div className="flex flex-col gap-4 p-3">
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          {whole && (
            <p className="m-0 mono-meta text-muted-foreground">
              A part of{' '}
              <WordKey onClick={() => selection.pickTask(whole, run.key)} className="mono-meta">
                {whole}
              </WordKey>
            </p>
          )}
          <div className="flex min-w-0 items-center gap-2">
            <Lamp of={task.id} state={state.lamp} label={state.word} />
            <h2 className="m-0 min-w-0 flex-1 truncate font-mono text-panel text-ink-strong">{ownName(task.id)}</h2>
            {time !== null && (
              <span title="How long agents worked on it" className="flex-none mono-meta text-muted-foreground">
                {duration(time)}
              </span>
            )}
          </div>
          {saysMore(ownName(task.id), task.title) && <p className="m-0 text-body text-ink">{task.title}</p>}
        </div>
        <Told run={run} task={task} now={now}>
          {!done && !busy && changed && <WordKey onClick={() => see()}>See its changes</WordKey>}
        </Told>
        <TaskWays run={run} task={task} onDone={again} />
        <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
          {busy && (
            <Button size="sm" variant="outline" onClick={() => commands.openPanel('session')}>
              Follow its session
            </Button>
          )}
          {(done || busy) && changed && (
            <Button size="sm" variant="outline" onClick={() => see()}>
              See its changes
            </Button>
          )}
          <PieceKeys placed={placed} look="words" className="flex flex-wrap" />
        </div>
      </div>
      {parts.length > 0 && (
        <Part title="Its parts">
          <ul className="m-0 -mx-1.5 flex list-none flex-col p-0">
            {parts.map((part) => (
              <li key={part.id}>
                <TaskLine task={part} all={parts} now={now} onOpen={() => selection.pickTask(part.id, run.key)} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {task.summary?.text && <p className="m-0 text-body text-ink-2">{task.summary.text}</p>}
      {settled && (
        <>
          {detail && <Looks run={run} task={task} home={home} detail={detail} group={group && together.value && { ...group, detail: together.value }} />}
          {found && (
            <Part title={found.title}>
              <Findings
                findings={found.review.findings ?? []}
                onOpen={(i) => see(`${found.review.execution ?? found.review.kind}:${i}`, found.review.execution ? diffURL.execution(home.run, found.review.execution) : undefined)}
              />
            </Part>
          )}
          {tries.length > 0 && (
            <Part title={tries.filter((t) => t.n !== null).length !== 1 ? 'Its tries' : parts.length ? 'Its parts together' : 'Its one try'}>
              <Tries run={run.key} task={task.id} tries={tries} answers={detail?.answers ?? []} />
            </Part>
          )}
          <div className="flex flex-col gap-1">
            <Fold name="task-asked" title="What it was asked to do" first={!tries.length}>
              <Asked task={task} worksWith={controls?.extensions?.tasks[home.task]?.length ? <ExtensionSigns all={controls.extensions} task={home.task} className="font-sans text-[13px] text-ink-2" /> : null} />
            </Fold>
            {controls?.tasks[home.task] && !removed && !done && (
              <Fold name="task-runs" title="How forge runs it">
                <Settings controls={controls} run={run} task={task} at={home.task} again={again} />
              </Fold>
            )}
          </div>
        </>
      )}
    </div>
  )
}

interface LooksProps {
  run: RunDetail
  task: Task
  home: { run: string; task: string }
  detail: TaskDetail
  group?: PlanGroup & { detail: GroupDetail } // whose one review looked at its pages, with the work of the others in them
}

// Looks are the task's pages, in the pictures that forge took of them, and what is to be said of those. One without a review
// of its own has those that the review of its group was given.
function Looks({ run, task, home, detail, group }: LooksProps) {
  const own = screensOf(`/api/runs/${enc(home.run)}/tasks/${enc(home.task)}`, detail)
  const about = aboutPictures(detail, placesOf(run, task), !!task.screens?.taking)
  const shared = own.screens.length ? undefined : group
  const { screens, wanted } = shared ? screensOfGroup(run.key, shared, shared.detail) : own
  const unseen = unseenOf(shared?.detail ?? detail)
  if (shared) about.push(...aboutPictures(shared.detail, placesOfGroup(shared)))
  if (!screens.length && !about.length && !unseen) return null
  return (
    <Part title="How it looks">
      {shared && screens.length > 0 && <p className="m-0 text-body text-ink-2">{`One review looked at the work of ${listed(shared.members ?? [])} together.`}</p>}
      <Looked folder={projectOf(run, task.id)} screens={[...screens, ...wanted]} unseen={unseen} tasks={shared?.members ?? undefined} about={about} />
    </Part>
  )
}

// Told is what happened, or the form that answers what the task asks. The run page has the first such form under its
// stages, and one of it is enough.
function Told({ run, task, now, children }: { run: RunDetail; task: Task; now: number; children: ReactNode }) {
  const [area, shown] = useAddress().path
  const [sent, setSent] = useState<string | null>(null)
  const asked = askKey(run, task)
  const asks = ['NEEDS_INPUT', 'NEEDS_DECISION', 'AWAITING', 'EXTERNAL'].includes(task.status)
  if (asks && sent !== asked) {
    const above = area === 'runs' && shown === run.key && nextOf(run, now)?.ask === task.id
    if (!above) return <TaskAsk run={run} task={task} onSent={() => setSent(asked)} small={null} bare />
    return (
      <p className="m-0 text-body text-ink-2">
        {ended(askOf(task).title)} <span className="text-muted-foreground">Answer it at the top of the page.</span>
      </p>
    )
  }
  if (asks) return <p className="m-0 text-body text-ink-2">It has your answer.</p>
  const step = nowText(task, now, run.tasks)
  // Between the end of its agent and the start of its reviewer it runs, and nothing says what. A planner that splits it
  // has a sentence, as nobody has seen one at work before.
  if ((step.tone === 'live' || (task.status === 'RUNNING' && !task.waiting)) && !task.splitting && !partsNow(task)) return <Step step={step} />
  const story = storyOf(task, now, run.tasks, run.kind === 'solo')
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 text-body text-pretty text-ink-2">
        {story.text} {children}
      </p>
      {story.words && <p className="m-0 mono-code break-words whitespace-pre-wrap text-ink-2">{story.words}</p>}
    </div>
  )
}

// Step is what its agent does now. It has one line, however long the command behind it is: a step lasts seconds, and the
// page under it stands still from one to the next.
function Step({ step }: { step: NowText }) {
  return (
    <>
      <p title={step.code} className="m-0 flex min-w-0 items-baseline gap-1.5 text-body text-ink">
        <span className="flex-none">{step.text}</span>
        {step.detail && <span className={cn('mono-meta text-muted-foreground', step.code ? 'flex-none' : 'min-w-0 truncate')}>{step.detail}</span>}
        {step.code && <span className="min-w-0 truncate mono-code text-ink-2">{step.code}</span>}
      </p>
      {step.quiet && <p className="m-0 text-body text-warn-ink">Its log is {step.quiet}.</p>}
    </>
  )
}

const MOST = 6 // findings shown at once: a review with more has its worst first
const RANK: Record<string, 0 | 1 | 2 | 3> = { P0: 0, P1: 1, P2: 2, P3: 3 }

function Findings({ findings, onOpen }: { findings: Finding[]; onOpen: (index: number) => void }) {
  const [all, setAll] = useState(false)
  const sorted = findings.map((finding, i) => ({ finding, i })).sort((a, b) => RANK[a.finding.severity ?? 'P3'] - RANK[b.finding.severity ?? 'P3'])
  const shown = all ? sorted : sorted.slice(0, MOST)
  return (
    <>
      <ul className="m-0 -mx-1 flex list-none flex-col p-0">
        {shown.map(({ finding, i }) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => onOpen(i)}
              title="Show it in the diff"
              className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-small border-0 bg-transparent px-1 py-1 text-left hover:bg-module-2 focus-visible:-outline-offset-2"
            >
              <Severity p={finding.severity ? RANK[finding.severity] : null} className="flex-none" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-3 text-body text-ink">
                  <Said text={said(finding)} />
                </span>
                {finding.location && <span className="truncate mono-code text-muted-foreground">{finding.location}</span>}
                {finding.status === 'DECISION' && <span className="mono-meta text-muted-foreground">{upper(sureWord(finding.status))}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {sorted.length > MOST && (
        <Button size="sm" variant="ghost" className="-ml-2 self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${sorted.length}`}
        </Button>
      )}
    </>
  )
}

const SESSION = 'Its session'

function Tries({ run, task, tries, answers }: { run: string; task: string; tries: Try[]; answers: Answered[] }) {
  const open = useOpenConversation(run)
  const read = (name: string, id: string | null, label: string) =>
    id && (
      <WordKey aria-label={label} onClick={() => open(task, id)} className="mono-meta">
        {name}
      </WordKey>
    )
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {tries.map((one) => (
        <li key={one.key} data-slot="try" className="flex min-w-0 items-start gap-2">
          <Lamp state={one.lamp} decorative className="mt-[6px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2 text-[13px] leading-5">
              <span className="min-w-0 truncate text-ink">
                {capital(one.name)} {one.words}
                {one.findings > 0 && <span className="text-muted-foreground">, {one.findings === 1 ? '1 finding' : `${one.findings} findings`}</span>}
              </span>
              <span className="ml-auto flex-none mono-meta text-muted-foreground">{one.time ? duration(one.time) : ''}</span>
            </div>
            {one.repair && <p className="m-0 text-pretty text-body text-ink-2">{one.repair}</p>}
            {answers.map((answered, i) => answered.attempt === one.n && <Reply key={i} task={task} of={answered} />)}
            {/* Its model is known a moment after the try began: the keys stand still before it. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
              {read(SESSION, one.dwarf, `Its session, ${one.name}`) || (one.lamp === 'amber' && <span aria-hidden className="invisible mono-meta">{SESSION}</span>)}
              {read('Its review', one.qa, `Its review, ${one.name}`)}
              {one.spec && (
                <span className="ml-auto flex">
                  <Spec spec={one.spec} />
                </span>
              )}
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}

// Reply is what a try asked and what the person answered. Of one question its sentence is enough: the rest of the message
// is in the try's session.
function Reply({ task, of }: { task: string; of: Answered }) {
  const { title, body } = questionOf({ id: task, needs_input: of.question })
  const one = /\?\W*$/.test(title)
  return (
    <Clamp lines={6} className="text-body">
      {one || !body ? <p className="m-0 text-pretty text-ink-2">{title}</p> : <Markdown text={body} className="gap-1.5 text-ink-2" />}
      <p className="m-0 text-pretty wrap-anywhere whitespace-pre-wrap text-ink">
        <span className="text-muted-foreground">You answered: </span>
        {of.answer}
      </p>
    </Clamp>
  )
}

// Asked is what the plan gave the task: its goal and how to tell that it is met, its files and what it comes after.
function Asked({ task, worksWith }: { task: Task; worksWith: ReactNode }) {
  const { goal, criteria } = task.header
  return (
    <div className="flex flex-col gap-2.5">
      {goal && goal.trim() !== task.title && <Markdown text={goal} className="gap-1.5 text-body text-ink-2" />}
      {criteria && (
        <div className="flex flex-col gap-1">
          <span className="mono-meta text-muted-foreground">It is done when</span>
          <Markdown text={criteria} className="gap-1.5 text-body text-ink-2" />
        </div>
      )}
      <div>
        {task.repo && (
          <KeyValue name="Repository">
            <span className="mono-code wrap-anywhere text-ink-2">{task.repo}</span>
          </KeyValue>
        )}
        {task.files.length > 0 && (
          <KeyValue name="Files">
            {filesText(task.files, task.repo) ?? <span className="mono-code wrap-anywhere text-ink-2"><PathWords text={task.files.join(', ')} /></span>}
          </KeyValue>
        )}
        {task.deps.length > 0 && (
          <KeyValue name="Comes after">
            <span className="mono-code wrap-anywhere text-ink-2">{task.deps.map(ownName).join(', ')}</span>
          </KeyValue>
        )}
        {worksWith && <KeyValue name="Works with">{worksWith}</KeyValue>}
        {task.difficulty && <KeyValue name="Difficulty">{begun(task.difficulty)}</KeyValue>}
        {task.branch && (
          <KeyValue name="Branch">
            <span className="mono-code wrap-anywhere text-ink-2"><PathWords text={task.branch} /></span>
          </KeyValue>
        )}
        {task.merged_at && <KeyValue name="Merged">{clock(task.merged_at)}</KeyValue>}
      </div>
    </div>
  )
}

function Settings({ again, ...of }: Omit<PartProps, 'change'> & { again: () => void }) {
  const ask = useAsk()
  const change: Change = (request, title, text, action = 'Apply', done) =>
    ask({
      title,
      text,
      action,
      request,
      closeOnDone: true,
      onDone: () => {
        done?.()
        again()
      },
    })
  const props = { ...of, change }
  return (
    <div className="flex flex-col gap-3.5">
      <Pin {...props} />
      <Threshold {...props} />
      <Budget {...props} />
      <Agents {...props} />
      <Skills {...props} />
      <Extensions {...props} again={again} />
    </div>
  )
}

interface PartProps {
  controls: Controls // of the plan that has the task
  run: RunDetail
  task: Task
  at: string // the task's id in that plan
  change: Change
}

function Threshold({ controls, run, task, at, change }: PartProps) {
  const { level, own } = taskLevel(controls, at)
  const ofRun = runLevel(controls).level
  const pick = (next: Level | 'inherit') => {
    const request: CommandRequest = { kind: 'control.set', run: run.key, key: 'qa-threshold', value: next, task: task.id }
    if (next === 'inherit') {
      change(request, `Let ${task.id} follow the run (${ofRun === 'P0' ? 'only P0' : `${ofRun} and worse`})?`, `${list(blocking(ofRun))} findings send it back. It counts from its next try.`)
      return
    }
    change(request, `Send ${task.id} back for ${next === 'P0' ? 'only P0' : `${next} and worse`}?`, `${list(blocking(next))} findings send it back, whatever the run says. It counts from its next try.`)
  }
  return (
    <Labelled label="Findings that send it back">
      <div className="flex flex-wrap items-center gap-2">
        <Bank
          label={`Findings that send ${task.id} back`}
          value={own ? level : 'inherit'}
          onPick={pick}
          choices={[{ value: 'inherit', text: "The run's", title: `${ofRun} and worse` }, ...LEVELS.map((l) => ({ value: l, text: l, title: l === 'P0' ? 'Only P0' : `${l} and worse` }))]}
        />
        <span className="mono-meta text-muted-foreground">{level === 'P0' ? 'only P0' : `${level} and worse`}</span>
      </div>
    </Labelled>
  )
}

function Budget({ controls, run, task, at, change }: PartProps) {
  const own = controls.tasks[at]?.retry_budget ?? null
  const used = controls.tasks[at]?.retries_used ?? 0
  const effective = own ?? controls.run.retry_budget
  const notLive = !controls.live
  const set = (value: string, title: string, done?: () => void) =>
    change({ kind: 'control.set', run: run.key, key: 'retry-budget', value, task: task.id }, title, 'It counts from the next time forge decides on a retry.', 'Apply', done)
  return (
    <div className="flex flex-col gap-1">
      <SetField
        id={`ctl-${run.key}-${task.id}-budget`}
        label="Retries by itself"
        width="w-12"
        value={own === null ? '' : String(own)}
        placeholder={controls.run.retry_budget === null ? '—' : String(controls.run.retry_budget)}
        disabled={notLive}
        title={notLive ? 'Only while the run is at work' : undefined}
        check={countOf}
        onSet={(n, done) => set(n, `Give ${task.id} ${n} ${n === '1' ? 'retry' : 'retries'}?`, done)}
        extra={
          own !== null && !notLive ? (
            <Button size="sm" variant="ghost" title="As many as the run gives each task" onClick={() => set('inherit', `Let ${task.id} have the retries the run gives?`)}>
              Use the run's
            </Button>
          ) : null
        }
      />
      <Why>
        {effective === null ? `${used} used, with no limit` : `${used} of ${effective} used`}
        {own === null && effective !== null ? ', as the run gives each task' : ''}.{notLive ? ' It changes only while the run is at work.' : ''}
      </Why>
    </div>
  )
}

function Pin({ controls, run, task, at, change }: PartProps) {
  const info = controls.tasks[at]
  const [spec, setSpec] = useKept(`ctl-${run.key}-${task.id}-pin`, '')
  if (info?.pin) {
    return (
      <Labelled label="Model of its next try">
        <div className="flex flex-wrap items-center gap-2">
          <Spec spec={info.pin} />
          <span className="mono-meta text-muted-foreground">{modelLabel(controls, info.pin) ?? ''}</span>
          <span className="flex-1" />
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              change({ kind: 'control.unpin', run: run.key, task: task.id }, `Let forge choose ${task.id}'s next model?`, 'It takes a stronger one after failed reviews.', 'Let it choose')
            }
          >
            Let forge choose
          </Button>
        </div>
      </Labelled>
    )
  }
  const runs = spec && modelLabel(controls, spec)
  return (
    <div className="flex flex-col gap-1">
      <Labelled label="Model of its next try">
        <div className="flex flex-wrap items-center gap-1.5">
          <OneModel what={`${task.id}'s next try`} value={spec} onChange={setSpec}>
            {info?.escalation_next ? <Spec spec={info.escalation_next} /> : 'forge chooses'}
          </OneModel>
          {spec && (
            <Button
              size="sm"
              onClick={() =>
                change(
                  { kind: 'control.pin', run: run.key, task: task.id, spec },
                  `Use ${spec} for ${task.id}'s next try?`,
                  `${runs ? `${spec} runs ${runs}. ` : ''}A try that only goes on with its review keeps its model.`,
                  'Use it',
                  () => setSpec(''),
                )
              }
            >
              Use it
            </Button>
          )}
        </div>
      </Labelled>
      {!spec && <Why>{info?.escalation_next ? 'forge would take this one.' : 'It takes a stronger one after failed reviews.'}</Why>}
    </div>
  )
}

function Agents(props: PartProps) {
  const listing = useAgentList(props.run.key)
  const agents = listing.value?.agents ?? []
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-3">
        {ROLES.map((role) => (
          <AgentPicker key={role} {...props} role={role} agents={agents} />
        ))}
      </div>
      {listing.error && <Why>The agents could not be listed: {listing.error}.</Why>}
    </div>
  )
}

function AgentPicker({
  controls,
  run,
  task,
  at,
  role,
  agents,
  change,
}: PartProps & { role: Role; agents: { name: string; roles?: string[]; error?: string | null; check?: { errors: string[] } }[] }) {
  const state = roleAgent(controls, at, role)
  const value = state.own ? (state.agent ?? 'none') : 'inherit'
  const offered = agents.filter((a) => !a.roles?.length || a.roles.includes(role))
  const field = `ctl-${run.key}-${task.id}-agent-${role}`
  const pick = (next: string) => {
    if (next === value) return
    const who = `${task.id}'s ${ROLE_LABEL[role]}`
    const title =
      next === 'inherit'
        ? `Give ${who} the plan's agent (${state.plan ?? 'none'})?`
        : next === 'none'
          ? `Run ${who} without an agent?`
          : `Run ${who} with agent ${next}?`
    change({ kind: 'control.agent', run: run.key, task: task.id, agent: next, role }, title, 'It counts from its next try.')
  }
  return (
    <Labelled label={role === 'dwarf' ? 'Agent of its dwarf' : 'Agent of its reviewer'} htmlFor={field}>
      <NativeSelect id={field} size="sm" value={value} onChange={(event) => pick(event.target.value)}>
        <NativeSelectOption value="inherit">The plan's ({state.plan ?? 'none'})</NativeSelectOption>
        <NativeSelectOption value="none">None</NativeSelectOption>
        {value !== 'inherit' && value !== 'none' && !offered.some((a) => a.name === value) && (
          <NativeSelectOption value={value}>{value} (kept in the plan)</NativeSelectOption>
        )}
        {offered.map((a) => {
          const errors = a.error ? [a.error] : (a.check?.errors ?? [])
          return (
            <NativeSelectOption key={a.name} value={a.name} disabled={errors.length > 0} title={errors[0]}>
              {a.name}
              {errors.length ? ' (has errors)' : ''}
            </NativeSelectOption>
          )
        })}
      </NativeSelect>
    </Labelled>
  )
}

const ROLE_CHOICES: { value: '' | Role; text: string }[] = [
  { value: '', text: 'Both' },
  { value: 'dwarf', text: 'The dwarf' },
  { value: 'qa', text: 'The reviewer' },
]

function Extensions({ controls, run, task, at, again }: PartProps & { again: () => void }) {
  if (!controls.extensions) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-small text-muted-foreground">Its extensions</span>
      <TaskExtensions all={controls.extensions} run={run.key} task={task.id} at={at} onChanged={again} />
    </div>
  )
}

function Skills({ controls, run, task, at, change }: PartProps) {
  const lines = skillLines(controls, at)
  const field = `ctl-${run.key}-${task.id}-skill`
  const [adding, setAdding] = useKept(`${field}:open`, false)
  const [name, setName] = useKept(field, '')
  const [role, setRole] = useKept<'' | Role>(`${field}:role`, '')
  const [error, setError] = useState<string | null>(null)
  const [catalogue] = useRead(adding ? '/api/skills' : null, SkillNames)
  const send = (what: 'force' | 'block') => {
    const skill = skillOf(name)
    if (!skill.ok) return setError(skill.error)
    setError(null)
    const who = role ? `${task.id}'s ${ROLE_LABEL[role]}` : task.id
    change(
      { kind: 'control.skills', run: run.key, task: task.id, [what]: [skill.value], ...(role ? { role } : {}) },
      what === 'force' ? `Load ${skill.value} for ${who}?` : `Keep ${skill.value} away from ${who}?`,
      what === 'force'
        ? "Its next try loads the skill with its agent's. One that is left out stays out."
        : 'Its next try does not load it, even where its harness would on its own.',
      what === 'force' ? 'Load it' : 'Leave it out',
      () => {
        setName('')
        setAdding(false)
      },
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send('force')
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-small text-muted-foreground">Its skills</span>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label={`Skills for ${task.id}`}>
        {lines.map((line) => (
          <li
            key={line.text}
            className={`inline-flex items-center gap-1 rounded-small border border-rule-2 bg-module-2 py-px pr-0.5 pl-1.5 mono-code ${line.sign === '+' ? 'text-add-ink' : 'text-del-ink'}`}
          >
            <span>
              {line.sign === '+' ? '+' : '−'} {line.name}
            </span>
            {line.role && <span className="text-muted-foreground">{ROLE_LABEL[line.role]}</span>}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Drop ${line.text}`}
              title={`Drop this line: ${line.text}`}
              onClick={() =>
                change(
                  { kind: 'control.skills', run: run.key, task: task.id, drop: [line.name], ...(line.role ? { role: line.role } : {}) },
                  `Drop the line ${line.text} from ${task.id}?`,
                  "Its next try loads its agent's skills as they are, for this one.",
                  'Drop',
                )
              }
            >
              ×
            </Button>
          </li>
        ))}
        {!adding && (
          <li>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              Add a skill
            </Button>
          </li>
        )}
      </ul>
      {lines.length === 0 && !adding && <Why>None of its own: each agent loads the skills it has.</Why>}
      {adding && (
        <form className="flex flex-wrap items-end gap-1.5" onSubmit={submit} noValidate aria-label={`A skill for ${task.id}`}>
          <Labelled label="Skill" htmlFor={field}>
            <Input
              id={field}
              code
              size="sm"
              className="w-40"
              placeholder="e.g. pdf"
              list={`${field}-names`}
              value={name}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
            />
          </Labelled>
          <datalist id={`${field}-names`}>
            {[...new Set((catalogue.value?.skills ?? []).map((s) => s.name))].sort().map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <Labelled label="For" htmlFor={`${field}-role`}>
            <NativeSelect id={`${field}-role`} size="sm" value={role} onChange={(event) => setRole(event.target.value as '' | Role)}>
              {ROLE_CHOICES.map((c) => (
                <NativeSelectOption key={c.value} value={c.value}>
                  {c.text}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Labelled>
          <Button type="submit" size="sm" disabled={!name.trim()}>
            Load it
          </Button>
          <Button size="sm" variant="outline" disabled={!name.trim()} onClick={() => send('block')}>
            Leave it out
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      )}
      <FieldError>{error}</FieldError>
    </div>
  )
}
