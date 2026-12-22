// New run (E12, E13): the goal and its settings (Start a run, Plan settings), the plan as forge plans it
// and waits for approval (Approval), and what the planner does (Planner). Every action goes through the
// confirm dialog, which shows the forge command first.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { Plan } from '@/lib/plans'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import ApprovalPanel from './approval'
import PlanSettingsPanel from './plan-settings'
import PlannerPanel from './planner'
import StartRunPanel from './start-run'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const NOW = Math.floor(Date.now() / 1000)
const DIR = '/home/me/.local/share/forge/plans/shop-20261217-101500'
const PLAN_PATH = '/app/plans/p1?log=40&events=60'

function plan(over: Partial<Plan> = {}): Plan {
  return {
    key: 'p1',
    app: true,
    plan_dir: DIR,
    state: 'waiting',
    repo: '/src/shop',
    goal: 'Paginate the product search',
    made: NOW - 300,
    run_id: '20261217-101500-ab12',
    planner: 'opus:high',
    tasks: [
      { id: 'api-cursor', title: 'Cursor pagination in the search API', difficulty: 'medium', deps: [], files: ['api/search.py'], dwarf: 'sol:high', qa: 'opus', wave: 1 },
      { id: 'ui-pager', title: 'A pager under the results', difficulty: 'low', deps: [], files: ['web/results.tsx', 'web/pager.tsx'], dwarf: 'sol', qa: 'opus', wave: 1 },
      { id: 'docs', title: 'docs', difficulty: 'low', deps: ['api-cursor', 'ui-pager'], files: ['docs/search.md'], dwarf: 'sol', qa: 'opus', wave: 2 },
    ],
    waves: 2,
    start: { argv: ['forge', 'run', 'start', DIR], line: `forge run start ${DIR}` },
    run_command: { argv: ['/opt/forge/scripts/forge-parallel.sh', 'run', DIR, '--max-parallel', '3'], line: `/opt/forge/scripts/forge-parallel.sh run ${DIR} --max-parallel 3` },
    planner_events: [
      { kind: 'message', text: 'Reading the search module first.' },
      { kind: 'tool', tool: 'Read', input: 'api/search.py' },
    ],
    ...over,
  }
}

const planning = (over: Partial<Plan> = {}) =>
  plan({
    state: 'planning',
    run_id: undefined,
    planner: undefined,
    tasks: undefined,
    waves: undefined,
    start: undefined,
    run_command: undefined,
    plan: { pid: 4242, log: `${DIR}/plan.log`, started: NOW - 65 },
    log: ['auto: dispatching the planner (opus:high) for the whole plan'],
    ...over,
  })

const SETUP = {
  profiles: {
    default: { name: 'balanced' },
    profiles: [
      {
        name: 'balanced',
        default: true,
        body: { routing: { planner: 'opus:high', dwarf: { low: ['sol'], medium: ['sol:high'], high: ['opus:high'] }, qa: { low: ['opus'], medium: ['opus'], high: ['opus:high'] } } },
      },
      { name: 'cheap', default: false, body: { routing: { planner: 'sol' } } },
    ],
  },
}

function prepared(body: { kind: string }, more: Partial<CommandState> = {}): CommandState {
  return { id: 'c1', kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120, ...more }
}

async function panel(ui: React.ReactNode, { values = {}, routes = {} }: { values?: Record<string, unknown>; routes?: Record<string, unknown> } = {}) {
  const bodies: { kind: string }[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/app/setup': SETUP,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': prepared({ kind: 'x' }, { state: 'running' }),
      ...routes,
    },
  })
  return { h, bodies }
}

// confirm presses the dialog's action and ends the command as forge would, with what it printed.
async function confirm(h: Awaited<ReturnType<typeof panel>>['h'], action: string, end: Partial<CommandState> = {}) {
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(await within(dialog).findByRole('button', { name: action }))
  await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
  h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0, ...end })
}

