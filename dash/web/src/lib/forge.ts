// forge's data as the app reads it: forge-ui's JSON API (ui/docs/api.md), through the app's /api/
// proxy. Each answer the panels use has a shape here, which is both its TypeScript type and its check
// (lib/shape.ts). Only the fields a panel reads are named: forge's answers carry many more, and the
// contract test (forge.contract.test.ts) runs these shapes against forge-ui's demo runs, so a field
// forge renames or retypes fails a test before it blanks a panel.
import { CallFailure } from './failure'
import { arr, bool, int, type Infer, lazy, literal, nullable, num, obj, type ObjectOf, oneOf, optional, rec, type Shape, str, union, unknown } from './shape'

const severity = literal('P0', 'P1', 'P2', 'P3')

// FindingsSummary: CONFIRMED findings by severity, and the worst.
export const FindingsSummary = obj('FindingsSummary', {
  P0: int,
  P1: int,
  P2: int,
  P3: int,
  unlabelled: int,
  plausible: int,
  decision: optional(int), // left for the person who asked; a forge from before it has none
  confirmed: int,
  worst: nullable(severity),
})
export type FindingsSummary = Infer<typeof FindingsSummary>

export const Finding = obj('Finding', {
  severity: nullable(severity),
  status: literal('CONFIRMED', 'PLAUSIBLE', 'UNSTATED', 'DECISION'),
  location: nullable(str),
  line: nullable(int),
  summary: str,
  facts: nullable(obj('facts', { reach: nullable(str), origin: nullable(str), evidence: nullable(str) })),
  text: str,
})
export type Finding = Infer<typeof Finding>

const TaskStatusEntry = obj('task status', {
  id: str,
  status: str,
  difficulty: nullable(str),
  title: str,
  accepted: bool,
  repo: optional(str), // where it works, in a run of several repositories
})

// The branch that has all of a run's work. at: forge took it in then. remote: the branch is a server's, as origin/main, and
// the user's own does not have the work yet.
const Landed = obj('landed', { branch: nullable(str), at: nullable(num), remote: optional(bool) })

// A run may work in several repositories, planned, reviewed and taken in as one: this is one of them. The run calls it by
// its name: what is about one of them alone says so with `repo`, and a path of the whole run begins with it.
const repoFields = {
  name: str,
  path: str,
  changed: bool, // work of the run was accepted there
  landed: optional(Landed), // where its part of the work is
  root: optional(nullable(str)),
  worktree: optional(nullable(str)),
  branch: optional(nullable(str)), // the one the run started from
}
export const RunRepo = obj('repository of a run', repoFields)
export type RunRepo = Infer<typeof RunRepo>

// The parts of the tasks that were split, through every level: an id is the part's path in the run (cart/cart-code), and
// a part comes after the one it is in.
const Decomposition = obj('decomposition', {
  limits: obj('limits', { depth: int, children: int, nodes: int, frozen: bool }),
  split: int,
  subtasks: int,
  statuses: arr(obj('subtask status', { id: str, status: str, title: optional(str) })),
})

// The last time a planner was asked to split a task of the run (forge run split; lib/splits.ts puts it in words).
const RunSplit = obj('split', {
  task: str, // its path in the run
  planner: nullable(str),
  at: num,
  // working, or what came of it: the parts; the task stays one; the planner gave none that forge can use; the task went
  // on meanwhile, or the run said no. Else it was cut off.
  state: literal('working', 'split', 'whole', 'failed', 'refused', 'stopped'),
  waits: nullable(str), // the forge command that its parts wait for
  ended: nullable(num),
  parts: nullable(int),
  text: nullable(str), // why, in a sentence
  words: nullable(str), // the last words of forge itself
  failure: nullable(CallFailure),
})
export type RunSplit = Infer<typeof RunSplit>

// RunOrigin is what started a run: a planning chat of the app's, by its key, and which message of it is the goal; the session
// of an agent; or a person, by hand. terminal is the app's own that it was in, by its id.
export const RunOrigin = oneOf('kind', {
  chat: obj('a chat that started it', { kind: literal('chat'), key: str, title: optional(nullable(str)), message: optional(int) }),
  session: obj('a session that started it', { kind: literal('session'), harness: str, session: optional(str), terminal: optional(str) }),
  hand: obj('a person who started it', { kind: literal('hand'), terminal: optional(str) }),
})
export type RunOrigin = Infer<typeof RunOrigin>

