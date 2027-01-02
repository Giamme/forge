// A run with a task that was split, in each panel that shows tasks: its parts stand as tasks of the run do, by their path
// in it, and what is read of one is read in the plan of its own.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetail, Task } from '@/lib/forge'
import { LATE } from '@/lib/settled'
import { diffDetail } from '@/test/diffs'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { controlsAnswer, controlTask, execution, partsIn, partTask, runDetail, runSummary, splitTask, task, taskChecks, taskDetail } from '@/test/runs'
import ConversationPanel from './conversation'
import DiffPanel from './diff'
import HomePanel from './home'
import InspectorPanel from './inspector'
import NeedsYouPanel from './needs-you'
import { RunNext } from './run-next'
import SessionPanel from './session'
import TaskControlsPanel from './task-controls'
import TasksPanel from './tasks'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000
const PARTS = '/api/runs/cart-parts' // where the plan of its parts is read
const WORKS = { role: 'task', execution: 'cart-task-1', attempt: 1, phase: 'dispatch', phase_started: T0, started: T0 }
const review = { attempt: 1, dwarf: 'sonnet:high', verdict: 'FAIL', findings: null, worst: null, reason: '', executions: ['code-1', 'code-qa-1'] }

const step = (id: string, over: object = {}) => execution({ id, started: T0, ended: T0 + 60, duration_s: 60, ...over })
const at = (state: 'running' | 'done') => (state === 'running' ? { state, ended: null, duration_s: null } : { state })
const code = (over: Partial<Task> = {}) =>
  partTask('cart-code', { title: 'The module', status: 'RUNNING', attempt: 1, attempts_total: 1, steer_live: 1, executions: [step('code-1', at('running'))], ...over })
const tests = (over: Partial<Task> = {}) => partTask('cart-tests', { title: 'Its tests', ...over })
const asks = () => code({ status: 'NEEDS_INPUT', needs_input: 'The implementer asked:\nKeep the items sorted?', executions: [step('code-1')] })
const broke = () => code({ status: 'FAIL', trail: [review], executions: [step('code-1'), step('code-qa-1', { role: 'qa', verdict: 'FAIL' })] })

function run(parts: Task[], cart: Partial<Task> = {}): RunDetail {
  const split = splitTask(parts, cart)
  return runDetail({ tasks: [task({ id: 'prices' }), split], counts: { MERGED: 1, [split.status]: 1 }, task_count: 2 })
}
const atWork = (...parts: Task[]) => run(parts, { status: 'RUNNING', now: WORKS })

const said = (execution: string, text: string) => ({ execution, role: 'dwarf', state: 'running', attempt: 1, spec: 'sonnet:high', harness: 'claude', source: 'log', events: [{ kind: 'message', text }], truncated: false, warnings: [] })
const ROUTES = {
  [`${PARTS}/executions/code-1/transcript`]: said('code-1', 'The cart keeps its items in a list.'),
  [`${PARTS}/tasks/cart-code`]: taskDetail({ run: 'cart-parts', id: 'cart-code', reviews: [] }),
  [`${PARTS}/tasks/cart-code/checks`]: taskChecks({ run: 'cart-parts', task: 'cart-code' }),
  [`${PARTS}/tasks/cart-code/diff`]: diffDetail(),
  [`${PARTS}/controls`]: controlsAnswer({ tasks: { 'cart-code': controlTask({ status: 'PENDING' }) } }),
  '/api/runs/k1/tasks/cart': taskDetail({ id: 'cart', reviews: [] }),
  '/api/runs/k1/tasks/cart/diff': diffDetail({ available: false, reason: 'no changes.diff', source: { kind: 'task', id: 'cart', which: 'current', execution: null, attempt: null, file: null }, files: [], findings: [], bytes: null }),
  '/api/runs/k1/controls': controlsAnswer(),
  '/api/runs/k1/landing': { run: 'k1', gone: false, branch: 'main', has: false, dirty: null, change: null },
}

