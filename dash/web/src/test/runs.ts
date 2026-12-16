// forge's answers for component tests: whole, valid values (forge.test checks them against their
// shapes), each changed through overrides.
import type { Execution, ExecutionDetail, Finding, RunDetail, RunSummary, Task, TaskChecks, TaskDetail } from '@/lib/forge'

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

export function finding(over: Partial<Finding> = {}): Finding {
  return {
    severity: 'P1',
    status: 'CONFIRMED',
    location: 'auth/tokens.py',
    line: 42,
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