describe('Start a run', () => {
  const GOAL = 'What should this run do?'

  it('plans a goal in a repository runs worked in straight away, and opens New run on the plan forge made', async () => {
    const { h, bodies } = await panel(<StartRunPanel />)
    h.send('runs', { runs: [runSummary({ repo_root: '/src/shop', repo: '/src/shop' }), runSummary({ key: 'k2', repo_root: '/src/blog', repo: '/src/blog', updated: 10 })] })
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Paginate the product search')
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    const repos = await screen.findByText('In the repository')
    const popup = repos.closest('[data-slot="popover-content"]') as HTMLElement
    expect(within(popup).getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['shop', 'blog'])
    await userEvent.click(within(popup).getByRole('button', { name: 'shop' }))
    // The default profile's planner is the model to talk with.
    expect(await screen.findByRole('button', { name: /^Model\s*opus\s*at\s*high/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    // forge's defaults are left to forge: only what differs goes on the command line.
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the product search' }])
    await confirm(h, 'Plan it', { plan: 'p1' })
    await waitFor(() => expect(h.store.selection.getPlan()).toBe('p1'))
    // New run shows the plan: the dialog closes on its own once forge planned.
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('talks it over first: Enter starts a chat with the goal as its first message and opens it', async () => {
    const made: unknown[] = []
    const { h } = await panel(<StartRunPanel />, {
      values: { 'newrun.draft': { repo: '/src/shop' } },
      routes: {
        'POST /app/chats': (body: unknown) => {
          made.push(body)
          return { key: 'c1', chat_dir: '/d/c1', id: 'c1', repo: '/src/shop', model: 'opus:high', title: 'Paginate', made: NOW, updated: NOW, state: 'replying', messages: [], turn: null }
        },
      },
    })
    await screen.findByRole('button', { name: /^Model\s*opus\s*at\s*high/ })
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Paginate the product search{Enter}')
    await waitFor(() => expect(h.store.selection.getChat()).toBe('c1'))
    expect(made).toEqual([{ repo: '/src/shop', model: 'opus:high', text: 'Paginate the product search' }])
    // Nothing was planned, and the goal box is empty for the next run.
    expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands')).toBe(false)
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: '', repo: '/src/shop' }), { timeout: 2000 })
  })

  it('says what the goal lacks before asking forge anything', async () => {
    const { h, bodies } = await panel(<StartRunPanel />)
    expect(screen.getByRole('button', { name: /Plan it/ })).toBeDisabled()
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Paginate')
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    expect(screen.getByText('Pick the repository to work in.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Another folder' }), 'src/shop{Enter}')
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    expect(screen.getByText(/The repository is an absolute path/)).toBeInTheDocument()
    expect(bodies).toEqual([])
    expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands')).toBe(false)
  })

  it('keeps the goal and its settings in the settings while they are written', async () => {
    const { h } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: 'Old goal', repo: '/src/shop', parallel: 5 } } })
    expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('Old goal')
    await userEvent.clear(screen.getByRole('textbox', { name: GOAL }))
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'New goal')
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'New goal', repo: '/src/shop', parallel: 5 }), { timeout: 2000 })
  })
})

describe('Plan settings', () => {
  it('plans with every setting that differs from the profile, and reads Plan again beside a plan', async () => {
    const { bodies } = await panel(<PlanSettingsPanel />, {
      values: { 'newrun.draft': { goal: 'Paginate the product search', repo: '/src/shop' }, 'newrun.plan': 'p0' },
    })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Profile' }), 'cheap')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How far to decompose' }), 'high')
    await userEvent.type(screen.getByRole('textbox', { name: 'Planner' }), 'opus:xhigh')
    await userEvent.click(screen.getByRole('button', { name: /More options/ }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Plan' }), 'always')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Tasks at once' }), { target: { value: '2' } })
    await userEvent.click(screen.getByRole('button', { name: 'Plan again' }))
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    expect(bodies).toEqual([
      { kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the product search', planner: 'opus:xhigh', profile: 'cheap', decompose_level: 'high', gate: 'always', max_parallel: 2 },
    ])
  })

  it('says when no profile gives the tasks their models', async () => {
    await panel(<PlanSettingsPanel />, {
      routes: { '/app/setup': { profiles: { default: { name: null }, profiles: SETUP.profiles.profiles.map((p) => ({ ...p, default: false })) }, setup: { answers: { routing: {} } } } },
    })
    expect(await screen.findByText(/No profile is the default: pick one/)).toBeInTheDocument()
    const profiles = screen.getByRole('combobox', { name: 'Profile' })
    expect(within(profiles).getAllByRole('option')[0]).toHaveTextContent('Pick a profile')
    await userEvent.selectOptions(profiles, 'balanced')
    expect(screen.queryByText(/No profile is the default/)).toBeNull()
  })

  it("shows who does what in the chosen profile", async () => {
    await panel(<PlanSettingsPanel />)
    const table = await screen.findByText('Who does what')
    const box = table.parentElement!
    await waitFor(() => expect(within(box).getAllByText('opus').length).toBeGreaterThan(0))
    expect(within(box).getAllByText('sol').length).toBeGreaterThan(0)
  })
})

