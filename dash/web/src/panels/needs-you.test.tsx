// Needs you (E1): what waits for you across every run, each row with its action, each action through
// the confirm dialog.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, runSummary, task } from '@/test/runs'
import NeedsYouPanel from './needs-you'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const statuses = [
  { id: 'payout-day', status: 'NEEDS_INPUT', difficulty: 'medium', title: 'Reconcile payouts', accepted: false },
  { id: 'retry-backoff', status: 'NEEDS_DECISION', difficulty: 'high', title: 'Parallel uploads', accepted: false },
  { id: 'deploy', status: 'EXTERNAL', difficulty: null, title: 'Deploy to staging', accepted: false },
  { id: 'docs', status: 'MERGED', difficulty: 'low', title: 'Docs', accepted: false },
]

const waitingRun = runSummary({ counts: { NEEDS_INPUT: 1, NEEDS_DECISION: 1, EXTERNAL: 1, MERGED: 1 }, task_statuses: statuses })

function waitingDetail() {
  return runDetail({
    counts: waitingRun.counts,
    task_statuses: waitingRun.task_statuses,
    tasks: [
      task({
        id: 'payout-day',
        title: 'Reconcile payouts',
        status: 'NEEDS_INPUT',
        attempts_total: 1,
        needs_input: 'The implementer asked:\nWhich date column decides the payout day?\nThe bank file has a booking date and a value date.',
        executions: [execution({ ended: Date.now() / 1000 - 740 })],
      }),
      task({
        id: 'retry-backoff',
        title: 'Parallel uploads',
        status: 'NEEDS_DECISION',
        decision: { reasons: ['cap'], text: '## Review keeps failing\nNo stronger model is left to escalate to.' },
      }),
      task({ id: 'deploy', title: 'Deploy to staging', status: 'EXTERNAL' }),
      task({ id: 'docs', title: 'Docs', status: 'MERGED' }),
    ],
  })
}

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function panel() {
  const bodies: unknown[] = []
  const h = await renderPanel(<NeedsYouPanel />, {
    routes: {
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'x' }), state: 'running' },
    },
  })
  return { h, bodies }
}

const item = (id: string) => document.querySelector<HTMLElement>(`[data-task="${id}"]`)!