// The fields every run answer has, the list's and the run's own.
const runFields = {
  key: str,
  path: str,
  source: str,
  kind: literal('plan', 'solo'),
  run_id: nullable(str),
  repo: nullable(str),
  repo_root: optional(nullable(str)), // absent from an older forge-ui: group by repo then
  repo_branch: optional(nullable(str)),
  goal: nullable(str),
  updated: nullable(num),
  created: nullable(num),
  task_count: int,
  counts: rec(int),
  verification_status: nullable(str),
  task_statuses: arr(TaskStatusEntry),
  models: arr(str),
  final_review_outdated: nullable(bool),
  removed: optional(nullable(obj('removed', { name: str, since: str, note: str }))),
  parent: optional(obj('parent', { key: str, task: str, run_id: nullable(str), path: str })),
  decomposition: optional(Decomposition),
  approval: optional(literal('waiting', 'failed')), // a plan nothing ran yet: at its approval table, or its planning failed
  // The forge command that works on the run now (run, review, verify, integrate…), also while every task of it waits.
  at_work: optional(obj('at work', { command: str, at: nullable(num) })),
  split: optional(RunSplit),
  worked: optional(nullable(num)), // seconds, of the commands on it that have ended
  repos: optional(arr(RunRepo)), // of a run that works in several, the first of them its repo; absent on every other
  landed: optional(Landed), // of several repositories: once each has its part
  // The last try to take it into this branch came to nothing: conflict, refused, checks, review or moved. Of several
  // repositories: repo is the one that stood in the way, and branches those that were tried.
  not_taken: optional(obj('not taken', { branch: nullable(str), state: str, at: nullable(num), repo: optional(nullable(str)), branches: optional(rec(nullable(str))) })),
  // The run whose work it goes on from, and those that go on from its own (`forge run plan --after`).
  after: optional(nullable(obj('the run before', { key: str, run_id: nullable(str), path: str }))), // run_id is null once it is gone
  followed_by: optional(arr(obj('a run after', { key: str, run_id: nullable(str) }))),
  origin: optional(RunOrigin), // a run of an older forge has none
}

// PlanStage is a part of a goal that is larger than one plan, planned once the part before it is done.
export const PlanStage = obj('stage', { title: str, goal: str })
export type PlanStage = Infer<typeof PlanStage>

export const RunSummary = obj('RunSummary', {
  ...runFields,
  final_review: nullable(str), // the published review's verdict; the run's answer has an object here
})
export type RunSummary = Infer<typeof RunSummary>

export const RunList = obj('run list', { runs: arr(RunSummary) })
export type RunList = Infer<typeof RunList>

const ExecutionModel = obj('execution model', {
  spec: nullable(str),
  alias: nullable(str),
  harness: nullable(str),
  model: nullable(str),
  effort: nullable(str),
  clamped: nullable(str), // the effort asked for, when the harness lowered it
})

export const Execution = obj('Execution', {
  id: str,
  role: str,
  parent: nullable(str),
  attempt: nullable(int),
  shadow: bool,
  state: literal('done', 'running', 'orphaned'),
  started: nullable(num),
  ended: nullable(num),
  duration_s: nullable(num),
  phase: nullable(str),
  phase_started: nullable(num),
  phases: nullable(rec(num)),
  exit_code: nullable(int),
  infra_class: nullable(str),
  timed_out: bool,
  model: nullable(ExecutionModel),
  tokens: nullable(obj('tokens', { input: nullable(int), cached: nullable(int), output: nullable(int) })),
  verdict: nullable(str),
  findings: nullable(FindingsSummary),
  repo: optional(str), // whose checks they are, in a run of several repositories
  purpose: optional(literal('merge')), // it puts a task's finished work together with what merged before it
  // What became of what this reviewer repaired itself: `findings` of them, `files` and `lines` that forge took, or why not.
  // `unread`: too much of it to go in on its word alone, and no other review has read it yet.
  repair: optional(obj('repair', { taken: bool, findings: int, files: nullable(int), lines: nullable(int), why: nullable(str), unread: optional(bool) })),
})
export type Execution = Infer<typeof Execution>

// Where a running task is: its agent's phase and the command it is in (the Now column).
const TaskNow = obj('now', {
  role: nullable(str),
  purpose: optional(literal('merge')),
  execution: nullable(str),
  attempt: nullable(int),
  phase: nullable(str),
  phase_started: nullable(num),
  started: nullable(num),
  last_output_at: optional(nullable(num)),
  call: optional(
    nullable(
      obj('call', { kind: str, command: nullable(str), tool: nullable(str), started: nullable(num), check: nullable(str) }),
    ),
  ),
})
export type TaskNow = Infer<typeof TaskNow>

// Why a task that is not running waits. kind names the reason; the other keys belong to some kinds.
const TaskWaiting = obj('waiting', {
  kind: literal('stale', 'escalation', 'infra', 'deps', 'owner', 'stopping', 'drained', 'brief', 'overlap', 'slot', 'next'),
  command: optional(str), // stale
  attempts: optional(unknown), // escalation
  model: optional(nullable(str)),
  on: optional(arr(str)), // deps, overlap, owner: the tasks whose files its review wants changed (status AWAITING)
  stopped: optional(arr(str)), // deps, owner
  mode: optional(nullable(str)), // stopping
  questions: optional(arr(str)), // brief
  running: optional(unknown), // slot
  max_parallel: optional(unknown),
  scope: optional(str), // infra: the pause's keys
  class: optional(nullable(str)),
  until: optional(nullable(num)),
  exhausted: optional(bool), // infra: no reset time will lift it
  reset_at: optional(nullable(num)),
  needs_you: optional(bool),
  hint: optional(nullable(str)),
  harness: optional(nullable(str)),
})
export type TaskWaiting = Infer<typeof TaskWaiting>

// Why the provider stopped a task (status INFRA); reset_at is when a limit lifts.
const TaskInfra = obj('infra stop', {
  cause: nullable(str), // usage_limit, rate_limit, auth, network… (lib/status INFRA_CAUSES)
  stage: optional(nullable(str)), // whose call it was: dwarf or qa
  harness: nullable(str),
  model: nullable(str),
  reset_at: nullable(num),
  detail: nullable(str),
  needs_you: bool, // no time will lift it: forge waits for a person
  hint: nullable(str), // what to do then
})
export type TaskInfra = Infer<typeof TaskInfra>

