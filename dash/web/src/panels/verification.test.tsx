// Verification (E7): the failing tests first, each opening its lane's log at its line; every lane with
// its state, counts, reruns and output; a single command's step and output; the environment banner.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetail, Verification, VerificationLane } from '@/lib/forge'
import type { RunEnvironment } from '@/lib/verification'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, inTwo, runDetail } from '@/test/runs'
import TasksPanel from './tasks'
import VerificationPanel from './verification'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000

function lane(over: Partial<VerificationLane> & { name: string }): VerificationLane {
  return {
    command: `make ${over.name}`,
    group: null,
    first: false,
    retries: null,
    state: 'pass',
    exit: 0,
    started: T0 + 1300,
    ended: T0 + 1310,
    duration_s: 10,
    idle_s: null,
    runs: [{ k: 1, kind: 'initial', started: T0 + 1300, ended: T0 + 1310, exit: 0, log: `verification.lane.${over.name}.run-1.log` }],
    step: null,
    last_line: null,
    last_output_at: null,
    log: `verification.lane.${over.name}.log`,
    tests: null,
    ...over,
  }
}

const CARD = { name: 'checkout.Pay.test_card', suite: 'checkout', file: 'e2e.xml', message: 'timed out after 30s', excerpt: 'Traceback: waiting for #pay', known: true, log_line: 12 }
const REFUND = { name: 'checkout.Pay.test_refund', suite: 'checkout', file: 'e2e.xml', message: 'expected 200, got 500', excerpt: 'POST /refund returned 500', known: false, log_line: null }

// The lanes verification forge-ui's run_fixture writes: unit flaky, e2e failed with a known and a new
// failing test, lint passed.
function lanesVerification(): Verification {
  const runs = (name: string, exits: number[]) =>
    exits.map((exit, i) => ({ k: i + 1, kind: i ? 'rerun' : 'initial', started: T0 + 1300 + 40 * i, ended: T0 + 1330 + 40 * i, exit, log: `verification.lane.${name}.run-${i + 1}.log` }))
  return {
    status: 'FAIL',
    command: 'python3 -m unittest',
    state: 'done',
    mode: 'lanes',
    log_tail: null,
    runs: [],
    live: null,
    mutated: false,
    lanes: [
      lane({ name: 'unit', state: 'flaky', exit: 0, runs: runs('unit', [1, 0]), duration_s: 50, tests: { pass: 120, fail: 0, skip: 0, error: 0, failing: [], truncated: false } }),
      lane({
        name: 'e2e',
        group: 'browser',
        state: 'fail',
        exit: 1,
        runs: runs('e2e', [1, 1]),
        duration_s: 70,
        command: 'bin/e2e --out out',
        last_line: '2 failed, 30 passed',
        tests: { pass: 30, fail: 2, skip: 1, error: 0, failing: [CARD, REFUND], truncated: false },
      }),
      lane({ name: 'lint', state: 'pass', last_line: 'clean' }),
    ],
    failing: [
      { ...CARD, lane: 'e2e' },
      { ...REFUND, lane: 'e2e' },
    ],
  }
}

function verifiedRun(verification: Verification = lanesVerification()): RunDetail {
  return runDetail({
    verification,
    verification_status: verification.status,
    timeline: { started: T0, ended: T0 + 1372, runs: [], verifications: [execution({ id: 'verification-1', role: 'verification', duration_s: 72 })] },
  })
}

const LOG = (lines: string[], first = 1) => ({ name: 'verification.lane.e2e.log', size: 4000, mtime: T0 + 1400, tail: lines.join('\n') + '\n', tail_first_line: first, truncated: false })

function environment(): RunEnvironment {
  const hit = (task: string) => ({ task, attempt: 1, role: 'dwarf', execution: `${task}-dwarf-1`, command: 'npm run db:up', line: 'Error response from daemon: all predefined address pools have been fully subnetted' })
  return {
    run: 'k1',
    problems: [
      { problem: 'docker-pools', label: 'Docker ran out of network address pools', tasks: ['token-model', 'tests'], count: 3, hits: [hit('token-model'), hit('tests')] },
      { problem: 'port', label: 'A port was already in use', tasks: ['tests'], count: 1, hits: [hit('tests')] },
    ],
    warnings: [],
  }
}