describe('Needs you', () => {
  it('says so when nothing waits', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [runSummary()] })
    expect(screen.getByText('Nothing waits for you')).toBeInTheDocument()
  })

  it('lists a question, a decision and an external step, each with its action', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [waitingRun, runSummary({ key: 'k2' })] })
    // Until the run's details arrive, its waiting tasks show from the run list.
    expect(screen.getByText('Reconcile payouts').closest('li')).toHaveAttribute('aria-busy', 'true')
    h.send('run:k1', waitingDetail())
    const q = item('payout-day')
    expect(within(q).getByText('Question')).toBeInTheDocument()
    expect(within(q).getByText('Which date column decides the payout day?')).toBeInTheDocument()
    expect(within(q).getByText('The bank file has a booking date and a value date.')).toBeInTheDocument()
    expect(within(q).getByText('12m')).toBeInTheDocument()
    expect(within(q).getByRole('textbox', { name: 'Your answer to payout-day' })).toBeInTheDocument()
    const d = item('retry-backoff')
    expect(within(d).getByText('Decision')).toBeInTheDocument()
    expect(within(d).getByText(/it used every attempt it had/)).toBeInTheDocument()
    expect(within(d).getByText(/No stronger model is left/)).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Accept' })).toBeInTheDocument()
    const x = item('deploy')
    expect(within(x).getByText('Step outside forge')).toBeInTheDocument()
    expect(within(x).getByRole('button', { name: 'Mark done' })).toBeDisabled()
    expect(item('docs')).toBeNull()
  })

  it('answers a question through the confirm dialog, and the row leaves once forge accepted it', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    await userEvent.type(within(item('payout-day')).getByRole('textbox'), 'The value date')
    await userEvent.click(within(item('payout-day')).getByRole('button', { name: 'Send' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Send this answer to payout-day?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.answer', run: 'k1', task: 'payout-day', text: 'The value date' }])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'control.answer' }), state: 'done', exit: 0 })
    await waitFor(() => expect(item('payout-day')).toBeNull())
    expect(item('retry-backoff')).not.toBeNull()
  })

  it('decides with a choice and a reason', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    const d = item('retry-backoff')
    await userEvent.click(within(d).getByRole('button', { name: 'Retry' }))
    const decide = within(d).getByRole('button', { name: 'Decide' })
    expect(decide).toBeDisabled() // a decision needs its reason
    await userEvent.selectOptions(within(d).getByRole('combobox'), '3')
    await userEvent.type(within(d).getByRole('textbox', { name: 'Why' }), 'the fix is close')
    await userEvent.click(decide)
    expect(await screen.findByText('Give retry-backoff 3 more attempts?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.decide', run: 'k1', task: 'retry-backoff', reason: 'the fix is close', choice: 'retry=3' }])
  })

  it('accepts the work, or retries it with another dwarf', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    const d = item('retry-backoff')
    await userEvent.click(within(d).getByRole('button', { name: 'Another dwarf' }))
    await userEvent.type(within(d).getByRole('textbox', { name: 'The dwarf for retry-backoff' }), 'opus:high')
    await userEvent.type(within(d).getByRole('textbox', { name: 'Why' }), 'needs a stronger model')
    await userEvent.click(within(d).getByRole('button', { name: 'Decide' }))
    expect(await screen.findByText('Retry retry-backoff with opus:high?')).toBeInTheDocument()
    expect(bodies[0]).toEqual({ kind: 'control.decide', run: 'k1', task: 'retry-backoff', reason: 'needs a stronger model', dwarf: 'opus:high' })
  })

  it('keeps an answer, a decision and evidence half written while another page shows', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    await userEvent.type(within(item('payout-day')).getByRole('textbox'), 'The value')
    await userEvent.click(within(item('retry-backoff')).getByRole('button', { name: 'Retry' }))
    await userEvent.selectOptions(within(item('retry-backoff')).getByRole('combobox'), '5')
    await userEvent.type(within(item('retry-backoff')).getByRole('textbox', { name: 'Why' }), 'the fix is')
    await userEvent.type(within(item('deploy')).getByRole('textbox'), 'https://ci')
    h.comeBack()
    await waitFor(() => expect(item('payout-day')).not.toBeNull())
    expect(within(item('payout-day')).getByRole('textbox')).toHaveValue('The value')
    expect(within(item('retry-backoff')).getByRole('button', { name: 'Retry' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(item('retry-backoff')).getByRole('combobox')).toHaveValue('5')
    expect(within(item('retry-backoff')).getByRole('textbox', { name: 'Why' })).toHaveValue('the fix is')
    expect(within(item('deploy')).getByRole('textbox')).toHaveValue('https://ci')
  })

  it('marks an external step done with its evidence', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    const x = item('deploy')
    await userEvent.type(within(x).getByRole('textbox'), 'https://ci.example/deploy/41')
    await userEvent.click(within(x).getByRole('button', { name: 'Mark done' }))
    expect(await screen.findByText('Mark deploy done?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.done', run: 'k1', task: 'deploy', evidence: 'https://ci.example/deploy/41' }])
  })

  it('lists a plan that waits for approval this week: Review plan opens it, Discard only for one the app planned', async () => {
    const now = Math.floor(Date.now() / 1000)
    const pending = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, status: 'PENDING', difficulty: 'low', title: `T${i}`, accepted: false }))
    const waits = (key: string, over: Parameters<typeof runSummary>[0] = {}) =>
      runSummary({ key, approval: 'waiting', counts: { PENDING: 6 }, task_count: 6, task_statuses: pending(6), updated: now - 3600, ...over })
    const bodies: unknown[] = []
    const h = await renderPanel(<NeedsYouPanel />, {
      routes: {
        '/app/plans': { plans: [{ key: 'p1', app: true, plan_dir: '/plans/p1', state: 'waiting', made: now - 3600 }] },
        'POST /app/commands': (body: { kind: string }) => {
          bodies.push(body)
          return prepared(body)
        },
      },
    })
    const open = vi.spyOn(h.store, 'openPlan')
    h.send('runs', {
      runs: [
        waits('p1', { goal: 'Paginate the product search', repo_root: '/src/catalog-service' }),
        waits('p2', { goal: 'Planned in a session' }),
        waits('p3', { goal: 'Put aside', updated: now - 8 * 86_400 }),
      ],
    })
    const row = (key: string) => document.querySelector<HTMLElement>(`[data-plan="${key}"]`)
    const mine = row('p1')!
    expect(within(mine).getByText('Plan to approve')).toBeInTheDocument()
    expect(within(mine).getByText('Plan ready: Paginate the product search')).toBeInTheDocument()
    expect(within(mine).getByText('6 tasks · catalog-service')).toBeInTheDocument()
    expect(row('p3')).toBeNull() // waited more than a week
    await waitFor(() => expect(within(mine).getByRole('button', { name: 'Discard' })).toBeInTheDocument())
    expect(within(row('p2')!).queryByRole('button', { name: 'Discard' })).toBeNull()
    await userEvent.click(within(row('p2')!).getByRole('button', { name: 'Review plan' }))
    expect(open).toHaveBeenCalledWith('p2')
    await userEvent.click(within(mine).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('Discard this plan?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.discard', plan: 'p1' }])
  })

  it('links the task to its run page, and picks it', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    const link = within(item('deploy')).getByRole('link', { name: /^deploy ·/ })
    expect(link.getAttribute('href')).toBe('#/runs/k1/tasks?task=deploy')
    const go = vi.spyOn(h.store, 'go')
    await userEvent.click(link)
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'deploy' })
    expect(go).toHaveBeenCalled()
  })
})