const TrailEntry = obj('trail entry', {
  attempt: int,
  dwarf: nullable(str),
  verdict: nullable(str),
  findings: nullable(FindingsSummary),
  worst: nullable(severity),
  reason: str,
  executions: arr(str),
})
export type TrailEntry = Infer<typeof TrailEntry>

const ShadowReview = obj('shadow review', {
  attempt: int,
  k: int,
  spec: nullable(str),
  primary: nullable(str),
  status: nullable(str),
  verdict: nullable(str),
  started: nullable(num),
  execution: nullable(str),
  ended: nullable(num),
  duration_s: nullable(num),
  findings: nullable(FindingsSummary),
  agreement: literal('agree', 'disagree', 'unknown'),
})

const TaskSummary = obj('task summary', {
  text: str,
  sentence: nullable(str),
  model: nullable(str),
  generated_at: num,
  stale: bool,
  error: nullable(str),
})

const DecompositionNode = obj('subtask', {
  id: str,
  parent: nullable(str),
  run: str,
  task: str,
  level: int,
  title: nullable(str),
  status: str,
  model: nullable(str),
  attempts: nullable(int),
  has_diff: bool,
})
export type DecompositionNode = Infer<typeof DecompositionNode>

// A message for a task's implementer (forge control steer, #134): waiting for its next attempt, or on its
// way to the running one (mode live, #252).
const SteerMessage = obj('steer message', { actor: nullable(str), at: nullable(num), chars: int, text: optional(nullable(str)) })

// What holds tasks of a live run back until a provider answers again.
const Pause = obj('pause', {
  scope: nullable(str), // all, model:…, harness:…
  class: nullable(str), // usage_limit, rate_limit, network… (lib/status INFRA_CAUSES)
  harness: nullable(str),
  model: nullable(str),
  until: nullable(num), // when it tries again
  exhausted: nullable(bool), // it does not try again by itself
  reset_at: nullable(num),
  needs_you: bool,
  hint: nullable(str),
})
export type Pause = Infer<typeof Pause>

// Why nobody saw the pages of a change: the reason, a clause, and the command that would start the project's own server,
// where `forge screens on` could allow it.
const Unseen = obj('why nobody saw its pages', { reason: nullable(str), offer: nullable(str), repo: optional(nullable(str)) })
export type Unseen = Infer<typeof Unseen>

// Screens is what there is of pictures of the pages of a task, of a group with one review, or of a final review, whose
// details have them: how many show it as it is now, since when forge takes more, and when the last were there; what stands
// out in them and did not before (sentences); and, where there are none for that reason, why nobody could look.
const Screens = obj('pictures of its pages', {
  images: int,
  taking: nullable(num),
  at: nullable(num),
  notes: optional(arr(str)), // absent from an older forge, and so is unseen
  unseen: optional(nullable(Unseen)),
})
export type Screens = Infer<typeof Screens>

// What the scheduler of a plan does.
const Scheduler = obj('scheduler', { live: bool, drained: bool, stopping: nullable(str), max_parallel: nullable(int), pauses: arr(Pause) })

const taskFields = {
  id: str,
  title: str,
  header: obj('header', {
    title: str,
    goal: nullable(str),
    criteria: nullable(str),
    links: arr(obj('link', { kind: str, number: nullable(int), url: nullable(str), source: str })),
  }),
  trail: arr(TrailEntry),
  deps: arr(str),
  difficulty: nullable(str),
  files: arr(str),
  repo: optional(nullable(str)), // where it works, in a run of several repositories: its paths are that one's
  dwarf: nullable(str),
  qa: nullable(str),
  wave: nullable(int),
  status: str,
  branch: nullable(str),
  attempt: nullable(int),
  verdict: nullable(str),
  accepted: bool,
  explored: bool,
  route: optional(arr(obj('model pick', { chosen: optional(nullable(str)), default: optional(nullable(str)), explored: optional(nullable(bool)) }))),
  shadow: arr(ShadowReview),
  executions: arr(Execution),
  merged_at: nullable(num),
  findings: nullable(FindingsSummary),
  now: nullable(TaskNow),
  waiting: nullable(TaskWaiting),
  summary: nullable(TaskSummary),
  attempts_total: int,
  attempts: optional(arr(obj('ended try', { attempt: int, status: str, infra: nullable(str) }))), // how each try ended, the oldest first
  attempt_cap: nullable(int),
  needs_input: nullable(str),
  decision: nullable(
    obj('decision', {
      reasons: arr(str), // converging, split, plan, cap
      text: nullable(str),
      // plan: the files its last review wants changed that it does not have, and the task that has them.
      outside: optional(
        arr(
          obj('outside file', {
            path: str,
            owner: nullable(str),
            owner_status: nullable(str),
            came_in: optional(arr(obj('change since its review', { task: nullable(str), commit: str }))), // it is no longer as it was reviewed
            waits: optional(literal('owner', 'task')), // owner: forge reviews the task again once the owner's change is in; task: the owner starts after this one
          }),
        ),
      ),
      unmerged: optional(str), // why forge did not review it again on what came in of those files
    }),
  ),
  infra: optional(nullable(TaskInfra)),
  // What only the run's folder tells of why it stopped: the files in conflict, a last try that changed nothing at all
  // (empty) or nothing new (same) and what its model said of it, the last words of one that broke.
  stopped: optional(obj('why it stopped', { why: literal('conflict', 'empty', 'same', 'error'), files: optional(arr(str)), tried: optional(bool), said: optional(nullable(str)), asks: optional(str) })),
  unchanged: optional(bool), // accepted, with nothing to change
  // A planner is asked now to split it (status SPLITTING), by you or by a run that splits its tasks by itself.
  splitting: optional(obj('the planner that splits it', { planner: nullable(str), at: nullable(num), waits: nullable(str) })),
  steer_waiting: optional(arr(SteerMessage)),
  steer_sending: optional(arr(SteerMessage)),
  steer_live: optional(nullable(int)), // the attempt whose implementer takes messages now (claude, openclaude)
  group: optional(nullable(str)),
  screens: optional(Screens), // of its pages; absent when forge never looked for one
}

