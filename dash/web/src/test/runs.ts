// forge's answers for component tests: whole, valid values (forge.test checks them against their
// shapes), each changed through overrides.
import type { ControlTask, Controls, Execution, ExecutionDetail, FinalReviewSummary, Finding, PlanGroup, RunDetail, RunRepo, RunSplit, RunSummary, Shot, Shots, Task, TaskChecks, TaskDetail } from '@/lib/forge'

const T0 = 1_765_900_000 // seconds, as forge writes times

export function runSummary(over: Partial<RunSummary> = {}): RunSummary {
  return {
    key: 'k1',
    path: '/home/me/.forge/runs/k1',
    source: 'registry',
    kind: 'plan',
    run_id: '20261216-101744-52e6',
    repo: '/src/payments-api',
    repo_root: '/src/payments-api',
    repo_branch: 'main',
    goal: 'Add auth: middleware, token model, login route, and docs',
    updated: T0 + 600,
    created: T0,
    task_count: 2,
    counts: { MERGED: 1, RUNNING: 1 },
    verification_status: null,
    task_statuses: [
      { id: 'token-model', status: 'MERGED', difficulty: 'easy', title: 'Token table', accepted: false },
      { id: 'tests', status: 'RUNNING', difficulty: 'medium', title: 'Tests', accepted: false },
    ],
    models: ['sonnet:high'],
    final_review_outdated: null,
    final_review: null,
    ...over,
  }
}

// inTwo is what forge says besides of a run that works in web and in api: the first is its own repository, as of any run.
export function inTwo(web: Partial<RunRepo> = {}, api: Partial<RunRepo> = {}) {
  const of = (name: string, over: Partial<RunRepo>): RunRepo => ({ name, path: `/src/${name}`, root: `/src/${name}`, branch: 'main', changed: true, ...over })
  return {
    repo: '/src/web',
    repo_root: '/src/web',
    repos: [of('web', web), of('api', api)],
    task_statuses: [
      { id: 'page', status: 'MERGED', difficulty: 'easy', title: 'The page', accepted: false, repo: 'web' },
      { id: 'codes', status: 'MERGED', difficulty: 'easy', title: 'The codes', accepted: false, repo: 'api' },
    ],
    counts: { MERGED: 2 },
  }
}

export function execution(over: Partial<Execution> = {}): Execution {
  return {
    id: 'e1',
    role: 'dwarf',
    parent: null,
    attempt: 1,
    shadow: false,
    state: 'done',
    started: T0 + 10,
    ended: T0 + 400,
    duration_s: 390,
    phase: null,
    phase_started: null,
    phases: null,
    exit_code: 0,
    infra_class: null,
    timed_out: false,
    model: { spec: 'sonnet:high', alias: 'sonnet', harness: 'claude', model: 'claude-sonnet', effort: 'high', clamped: null },
    tokens: { input: 1200, cached: 300, output: 800 },
    verdict: null,
    findings: null,
    ...over,
  }
}

export function task(over: Partial<Task> = {}): Task {
  const id = over.id ?? 'token-model'
  return {
    id,
    title: over.title ?? 'Token table, hashing and expiry',
    header: { title: over.title ?? 'Token table, hashing and expiry', goal: null, criteria: null, links: [] },
    trail: [],
    deps: [],
    difficulty: 'easy',
    files: ['auth/tokens.py'],
    dwarf: 'sonnet:high',
    qa: 'sol:high',
    wave: 1,
    status: 'MERGED',
    branch: `forge/${id}`,
    attempt: 1,
    verdict: 'PASS',
    accepted: false,
    explored: false,
    shadow: [],
    executions: [execution({ id: `${id}-dwarf-1` })],
    merged_at: T0 + 420,
    findings: null,
    now: null,
    waiting: null,
    summary: null,
    attempts_total: 1,
    attempt_cap: 8,
    needs_input: null,
    decision: null,
    ...over,
  }
}

