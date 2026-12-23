// The inspector (E6): the picked task's attempt trail, its findings and checks; the run's totals,
// settings and final review; the exact prompts, to copy.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetail, Task } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, executionDetail, runDetail, task, taskChecks, taskDetail } from '@/test/runs'
import InspectorPanel from './inspector'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000

// A task that failed review once and passed the second time.
function twoAttempts(): Task {
  return task({
    attempt: 2,
    attempts_total: 2,
    trail: [
      {
        attempt: 1,
        dwarf: 'sonnet:high',
        verdict: 'FAIL',
        findings: { P0: 0, P1: 1, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: 1, worst: 'P1' },
        worst: 'P1',
        reason: 'review failed',
        executions: ['token-model-dwarf-1', 'token-model-qa-1'],
      },
      { attempt: 2, dwarf: 'sonnet:high', verdict: 'PASS', findings: null, worst: null, reason: 'passed', executions: ['token-model-dwarf-2', 'token-model-qa-2'] },
    ],
    executions: [
      execution({ id: 'token-model-dwarf-1', attempt: 1, started: T0, ended: T0 + 300, duration_s: 300 }),
      execution({
        id: 'token-model-qa-1',
        role: 'qa',
        attempt: 1,
        verdict: 'FAIL',
        started: T0 + 300,
        ended: T0 + 420,
        duration_s: 120,
        model: { spec: 'sol:high', alias: 'sol', harness: 'codex', model: 'gpt-sol', effort: 'high', clamped: 'xhigh' },
      }),
      execution({ id: 'token-model-dwarf-2', attempt: 2, started: T0 + 430, ended: T0 + 600, duration_s: 170, exit_code: 2 }),
      execution({ id: 'token-model-qa-2', role: 'qa', attempt: 2, verdict: 'PASS', started: T0 + 600, ended: T0 + 660, duration_s: 60 }),
    ],
  })
}

function run(): RunDetail {
  const detail = runDetail()
  detail.tasks[0] = twoAttempts()
  return detail
}

const ROUTES = {
  '/api/runs/k1/tasks/token-model': taskDetail(),
  '/api/runs/k1/tasks/token-model/checks': taskChecks(),
  '/api/runs/k1/executions/token-model-dwarf-1': executionDetail({ id: 'token-model-dwarf-1' }),
}

async function inspect(values: Record<string, unknown> = {}) {
  const m = await renderPanel(<InspectorPanel />, { values: { selection: { run: 'k1', task: 'token-model' }, ...values }, routes: ROUTES })
  m.send('run:k1', run())
  return m
}