// What was decided about splitting a task into parts and, for one that was, the plan they are in (sub).
const splitFields = {
  decision: str,
  reason: nullable(str),
  by: str,
  sub: nullable(obj('sub-plan', { key: str, run_id: nullable(str), path: str })),
  nodes: arr(DecompositionNode),
  scheduler: optional(nullable(Scheduler)), // of the parts
}
interface Split extends ObjectOf<typeof splitFields> {
  tasks?: Task[] // the parts as tasks of their own plan, which is not how the app names them: lib/parts.ts reads them. Absent from an older forge
}

export interface Task extends ObjectOf<typeof taskFields> {
  decomposition?: Split
}
export const Task: Shape<Task> = obj('Task', {
  ...taskFields,
  decomposition: optional(obj('task decomposition', { ...splitFields, tasks: optional(lazy('a list of Task', (): Shape<Task[]> => arr(Task))) })),
})

export const FinalReviewSummary = obj('FinalReviewSummary', {
  name: str,
  source: str,
  at: num,
  published: bool,
  verdict: nullable(str),
  state: str,
  infra: optional(TaskInfra), // what stopped its reviewer, of one that never took place
  spec: nullable(str),
  threshold: nullable(str),
  outdated: nullable(bool),
  merged_since: arr(str),
  findings: nullable(FindingsSummary),
  execution: nullable(str),
  started: nullable(num),
  ended: nullable(num),
  duration_s: nullable(num),
  screens: optional(Screens),
})
export type FinalReviewSummary = Infer<typeof FinalReviewSummary>

// A run's retro (retro mode): its report and the counts of its notes, by who can fix each.
const Retro = obj('retro', {
  text: nullable(str),
  notes: int,
  user: int,
  forge: int,
  unsure: int,
  verified: int,
  claimed: int,
  blocking: int,
})

// Who drives a run (forge handoff, #146) and the notes sessions left for the next one, newest first.
const Handoff = obj('handoff', {
  driver: nullable(obj('driver', { harness: str, session: nullable(str), since: num, last_seen: num, stale: bool })),
  notes: arr(obj('handoff note', { at: nullable(num), actor: nullable(str), text: str })),
  notes_total: int,
})
export type Handoff = Infer<typeof Handoff>

// A failing test of a verification lane's report: new, or known to fail before this run; log_line is
// the line of the lane's log that first names it.
export const FailingTest = obj('failing test', {
  name: str,
  suite: nullable(str),
  file: nullable(str),
  message: nullable(str),
  excerpt: nullable(str),
  known: bool,
  log_line: nullable(int),
})

// One lane of a lanes verification (scripts/forge-verify.py writes them, forge-ui serves them).
export const VerificationLane = obj('verification lane', {
  name: str,
  command: nullable(str),
  group: nullable(str),
  first: bool,
  retries: nullable(int),
  state: literal('waiting', 'running', 'pass', 'fail', 'flaky', 'known', 'skipped', 'interrupted'),
  exit: nullable(int),
  started: nullable(num),
  ended: nullable(num),
  duration_s: nullable(num),
  idle_s: nullable(num),
  runs: arr(obj('lane run', { k: int, kind: str, started: nullable(num), ended: nullable(num), exit: nullable(int), log: nullable(str) })),
  step: nullable(obj('lane step', { name: str, started: nullable(num) })),
  last_line: nullable(str),
  last_output_at: nullable(num),
  log: nullable(str),
  tests: nullable(obj('lane tests', { pass: int, fail: int, skip: int, error: int, failing: arr(FailingTest), truncated: bool })),
})
export type VerificationLane = Infer<typeof VerificationLane>

// A run's verification: its status and command, and (from a newer forge-ui) the single command's log
// tail and runs, what runs now, and in lanes mode every lane and every failing test.
const Verification = obj('verification', {
  status: nullable(str),
  command: nullable(str),
  state: nullable(str),
  mode: nullable(str),
  log_tail: optional(nullable(str)),
  runs: optional(arr(obj('verification run', { n: int, kind: str, exit: nullable(int), duration_s: nullable(num), log: nullable(str), lane: nullable(str) }))),
  live: optional(
    nullable(
      obj('live verification', {
        started: nullable(num),
        step: nullable(obj('live step', { name: str, started: nullable(num) })),
        last_line: nullable(str),
        last_output_at: nullable(num),
        idle_s: nullable(num),
        log: nullable(str),
      }),
    ),
  ),
  mutated: optional(bool),
  lanes: optional(nullable(arr(VerificationLane))),
  failing: optional(arr(obj('failing test of a lane', { ...FailingTest.fields, lane: str }))),
})
export type Verification = Infer<typeof Verification>

// The newest command started on its own for a run (forge run start, verify, review, integrate, or a resume): how it
// ended, and its last words when it failed.
const Launch = obj('launch', { command: str, at: num, ended: nullable(num), exit: nullable(int), said: nullable(str) })
export type Launch = Infer<typeof Launch>