// splitTask is a task that was split. Its parts are in a plan of its own, by their own names: partTask makes one that has
// not begun. forge calls the task running while that plan runs, and blocked once it ended with a part to go.
export function splitTask(parts: Task[], over: Partial<Task> = {}): Task {
  const id = over.id ?? 'cart'
  return task({
    id,
    title: 'Add and take out items of a cart',
    status: 'BLOCKED',
    verdict: null,
    merged_at: null,
    attempt: 0,
    attempts_total: 0,
    executions: [execution({ id: `${id}-task-1`, role: 'task', model: null, exit_code: 1 })],
    decomposition: {
      decision: 'split',
      reason: 'The module and its tests can be written side by side.',
      by: 'planner',
      sub: { key: `${id}-parts`, run_id: `20261216-101744-52e6--${id}`, path: `/home/me/.forge/runs/k1/tasks/${id}/sub` },
      nodes: [],
      tasks: parts,
      scheduler: null,
    },
    ...over,
  })
}

export const partTask = (id: string, over: Partial<Task> = {}): Task =>
  task({ id, title: `The ${id}`, status: 'PENDING', verdict: null, merged_at: null, attempt: null, attempts_total: 0, executions: [], ...over })

// splitOver is a planner that was asked to split a task of the run: at work on it, or what came of that. The task says so
// too while the planner reads it: beingSplit is one.
export const splitOver = (over: Partial<RunSplit> = {}): RunSplit => ({
  task: 'cart',
  planner: 'opus:high',
  at: T0 + 700,
  state: 'working',
  waits: null,
  ended: over.state && over.state !== 'working' ? T0 + 760 : null,
  parts: null,
  text: null,
  words: null,
  failure: null,
  ...over,
})

export const beingSplit = (id = 'cart', over: Partial<Task> = {}): Task =>
  task({ id, status: 'SPLITTING', verdict: null, merged_at: null, splitting: { planner: 'opus:high', at: T0 + 700, waits: null }, ...over })

// awaiting is a task whose review wants a file changed that another task has, and is still to change: forge reviews it again
// by itself once that one is in.
export const awaiting = (id: string, owner: string, path = `shop/${owner}.py`, over: Partial<Task> = {}): Task =>
  task({
    id,
    status: 'AWAITING',
    verdict: 'FAIL',
    merged_at: null,
    decision: { reasons: ['plan'], text: 'forge control decide', outside: [{ path, owner, owner_status: 'RUNNING', waits: 'owner' }] },
    waiting: { kind: 'owner', on: [owner], stopped: [] },
    ...over,
  })

// partsIn is what a run's answer says of the parts of its tasks: {'cart/cart-code': 'NEEDS_INPUT'}.
export const partsIn = (statuses: Record<string, string>): NonNullable<RunSummary['decomposition']> => ({
  limits: { depth: 2, children: 6, nodes: 24, frozen: true },
  split: 1,
  subtasks: Object.keys(statuses).length,
  statuses: Object.entries(statuses).map(([id, status]) => ({ id, status, title: `The ${id}` })),
})

export function runDetail(over: Partial<RunDetail> = {}): RunDetail {
  const { final_review: _summaryVerdict, ...summary } = runSummary()
  void _summaryVerdict
  return {
    ...summary,
    request: 'Add auth to the payments API.',
    settings: { explore: null, timeout: 2700, max_parallel: 4, qa_threshold: 'P2', final_qa: null, profile: null },
    verification: null,
    waves: [['token-model'], ['tests']],
    tasks: [
      task(),
      task({
        id: 'tests',
        title: 'Tests for the token model',
        wave: 2,
        status: 'RUNNING',
        deps: ['token-model'],
        verdict: null,
        merged_at: null,
        attempt: 2,
        attempts_total: 2,
        now: { role: 'dwarf', execution: 'tests-dwarf-2', attempt: 2, phase: 'work', phase_started: T0 + 500, started: T0 + 480 },
      }),
    ],
    timeline: { started: T0, ended: null, runs: [], verifications: [] },
    final_review: null,
    final_reviews: [],
    scheduler: null,
    deferrals: [],
    warnings: [],
    truncated: [],
    ...over,
  }
}

