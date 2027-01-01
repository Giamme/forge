// A goal for several repositories: picked beside the first in the composer, planned as one run or talked over, and the plan
// that waits, which says where each of its tasks works and what is not committed yet in each.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { forgetSharedScan } from '@/lib/model-scan'
import type { Plan } from '@/lib/plans'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { inTwo, runSummary } from '@/test/runs'
import ApprovalPanel from './approval'
import PlanSettingsPanel from './plan-settings'
import StartRunPanel from './start-run'

afterEach(() => {
  forgetSharedScan()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const NOW = Math.floor(Date.now() / 1000)
const GOAL = 'Send gift cards by mail'
const PLAN_PATH = '/app/plans/p1?log=40&events=60'
const checkout = (name: string) => `/api/projects/checkout?folder=%2Fsrc%2F${name}`
const left = (name: string, ...paths: string[]) => ({ [checkout(name)]: { branch: 'main', dirty: { total: paths.length, paths } } })
const TERMINAL = { id: 't1', title: 'Commit', dir: '/src/api', command: [], opener: 'you', harness: '', cols: 80, rows: 24, pid: 1, started: NOW, exit: null, ended: null }
const { repos } = inTwo()

const plan = (over: Partial<Plan> = {}): Plan => ({
  key: 'p1',
  app: true,
  plan_dir: '/plans/p1',
  state: 'waiting',
  repo: '/src/web',
  repos: repos.map(({ name, path }) => ({ name, path })),
  goal: GOAL,
  made: NOW - 300,
  run_id: 'web-1',
  planner: 'opus:high',
  tasks: [
    { id: 'page', title: 'The page that sends one', difficulty: 'low', deps: ['codes'], files: ['src/cards.ts'], dwarf: 'sol', qa: 'opus', wave: 2, repo: 'web' },
    { id: 'codes', title: 'The codes of the cards', difficulty: 'low', deps: [], files: ['codes.py'], dwarf: 'sol', qa: 'opus', wave: 1, repo: 'api' },
  ],
  waves: 2,
  start: { argv: ['forge', 'run', 'start', '/plans/p1'], line: 'forge run start /plans/p1' },
  run_command: { argv: ['forge-parallel.sh', 'run', '/plans/p1', '--max-parallel', '3'], line: 'forge-parallel.sh run /plans/p1 --max-parallel 3' },
  ...over,
})

const prepared = (body: { kind: string }, more: Partial<CommandState> = {}): CommandState => ({ id: 'c1', kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120, ...more })

async function panel(ui: ReactNode, { values = {}, routes = {} }: { values?: Record<string, unknown>; routes?: Record<string, unknown> } = {}) {
  const bodies: { kind: string }[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/app/setup': { profiles: { default: { name: 'balanced' }, profiles: [{ name: 'balanced', default: true, body: { routing: { planner: 'opus:high' } } }] } },
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': prepared({ kind: 'x' }, { state: 'running' }),
      'POST /app/terminals': TERMINAL,
      ...routes,
    },
  })
  return { h, bodies }
}

const opened = (h: Awaited<ReturnType<typeof panel>>['h']) => h.fetch.mock.calls.filter(([path, init]) => path === '/app/terminals' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)))
const run = (name: string, updated: number) => runSummary({ key: name, repo: `/src/${name}`, repo_root: `/src/${name}`, updated })
const also = () => [...document.querySelectorAll('[data-slot="also"]')].map((chip) => chip.getAttribute('title'))
const list = async (title: string) => (await screen.findByText(title)).closest('[data-slot="popover-content"]') as HTMLElement
const plus = () => screen.getByRole('button', { name: 'Another repository' })