const tryFields = {
  state: nullable(str), // trying, conflict, refused, checks, review, moved, merged; null from an older forge
  branch: nullable(str),
  commit: nullable(str), // the merge: the branch is at it once it merged, and one that failed is where a fix can start
  conflicts: arr(str),
  said: optional(nullable(str)), // of one that git refused: git's reason
  checks: optional(nullable(Verification)), // of the newest: the checks of the branch and the run together
}

// Each time forge took, or tried to take, the run's work into the user's branch, newest first.
const Integration = obj('integration', {
  base: nullable(str),
  accepted: nullable(str), // the commit that holds all the run accepted so far
  integrations: arr(
    obj('integrate', {
      name: str,
      at: num,
      ended: nullable(num),
      ...tryFields,
      // Of several repositories, all of which take the work in or none: what became of each (held: it was fine, and waits for
      // another), and the one that stood in the way.
      repo: optional(nullable(str)),
      repos: optional(arr(obj('try in a repository', { name: str, ...tryFields }))),
    }),
  ),
})
export type TakeIn = Infer<typeof Integration>['integrations'][number]

// PlanGroup is some of a plan's tasks that belong together: their name, and what they make. review is `group` when one
// review covers them all: status is that review's, and decision what it asks a person.
export const PlanGroup = obj('PlanGroup', {
  id: str,
  title: nullable(str),
  goal: nullable(str),
  members: nullable(arr(str)),
  review: nullable(str),
  // Of a group with one review for all its tasks:
  status: optional(nullable(str)),
  merged: optional(bool),
  implicated: optional(nullable(arr(str))), // the tasks its last review found something in
  decision: optional(nullable(str)),
  asks: optional(nullable(arr(Finding))), // while it waits for a decision: what no task of it owns
  said: optional(nullable(str)), // of a review that could not run: the last thing said before it stopped
  screens: optional(Screens),
})
export type PlanGroup = Infer<typeof PlanGroup>

export const RunDetail = obj('RunDetail', {
  ...runFields,
  request: nullable(str),
  groups: optional(arr(PlanGroup)), // absent when the plan has none
  // Of a goal in stages: those still to come, and which one this is (null: the first). Absent for a plan that is all of it.
  later: optional(obj('the stages of its goal', { stages: arr(PlanStage), stage: nullable(int) })),
  launch: optional(nullable(Launch)),
  integration: optional(nullable(Integration)),
  retro: optional(nullable(Retro)),
  handoff: optional(nullable(Handoff)),
  settings: obj('settings', {
    explore: nullable(num),
    timeout: nullable(int),
    max_parallel: nullable(int),
    qa_threshold: nullable(str),
    escalate_after: optional(nullable(int)),
    verify_retries: optional(nullable(int)),
    final_qa: nullable(str),
    planner: optional(nullable(str)), // who splits a task when nobody names another; absent from an older forge
    // final_reviewer reviews the whole run on its way into your branch, unasked; absent from an older forge.
    profile: nullable(obj('profile', { name: str, level: str, overridden: arr(str), final_reviewer: optional(nullable(str)) })),
  }),
  verification: nullable(Verification), // of several repositories: of them all together, and each of repos has its own
  // base and accepted are what integration's are of an ordinary run.
  repos: optional(
    arr(obj('repository of a run', { ...repoFields, base: optional(nullable(str)), accepted: optional(nullable(str)), verification: optional(nullable(Verification)) })),
  ),
  waves: arr(arr(str)),
  tasks: arr(Task),
  timeline: obj('timeline', { started: nullable(num), ended: nullable(num), runs: arr(Execution), verifications: arr(Execution) }),
  final_review: nullable(FinalReviewSummary),
  final_reviews: arr(FinalReviewSummary),
  scheduler: nullable(Scheduler),
  deferrals: arr(str),
  warnings: arr(str),
  truncated: arr(str),
})
export type RunDetail = Infer<typeof RunDetail>

// Remote is the branch of a server that one of the user's follows, as git last fetched it.
export const Remote = obj("the server's branch", {
  branch: str, // origin/main
  behind: int, // how many of its commits are not here
  ahead: int, // how many are here alone
})
export type Remote = Infer<typeof Remote>

const landingFields = {
  gone: bool, // the repository is not there
  branch: nullable(str), // the one checked out in it; null: none is
  has: nullable(bool), // whether it holds the run's work already, however it got there
  remote: optional(nullable(Remote)), // the branch of a server that it follows, when that one holds the work and it does not
  // Forge takes nothing in over these. Of a solo run: those of its own files that are changed and not committed yet.
  dirty: nullable(obj('changes not committed', { total: int, paths: arr(str), new: optional(bool) })), // new: files of the user's own that the run brings too
  change: nullable(obj('what the run changed', { files: int, added: int, removed: int })),
  hooks: optional(nullable(arr(str))), // the commit hooks it has, which forge's own commits leave out; absent from an older forge
}

// RunLanding: where `forge integrate` would take the run's work now, asked of git when a page shows it. Of a solo run, what
// became of its change, which its dwarf made in the user's own files.
export const RunLanding = obj('RunLanding', {
  run: str,
  ...landingFields,
  others: optional(nullable(int)), // a solo run: how many files of the user's are changed beside its own
  alone: optional(nullable(bool)), // a solo run: nothing but dirty is changed, forge's memory neither
  // Of a run in several repositories: each one that gets work, and what is above of them together. All of them take it in or
  // none does.
  repos: optional(arr(obj('landing in a repository', { name: str, ...landingFields }))),
})
export type RunLanding = Infer<typeof RunLanding>

