// Needs you (E1): what waits for you across every run, each row with its action, each action through
// the confirm dialog.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { forgetSharedScan } from '@/lib/model-scan'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { pickModel } from '@/test/pick-model'
import { execution, runDetail, runSummary, task } from '@/test/runs'
import NeedsYouPanel from './needs-you'

afterEach(() => {
  forgetSharedScan()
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
        needs_input: 'The implementer asked:\n\nThe bank file has a booking date and a value date. Which date column decides the payout day?',
        executions: [execution({ ended: Date.now() / 1000 - 740 })],
      }),
      task({
        id: 'retry-backoff',
        title: 'Parallel uploads',
        status: 'NEEDS_DECISION',
        attempts_total: 8,
        decision: { reasons: ['cap'], text: '## Review keeps failing\nforge-parallel.sh retry /plans/k1 retry-backoff --decide retry=N' },
      }),
      task({ id: 'deploy', title: 'Deploy to staging', status: 'EXTERNAL' }),
      task({ id: 'docs', title: 'Docs', status: 'MERGED' }),
    ],
  })
}

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function panel(values: Record<string, unknown> = {}) {
  const bodies: unknown[] = []
  const h = await renderPanel(<NeedsYouPanel />, {
    values,
    routes: {
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'x' }), state: 'running' },
      '/app/models': SCAN,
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

  it('waits for what each run says, and shows the whole list at once', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [waitingRun] })
    expect(screen.getByText('Reading the runs.')).toHaveAttribute('aria-busy', 'true')
    h.send('run:k1', waitingDetail())
    expect(screen.queryByText('Reading the runs.')).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('says first what is asked, and small under it where it comes from', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [] })
    h.send('runs', { runs: [waitingRun, runSummary({ key: 'k2' })] })
    // One that comes while the list shows: until its details arrive, its waiting tasks show from the run list.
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
    expect(within(d).getByText('retry-backoff used all of its 8 tries')).toBeInTheDocument()
    expect(d).not.toHaveTextContent('forge-parallel.sh') // forge's own words are for a terminal
    // At the cap only more tries start it again, or its parts.
    expect(within(within(d).getByRole('group')).getAllByRole('button').map((key) => key.textContent)).toEqual(['More tries', 'Split it into parts', 'Take it as it is'])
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
    // Nothing works on this run: the answer starts it again.
    expect(within(dialog).getByText('payout-day starts again with your answer, and the run goes on.')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.answer', run: 'k1', task: 'payout-day', text: 'The value date', go_on: true }])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'control.answer' }), state: 'done', exit: 0 })
    await waitFor(() => expect(item('payout-day')).toBeNull())
    expect(item('retry-backoff')).not.toBeNull()
  })

  it('leaves a run at work to take the answer itself, goes on with it should it end first, and leaves one that another session drives to that session', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', { ...waitingDetail(), at_work: { command: 'run', at: 1 } })
    const send = async () => {
      await userEvent.type(within(item('payout-day')).getByRole('textbox'), 'The value date')
      await userEvent.click(within(item('payout-day')).getByRole('button', { name: 'Send' }))
      return screen.findByRole('alertdialog')
    }
    let dialog = await send()
    const words = 'payout-day starts again with your answer as soon as the run has room for it.'
    expect(within(dialog).getByText(`${words} If the run ends before that, it goes on again.`)).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'control.answer', run: 'k1', task: 'payout-day', text: 'The value date', go_on: true })
    const cancel = async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    }
    await cancel()
    const driver = { harness: 'claude', run_id: 'k1', session: 's1', last_seen: Date.now() / 1000 - 120, stale: false }
    h.send('run:k1', { ...waitingDetail(), at_work: { command: 'run', at: 1 }, handoff: { driver, takeovers: 0 } } as never)
    dialog = await send()
    expect(within(dialog).getByText(words)).toBeInTheDocument()
    expect(bodies.at(-1)).not.toHaveProperty('go_on')
    await cancel()
    h.send('run:k1', { ...waitingDetail(), handoff: { driver, takeovers: 0 } } as never)
    dialog = await send()
    const here = within(dialog).getByRole('checkbox', { name: /Go on with the run from here/ })
    expect(within(dialog).getByText(/Claude drives this run and was last seen 2 min ago/)).toBeInTheDocument()
    expect(bodies.at(-1)).not.toHaveProperty('go_on')
    await userEvent.click(here)
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ go_on: true, take_over: true }))
  })

  it('decides with a choice and a reason, which is there to be changed', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    const d = item('retry-backoff')
    await userEvent.click(within(d).getByRole('button', { name: 'More tries' }))
    const why = within(d).getByRole('textbox', { name: 'Why' })
    expect(why).toHaveValue('Worth more tries')
    await userEvent.clear(why)
    expect(within(d).getByRole('button', { name: 'Decide' })).toBeDisabled() // a decision needs its reason
    await userEvent.selectOptions(within(d).getByRole('combobox'), '3')
    await userEvent.type(why, 'the fix is close')
    await userEvent.click(within(d).getByRole('button', { name: 'Decide' }))
    expect(await screen.findByText('Give retry-backoff 3 more tries?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.decide', run: 'k1', task: 'retry-backoff', reason: 'the fix is close', choice: 'retry=3', go_on: true }])
  })

  it('gives a task the files its review asks for, or tries it with another model', async () => {
    const { h, bodies } = await panel()
    const outside = [{ path: 'src/money.py', owner: null, owner_status: null }]
    const detail = waitingDetail()
    detail.tasks[1] = { ...detail.tasks[1], decision: { reasons: ['plan'], text: '', outside } }
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', detail)
    const d = item('retry-backoff')
    expect(within(d).getByText('retry-backoff needs a change in a file that is not its own')).toBeInTheDocument()
    expect(within(d).getByText('Its review wants a change in src/money.py, and no task has it.')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'Give it the files' }))
    await userEvent.click(within(d).getByRole('button', { name: 'Decide' }))
    expect(await screen.findByText('Let retry-backoff change src/money.py?')).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'control.decide', run: 'k1', task: 'retry-backoff', reason: 'Its review needs them', files: ['src/money.py'], go_on: true })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await userEvent.click(within(d).getByRole('button', { name: 'Another model' }))
    expect(within(d).getByRole('button', { name: 'Decide' })).toBeDisabled()
    await pickModel(within(d).getByRole('button', { description: 'The model for retry-backoff' }), 'opus')
    await userEvent.click(within(d).getByRole('button', { name: 'Decide' }))
    expect(await screen.findByText('Try retry-backoff again with opus:medium?')).toBeInTheDocument()
    expect(bodies.at(-1)).toMatchObject({ kind: 'control.decide', dwarf: 'opus:medium', reason: 'Another model may get it' })
  })

  it('keeps an answer, a decision and evidence half written while another page shows', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [waitingRun] })
    h.send('run:k1', waitingDetail())
    await userEvent.type(within(item('payout-day')).getByRole('textbox'), 'The value')
    await userEvent.click(within(item('retry-backoff')).getByRole('button', { name: 'More tries' }))
    await userEvent.selectOptions(within(item('retry-backoff')).getByRole('combobox'), '5')
    await userEvent.type(within(item('retry-backoff')).getByRole('textbox', { name: 'Why' }), ', it is close')
    await userEvent.type(within(item('deploy')).getByRole('textbox'), 'https://ci')
    h.comeBack()
    await waitFor(() => expect(item('payout-day')).not.toBeNull())
    expect(within(item('payout-day')).getByRole('textbox')).toHaveValue('The value')
    expect(within(item('retry-backoff')).getByRole('button', { name: 'More tries' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(item('retry-backoff')).getByRole('combobox')).toHaveValue('5')
    expect(within(item('retry-backoff')).getByRole('textbox', { name: 'Why' })).toHaveValue('Worth more tries, it is close')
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
    expect(bodies).toEqual([{ kind: 'control.done', run: 'k1', task: 'deploy', evidence: 'https://ci.example/deploy/41', go_on: true }])
  })

  // A run whose one task failed an hour ago, and what forge says of it.
  const hour = () => Date.now() / 1000 - 3600
  const failedStatus = { id: 'cart', status: 'FAIL', difficulty: null, title: 'The cart', accepted: false }
  const failedRun = (key = 'f1', over: Parameters<typeof runSummary>[0] = {}) =>
    runSummary({ key, goal: 'A cart for the shop', counts: { FAIL: 1 }, task_count: 1, task_statuses: [failedStatus], updated: hour(), ...over })
  const failedDetail = (key = 'f1') =>
    runDetail({ key, goal: 'A cart for the shop', counts: { FAIL: 1 }, task_count: 1, updated: hour(), tasks: [task({ id: 'cart', title: 'The cart', status: 'FAIL', merged_at: null, stopped: { why: 'same' }, attempts_total: 3 })] })
  const stopped = (key: string) => document.querySelector<HTMLElement>(`[data-needs="${key}"]`)

  it('says why a run stopped, and tries its task again from here', async () => {
    const { h, bodies } = await panel()
    h.send('runs', { runs: [] })
    h.send('runs', { runs: [failedRun()] })
    expect(stopped('f1')).toHaveAttribute('aria-busy', 'true')
    h.send('run:f1', failedDetail())
    const row = stopped('f1')!
    expect(within(row).getByText('cart changed nothing new on the last of its 3 tries.')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: 'A cart for the shop · payments-api' })).toHaveAttribute('href', '#/runs/f1/tasks')
    // Several runs have the same keys here: their group says whose they are.
    await userEvent.click(within(within(row).getByRole('group', { name: 'A cart for the shop' })).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Try cart again?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.resume', plan: 'f1', retry: ['cart'] }])
  })

  it('has a run that did not get into your branch, with what stood in the way, until it is in', async () => {
    const { h, bodies } = await panel()
    const over = { key: 'f2', goal: 'Prices in cents', counts: { MERGED: 1 }, task_count: 1, verification_status: 'PASS', updated: hour() }
    const kept = runSummary({ ...over, task_statuses: [{ ...failedStatus, status: 'MERGED' }], not_taken: { branch: 'main', state: 'moved', at: hour() } })
    h.send('runs', { runs: [kept] })
    const integrations = [{ name: 'integrate-1', at: hour(), ended: hour(), state: 'moved', branch: 'main', commit: null, conflicts: [] }]
    h.send('run:f2', runDetail({ ...over, tasks: [task({ id: 'cart', status: 'MERGED', merged_at: hour() - 60 })], integration: { base: null, accepted: null, integrations } }))
    const row = stopped('f2')!
    expect(row).toHaveTextContent(/main moved on while the checks ran, so the run is not in it yet\..*Not taken in/)
    await userEvent.click(within(row).getByRole('button', { name: /^Take/ }))
    await waitFor(() => expect(bodies).toEqual([expect.objectContaining({ kind: 'run.integrate', plan: 'f2' })]))
    h.send('runs', { runs: [{ ...kept, not_taken: undefined, landed: { branch: 'main', at: hour() } }] })
    await waitFor(() => expect(stopped('f2')).toBeNull())
  })

  it('takes a stopped run off the list until it changes', async () => {
    const { h } = await panel()
    const at = hour()
    h.send('runs', { runs: [failedRun('f1', { updated: at })] })
    h.send('run:f1', failedDetail())
    await userEvent.click(within(stopped('f1')!).getByRole('button', { name: 'Not now' }))
    expect(stopped('f1')).toBeNull()
    expect(screen.getByText('Nothing waits for you')).toBeInTheDocument()
    expect(h.saved.get('needs.aside')).toEqual({ f1: at })
    h.send('runs', { runs: [failedRun('f1', { updated: at + 60 })] })
    expect(stopped('f1')).not.toBeNull()
  })

  it('takes a plan off the list too, and leaves it to its page', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [runSummary({ key: 'p1', goal: 'Rotate the key', approval: 'waiting', counts: { PENDING: 1 }, task_count: 1, task_statuses: [], updated: hour() })] })
    expect(screen.getByText('Plan ready: Rotate the key')).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('group', { name: 'Rotate the key' })).getByRole('button', { name: 'Not now' }))
    expect(screen.getByText('Nothing waits for you')).toBeInTheDocument()
    expect(Object.keys(h.saved.get('needs.aside') as object)).toEqual(['p1'])
  })

  it('has the three newest that stopped, and says how many more there are', async () => {
    const { h } = await panel()
    h.send('runs', { runs: [] })
    h.send('runs', { runs: ['a', 'b', 'c', 'd', 'e'].map((key, i) => failedRun(key, { updated: hour() + i })) })
    expect([...document.querySelectorAll('[data-needs]')].map((row) => row.getAttribute('data-needs'))).toEqual(['e', 'd', 'c'])
    expect(screen.getByText(/2 more runs stopped/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All runs' })).toHaveAttribute('href', '#/runs/all')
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

  it('says why a goal came to no plan, and plans it again from here', async () => {
    const now = Math.floor(Date.now() / 1000)
    const failure = { text: 'Claude answered without a plan.', code: 4, cause: 'no_plan', harness: 'claude' }
    const bodies: unknown[] = []
    const h = await renderPanel(<NeedsYouPanel />, {
      routes: {
        '/app/plans': { plans: [{ key: 'p1', app: true, plan_dir: '/plans/p1', state: 'failed', repo: '/src/shop', goal: 'Paginate', request: 'Paginate\n\nBy cursor.', made: now - 7200, failure }] },
        'POST /app/commands': (body: { kind: string }) => {
          bodies.push(body)
          return prepared(body)
        },
      },
    })
    h.send('runs', { runs: [] })
    const row = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-plan="p1"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(within(row).getByText('Claude answered without a plan.')).toBeInTheDocument()
    expect(within(row).getByText('No plan')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: 'Paginate · shop' })).toHaveAttribute('href', '#/new/plan?plan=p1')
    await userEvent.click(within(row).getByRole('button', { name: 'Plan again' }))
    expect(await screen.findByText('Plan this goal again?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate\n\nBy cursor.', replaces: 'p1' }])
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
