// forge's data as the app reads it: forge-ui's JSON API (ui/docs/api.md), through the app's /api/
// proxy. Each answer the panels use has a shape here, which is both its TypeScript type and its check
// (lib/shape.ts). Only the fields a panel reads are named: forge's answers carry many more, and the
// contract test (forge.contract.test.ts) runs these shapes against forge-ui's demo runs, so a field
// forge renames or retypes fails a test before it blanks a panel.
import { arr, bool, int, type Infer, literal, nullable, num, obj, optional, rec, str, unknown } from './shape'

const severity = literal('P0', 'P1', 'P2', 'P3')

// FindingsSummary: CONFIRMED findings by severity, and the worst.
export const FindingsSummary = obj('FindingsSummary', {
  P0: int,
  P1: int,
  P2: int,
  P3: int,
  unlabelled: int,
  plausible: int,
  confirmed: int,
  worst: nullable(severity),
})
export type FindingsSummary = Infer<typeof FindingsSummary>

export const Finding = obj('Finding', {
  severity: nullable(severity),
  status: literal('CONFIRMED', 'PLAUSIBLE', 'UNSTATED'),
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
})

const Decomposition = obj('decomposition', {
  limits: obj('limits', { depth: int, children: int, nodes: int, frozen: bool }),
  split: int,
  subtasks: int,
  statuses: arr(obj('subtask status', { id: str, status: str })),
})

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
}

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
})
export type Execution = Infer<typeof Execution>

// Where a running task is: its agent's phase and the command it is in (the Now column).
const TaskNow = obj('now', {
  role: nullable(str),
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
  kind: literal('stale', 'escalation', 'infra', 'deps', 'stopping', 'drained', 'brief', 'overlap', 'slot', 'next'),
  command: optional(str), // stale
  attempts: optional(unknown), // escalation
  model: optional(nullable(str)),
  on: optional(arr(str)), // deps, overlap
  stopped: optional(arr(str)), // deps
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

export const Task = obj('Task', {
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
  dwarf: nullable(str),
  qa: nullable(str),
  wave: nullable(int),
  status: str,
  branch: nullable(str),
  attempt: nullable(int),
  verdict: nullable(str),
  accepted: bool,
  explored: bool,
  shadow: arr(ShadowReview),
  executions: arr(Execution),
  merged_at: nullable(num),
  findings: nullable(FindingsSummary),
  now: nullable(TaskNow),
  waiting: nullable(TaskWaiting),
  summary: nullable(TaskSummary),
  attempts_total: int,
  attempt_cap: nullable(int),
  needs_input: nullable(str),
  decision: nullable(obj('decision', { reasons: arr(str), text: nullable(str) })),
  group: optional(nullable(str)),
  decomposition: optional(
    obj('task decomposition', {
      decision: str,
      reason: nullable(str),
      by: str,
      sub: nullable(obj('sub-plan', { key: str, run_id: nullable(str), path: str })),
      nodes: arr(DecompositionNode),
    }),
  ),
})
export type Task = Infer<typeof Task>

export const FinalReviewSummary = obj('FinalReviewSummary', {
  name: str,
  source: str,
  at: num,
  published: bool,
  verdict: nullable(str),
  state: str,
  spec: nullable(str),
  threshold: nullable(str),
  outdated: nullable(bool),
  merged_since: arr(str),
  findings: nullable(FindingsSummary),
  execution: nullable(str),
  started: nullable(num),
  ended: nullable(num),
  duration_s: nullable(num),
})
export type FinalReviewSummary = Infer<typeof FinalReviewSummary>

export const RunDetail = obj('RunDetail', {
  ...runFields,
  request: nullable(str),
  settings: obj('settings', {
    explore: nullable(num),
    timeout: nullable(int),
    max_parallel: nullable(int),
    qa_threshold: nullable(str),
    final_qa: nullable(str),
    profile: nullable(obj('profile', { name: str, level: str, overridden: arr(str) })),
  }),
  verification: nullable(
    obj('verification', { status: nullable(str), command: nullable(str), state: nullable(str), mode: nullable(str) }),
  ),
  waves: arr(arr(str)),
  tasks: arr(Task),
  timeline: obj('timeline', { started: nullable(num), ended: nullable(num), runs: arr(Execution), verifications: arr(Execution) }),
  final_review: nullable(FinalReviewSummary),
  final_reviews: arr(FinalReviewSummary),
  scheduler: nullable(
    obj('scheduler', { live: bool, drained: bool, stopping: nullable(str), max_parallel: nullable(int), pauses: arr(unknown) }),
  ),
  deferrals: arr(str),
  warnings: arr(str),
  truncated: arr(str),
})
export type RunDetail = Infer<typeof RunDetail>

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

// ---- the status vocabulary

// working: a run is at work while a task or its verification runs.
export function working(run: Pick<RunSummary, 'counts' | 'verification_status'>): boolean {
  return (run.counts.RUNNING ?? 0) > 0 || run.verification_status === 'RUNNING'
}

// waitingOnYou: the tasks of a run that wait for a person.
export function waitingOnYou(run: Pick<RunSummary, 'counts'>): number {
  return (run.counts.NEEDS_INPUT ?? 0) + (run.counts.NEEDS_DECISION ?? 0) + (run.counts.EXTERNAL ?? 0)
}

// repoOf is the repository a run belongs to, the key runs are grouped by.
export function repoOf(run: Pick<RunSummary, 'repo_root' | 'repo'>): string | null {
  return run.repo_root ?? run.repo ?? null
}

// repoName is the last part of a repository path.
export function repoName(path: string | null): string {
  if (!path) return 'no repository'
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}