const Review = obj('review', {
  kind: str,
  execution: nullable(str),
  attempt: nullable(int),
  spec: nullable(str),
  verdict: nullable(str),
  state: nullable(str),
  findings: nullable(arr(Finding)),
  tests: nullable(obj('tests', { status: str, reason: nullable(str) })),
})
export type Review = Infer<typeof Review>

const Answered = obj('answer', {
  at: nullable(num),
  attempt: nullable(int), // the try that asked
  question: str, // as needs_input was
  answer: str,
})
export type Answered = Infer<typeof Answered>

// Shot is a picture of a page, with what was said of it by the project's own .forge/screenshots or by forge, whichever took
// it. notes is what stood out as it was taken, in sentences: a button that a click does not reach, a script error.
export const Shot = obj('picture', {
  file: str,
  repo: optional(str), // of a review of several repositories: whose page it is, and the file begins with it
  route: nullable(str),
  width: nullable(union(num, str)), // of the window it was taken in
  state: nullable(str),
  title: nullable(str),
  notes: optional(arr(str)),
})
export type Shot = Infer<typeof Shot>

// Shots is a set of them taken in one go. status is ok, failed, timeout or, while they are taken, running. repo: whose
// status and reason they are, where the pictures are of several repositories.
const Shots = obj('pictures', { status: nullable(str), reason: nullable(str), images: arr(Shot), repo: optional(str) })
export type Shots = Infer<typeof Shots>

// ReviewScreens is what a review was given to see: the pages with the change and without it, and the pictures that a task's
// brief names. Two more words of status come without a picture: same, for a page that looks the same with the change and
// without it, and unseen, where nobody could look (see Unseen).
const ReviewScreens = obj('pictures for a review', {
  status: nullable(str),
  reason: optional(nullable(str)), // absent from an older forge, and so is offer
  offer: optional(nullable(str)),
  repo: optional(str), // whose the three above are, in a review of several repositories
  attempt: nullable(str),
  started: nullable(num),
  ended: nullable(num),
  after: Shots,
  before: Shots,
  references: arr(obj('reference', { file: str, path: nullable(str), note: nullable(str), repo: optional(str) })),
  missing_references: arr(obj('missing reference', { path: nullable(str), reason: nullable(str), repo: optional(str) })),
})

// GroupDetail is what the app reads of a group beyond what its run tells of it.
export const GroupDetail = obj('GroupDetail', { id: str, review_screens: optional(nullable(ReviewScreens)) })
export type GroupDetail = Infer<typeof GroupDetail>

// TaskDetail: the lazy part of a task, read when its inspector tab opens.
export const TaskDetail = obj('TaskDetail', {
  run: str,
  id: str,
  texts: obj('texts', {
    prompt: nullable(str),
    approach: nullable(str),
    retry_findings: nullable(str),
    accepted_by: nullable(str),
    known_issues: nullable(str),
    dwarf_input: nullable(str),
    qa_input: nullable(str),
  }),
  reviews: arr(Review),
  answers: optional(arr(Answered)), // what a person answered to its questions, the oldest first; absent from an older forge
  // The pictures of its pages, each null when there was no such capture: after its merge, for its last review with what it
  // was like before the task and the pictures that its brief names, and for its implementer, who asked to see it.
  screenshots: optional(nullable(obj('pictures after the merge', { ...Shots.fields, started: nullable(num), ended: nullable(num) }))),
  review_screens: optional(nullable(ReviewScreens)),
  capture_request: optional(nullable(obj('pictures an implementer asked for', { ...Shots.fields, attempt: nullable(str), request: nullable(str), ended: nullable(num) }))),
  truncated: arr(str),
  warnings: arr(str),
})
export type TaskDetail = Infer<typeof TaskDetail>

// ExecutionDetail: one step with the exact prompt it was given and its reply.
export const ExecutionDetail = obj('ExecutionDetail', {
  ...Execution.fields,
  resolved: nullable(rec(str)),
  prompt: nullable(str),
  last: nullable(str),
  findings: nullable(arr(Finding)),
  owner: nullable(obj('owner', { kind: str, id: nullable(str) })),
  truncated: arr(str),
  warnings: arr(str),
})
export type ExecutionDetail = Infer<typeof ExecutionDetail>

// FinalReviewDetail: a final review with every finding (a list in place of the summary's counts).
export const FinalReviewDetail = obj('FinalReviewDetail', {
  ...FinalReviewSummary.fields,
  findings: nullable(arr(Finding)),
  tests: optional(nullable(obj('tests', { status: str, reason: nullable(str) }))),
  review_screens: optional(nullable(ReviewScreens)),
  truncated: arr(str),
  warnings: arr(str),
})
export type FinalReviewDetail = Infer<typeof FinalReviewDetail>

const Check = obj('check', {
  index: int,
  command: str,
  kind: literal('test', 'typecheck', 'lint', 'build'),
  exit: nullable(int),
  failed: bool,
  running: bool,
  started: nullable(num),
  ended: nullable(num),
  duration_s: nullable(num),
  counts: nullable(rec(int)),
  tail: nullable(str),
})
export type Check = Infer<typeof Check>

