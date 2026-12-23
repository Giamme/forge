// Splitting a task into parts, where a task that stopped is dealt with: the key, its form and what the dialog asks for,
// the planner at work and the key that stops it, and what came of it.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { RunDetail, RunSplit, Task } from '@/lib/forge'
import { forgetSharedScan } from '@/lib/model-scan'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { pickModel } from '@/test/pick-model'
import { beingSplit, controlsAnswer, execution, runDetail, runSummary, splitOver, task, taskDetail } from '@/test/runs'
import NeedsYouPanel from './needs-you'
import { RunNext } from './run-next'
import TaskControlsPanel from './task-controls'

afterEach(() => {
  forgetSharedScan()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const NOW = Date.now() / 1000
const LIVE = { live: true, drained: false, stopping: null, max_parallel: 4, pauses: [] }

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

const settings = { ...runDetail().settings, planner: 'opus:high' }
// A run that nothing works on: prices is in, and cart as given.
function run(cart: Task, over: Partial<RunDetail> = {}): RunDetail {
  return runDetail({ tasks: [task({ id: 'prices' }), cart], counts: { MERGED: 1, [cart.status]: 1 }, task_count: 2, at_work: undefined, scheduler: null, settings, ...over })
}
const failed = (over: Partial<Task> = {}) => task({ id: 'cart', status: 'FAIL', merged_at: null, attempts_total: 3, executions: [], ...over })
const decides = (over: Partial<Task> = {}) => failed({ status: 'NEEDS_DECISION', decision: { reasons: ['split'], text: null }, ...over })

async function show(ui: ReactNode, detail: RunDetail, picked: string | null = 'cart') {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values: { selection: { run: 'k1', task: picked } },
    routes: {
      '/api/runs/k1/controls': controlsAnswer({ live: !!detail.scheduler?.live }),
      '/api/runs/k1/tasks/cart': taskDetail({ id: 'cart', reviews: [] }),
      '/app/models': SCAN,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'x' }), state: 'running' },
    },
  })
  h.send('run:k1', detail)
  return { h, bodies }
}
type Harness = Awaited<ReturnType<typeof show>>['h']

const panel = (detail: RunDetail) => show(<TaskControlsPanel />, detail)
const key = (name: string | RegExp) => screen.findByRole('button', { name })
const names = (group: HTMLElement) => within(group).getAllByRole('button').map((one) => one.textContent)
const ways = () => screen.findByRole('group', { name: 'What to do with cart' })
const openForm = async () => userEvent.click(await key('Split it into parts'))
const why = () => screen.getByRole('textbox', { name: 'Why' })

// confirm presses the key of the dialog, and has forge take the command.
async function confirm(h: Harness, name: string) {
  fireEvent.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name }))
  await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
  h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0 })
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
}