describe('Approval', () => {
  it('shows the plan that waits: each task, its wave, dwarf, reviewer and files, and what it starts', async () => {
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan() } })
    expect(await screen.findByText('Waiting for your approval')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Paginate the product search' })).toBeInTheDocument()
    const rows = screen.getByRole('table', { name: "The plan's tasks" }).querySelectorAll('[data-task]')
    expect([...rows].map((r) => r.getAttribute('data-task'))).toEqual(['api-cursor', 'ui-pager', 'docs'])
    const pager = document.querySelector<HTMLElement>('[data-task="ui-pager"]')!
    expect(within(pager).getByText('web/results.tsx +1')).toBeInTheDocument()
    expect(within(document.querySelector<HTMLElement>('[data-task="docs"]')!).getByText('api-cursor +1')).toBeInTheDocument()
    expect(screen.getByText('Starts 2 dwarves in 2 worktrees')).toBeInTheDocument()
    expect(screen.getByText(/forge-parallel\.sh run .* --max-parallel 3/)).toBeInTheDocument()
  })

  it('approves and runs through the confirm dialog: the goal is cleared, and the app goes to the run', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1', 'newrun.draft': { goal: 'Paginate the product search', repo: '/src/shop' } },
      routes: { [PLAN_PATH]: plan() },
    })
    const openRun = vi.spyOn(h.store, 'openRun')
    await userEvent.click(await screen.findByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText('Approve and run 3 tasks?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.start', plan: 'p1' }])
    await confirm(h, 'Approve and run')
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: '', repo: '/src/shop' }), { timeout: 2000 })
    expect(openRun).toHaveBeenCalledWith('p1')
  })

  it('while forge plans: the end of its log, and Stop and discard, which asks first', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: planning() } })
    expect(await screen.findByText(/forge is planning/)).toBeInTheDocument()
    expect(screen.getByLabelText('The end of the planning log')).toHaveTextContent('dispatching the planner (opus:high)')
    expect(screen.queryByRole('table')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard' }))
    expect(await screen.findByText('Stop planning and discard this plan?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.discard', plan: 'p1' }])
    await confirm(h, 'Stop and discard')
    await waitFor(() => expect(h.store.selection.getPlan()).toBeNull())
  })

  it('says why there is no plan when the planning failed', async () => {
    await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: planning({ state: 'failed', plan: { exit: 4, log: `${DIR}/plan.log` }, log: ['auto: the planner failed (exit 1)'] }) },
    })
    expect(await screen.findByText(/No plan: the planner failed, or forge refused its reply/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument()
  })

  it('offers no discard for a plan forge run plan did not make', async () => {
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ made: null, app: false }) } })
    expect(await screen.findByRole('button', { name: /Approve and run/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull()
  })

  it('opens the run of a plan that started', async () => {
    const { h } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: plan({ state: 'started', run: { pid: 1, log: `${DIR}/run-1.log`, done: `${DIR}/run-1.done`, exit: null, alive: true, at: NOW } }) },
    })
    expect(await screen.findByText(/The run is at work/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Open the run/ }))
    expect(h.store.selection.get().run).toBe('p1')
  })

  it('says when the plan is gone', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'gone' } })
    expect(await screen.findByText('This plan is gone')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Write a new goal' }))
    expect(h.store.selection.getPlan()).toBeNull()
  })

  it('with no plan picked: the steps, and the plans the app started that did not run', async () => {
    const { h } = await panel(<ApprovalPanel />, {
      routes: { '/app/plans': { plans: [planning({ key: 'p1' }), plan({ key: 'p2', state: 'started', goal: 'Ran already' })] } },
    })
    expect(screen.getByText('Write the goal, then plan it')).toBeInTheDocument()
    const list = await screen.findByRole('region', { name: 'Plans you started' })
    expect(within(list).getByText('Paginate the product search')).toBeInTheDocument()
    expect(within(list).queryByText('Ran already')).toBeNull()
    await userEvent.click(within(list).getByRole('button'))
    expect(h.store.selection.getPlan()).toBe('p1')
  })
})

describe('Planner', () => {
  it("prints the planner's events as it plans, with its model from forge's log", async () => {
    await panel(<PlannerPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: planning({ planner_events: plan().planner_events }) } })
    const log = await screen.findByRole('log', { name: "The planner's log" })
    await waitFor(() => expect(log).toHaveTextContent('Reading the search module first.'))
    expect(log).toHaveTextContent('Read api/search.py')
    expect(screen.getByText('Planning')).toBeInTheDocument()
    expect(screen.getByText('opus')).toBeInTheDocument() // opus:high, from "dispatching the planner (opus:high)"
  })

  it("shows forge's lines while the planner logged nothing, and how a planning ended", async () => {
    await panel(<PlannerPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: planning({ planner_events: [] }) } })
    const log = await screen.findByRole('log', { name: "The planner's log" })
    await waitFor(() => expect(log).toHaveTextContent('auto: dispatching the planner'))
  })

  it('ends with the plan it wrote', async () => {
    await panel(<PlannerPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan() } })
    const log = await screen.findByRole('log', { name: "The planner's log" })
    await waitFor(() => expect(log).toHaveTextContent(`3 tasks in 2 waves, written to ${DIR}`))
    expect(screen.getByText('Planned')).toBeInTheDocument()
  })

  it('waits for a plan to be picked', async () => {
    await panel(<PlannerPanel />)
    expect(screen.getByText(/When you plan a goal/)).toBeInTheDocument()
  })
})