const CriterionCheck = obj('criterion', {
  command: str,
  kind: str,
  status: literal('ran', 'similar', 'missing'),
  by: nullable(rec(unknown)),
})

// TaskChecks: the tests, type checks, lints and builds each attempt's agents ran, against the commands
// the task's acceptance criteria name.
export const TaskChecks = obj('TaskChecks', {
  run: str,
  task: str,
  criteria: arr(obj('criterion command', { command: str, kind: str })),
  attempts: arr(
    obj('attempt checks', {
      attempt: nullable(int),
      running: bool,
      executions: arr(
        obj('execution checks', {
          execution: str,
          role: str,
          state: str,
          attempt: nullable(int),
          spec: nullable(str),
          harness: nullable(str),
          checks: arr(Check),
          environment: arr(obj('environment problem', { index: int, command: str, problem: str, label: str })),
        }),
      ),
      criteria: arr(CriterionCheck),
    }),
  ),
  truncated: arr(str),
  warnings: arr(str),
})
export type TaskChecks = Infer<typeof TaskChecks>

// The extensions of the app that a plan can use, which of them each task works with, and the files of theirs that the goal
// names and no commit has, which the run commits as it starts (scripts/forge_extensions.py view). tools: how many.
export const RunExtensions = obj('extensions of a plan', {
  extensions: arr(obj('extension of a plan', { id: str, name: str, about: str, skill: nullable(str), tools: int })),
  tasks: rec(arr(str)), // by the task's path; one that works with none is not there
  first: arr(obj('files that go first', { repo: str, path: str, files: int })),
})
export type RunExtensions = Infer<typeof RunExtensions>

// Controls: a plan's live controls, its tasks' overrides and its change log, as `forge control show
// --json` prints them (GET /api/runs/<key>/controls). Values are null where nothing was set.
const ControlChange = obj('control change', {
  at: nullable(num),
  actor: nullable(str),
  action: nullable(str),
  task: optional(nullable(str)),
  key: optional(nullable(str)),
  value: optional(unknown),
  previous: optional(unknown),
  outcome: optional(nullable(str)), // the scheduler's answer to a queued request: applied or refused
  reason: optional(unknown),
  request: optional(nullable(str)), // which request it asks or answers
  sha256: optional(unknown), // of a message for a dwarf, or a list of them: which ones it is about
})
export type ControlChange = Infer<typeof ControlChange>

const ControlTask = obj('control task', {
  status: str,
  difficulty: nullable(str),
  dwarf: nullable(str),
  qa: nullable(str),
  qa_threshold: nullable(str),
  retry_budget: nullable(int),
  retries_used: int,
  pin: nullable(str),
  escalation_stop: bool,
  escalation_next: nullable(str),
})
export type ControlTask = Infer<typeof ControlTask>

const Tier = obj('tier', {
  tasks: int,
  pending: int,
  dwarf: arr(str),
  qa: arr(str),
  agents: obj('tier agents', { dwarf: arr(str), qa: arr(str) }),
})
export type Tier = Infer<typeof Tier>

// A task's agent for one role, where it comes from (task, a tier, role, or null: none named) and the
// skills it forces and blocks (scripts/forge_skillset.py plan_view).
const AgentRole = obj('agent role', { agent: nullable(str), from: nullable(str), forced: arr(str), blocked: arr(str) })

const AgentsView = obj('agents view', {
  roles: rec(rec(nullable(str))), // role -> tier or "any" -> agent name ("-": none)
  agents: rec(obj('frozen agent', { mode: str, skills: arr(str) })),
  tasks: rec(obj('task agents', { dwarf: AgentRole, qa: AgentRole, skills: arr(str) })),
})
export type AgentsView = Infer<typeof AgentsView>

export const Controls = obj('Controls', {
  plan: str,
  run_id: str,
  live: bool,
  removed: nullable(str),
  run: obj('run controls', {
    qa_threshold: nullable(str),
    qa_threshold_source: nullable(str),
    timeout: nullable(int),
    escalate_after: nullable(int),
    escalate_effort: str,
    verify_retries: nullable(int),
    retry_budget: nullable(int),
    infra_budget: nullable(int),
    max_parallel: nullable(int),
    drained: bool,
    stopping: nullable(str),
    pre_review_tests: str,
  }),
  tasks: rec(ControlTask),
  log: arr(ControlChange),
  tiers: rec(Tier),
  models: rec(str), // spec -> "model on harness", for every spec the answer names
  registry: optional(rec(arr(arr(str)))), // alias -> [[harness, model], ...], the first its default
  agents: optional(nullable(AgentsView)), // null for a plan that names no agent or skill
  extensions: optional(nullable(RunExtensions)), // null where the app had none on as it was planned
})
export type Controls = Infer<typeof Controls>

// The agents GET /api/agents?run=KEY lists for a run's pickers (`forge agents list --json --check`).
export const AgentList = obj('agent list', {
  agents: arr(
    obj('agent', {
      name: str,
      mode: optional(str),
      roles: optional(arr(str)),
      level: optional(nullable(str)),
      error: optional(nullable(str)),
      check: optional(obj('agent check', { errors: arr(str) })),
    }),
  ),
})
export type AgentList = Infer<typeof AgentList>

// The skills forge knows on this machine (GET /api/skills, `forge skills list --json`): here only
// their names, for a picker's suggestions.
export const SkillNames = obj('skill catalogue', { skills: arr(obj('skill', { name: str })) })
export type SkillNames = Infer<typeof SkillNames>