describe('A goal for several repositories', () => {
  it('has them picked one by one beside the first, and is planned as one run', async () => {
    const { h, bodies } = await panel(<StartRunPanel />)
    // There is no second one before there is a first.
    expect(screen.queryByRole('button', { name: 'Another repository' })).toBeNull()
    h.send('runs', { runs: [run('web', 9), run('api', 7), run('docs', 5)] })
    expect(await screen.findByRole('button', { name: /^Repository\s*web$/ })).toBeInTheDocument()
    await userEvent.click(plus())
    const popup = within(await list('Another repository to change'))
    expect(popup.getByText('One run can change several: they are planned, reviewed and taken in together.')).toBeInTheDocument()
    expect(popup.getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['api', 'docs'])
    await userEvent.click(popup.getByRole('button', { name: 'api' }))
    await waitFor(() => expect(also()).toEqual(['/src/api']))
    // What is in the run already is offered to nobody again, as another one or as the first.
    await userEvent.click(plus())
    expect(within(await list('Another repository to change')).getAllByRole('button', { pressed: false }).map((b) => b.textContent)).toEqual(['docs'])
    await userEvent.keyboard('{Escape}')
    await userEvent.type(screen.getByRole('textbox', { name: 'What should this run do?' }), GOAL)
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    expect(await screen.findByText(/It is one run in web and api: each task changes one of them, and they are reviewed and taken in together\./)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/web', also: ['/src/api'], goal: GOAL, gate: 'always' }])
    fireEvent.click(await within(screen.getByRole('alertdialog')).findByRole('button', { name: 'Plan it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0, plan: 'p1' })
    // The next goal is for one repository again, until somebody says otherwise.
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: '', repo: '/src/web', also: [] }), { timeout: 2000 })
    expect(also()).toEqual([])
  })

  it('has one taken off by its chip, and one written that it has already is said to be', async () => {
    const folder = { path: '/src/api/tests', top: '/src/api', folders: [] }
    const { h } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: GOAL, repo: '/src/web', also: ['/src/api', '/src/docs'] } }, routes: { '/app/folders?path=%2Fsrc%2Fapi%2Ftests': folder } })
    h.send('runs', { runs: [] })
    expect(await screen.findByRole('button', { name: 'Leave out api' })).toBeInTheDocument()
    expect(also()).toEqual(['/src/api', '/src/docs'])
    await userEvent.click(screen.getByRole('button', { name: 'Leave out docs' }))
    expect(also()).toEqual(['/src/api'])
    await userEvent.click(plus())
    // Of a folder inside it too.
    await userEvent.type(await screen.findByRole('textbox', { name: 'Another folder' }), '/src/api/tests{Enter}')
    expect(await screen.findByText('The run changes api already.')).toBeInTheDocument()
    expect(also()).toEqual(['/src/api'])
  })

  it('names both by the folder around them where they are called the same', async () => {
    await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: GOAL, repo: '/src/shop/api', also: ['/src/blog/api'] } } })
    expect(await screen.findByRole('button', { name: /^Repository\s*shop-api$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave out blog-api' })).toBeInTheDocument()
  })

  it('is talked over about all of them', async () => {
    const made: unknown[] = []
    const { h } = await panel(<StartRunPanel />, {
      values: { 'newrun.draft': { goal: '', repo: '/src/web', also: ['/src/api'] } },
      routes: {
        'POST /app/chats': (body: unknown) => {
          made.push(body)
          return { key: 'c1', chat_dir: '/d/c1', id: 'c1', repo: '/src/web', repos: plan().repos, model: 'opus:high', title: 'Cards', made: NOW, updated: NOW, state: 'replying', messages: [], turn: null }
        },
      },
    })
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
    await userEvent.type(screen.getByRole('textbox', { name: 'What should this run do?' }), `${GOAL}{Enter}`)
    await waitFor(() => expect(h.store.selection.getChat()).toBe('c1'))
    expect(made).toEqual([{ repo: '/src/web', also: ['/src/api'], model: 'opus:high', text: GOAL }])
  })

  it('says for each what a run would not see there, by the name that its files have', async () => {
    const { h } = await panel(<StartRunPanel />, {
      values: { 'newrun.draft': { goal: 'Mend web/src/cards.ts and api/codes.py', repo: '/src/web', also: ['/src/api'] } },
      routes: { ...left('web', 'src/cards.ts', 'codes.py'), ...left('api', 'codes.py') },
    })
    // codes.py of the first is not the one that the goal names, though it is the end of its path.
    expect(await screen.findByText('Not committed yet in api: codes.py')).toBeInTheDocument()
    expect(await screen.findByText(/^Not committed yet in web: src\/cards\.ts/)).toBeInTheDocument()
    await userEvent.click(within(screen.getByText('Not committed yet in api: codes.py').closest('[data-slot="not-seen"]') as HTMLElement).getByRole('button', { name: 'Commit it' }))
    await waitFor(() => expect(opened(h)).toEqual([expect.objectContaining({ dir: '/src/api', typed: 'git add -- codes.py; git commit -m "Save codes.py" -- codes.py' })]))
  })
})