async function panel(ui: ReactNode, detail: RunDetail, picked: string | null = null, values: object = {}) {
  const bodies: unknown[] = []
  const h = await renderPanel(ui, {
    values: { selection: { run: 'k1', task: picked }, ...values },
    routes: {
      ...ROUTES,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
      },
    },
  })
  h.send('run:k1', detail)
  return { h, bodies }
}
const key = (name: string | RegExp) => screen.findByRole('button', { name })
const heading = (name: string) => screen.findByRole('heading', { name })

describe('the table of tasks', () => {
  const grid = () => screen.getByLabelText('Tasks', { selector: 'table' })
  const row = (id: string) => grid().querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)!
  const rowIds = () => [...grid().querySelectorAll<HTMLElement>('[data-row]')].map((r) => r.dataset.row)
  const fold = (name: string) => userEvent.click(within(row('cart')).getByRole('button', { name }))
  const all = ['prices', 'cart', 'cart/cart-code', 'cart/cart-tests']

  it('has the parts under their task until all of them are in, by their own names', async () => {
    const { h } = await panel(<TasksPanel />, atWork(code(), tests({ waiting: { kind: 'deps', on: ['cart-code'] } })))
    expect(rowIds()).toEqual(all)
    expect(row('cart')).toHaveTextContent('0 of 2 parts done')
    expect(row('cart/cart-code')).toHaveAttribute('aria-level', '2')
    expect(row('cart/cart-code')).toHaveTextContent('cart-codeThe module')
    expect(row('cart/cart-tests')).toHaveTextContent('Waits for cart-code')
    expect(grid()).not.toHaveTextContent('cart/cart-')
    await userEvent.click(row('cart/cart-code'))
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'cart/cart-code' })
    // Once they are, it is one task like the others.
    h.send('run:k1', run([code({ status: 'MERGED' }), tests({ status: 'MERGED' })], { status: 'MERGED' }))
    expect(rowIds()).toEqual(['prices', 'cart'])
  })

  it('leaves them as you put them while the run goes on', async () => {
    const { h } = await panel(<TasksPanel />, atWork(code(), tests()))
    await fold('Hide its parts')
    expect(rowIds()).toEqual(['prices', 'cart'])
    h.send('run:k1', atWork(code({ status: 'MERGED' }), tests({ status: 'RUNNING' })))
    expect(rowIds()).toEqual(['prices', 'cart'])
    await fold('Show its parts')
    h.send('run:k1', run([code({ status: 'MERGED' }), tests({ status: 'MERGED' })], { status: 'MERGED' }))
    expect(rowIds()).toEqual(all)
  })
})