// ---- the status vocabulary

// working: a run is at work while a task of it runs, or a forge command works on it: one whose tasks all wait out a
// provider's limit, one at its last checks, one under its final review.
export function working(run: Pick<RunSummary, 'counts' | 'verification_status' | 'at_work'>): boolean {
  return (run.counts.RUNNING ?? 0) > 0 || run.verification_status === 'RUNNING' || !!run.at_work
}

// cutOff: a step was ended from outside before it was done: its run was stopped, or its machine went. A program that is
// interrupted ends with 130, one that is terminated with 143.
export function cutOff(step: Pick<Execution, 'state' | 'exit_code' | 'timed_out' | 'infra_class'>): boolean {
  return step.state === 'orphaned' || (!step.timed_out && !step.infra_class && (step.exit_code === 130 || step.exit_code === 143))
}

// finalVerdict is what the published final review said of a run: the list's answer has its verdict, a run's own the review.
export function finalVerdict(run: { final_review?: RunSummary['final_review'] | RunDetail['final_review'] }): string | null {
  const review = run.final_review
  if (!review) return null
  return typeof review === 'string' ? review : review.published ? review.verdict : null
}

// beyondGoal is what a run's request says beyond its goal, which often is the request's first line, or its heading.
export function beyondGoal(run: Pick<RunDetail, 'goal' | 'request'>): string {
  const goal = run.goal?.trim() ?? ''
  const request = run.request?.trim() ?? ''
  const [first, ...rest] = request.split('\n')
  if (goal && first.replace(/^#{1,6}\s+/, '').trim() === goal) return rest.join('\n').trim()
  return request.startsWith(goal) ? request.slice(goal.length).trim() : request
}

// APPROVAL_DAYS: a plan that waits for approval needs you for a week; one left longer was put aside,
// and Runs still has it.
export const APPROVAL_DAYS = 7

// waitsForApproval: a plan waits for your approval at its table, and did not change for less than a week.
// now is in epoch seconds.
export function waitsForApproval(run: Pick<RunSummary, 'approval' | 'updated' | 'created'>, now: number): boolean {
  if (run.approval !== 'waiting') return false
  const at = run.updated ?? run.created
  return at === null || now - at <= APPROVAL_DAYS * 86_400
}

// repoOf is the repository a run belongs to, the key runs are grouped by. Of several it is the first: rootsOf has them all.
export function repoOf(run: Pick<RunSummary, 'repo_root' | 'repo'>): string | null {
  return run.repo_root ?? run.repo ?? null
}

export type InRepos = Pick<RunSummary, 'repo_root' | 'repo' | 'repos'>

// rootsOf are the repositories that a run belongs to: it is one of the runs of each.
export function rootsOf(run: InRepos): string[] {
  if (run.repos?.length) return run.repos.map((repo) => repo.root ?? repo.path)
  const repo = repoOf(run)
  return repo ? [repo] : []
}

// reposText names where a run works: its repository, or each of several.
export function reposText(run: InRepos): string {
  return run.repos?.length ? run.repos.map((repo) => repo.name).join(' + ') : repoName(repoOf(run))
}

// filesText is where a task may write, in words: "." is what forge gives a goal it takes for one task. repo is the one
// that it works in, in a run in several.
export function filesText(files: readonly string[], repo?: string | null): string | null {
  return files.length === 1 && files[0] === '.' ? `anywhere in ${repo || 'the repository'}` : null
}

// repoName is the last part of a repository path.
export function repoName(path: string | null): string {
  if (!path) return 'no repository'
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

// What the agent of one dwarf or qa execution said and did (GET …/executions/<id>/transcript), read from
// its log: while it runs, up to its last whole line. Each event has its kind and that kind's keys.
const TranscriptTokens = obj('tokens', { input: optional(nullable(num)), cached: optional(nullable(num)), output: optional(nullable(num)) })

export const TranscriptEvent = obj('transcript event', {
  kind: str, // prompt, steer, message, reasoning, command, edit, tool, result, error, text, gap
  text: optional(str),
  command: optional(str),
  output: optional(str),
  exit: optional(nullable(int)),
  files: optional(arr(str)),
  change: optional(arr(nullable(str))), // what an edit did to its files: add, update, delete
  patch: optional(str), // an edit as -/+ lines
  tool: optional(str),
  target: optional(str), // what a tool call is about: a file, a pattern, a url
  input: optional(str),
  count: optional(int),
  stream: optional(str),
  error: optional(nullable(bool)),
  running: optional(bool),
  same: optional(bool),
  tokens: optional(nullable(TranscriptTokens)),
  t: optional(nullable(num)),
  ended: optional(nullable(num)),
})
export type TranscriptEvent = Infer<typeof TranscriptEvent>

export const Transcript = obj('ExecutionTranscript', {
  execution: str,
  role: str,
  state: str,
  attempt: nullable(int),
  spec: nullable(str),
  harness: nullable(str),
  source: str, // log, session, or none (no log yet)
  format: optional(nullable(str)), // text: the harness left plain text, not a stream of events
  session: optional(nullable(str)),
  repo: optional(nullable(str)), // the worktree it ran in: an edit's paths are named from it
  tokens: optional(nullable(TranscriptTokens)),
  cost: optional(nullable(num)),
  events: arr(TranscriptEvent),
  truncated: bool,
  warnings: arr(str),
})
export type Transcript = Infer<typeof Transcript>