describe('Inspector', () => {
  it("shows each attempt with its verdict and every step's model, time, tokens and outcome", async () => {
    await inspect()
    const attempts = screen.getAllByText((_, el) => el?.getAttribute('data-slot') === 'attempt')
    expect(attempts).toHaveLength(2)
    expect(attempts[0]).toHaveTextContent('Review failed')
    expect(attempts[1]).toHaveTextContent('Review passed')
    const steps = within(attempts[0]).getAllByText((_, el) => el?.getAttribute('data-slot') === 'step')
    expect(steps.map((s) => within(s).getAllByText(/^(Dwarf|QA)$/)[0].textContent)).toEqual(['Dwarf', 'QA'])
    expect(steps[0]).toHaveTextContent('1.2k in · 300 cached · 800 out')
    expect(steps[0]).toHaveTextContent('5m00s')
    expect(steps[1]).toHaveTextContent('gpt-sol · effort clamped from xhigh')
    expect(steps[1]).toHaveTextContent('failed')
    expect(attempts[1]).toHaveTextContent('exit 2')
    expect(screen.getByText('attempt 2 of 8 · wave 1', { exact: false })).toBeInTheDocument()
  })

  it("lists every review's findings, and each attempt's checks against the commands its criteria name", async () => {
    await inspect()
    expect(await screen.findByText('Tokens never expire')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open auth/tokens.py:42 in the diff' }).parentElement).toHaveTextContent('confirmed · auth/tokens.py:42')
    expect(screen.getByText('No findings.')).toBeInTheDocument() // the passing review
    expect(screen.getByText('tests passed')).toBeInTheDocument()
    expect(await screen.findByText('pytest -q')).toBeInTheDocument()
    expect(screen.getByText('Dwarf · exit 1 · 30 passed · 2 failed · 12s')).toBeInTheDocument()
    expect(screen.getByText('pytest -q tests/test_tokens.py').parentElement).toHaveTextContent('not run')
  })

  it('counts what a review left for the user to decide', async () => {
    const m = await inspect()
    expect(screen.queryByText('2 for you to decide')).not.toBeInTheDocument()
    const detail = run()
    detail.tasks[0].trail[1].findings = { P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, decision: 2, confirmed: 0, worst: null }
    m.send('run:k1', detail)
    expect(await screen.findByText('2 for you to decide')).toBeInTheDocument()
  })

  it("says so when forge cannot give a task's details", async () => {
    const m = await renderPanel(<InspectorPanel />, { values: { selection: { run: 'k1', task: 'token-model' } } })
    m.send('run:k1', run())
    expect(await screen.findAllByText('Could not read them: not found.', {}, { timeout: 2000 })).toHaveLength(2) // findings and checks
  })

  it("shows the run's totals, settings and final review on the Run tab, until another task is picked", async () => {
    const m = await inspect()
    await userEvent.click(screen.getByRole('tab', { name: 'Run' }))
    const totals = [...screen.getByLabelText('Run totals').querySelectorAll('[data-slot=stat]')].map((stat) => [stat.querySelector('dd')?.textContent, stat.querySelector('dt')?.textContent])
    expect(totals.slice(0, 3)).toEqual([['2', 'tasks'], ['4', 'attempts'], ['0', 'findings']])
    expect(screen.getByText('Timeout').parentElement).toHaveTextContent('45m00s')
    expect(screen.getByText('Gate').parentElement).toHaveTextContent('P2 blocks')
    expect(screen.getByText('No final review yet.')).toBeInTheDocument()
    act(() => m.store.selection.pickTask('tests'))
    expect(screen.getByRole('tab', { name: 'Task', selected: true })).toBeInTheDocument()
  })

  it('keeps the prompts in front from one task to the next', async () => {
    const m = await inspect()
    await userEvent.click(screen.getByRole('tab', { name: 'Prompts' }))
    act(() => m.store.selection.pickTask('tests'))
    expect(screen.getByRole('tab', { name: 'Prompts', selected: true })).toBeInTheDocument()
  })

  it("shows the run's critical path on the Run tab, with the waits in it, and opens a task on it", async () => {
    const m = await renderPanel(<InspectorPanel />, { values: { selection: { run: 'k1', task: null }, 'inspector.tab': 'run' }, routes: ROUTES })
    const detail = run()
    // tests started three minutes after token-model merged
    detail.tasks[1] = { ...detail.tasks[1], executions: [execution({ id: 'tests-dwarf-2', attempt: 2, started: T0 + 600, ended: null, state: 'running', duration_s: null })] }
    m.send('run:k1', detail)
    const path = await screen.findByRole('list', { name: 'The critical path' }, { timeout: 3000 })
    expect(path).toHaveTextContent(/^token-model→ waited 3m.*→tests$/)
    expect(path.closest('section')).toHaveTextContent('2 tasks')
    await userEvent.click(within(path).getByRole('button', { name: 'Open tests in the Task tab' }))
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'tests' })
    expect(screen.getByRole('tab', { name: 'Task', selected: true })).toBeInTheDocument()
  })

  it('shows the exact prompt of the task and of each step, to copy', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await inspect({ 'inspector.tab': 'prompts' })
    expect(await screen.findByText('Add a token table with hashing and expiry.')).toBeInTheDocument()
    const first = screen.getByRole('heading', { name: /Dwarf · attempt 1/ }).closest('section')!
    await userEvent.click(within(first).getByRole('button', { name: 'Show' }))
    expect(await within(first).findByText('You are a dwarf. Build the token table.')).toBeInTheDocument()
    await userEvent.click(within(first).getByRole('button', { name: 'Copy the prompt' }))
    expect(writeText).toHaveBeenCalledWith('You are a dwarf. Build the token table.')
    await waitFor(() => expect(within(first).getByRole('button', { name: 'Copied the prompt' })).toBeInTheDocument())
  })

  it('shows a subtask of a split task, and opens its sub-plan', async () => {
    const m = await renderPanel(<InspectorPanel />, { values: { selection: { run: 'k1', task: 'tests/unit' } } })
    const detail = run()
    detail.tasks[1] = {
      ...detail.tasks[1],
      decomposition: {
        decision: 'split',
        reason: null,
        by: 'planner',
        sub: { key: 'sub1', run_id: null, path: '/runs/sub1' },
        nodes: [{ id: 'tests/unit', parent: 'tests', run: 'sub1', task: 'unit', level: 1, title: 'Unit tests', status: 'FAIL', model: 'sonnet:high', attempts: 3, has_diff: true }],
      },
    }
    m.send('run:k1', detail)
    expect(screen.getByText('Unit tests')).toBeInTheDocument()
    expect(screen.getByText('Attempts').parentElement).toHaveTextContent('3')
    await userEvent.click(screen.getByRole('button', { name: 'Open its sub-plan' }))
    expect(m.store.selection.get()).toEqual({ run: 'sub1', task: null })
  })

  it('shows the run while no task is picked, and offers the tasks on the Task tab', async () => {
    const m = await renderPanel(<InspectorPanel />, { values: { selection: { run: 'k1', task: null } } })
    m.send('run:k1', run())
    expect(screen.getByRole('tab', { name: 'Run', selected: true })).toBeInTheDocument()
    expect(screen.getByLabelText('Run totals')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Task' }))
    expect(within(screen.getAllByRole('list', { name: 'Tasks to pick' })[0]).getAllByRole('button').length).toBeGreaterThan(0)
  })
})