describe('splitting a task that stopped', () => {
  it('asks the planner of the plan, and says what comes of it', async () => {
    const { bodies } = await panel(run(failed()))
    expect(names(await ways())).toEqual(['Try again', 'Another way', 'Split it into parts', 'Take it as it is'])
    await openForm()
    expect(await key('Split it into parts')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'The model for the planner that splits cart' })).toHaveTextContent(/^Planner opus\s*high$/)
    expect(why()).toHaveValue('It is too big for one try')
    await userEvent.click(await key('Split it'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Have a planner split cart into parts?')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('It reads the code and what went wrong so far. Then the run goes on with the parts. Each part gets a model and a review of its own, and at the end the whole is reviewed.')
    expect(bodies).toEqual([{ kind: 'run.split', plan: 'k1', task: 'cart', reason: 'It is too big for one try' }])
  })

  it('asks another planner, for a reason of your own', async () => {
    const { bodies } = await panel(run(failed()))
    await openForm()
    await pickModel(await key('The model for the planner that splits cart'), 'opus')
    await userEvent.clear(why())
    expect(await key('Split it')).toBeDisabled()
    await userEvent.type(why(), 'It mixes prices and stock{Enter}')
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'run.split', plan: 'k1', task: 'cart', reason: 'It mixes prices and stock', planner: 'opus:medium' }])
  })

  it('waits for a planner where the plan names none', async () => {
    await panel(run(failed(), { settings: { ...settings, planner: null } }))
    await openForm()
    expect(await key('Split it')).toBeDisabled()
    const pick = await key('The model for the planner that splits cart')
    expect(pick).toHaveTextContent('Pick a planner')
    await pickModel(pick, 'opus')
    expect(await key('Split it')).toBeEnabled()
  })

  it('goes on beside a run at work, and takes a run over from another session', async () => {
    const handoff = { driver: { harness: 'claude', session: 's', since: 1, last_seen: NOW - 300, stale: false }, notes: [], notes_total: 0 }
    const { h, bodies } = await panel(run(failed(), { at_work: { command: 'run', at: NOW }, scheduler: LIVE, handoff }))
    await openForm()
    await userEvent.click(await key('Split it'))
    let dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('It reads the code and what went wrong so far, while the rest of the run goes on. Each part')
    expect(dialog).not.toHaveTextContent('takes it over')
    expect(bodies.at(-1)).not.toHaveProperty('take_over')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    h.send('run:k1', run(failed(), { handoff }))
    await userEvent.click(await key('Split it'))
    dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Claude drives this run and was last seen 5 min ago: this takes it over.')
    expect(bodies.at(-1)).toMatchObject({ kind: 'run.split', take_over: true })
  })

  it('has one task at a time, and none beyond the limits of the run', async () => {
    const { h } = await panel(run(failed(), { split: splitOver({ task: 'orders' }), at_work: { command: 'split', at: NOW } }))
    expect(await key('Split it into parts')).toBeDisabled()
    expect(await key('Split it into parts')).toHaveAttribute('title', 'The planner is at work on orders: it splits one task at a time.')
    const full = { limits: { depth: 2, children: 6, nodes: 24, frozen: true }, split: 4, subtasks: 24, statuses: [] }
    h.send('run:k1', run(failed(), { decomposition: full }))
    expect(names(await ways())).toEqual(['Try again', 'Another way', 'Take it as it is'])
  })

  it('is one of the ways of a decision, the first where forge thinks the task too big', async () => {
    const { bodies } = await panel(run(decides()))
    expect(names(await screen.findByRole('group', { name: 'Decide cart' }))[0]).toBe('Split it into parts')
    await openForm()
    await userEvent.click(await key('Split it'))
    expect(within(await screen.findByRole('alertdialog')).getByText('Have a planner split cart into parts?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.split', plan: 'k1', task: 'cart', reason: 'It is too big for one try' }])
  })
})