// soloRun is a run of one task, whose dwarf works in the user's own files. steps are its dwarf and, once that is done, its
// reviewer, each as it ended; none before its dwarf began.
export function soloRun(status: string, { steps = [{}, {}], task: own, ...over }: Partial<RunDetail> & { steps?: Partial<Execution>[]; task?: Partial<Task> } = {}): RunDetail {
  const title = 'A module that adds up prices'
  const made = steps.map((step, i) => execution({ id: i ? 'qa-1' : 'dwarf-1', role: i ? 'qa' : 'dwarf', parent: 'solo-1', ...step }))
  return runDetail({
    kind: 'solo',
    run_id: 'forge-x1',
    goal: title,
    request: null,
    task_count: 1,
    counts: { [status]: 1 },
    task_statuses: [{ id: 'solo', status, difficulty: null, title, accepted: false }],
    waves: [['solo']],
    tasks: [task({ id: 'solo', title, difficulty: null, files: [], branch: null, status, verdict: null, merged_at: null, executions: [execution({ id: 'solo-1', role: 'solo', model: null }), ...made], ...own })],
    ...over,
  })
}

export function finding(over: Partial<Finding> = {}): Finding {
  return {
    severity: 'P1',
    status: 'CONFIRMED',
    location: 'auth/tokens.py:42', // the file and line the finding names
    line: 3, // the finding's line in the reviewer's reply
    summary: 'Tokens never expire',
    facts: null,
    text: 'The expiry column is written but never read.',
    ...over,
  }
}

// taskDetail is the lazy part of a task: its texts and every review with its findings.
export function taskDetail(over: Partial<TaskDetail> = {}): TaskDetail {
  return {
    run: 'k1',
    id: 'token-model',
    texts: {
      prompt: 'Add a token table with hashing and expiry.',
      approach: null,
      retry_findings: null,
      accepted_by: null,
      known_issues: null,
      dwarf_input: null,
      qa_input: null,
    },
    reviews: [
      { kind: 'qa', execution: 'token-model-qa-1', attempt: 1, spec: 'sol:high', verdict: 'FAIL', state: 'done', findings: [finding()], tests: null },
      { kind: 'qa', execution: 'token-model-qa-2', attempt: 2, spec: 'sol:high', verdict: 'PASS', state: 'done', findings: [], tests: { status: 'passed', reason: null } },
    ],
    truncated: [],
    warnings: [],
    ...over,
  }
}

// planGroup is a group of a plan, and finalReview a review of a whole run that is done.
export const planGroup = (over: Partial<PlanGroup> = {}): PlanGroup => ({ id: 'look', title: null, goal: null, members: [], review: 'task', ...over })

export const finalReview = (over: Partial<FinalReviewSummary> = {}): FinalReviewSummary => ({
  name: 'final-review-1765900500-7',
  source: 'review',
  at: T0 + 500,
  published: true,
  verdict: 'PASS',
  state: 'done',
  spec: 'opus:high',
  threshold: 'P2',
  outdated: false,
  merged_since: [],
  findings: null,
  execution: null,
  started: T0 + 500,
  ended: T0 + 560,
  duration_s: 60,
  ...over,
})

// shot is a picture that forge took of a page, and shots a set of them, all taken in one go.
export const shot = (file: string, over: Partial<Shot> = {}): Shot => ({ file, route: '/', width: 1280, state: null, title: null, ...over })

export const shots = (...images: Shot[]): Shots => ({ status: 'ok', reason: null, images })

// The three captures a task can have: after its merge, for its last review and as its implementer asked.
export const merged = (images: Shot[], over: Partial<NonNullable<TaskDetail['screenshots']>> = {}): TaskDetail['screenshots'] => ({ ...shots(...images), started: T0 + 430, ended: T0 + 440, ...over })

export const reviewed = (
  { before = [], after = [] }: { before?: Shot[]; after?: Shot[] },
  over: Partial<NonNullable<TaskDetail['review_screens']>> = {},
): TaskDetail['review_screens'] => ({
  status: 'ok',
  attempt: '1',
  started: T0 + 300,
  ended: T0 + 320,
  before: shots(...before),
  after: shots(...after),
  references: [],
  missing_references: [],
  ...over,
})