describe('the page of a task', () => {
  it('leads from one that was split to its parts, and back', async () => {
    const { h } = await panel(<TaskControlsPanel />, atWork(code(), tests()), 'cart')
    expect(await screen.findByText(/^It was split into 2 parts\. cart-code is at work\./)).toBeInTheDocument()
    const parts = within(screen.getByRole('region', { name: 'Its parts' }))
    expect(parts.getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringMatching(/^cart-code/), expect.stringMatching(/^cart-tests/)])
    // It had no try of its own, and nobody changed anything of it yet.
    expect(screen.queryByRole('region', { name: /tries|try/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'See its changes' })).toBeNull()
    await userEvent.click(parts.getByRole('button', { name: /cart-code/ }))
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'cart/cart-code' })
    expect(await heading('cart-code')).toBeInTheDocument()
    await userEvent.click(await key('cart'))
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'cart' })
  })

  it('answers what a part asks, tries it again and shows its changes, by its path', async () => {
    const { bodies } = await panel(<TaskControlsPanel />, run([asks(), tests()]), 'cart/cart-code')
    await userEvent.type(await screen.findByRole('textbox', { name: /answer/i }), 'Yes, by name.')
    await userEvent.click(await key('Send'))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'control.answer', run: 'k1', task: 'cart/cart-code', text: 'Yes, by name.', go_on: true }])
  })

  it('tries a part that broke again, and shows what it changed', async () => {
    const { h, bodies } = await panel(<TaskControlsPanel />, run([broke(), tests({ status: 'MERGED' })]), 'cart/cart-code')
    expect(await screen.findByText(/^It failed its review\./)).toBeInTheDocument()
    await userEvent.click(await key('See its changes'))
    expect(h.store.selection.getDiff()).toMatchObject({ run: 'k1', url: `${PARTS}/tasks/cart-code/diff` })
    await userEvent.click(await key('Try again'))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'cart/cart-code', go_on: true }])
  })

  it('has how forge runs a part from its own plan, and changes it there', async () => {
    const { h, bodies } = await panel(<TaskControlsPanel />, run([code({ status: 'PENDING', executions: [], attempts_total: 0, attempt: null }), tests()]), 'cart/cart-code')
    await userEvent.click(await screen.findByText('How forge runs it'))
    const paths = h.fetch.mock.calls.map(([path]) => String(path))
    expect(paths).toContain(`${PARTS}/controls`)
    expect(paths.filter((path) => path.startsWith('/api/runs/k1/tasks/'))).toEqual([])
    await userEvent.click(within(await screen.findByRole('group', { name: 'Findings that send cart/cart-code back' })).getByRole('button', { name: 'P1' }))
    expect(within(await screen.findByRole('alertdialog')).getByText(/^Send cart\/cart-code back/)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'P1', task: 'cart/cart-code' }])
  })

  it('says of the review of all parts together what it is', async () => {
    const whole = { status: 'MERGED', attempt: 1, attempts_total: 1, trail: [{ ...review, dwarf: null, verdict: 'PASS', executions: ['cart-qa-1'] }], executions: [step('cart-task-1', { role: 'task', model: null }), step('cart-qa-1', { role: 'qa', verdict: 'PASS' })] }
    await panel(<TaskControlsPanel />, run([code({ status: 'MERGED' }), tests({ status: 'MERGED' })], whole), 'cart')
    expect(await screen.findByText(/^It was split into 2 parts\. Both are in, and the whole passed its review\./)).toBeInTheDocument()
    const together = within(await screen.findByRole('region', { name: 'Its parts together' }))
    expect(together.getByText('The whole passed its review')).toBeInTheDocument()
    expect(together.getAllByRole('button').map((b) => b.textContent)).toEqual(['Its review'])
  })
})

describe('what the agents of a part say', () => {
  it('is in Session, also while its task is the one picked, with a line that talks to it', async () => {
    for (const picked of [null, 'cart', 'cart/cart-code']) {
      const { bodies } = await panel(<SessionPanel />, atWork(tests(), code()), picked)
      expect(await screen.findByText('The cart keeps its items in a list.')).toBeInTheDocument()
      fireEvent.change(screen.getByRole('textbox', { name: 'A word to cart/cart-code' }), { target: { value: 'Sort them' } })
      await userEvent.click(await key('Send'))
      await screen.findByRole('alertdialog')
      expect(bodies).toEqual([{ kind: 'control.steer', run: 'k1', task: 'cart/cart-code', text: 'Sort them', now: true }])
      cleanup()
    }
  })

  it('is in Conversation, whose Task field has the parts after their task', async () => {
    const { h } = await panel(<ConversationPanel />, atWork(code(), tests()), 'cart')
    expect(await screen.findByText('The cart keeps its items in a list.')).toBeInTheDocument()
    const field = screen.getByRole('combobox', { name: 'Task' })
    expect(field).toHaveValue('cart/cart-code')
    expect(within(field).getAllByRole('option').map((option) => option.getAttribute('value'))).toEqual(['prices', 'cart', 'cart/cart-code', 'cart/cart-tests'])
    await userEvent.selectOptions(field, 'cart/cart-tests')
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'cart/cart-tests' })
    expect(await screen.findByText(/No dwarf has started/)).toBeInTheDocument()
  })
})