describe('The plan of a run in several repositories', () => {
  const at = { 'newrun.plan': 'p1' }

  it('says which they are, where each task works, and what is not committed in each', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: at, routes: { [PLAN_PATH]: plan(), ...left('web'), ...left('api', 'codes.py', 'notes.txt') } })
    expect(await screen.findByText('Waits for your approval')).toBeInTheDocument()
    expect(screen.getByText('web + api')).toBeInTheDocument()
    const tasks = within(screen.getByRole('region', { name: "The plan's tasks" }))
    const row = (id: string) => tasks.getAllByRole('button').find((one) => one.dataset.task === id)!
    expect(row('page')).toHaveTextContent(/sol\s*web/)
    expect(row('codes')).toHaveTextContent(/sol\s*api/)
    expect(await screen.findByText('Not committed yet in api: codes.py')).toBeInTheDocument()
    expect(screen.queryByText(/in web/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Commit it' }))
    await waitFor(() => expect(opened(h)).toEqual([expect.objectContaining({ dir: '/src/api' })]))
    // The one whose task is opened is among the facts of it, and a task that may change all of it says of which.
    await userEvent.click(row('codes'))
    expect(await screen.findByText('Repository')).toBeInTheDocument()
  })

  it('starts from the last commit only where the run that it goes on from did not work', async () => {
    const follows = { key: 'k0', plan_dir: '/plans/k0', goal: 'The cart', stage: null }
    const { h } = await panel(<ApprovalPanel />, { values: at, routes: { [PLAN_PATH]: plan({ follows }), ...left('web', 'src/cards.ts'), ...left('api', 'codes.py') } })
    h.send('runs', { runs: [{ ...run('web', 5), key: 'k0' }] })
    expect(await screen.findByText('Not committed yet in api: codes.py')).toBeInTheDocument()
    expect(screen.queryByText(/committed yet in web/)).toBeNull()
  })

  it('is always split, which its settings say in place of asking', async () => {
    await panel(<PlanSettingsPanel />, { values: at, routes: { [PLAN_PATH]: plan() } })
    const makes = await screen.findByRole('combobox', { name: 'Make a plan' }, { timeout: 2000 })
    await waitFor(() => expect(makes).toBeDisabled()) // it is there a moment before the plan is read
    expect(makes).toHaveValue('always')
    expect(makes).toHaveAccessibleDescription('Each task changes one repository, so a goal for several is always split.')
    cleanup()
    // The settings of the next one are about the goal that is being written.
    await panel(<PlanSettingsPanel />, { values: { 'newrun.draft': { goal: GOAL, repo: '/src/web' } } })
    expect(await screen.findByRole('combobox', { name: 'Make a plan' })).toBeEnabled()
    cleanup()
    // Beside a talk they are about the goal that comes of it, whatever goal is being written.
    const talk = { key: 'c1', app: true, repo: '/src/web', repos: repos.map(({ name, path }) => ({ name, path })), title: 'Gift cards', state: 'idle', updated: NOW, messages: [] }
    const { h } = await panel(<PlanSettingsPanel />, { values: { 'newrun.draft': { goal: GOAL, repo: '/src/web' } }, routes: { '/app/chats/c1?events=40': talk } })
    act(() => h.store.openChat('c1'))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Make a plan' })).toBeDisabled())
    act(() => h.store.go('#/new/describe'))
    expect(screen.getByRole('combobox', { name: 'Make a plan' })).toBeEnabled()
  })

  it('that did not come has the one put right that stood in the way, and is planned again in all of them', async () => {
    const asked: { kind: string }[] = []
    const failed = plan({ state: 'failed', tasks: undefined, waves: undefined, failure: { text: 'api has no commit yet.', code: 3, cause: 'no_commit', repo: '/src/api' } })
    const { h } = await panel(<ApprovalPanel />, {
      values: at,
      routes: { [PLAN_PATH]: failed, 'POST /app/commands': (body: { kind: string }) => prepared(body, { id: `c${asked.push(body)}` }) },
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Make the first commit' }))
    await waitFor(() => expect(asked).toEqual([{ kind: 'repository.start', dir: '/src/api' }]))
    const action = await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Make the commit' })
    await waitFor(() => expect(action).toBeEnabled())
    fireEvent.click(action)
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0 })
    await waitFor(() => expect(asked[1]).toMatchObject({ kind: 'run.plan', repo: '/src/web', also: ['/src/api'], gate: 'always', replaces: 'p1' }))
  })
})