export const askedFor = (images: Shot[], request: string | null = null): TaskDetail['capture_request'] => ({ ...shots(...images), attempt: '1', request, ended: T0 + 200 })

export function taskChecks(over: Partial<TaskChecks> = {}): TaskChecks {
  return {
    run: 'k1',
    task: 'token-model',
    criteria: [{ command: 'pytest -q tests/test_tokens.py', kind: 'test' }],
    attempts: [
      {
        attempt: 1,
        running: false,
        executions: [
          {
            execution: 'token-model-dwarf-1',
            role: 'dwarf',
            state: 'done',
            attempt: 1,
            spec: 'sonnet:high',
            harness: 'claude',
            checks: [
              {
                index: 0,
                command: 'pytest -q',
                kind: 'test',
                exit: 1,
                failed: true,
                running: false,
                started: T0 + 100,
                ended: T0 + 112,
                duration_s: 12,
                counts: { passed: 30, failed: 2 },
                tail: null,
              },
            ],
            environment: [],
          },
        ],
        criteria: [{ command: 'pytest -q tests/test_tokens.py', kind: 'test', status: 'missing', by: null }],
      },
    ],
    truncated: [],
    warnings: [],
    ...over,
  }
}

export function executionDetail(over: Partial<ExecutionDetail> = {}): ExecutionDetail {
  return { ...execution(), resolved: null, prompt: 'You are a dwarf. Build the token table.', last: null, findings: null, owner: null, truncated: [], warnings: [], ...over }
}

// stream is a stream message as the app sends it (internal/live).
export function whole(value: unknown, seq = 1, at = Date.now()) {
  return { seq, at, full: value }
}

export function controlTask(over: Partial<ControlTask> = {}): ControlTask {
  return {
    status: 'PENDING',
    difficulty: 'low',
    dwarf: 'haiku:medium',
    qa: 'luna:medium',
    qa_threshold: null,
    retry_budget: null,
    retries_used: 0,
    pin: null,
    escalation_stop: false,
    escalation_next: null,
    ...over,
  }
}

// controlsAnswer is `forge control show --json` for runDetail()'s plan, live, with a task not started.
export function controlsAnswer(over: Partial<Controls> = {}): Controls {
  return {
    plan: '/home/me/.forge/runs/k1',
    run_id: '20261216-101744-52e6',
    live: true,
    removed: null,
    run: {
      qa_threshold: 'P2',
      qa_threshold_source: 'set',
      timeout: 2700,
      escalate_after: 3,
      escalate_effort: 'off',
      verify_retries: 1,
      retry_budget: 3,
      infra_budget: null,
      max_parallel: 4,
      drained: false,
      stopping: null,
      pre_review_tests: 'off',
    },
    tasks: {
      'token-model': controlTask({ status: 'MERGED', dwarf: 'sonnet:high', qa: 'sol:high' }),
      tests: controlTask({ status: 'RUNNING', difficulty: 'medium', dwarf: 'sonnet:high', qa: 'sol:high', retries_used: 1, escalation_next: 'sol:xhigh' }),
      docs: controlTask(),
    },
    log: [],
    tiers: {
      low: { tasks: 2, pending: 1, dwarf: ['haiku:medium'], qa: ['luna:medium'], agents: { dwarf: ['none'], qa: ['none'] } },
      medium: { tasks: 1, pending: 0, dwarf: [], qa: [], agents: { dwarf: [], qa: [] } },
      high: { tasks: 0, pending: 0, dwarf: [], qa: [], agents: { dwarf: [], qa: [] } },
    },
    models: {
      'sonnet:high': 'claude-sonnet-5-5 on claude',
      'sol:high': 'gpt-6.2-sol on codex',
      'sol:xhigh': 'gpt-6.2-sol on codex',
      'haiku:medium': 'claude-haiku-5-5 on claude',
      'luna:medium': 'gpt-6-luna on codex',
    },
    registry: { opus: [['claude', 'claude-opus-5-5']], sol: [['codex', 'gpt-6.2-sol']], haiku: [['claude', 'claude-haiku-5-5']] },
    agents: null,
    ...over,
  }
}