describe('what a part changed', () => {
  it('is in Changes, where its task leads to it until all of its parts are in', async () => {
    const { h } = await panel(<DiffPanel />, run([broke(), tests()]), 'cart', { diff: { run: 'k1', url: '/api/runs/k1/tasks/cart/diff' } })
    expect(await screen.findByText('Its changes are in its parts')).toBeInTheDocument()
    await userEvent.click(await key("Show cart-code's changes"))
    expect(await screen.findByRole('region', { name: /^Diff of/ })).toBeInTheDocument()
    expect(h.saved.get('diff')).toEqual({ run: 'k1', url: `${PARTS}/tasks/cart-code/diff` })
    const field = screen.getByRole('combobox', { name: 'Task' })
    expect(field).toHaveValue('cart/cart-code')
    expect(within(field).getAllByRole('option').map((option) => option.textContent)).toEqual(['prices', 'cart', 'cart/cart-code', 'cart/cart-tests'])
  })
})

describe('the Inspector of a part', () => {
  it('has its tries, its review and its checks from its own plan', async () => {
    const { h } = await panel(<InspectorPanel />, run([broke(), tests()]), 'cart/cart-code')
    expect(await screen.findByText('Try 1 failed its review')).toBeInTheDocument()
    await waitFor(() => {
      const paths = h.fetch.mock.calls.map(([path]) => String(path))
      expect(paths).toEqual(expect.arrayContaining([`${PARTS}/tasks/cart-code`, `${PARTS}/tasks/cart-code/checks`]))
    })
  })
})

describe('what a part asks', () => {
  it('is what comes next on its run, answered in place', async () => {
    const { bodies } = await panel(<RunNext runKey="k1" />, run([asks(), tests({ status: 'MERGED' })]))
    expect(await screen.findByText(/Keep the items sorted\?/)).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox'), 'Yes.')
    await userEvent.click(await key('Send'))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'control.answer', run: 'k1', task: 'cart/cart-code', text: 'Yes.', go_on: true }])
  })

  it('is in Needs you, before its run was read too', async () => {
    const h = await renderPanel(<NeedsYouPanel />)
    const detail = run([asks(), tests({ status: 'MERGED' })])
    const statuses = detail.tasks.map(({ id, status, title }) => ({ id, status, title, difficulty: null, accepted: false }))
    h.send('runs', { runs: [runSummary({ counts: detail.counts, task_statuses: statuses, decomposition: partsIn({ 'cart/cart-code': 'NEEDS_INPUT', 'cart/cart-tests': 'MERGED' }) })] })
    // The page holds its place for its parts for LATE ms, and shows then what there is.
    expect(await screen.findByText('The cart/cart-code', undefined, { timeout: 4 * LATE })).toBeInTheDocument()
    h.send('run:k1', detail)
    expect(await screen.findByText(/Keep the items sorted\?/)).toBeInTheDocument()
    expect(document.querySelectorAll('[data-task]')).toHaveLength(1)
    expect(document.querySelector('[data-task="cart/cart-code"]')).not.toBeNull()
  })
})

describe('a run at work on Home', () => {
  it('has the part an agent works on, and not the task that waits for it', async () => {
    const h = await renderPanel(<HomePanel />, { values: { 'home.open': ['work'] } })
    h.send('runs', { runs: [runSummary({ counts: { MERGED: 1, RUNNING: 1 } })] })
    h.send('run:k1', atWork(code({ now: { role: 'dwarf', execution: 'code-1', attempt: 1, phase: 'model', phase_started: T0, started: T0 } }), tests()))
    const agents = await screen.findByRole('list', { name: /At work in/ })
    expect(within(agents).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/runs/k1/tasks?task=cart%2Fcart-code'])
  })
})