async function open(run: RunDetail = verifiedRun(), routes: Record<string, unknown> = {}) {
  const h = await renderPanel(<VerificationPanel />, {
    values: { selection: { run: 'k1', task: null } },
    routes: {
      '/api/runs/k1/environment': { run: 'k1', problems: [], warnings: [] },
      '/api/runs/k1/verification/lanes/e2e/log/lines/2': {
        name: 'verification.lane.e2e.log',
        size: 4000,
        first_line: 2,
        lines: Array.from({ length: 15 }, (_, i) => (i + 2 === 12 ? 'FAIL checkout.Pay.test_card: timed out after 30s' : `line ${i + 2}`)),
        truncated: false,
      },
      '/api/runs/k1/verification/lanes/e2e/log': LOG(['e2e output', '2 failed, 30 passed']),
      '/api/runs/k1/verification/lanes/e2e/runs/1/log': LOG(['e2e run 1']),
      ...routes,
    },
  })
  h.send('run:k1', run)
  await screen.findAllByRole('heading', { level: 2 }) // one for each repository
  return h
}

describe('Verification', () => {
  it('lists the failing tests first, new before known, and opens the log at the line that names one', async () => {
    const h = await open()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Failed')
    expect(screen.getByText('3 lanes · 2 reruns')).toBeInTheDocument()
    expect(screen.getByText('Flaky, passed on a rerun: unit.')).toBeInTheDocument()
    const failing = screen.getByRole('region', { name: /^Failing tests/ })
    expect(within(failing).getByRole('heading')).toHaveTextContent('Failing tests · 1 new · 1 known')
    const names = within(failing).getAllByText(/^checkout\.Pay\./).map((el) => el.textContent)
    expect(names).toEqual(['checkout.Pay.test_refund', 'checkout.Pay.test_card'])
    expect(within(failing).getByText('known to fail before this run')).toBeInTheDocument()
    expect(within(failing).getByText('new in this run')).toBeInTheDocument()
    await userEvent.click(within(failing).getByRole('button', { name: 'log, line 12: checkout.Pay.test_card' }))
    const log = await screen.findByLabelText('verification.lane.e2e.log from line 2')
    const marked = log.querySelector('[aria-current="true"]')
    expect(marked).toHaveTextContent('12FAIL checkout.Pay.test_card: timed out after 30s')
    expect(h.fetch.mock.calls.some(([path]) => path === '/api/runs/k1/verification/lanes/e2e/log/lines/2')).toBe(true)
    // A test no line names opens its lane's output instead.
    await userEvent.click(within(failing).getByRole('button', { name: 'lane output: checkout.Pay.test_refund' }))
    expect(await screen.findByText("No line of the log names this test: here is the lane's output.")).toBeInTheDocument()
    expect(await screen.findByLabelText('Output of e2e')).toHaveTextContent('2 failed, 30 passed')
  })

  it("shows every lane's state, counts and reruns, and its output, the whole log or one run's", async () => {
    const h = await open()
    const lanes = within(screen.getByRole('region', { name: 'Lanes' })).getAllByRole('button')
    expect(lanes.map((b) => b.querySelector('.font-semibold')?.textContent)).toEqual(['unit', 'e2e', 'lint'])
    expect(lanes[0]).toHaveTextContent('Passed on a rerun · 120 passed · 0 failed · rerun 1')
    expect(lanes[1]).toHaveTextContent('bin/e2e --out out')
    expect(lanes[1]).toHaveTextContent('Failed · 30 passed · 2 failed · 1 skipped · rerun 1')
    expect(lanes[1]).toHaveTextContent('group browser')
    expect(lanes[1]).toHaveTextContent('1m10s')
    expect(lanes[2]).toHaveTextContent('Passed')
    await userEvent.click(lanes[1])
    expect(lanes[1]).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByLabelText('Output of e2e')).toHaveTextContent('2 failed, 30 passed')
    const runs = screen.getByRole('group', { name: 'Which output of e2e' })
    expect(within(runs).getAllByRole('button').map((b) => b.textContent)).toEqual(['Whole log', 'Run 1 · exit 1', 'Rerun 1 · exit 1'])
    await userEvent.click(within(runs).getByRole('button', { name: 'Run 1 · exit 1' }))
    await waitFor(() => expect(screen.getByLabelText('Output of e2e')).toHaveTextContent('e2e run 1'))
    expect(h.fetch.mock.calls.some(([path]) => path === '/api/runs/k1/verification/lanes/e2e/runs/1/log')).toBe(true)
  })

  it("follows a single command while it runs: its step, its last line, a long silence, its output", async () => {
    const now = Date.now() / 1000
    const run = verifiedRun({
      status: 'RUNNING',
      command: 'make check',
      state: 'running',
      mode: 'single',
      log_tail: 'built\n',
      runs: [],
      live: { started: now - 600, step: { name: 'unit', started: null }, last_line: 'running 40 tests', last_output_at: now - 420, idle_s: 420, log: 'verification.log' },
      mutated: false,
      lanes: null,
      failing: [],
    })
    await open(run, { '/api/runs/k1/verification/log': { ...LOG(['::forge step name=unit state=start', 'running 40 tests']), name: 'verification.log' } })
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Running')
    expect(screen.getByText('make check')).toBeInTheDocument()
    expect(screen.getByText('step unit · running 40 tests')).toBeInTheDocument()
    expect(screen.getByText('no output for 7 min')).toBeInTheDocument()
    expect(await screen.findByLabelText('Output')).toHaveTextContent('running 40 tests')
  })

  it('says when the run has not been verified yet', async () => {
    const h = await renderPanel(<VerificationPanel />, { values: { selection: { run: 'k1', task: null } }, routes: { '/api/runs/k1/environment': { run: 'k1', problems: [], warnings: [] } } })
    h.send('run:k1', runDetail())
    expect(await screen.findByText('Not verified yet')).toBeInTheDocument()
    expect(screen.getByText(/once every task has merged. 1 of 2 have, 1 to go\./)).toBeInTheDocument()
  })

  // What a try to take the run in found: its own checks pass, and those of main and the run together do not.
  const single = (status: string, command = 'make check'): Verification => ({ status, command, state: 'done', mode: 'single', log_tail: 'the end\n', runs: [{ n: 1, kind: 'initial', exit: status === 'PASS' ? 0 : 1, duration_s: 62, log: 'verification.log', lane: null }], live: null, mutated: false, lanes: null, failing: [] })
  const taken = (state: string, checks: Verification | null, own: Verification = single('PASS')) =>
    runDetail({
      ...verifiedRun(own),
      integration: { base: null, accepted: null, integrations: [{ name: 'integrate-9-1', at: Date.now() / 1000 - 300, ended: null, state, branch: 'main', commit: null, conflicts: [], checks }] },
    })
  const logs = {
    '/api/runs/k1/verification/log': { ...LOG(['alone: 20 pass']), name: 'verification.log' },
    '/api/runs/k1/integrations/integrate-9-1/verification/log': { ...LOG(['together: 1 fails']), name: 'verification.log' },
  }

  it('shows the checks that kept the run out of the branch first, and its own at a key', async () => {
    await open(taken('checks', single('FAIL', 'make unit\nmake e2e\n')), logs)
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Failed')
    expect(screen.getByText('On main and this run together, 5 min ago.')).toBeInTheDocument()
    expect(screen.getByText('1m02s')).toBeInTheDocument()
    // Each command on its line, as the project wrote them.
    expect(screen.getByText(/make unit\s+make e2e/)).toHaveClass('whitespace-pre-wrap')
    expect(await screen.findByLabelText('Output')).toHaveTextContent('together: 1 fails')
    const which = within(screen.getByRole('group', { name: 'Which checks' }))
    expect(which.getAllByRole('button').map((key) => [key.textContent, key.getAttribute('aria-pressed')])).toEqual([['With main', 'true'], ['This run alone', 'false']])
    await userEvent.click(which.getByRole('button', { name: 'This run alone' }))
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Passed')
    await waitFor(() => expect(screen.getByLabelText('Output')).toHaveTextContent('alone: 20 pass'))
  })

  it('begins with what matters in the run, or the try, that comes after the one where its own were picked', async () => {
    const next = '/api/runs/k1/integrations/integrate-9-2/verification/log'
    const failed = taken('checks', single('FAIL'))
    const h = await open(failed, { ...logs, [next]: { ...LOG(['together again: 1 fails']), name: 'verification.log' } })
    await userEvent.click(screen.getByRole('button', { name: 'This run alone' }))
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Passed')
    // It stays picked while the run says more of itself.
    h.send('run:k1', { ...failed, updated: T0 + 1500 })
    expect(screen.getByRole('button', { name: 'This run alone', pressed: true })).toBeInTheDocument()
    const [tried] = failed.integration!.integrations
    h.send('run:k1', { ...failed, integration: { ...failed.integration!, integrations: [{ ...tried, name: 'integrate-9-2' }, tried] } })
    expect(await screen.findByRole('button', { name: 'With main', pressed: true })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Failed')
    await waitFor(() => expect(screen.getByLabelText('Output')).toHaveTextContent('together again: 1 fails'))
  })

  it('shows its own first once the two are together, and what lanes of the two print', async () => {
    const line = '/api/runs/k1/integrations/integrate-9-1/verification/lanes/e2e/log/lines/2'
    const h = await open(taken('merged', lanesVerification()), { ...logs, [line]: { name: 'verification.lane.e2e.log', size: 40, first_line: 2, lines: ['one', 'two'], truncated: false } })
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Passed')
    await userEvent.click(screen.getByRole('button', { name: 'With main' }))
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Failed')
    await userEvent.click(screen.getByRole('button', { name: 'log, line 12: checkout.Pay.test_card' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === line)).toBe(true))
  })

  it('has those of each repository of a run in several under its name, first those that fail', async () => {
    const { repos } = inTwo()
    const each = (web: Verification, api: Verification) => repos.map((repo) => ({ ...repo, verification: repo.name === 'web' ? web : api }))
    const all = single('FAIL')
    const log = (path: string, said: string) => ({ [`/api/runs/k1/${path}verification/log`]: { ...LOG([said]), name: 'verification.log' } })
    const routes = { ...log('repos/api/', 'api: 1 fails'), ...log('repos/web/', 'web: 20 pass'), ...log('integrations/integrate-9-1/repos/web/', 'web and main: 2 fail') }
    const h = await open({ ...verifiedRun(all), repos: each(single('PASS'), single('FAIL', 'pytest')) }, routes)
    const parts = () => screen.getAllByRole('region', { name: /^Checks of / }).map((part) => part.dataset.repo)
    expect(parts()).toEqual(['api', 'web'])
    expect(screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)).toEqual(['api: failed', 'web: passed'])
    const api = within(screen.getByRole('region', { name: 'Checks of api' }))
    expect(api.getByText('pytest')).toBeInTheDocument()
    expect(await api.findByLabelText('Output')).toHaveTextContent('api: 1 fails')
    // One that names no checks says so, and one that the run changed nothing in is not there.
    const none: Verification = { ...single('UNVERIFIED'), command: null, log_tail: null, runs: [] }
    h.send('run:k1', { ...verifiedRun(all), repos: each(single('PASS'), none) })
    expect(await screen.findByText('has no checks to run.')).toBeInTheDocument()
    h.send('run:k1', { ...verifiedRun(all), repos: each(single('PASS'), none).map((repo) => ({ ...repo, changed: repo.name === 'web' })) })
    await waitFor(() => expect(parts()).toEqual(['web']))
    // A try to take it in has those of each on its own branch and the run together.
    const own = { state: 'checks', conflicts: [], commit: null }
    const [tried] = taken('checks', all).integration!.integrations
    const together = { ...tried, repo: 'web', repos: [{ name: 'web', branch: 'main', checks: single('FAIL'), ...own }, { name: 'api', branch: 'develop', checks: single('PASS'), ...own, state: 'held' }] }
    h.send('run:k1', { ...verifiedRun(single('PASS')), repos: each(single('PASS'), single('PASS')), integration: { base: null, accepted: null, integrations: [together] } })
    expect(await screen.findByRole('button', { name: 'With main of web and develop of api', pressed: true })).toBeInTheDocument()
    expect(screen.getByText('On develop and this run together, 5 min ago.')).toBeInTheDocument()
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Checks of web' })).getByLabelText('Output')).toHaveTextContent('web and main: 2 fail'))
  })

  it('says which of several repositories have none, and that each names its own', async () => {
    const none: Verification = { status: 'UNVERIFIED', command: null, state: 'done', mode: 'single', log_tail: null, runs: [], live: null, mutated: false, lanes: null, failing: [] }
    const tasks = runDetail().tasks.map((task) => ({ ...task, status: 'MERGED', merged_at: T0 }))
    const h = await renderPanel(<VerificationPanel />, { values: { selection: { run: 'k1', task: null } }, routes: { '/api/runs/k1/environment': { run: 'k1', problems: [], warnings: [] }, '/api/projects': { projects: [] } } })
    h.send('run:k1', runDetail({ ...inTwo(), tasks, verification: none, verification_status: 'UNVERIFIED', repos: inTwo().repos.map((repo) => ({ ...repo, verification: none })) }))
    expect(await screen.findByText('This run was not verified')).toBeInTheDocument()
    expect(screen.getByText(/^web and api name no checks\. Give each a verify command/)).toBeInTheDocument()
  })

  it('says how a project gets checks where it has none, and has no switch to nothing', async () => {
    const none: Verification = { status: 'UNVERIFIED', command: null, state: 'done', mode: 'single', log_tail: null, runs: [], live: null, mutated: false, lanes: null, failing: [] }
    const done = (over: Partial<RunDetail>) => ({ ...over, tasks: runDetail().tasks.map((task) => ({ ...task, status: 'MERGED', merged_at: T0 })), repo: '/src/shop', repo_root: '/src/shop' }) as Partial<RunDetail>
    const h = await renderPanel(<VerificationPanel />, {
      values: { selection: { run: 'k1', task: null } },
      routes: { '/api/runs/k1/environment': { run: 'k1', problems: [], warnings: [] }, '/api/projects': { projects: [{ id: 'p1', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0 }] } },
    })
    h.send('run:k1', runDetail(done({ ...taken('merged', none, none), verification_status: 'UNVERIFIED' })))
    expect(await screen.findByText('This run was not verified')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Which checks' })).toBeNull()
    await userEvent.click(screen.getByRole('link', { name: 'Set its verify command' }))
    expect(location.hash).toBe('#/settings/forge?setting=verify-command')
    await waitFor(() => expect(h.saved.get('config.project')).toBe('p1'))
  })

  it('puts an environment problem more than one task met in a banner above the tasks', async () => {
    const h = await renderPanel(<TasksPanel />, { values: { selection: { run: 'k1', task: null } }, routes: { '/api/runs/k1/environment': environment() } })
    h.send('run:k1', runDetail())
    const banner = await screen.findByRole('note', { name: 'Environment' })
    expect(banner).toHaveTextContent('Docker ran out of network address pools in 2 tasks: token-model, tests')
    expect(banner).not.toHaveTextContent('A port was already in use') // one task only
    expect(within(banner).getByText('3 failed commands, what they said')).toBeInTheDocument()
    expect(within(banner).getAllByText('Error response from daemon: all predefined address pools have been fully subnetted')).toHaveLength(2)
    await userEvent.click(within(banner).getByRole('button', { name: 'tests' }))
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'tests' })
  })
})