describe('a task that a planner reads', () => {
  const reads = (over: Partial<RunDetail> = {}, at = NOW - 75) =>
    run(beingSplit('cart', { splitting: { planner: 'opus:high', at, waits: null }, executions: [] }), { split: splitOver({ at }), at_work: { command: 'split', at }, ...over })

  it('has its clock and one key, which ends the planner', async () => {
    const { bodies } = await panel(reads())
    expect(await screen.findByText(/^The planner reads it, to split it into parts \(1m1\ds\)\.$/)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'What to do with cart' })).toBeNull()
    await userEvent.click(await key('Stop it'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Stop the planner?')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('It is cut off, and cart stays as it was. You can have it split at any time.')
    expect(bodies).toEqual([{ kind: 'run.split-stop', plan: 'k1' }])
  })

  it('has none where the run splits its tasks by itself', async () => {
    await panel(reads({ split: undefined, at_work: { command: 'run', at: NOW }, scheduler: LIVE }))
    expect(await screen.findByText(/^The planner reads it/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop it' })).toBeNull()
  })

  it('is what the run says at the top of its page, with the same key', async () => {
    const { bodies } = await show(<RunNext runKey="k1" />, reads())
    const place = await screen.findByRole('region', { name: 'What comes next' })
    expect(place).toHaveTextContent('The planner splits cart into parts.')
    await userEvent.click(within(place).getByRole('button', { name: 'Stop it' }))
    expect(within(await screen.findByRole('alertdialog')).getByText('Stop the planner?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.split-stop', plan: 'k1' }])
  })
})

describe('what came of it', () => {
  const after = (split: Partial<RunSplit>, cart: Task = decides()) => run(cart, { split: splitOver({ at: NOW - 60, ended: NOW - 20, ...split }) })
  const note = () => document.querySelector<HTMLElement>('[data-slot="split-note"]')

  it('is told under the ways: the planner keeps the task in one piece', async () => {
    const { h } = await panel(after({ state: 'whole', text: 'Its pieces all change **one** function.' }))
    expect(await screen.findByText('The planner keeps cart in one piece.')).toBeInTheDocument()
    expect(note()).toHaveTextContent('Its pieces all change one function.')
    // It can be asked again, and once the task had another try that is over.
    expect(await key('Split it into parts')).toBeEnabled()
    h.send('run:k1', after({ state: 'whole', text: 'x' }, decides({ executions: [execution({ started: NOW - 10 })] })))
    expect(note()).toBeNull()
  })

  it('is told under them: why there are no parts', async () => {
    const said = 'I would need the plan of the shop.'
    const { h } = await panel(after({ state: 'failed', text: 'The planner answered, but wrote no plan.', failure: { text: 'The planner answered, but wrote no plan.', cause: 'no_plan', said } }, failed()))
    expect(await screen.findByText('cart was not split into parts.')).toBeInTheDocument()
    expect(note()).toHaveTextContent('The planner answered, but wrote no plan. Another planner may see how to divide it.')
    expect(note()).toHaveTextContent(said)
    h.send('run:k1', after({ state: 'refused', text: 'cart went on in the meantime.' }, failed()))
    expect(note()).toHaveTextContent('cart went on in the meantime.')
    h.send('run:k1', after({ state: 'stopped' }, failed()))
    expect(note()).toHaveTextContent('The planner was cut off before it split cart.')
  })

  const back = after({ state: 'whole', text: 'It is one function.' }, decides())
  const splitting = () => run(beingSplit('cart', { attempts_total: 3, executions: [] }), { split: splitOver({ at: NOW - 60 }), at_work: { command: 'split', at: NOW - 60 } })
  const send = async (h: Harness) => {
    await openForm()
    await userEvent.click(await key('Split it'))
    await confirm(h, 'Split it')
  }

  it('is the decision once more, in the Task panel and at the top of the page', async () => {
    const { h } = await panel(run(decides()))
    await send(h)
    expect(await screen.findByText('It has your answer.')).toBeInTheDocument()
    h.send('run:k1', splitting())
    expect(await screen.findByText(/^The planner reads it/)).toBeInTheDocument()
    h.send('run:k1', back)
    expect(await screen.findByRole('group', { name: 'Decide cart' })).toBeInTheDocument()
    expect(note()).toHaveTextContent('The planner keeps cart in one piece.')
  })

  it('is the decision once more at the top of the page', async () => {
    const { h } = await show(<RunNext runKey="k1" />, run(decides()))
    await send(h)
    expect(await screen.findByText('cart has your answer.')).toBeInTheDocument()
    h.send('run:k1', back)
    expect(await screen.findByRole('group', { name: 'Decide cart' })).toBeInTheDocument()
    expect(note()).toHaveTextContent('It is one function.')
  })

  it('is among what needs you once more, beside what waited there all the time', async () => {
    const waits = (id: string, status: string) => ({ id, status, title: id, difficulty: null, accepted: false })
    const summary = runSummary({ counts: { NEEDS_DECISION: 1, NEEDS_INPUT: 1 }, task_statuses: [waits('cart', 'NEEDS_DECISION'), waits('orders', 'NEEDS_INPUT')] })
    const orders = task({ id: 'orders', status: 'NEEDS_INPUT', merged_at: null, needs_input: 'Which one?' })
    const both = (detail: RunDetail) => ({ ...detail, tasks: [...detail.tasks, orders], task_count: 3 })
    const { h } = await show(<NeedsYouPanel />, run(decides()))
    h.send('runs', { runs: [summary] })
    h.send('run:k1', both(run(decides())))
    const item = (id: string) => document.querySelector(`[data-task="${id}"]`)
    await waitFor(() => expect(item('cart')).not.toBeNull())
    await send(h)
    await waitFor(() => expect(item('cart')).toBeNull())
    expect(item('orders')).not.toBeNull()
    h.send('run:k1', both(back))
    await waitFor(() => expect(item('cart')).toHaveTextContent('The planner keeps cart in one piece.'))
  })
})

describe('the second question of a task', () => {
  it('has its form in the Task panel, after the first was answered there', async () => {
    const asks = (tries: number, question: string) => run(failed({ status: 'NEEDS_INPUT', needs_input: `The implementer asked:\n${question}`, attempts_total: tries }))
    const { h } = await panel(asks(1, 'Which column?'))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your answer to cart' }), 'The first')
    await userEvent.click(await key('Send'))
    await confirm(h, 'Send')
    expect(await screen.findByText('It has your answer.')).toBeInTheDocument()
    h.send('run:k1', asks(2, 'And which zone?'))
    expect(await screen.findByText('And which zone?')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your answer to cart' })).toHaveValue('')
  })
})
