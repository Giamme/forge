// New run (E12, E13): the goal and its settings (Start a run, Plan settings), the plan as forge plans it
// and waits for approval (Approval), and what the planner does (Planner). Every action goes through the
// confirm dialog, which shows the forge command first.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { forgetSharedScan } from '@/lib/model-scan'
import type { RunSummary } from '@/lib/forge'
import type { Plan } from '@/lib/plans'
import { toast } from '@/components/ui/toast'
import { extension } from '@/test/extensions'
import { FakeWebSocket } from '@/test/fakes'
import { inFull } from '@/test/in-full'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { findModel, pickModel } from '@/test/pick-model'
import { unseen } from '@/test/project-screens'
import { controlsAnswer, partTask, runDetail, runSummary, splitTask, task, taskDetail } from '@/test/runs'
import ApprovalPanel from './approval'
import PlanSettingsPanel from './plan-settings'
import PlannerPanel from './planner'
import StartRunPanel from './start-run'

afterEach(() => {
  forgetSharedScan()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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

type Shown = Awaited<ReturnType<typeof panel>>['h']

// TERMINAL is what the app answers to one that is opened, and opened what was asked of those.
const TERMINAL = { id: 't1', title: 'Commit', dir: '/src/shop', command: [], opener: 'you', harness: '', cols: 80, rows: 24, pid: 1, started: NOW, exit: null, ended: null }
const opened = (h: Shown) => h.fetch.mock.calls.filter(([path, init]) => path === '/app/terminals' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)))

// confirm presses the dialog's action and ends the command as forge would, with what it printed.
async function confirm(h: Shown, action: string, end: Partial<CommandState> = {}) {
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(await within(dialog).findByRole('button', { name: action }))
  await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
  h.event('command:c1', { ...prepared({ kind: 'x' }), state: 'done', exit: 0, ...end })
}

describe('Start a run', () => {
  const GOAL = 'What should this run do?'

  it('asks for a profile beside the goal when forge cannot use the default one', async () => {
    const odd = { name: 'odd', default: true, problems: ['routing.dwarf.low: not a list of forge model specs'], body: { routing: { dwarf: { low: 'sol' } } } }
    await panel(<StartRunPanel />, { routes: { '/app/setup': { profiles: { default: { name: 'odd' }, profiles: [odd, { ...SETUP.profiles.profiles[0], default: false }] } } } })
    expect(screen.queryByRole('button', { name: 'Pick a profile' })).toBeNull() // a talk needs none
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Paginate')
    await userEvent.click(await screen.findByRole('button', { name: 'Pick a profile' }))
    const list = await screen.findByRole('dialog', { name: 'Plan with the profile' })
    expect(within(list).getByText(/forge cannot use the default profile, odd/)).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /^odd \(cannot be used\)/ })).toBeDisabled()
    await userEvent.click(within(list).getByRole('button', { name: /^balanced/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /^Profile\s*balanced$/ })).toBeInTheDocument())
  })

  it('plans a goal in a repository runs worked in straight away, and opens New run on the plan forge made', async () => {
    const { h, bodies } = await panel(<StartRunPanel />)
    expect(screen.getByRole('button', { name: 'Pick a repository' })).toBeInTheDocument()
    const blog = runSummary({ key: 'k2', repo_root: '/src/blog', repo: '/src/blog', updated: 10 })
    const gone = runSummary({ key: 'k3', repo_root: '/src/gone', repo: '/src/gone', repo_branch: null, updated: 90 })
    h.send('runs', { runs: [runSummary({ repo_root: '/src/shop', repo: '/src/shop', updated: 5 }), blog, gone] })
    // It starts in the one forge worked in last, of those still there, and a run elsewhere does not move it.
    expect(await screen.findByRole('button', { name: /^Repository\s*blog$/ })).toBeInTheDocument()
    h.send('runs', { runs: [runSummary({ repo_root: '/src/shop', repo: '/src/shop', updated: 20 }), blog, gone] })
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Paginate the product search')
    await userEvent.click(screen.getByRole('button', { name: /^Repository\s*blog$/ }))
    const repos = await screen.findByText('In the repository')
    const popup = repos.closest('[data-slot="popover-content"]') as HTMLElement
    // The picked one is among them, with its mark.
    expect(within(popup).getAllByRole('option').map((b) => b.textContent)).toEqual(['gone', 'shop', 'blog, picked now'])
    await userEvent.click(within(popup).getByRole('option', { name: 'shop' }))
    // The default profile's planner is the model to talk with.
    expect(await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    // forge's defaults are left to forge: only what differs goes on the command line.
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the product search' }])
    await confirm(h, 'Plan it', { plan: 'p1' })
    await waitFor(() => expect(h.store.selection.getPlan()).toBe('p1'))
    // New run shows the plan: the dialog closes on its own once forge planned. The composer is empty for the
    // next goal, and this one is kept with its plan.
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('')
    await waitFor(() => expect(h.saved.get('newrun.goals')).toEqual([{ plan: 'p1', goal: 'Paginate the product search' }]))
  })

  it('offers every project that is there, and starts in the picked one where no run was yet', async () => {
    const project = (id: string, over = {}) => ({ id: id.repeat(8), name: id, root: `/src/${id}`, exists: true, runs: 0, live: 0, last: null, ...over })
    const projects = [project('a', { runs: 1, last: 9 }), project('b'), project('c'), project('d', { exists: false, runs: 1, last: 8 })]
    const { h } = await panel(<StartRunPanel />, { values: { 'projects.picked': 'cccccccc' }, routes: { '/api/projects': { projects } } })
    expect(screen.getByRole('button', { name: 'Pick a repository' })).toBeInTheDocument() // the runs are still read
    h.send('runs', { runs: [] })
    await userEvent.click(await screen.findByRole('button', { name: /^Repository\s*c$/ }))
    const offered = () => within(screen.getByText('In the repository').closest('[data-slot="popover-content"]') as HTMLElement).getAllByRole('option').map((b) => b.textContent)
    expect(offered()).toEqual(['a', 'b', 'c, picked now'])
    // The ones that runs worked in come first; a folder that is gone is not among them.
    h.send('runs', { runs: [runSummary({ repo_root: '/src/b', repo: '/src/b', updated: 5 }), runSummary({ key: 'k2', repo_root: '/src/d', repo: '/src/d', repo_branch: null, updated: 8 })] })
    await waitFor(() => expect(offered()).toEqual(['b', 'a', 'c, picked now']))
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
    await screen.findByRole('button', { name: /^Model\s*opus\s*high/ })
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
    await userEvent.type(await screen.findByRole('combobox', { name: 'Find a repository' }), 'src/shop{Enter}')
    expect(await screen.findByText('No repository here is called that. The whole path of a folder works too.')).toBeInTheDocument()
    expect(bodies).toEqual([])
    expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands')).toBe(false)
  })

  // What was copied from a page can hold letters that nobody sees. A model reads them.
  it('names the letters of a goal that do not show, and takes them out', async () => {
    await panel(<StartRunPanel />)
    const box = screen.getByRole('textbox', { name: GOAL })
    await userEvent.click(box)
    await userEvent.paste('Paginate\u200b the\u202e search')
    const note = screen.getByText(/do not show/)
    expect(note.closest('[role=status]')).toHaveTextContent('Some letters in this text do not show: U+200B and U+202E. A model reads them all the same.')
    await userEvent.click(screen.getByRole('button', { name: 'Take them out' }))
    expect(box).toHaveValue('Paginate the search')
    expect(box).toHaveFocus()
    expect(screen.queryByText(/do not show/)).not.toBeInTheDocument()
  })

  it('keeps the goal and its settings in the settings while they are written', async () => {
    const { h } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: 'Old goal', repo: '/src/shop', parallel: 5 } } })
    expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('Old goal')
    await userEvent.clear(screen.getByRole('textbox', { name: GOAL }))
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'New goal')
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'New goal', repo: '/src/shop', parallel: 5 }), { timeout: 2000 })
  })
})

describe('A branch that the server is ahead of', () => {
  const NEWEST = '89e6b28a840e6067bc444b4b6ec160d4f24592c8'
  const asks = (more = '') => `/api/projects/checkout?folder=%2Fsrc%2Fshop&files=0${more}`
  const draft = (goal: string, more = {}) => ({ 'newrun.draft': { goal, repo: '/src/shop', ...more } })
  const said = () => document.querySelector('[data-slot="not-seen"]')
  const TERMINAL = { id: 't1', title: 'Bring main up to date', dir: '/src/shop', command: [], opener: 'you', harness: '', cols: 80, rows: 24, pid: 1, started: NOW, exit: null, ended: null }
  const at = (over = {}) => ({ branch: 'main', dirty: null, remote: { branch: 'origin/main', behind: 0, ahead: 0 }, lacks: null, ...over })

  it('is said once a goal is written, with a terminal that has the line to get what it has', async () => {
    const behind = at({ remote: { branch: 'origin/main', behind: 30, ahead: 0 } })
    const { h } = await panel(<StartRunPanel />, { values: draft(''), routes: { [asks()]: behind, 'POST /app/terminals': TERMINAL } })
    const goal = await screen.findByRole('textbox', { name: 'What should this run do?' })
    expect(h.fetch.mock.calls.some(([path]) => String(path).startsWith('/api/projects/checkout'))).toBe(false)
    await userEvent.type(goal, 'Make the search faster')
    expect(await screen.findByText('main is 30 commits behind origin/main')).toBeInTheDocument()
    expect(screen.getByText('A run starts from your last commit, so it will not see them.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Bring main up to date' }))
    const opened = h.fetch.mock.calls.filter(([path, init]) => path === '/app/terminals' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)))
    expect(opened).toEqual([{ dir: '/src/shop', title: 'Bring main up to date', typed: 'git pull' }])
  })

  it('is told of from what the goal needs too, which nobody fetched yet', async () => {
    const needs = draft('The size picker cannot be reached with the Tab key (#16)', { newest: { branch: 'main', commit: NEWEST } })
    await panel(<StartRunPanel />, { values: needs, routes: { [asks(`&needs=${NEWEST}`)]: at({ lacks: true }) } })
    expect(await screen.findByText('Newer commits of main are not on this computer yet')).toBeInTheDocument()
    expect(said()!.querySelector('[data-state]')).toHaveAttribute('data-state', 'amber')
    cleanup()
    // It is here, or the person went to another branch since, or nobody knows of any.
    for (const quiet of [at({ lacks: false }), at({ branch: 'feat/tabs', remote: null, lacks: true }), at({ branch: null, remote: null })]) {
      const { h } = await panel(<StartRunPanel />, { values: needs, routes: { [asks(`&needs=${NEWEST}`)]: quiet } })
      await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === asks(`&needs=${NEWEST}`))).toBe(true))
      expect(said()).toBeNull()
      cleanup()
    }
  })
})

describe('What a run would not see', () => {
  const CHECKOUT = '/api/projects/checkout?folder=%2Fsrc%2Fshop'
  const left = (...paths: string[]) => ({ [CHECKOUT]: { branch: 'main', dirty: { total: paths.length, paths } } })
  const draft = (goal: string, more = {}) => ({ 'newrun.draft': { goal, repo: '/src/shop', ...more } })
  const asked = (h: Shown) => h.fetch.mock.calls.some(([path]) => path === CHECKOUT)

  it('is what the goal names and nobody committed, with a terminal that has the line to commit it', async () => {
    const { h } = await panel(<StartRunPanel />, {
      values: draft('Build the screens of the design board "Settings"\n\nIt is in design/boards/settings.'),
      routes: { ...left('design/boards/settings/board.json', 'design/boards/settings/frames/main.html', 'notes.txt'), 'POST /app/terminals': TERMINAL },
    })
    expect(await screen.findByText('Not committed yet: design/boards/settings')).toBeInTheDocument()
    expect(screen.getByText('A run starts from your last commit, so it will not see this.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Commit it' }))
    await waitFor(() => expect(opened(h)).toEqual([{ dir: '/src/shop', title: 'Commit', typed: 'git add -- design/boards/settings; git commit -m "Save design/boards/settings" -- design/boards/settings' }]))
  })

  it('is not what an extension made, which goes along once the goal names it', async () => {
    const { h } = await panel(<StartRunPanel />, {
      values: draft('Build design/boards/settings as src/new.js does'),
      routes: left('design/boards/settings/board.json', 'src/new.js'),
    })
    const design = extension({ key: 'built-in:design', id: 'design', state: 'on', manifest: { permissions: { folders: ['design/boards', 'models'] } } as never })
    h.event('extensions', { extensions: [design] })
    expect(await screen.findByText('design/boards/settings goes into your branch first')).toBeInTheDocument()
    expect(screen.getByText('The run commits it as it starts, because the goal names it.')).toBeInTheDocument()
    expect(screen.getByText('Not committed yet: src/new.js')).toBeInTheDocument()
    h.event('extensions', { extensions: [{ ...design, state: 'off' }] })
    expect(await screen.findByText('Not committed yet: design/boards/settings and src/new.js')).toBeInTheDocument()
  })

  it('is not asked for while the goal names no file, nor for a run that goes on from another', async () => {
    const { h } = await panel(<StartRunPanel />, { values: draft('Make the search faster'), routes: left('notes.txt') })
    const goal = await screen.findByRole('textbox', { name: 'What should this run do?' })
    expect(asked(h)).toBe(false)
    await userEvent.type(goal, ', as notes.txt says')
    expect(await screen.findByText('Not committed yet: notes.txt')).toBeInTheDocument()
    cleanup()
    const { h: after } = await panel(<StartRunPanel />, { values: draft('Mend src/a.js', { after: { key: 'k1', title: 'Search' } }), routes: left('src/a.js') })
    expect(await screen.findByText('Search')).toBeInTheDocument()
    expect(asked(after)).toBe(false)
  })

  it('is any file on the plan that waits, and first of all those that its goal or its tasks name', async () => {
    const at = { 'newrun.plan': 'p1' }
    const { h } = await panel(<ApprovalPanel />, { values: at, routes: { [PLAN_PATH]: plan(), ...left('notes.txt', 'todo.txt'), 'POST /app/terminals': TERMINAL } })
    expect(await screen.findByText('2 files in this project are not committed')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Commit them' }))
    await waitFor(() => expect(opened(h)).toEqual([expect.objectContaining({ typed: 'git add -A; git commit -m "Work so far"' })]))
    cleanup()
    await panel(<ApprovalPanel />, { values: at, routes: { [PLAN_PATH]: plan(), ...left('notes.txt', 'web/pager.tsx') } })
    expect(await screen.findByText('Not committed yet: web/pager.tsx')).toBeInTheDocument()
    cleanup()
    for (const nothing of [{ [CHECKOUT]: { branch: null, dirty: null } }, left(), {}]) {
      await panel(<ApprovalPanel />, { values: at, routes: { [PLAN_PATH]: plan(), ...nothing } })
      expect(await screen.findByRole('button', { name: /Approve and run/ })).toBeInTheDocument()
      expect(document.querySelector('[data-slot="not-seen"]')).toBeNull()
      cleanup()
    }
  })

  it('is a branch that the goal is about and nobody checked out, with a terminal that has the line to go there', async () => {
    const about = draft('Mend the job "unit" of the workflow Tests', { branch: 'feat/search' })
    const { h } = await panel(<StartRunPanel />, { values: about, routes: { ...left('notes.txt'), 'POST /app/terminals': TERMINAL } })
    expect(await screen.findByText('This is about feat/search, and main is checked out')).toBeInTheDocument()
    expect(screen.getByText('A run starts from the branch that is checked out, so it will not see what is on the other.')).toBeInTheDocument()
    expect(screen.queryByText(/committed/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Switch to it' }))
    await waitFor(() => expect(opened(h)).toEqual([{ dir: '/src/shop', title: 'Switch to feat/search', typed: 'git fetch origin; git switch feat/search' }]))
    // An edit leaves it, another goal does not.
    const goal = screen.getByRole('textbox', { name: 'What should this run do?' })
    await userEvent.type(goal, ' on Windows')
    expect(screen.getByText(/^This is about feat/)).toBeInTheDocument()
    fireEvent.change(goal, { target: { value: 'Make the search faster' } })
    expect(screen.queryByText(/^This is about/)).toBeNull()
    cleanup()
    for (const there of [{ branch: 'feat/search', dirty: { total: 0, paths: [] } }, { branch: null, dirty: null }]) {
      const { h: shown } = await panel(<StartRunPanel />, { values: about, routes: { [CHECKOUT]: there } })
      await waitFor(() => expect(asked(shown)).toBe(true))
      expect(document.querySelector('[data-slot="not-seen"]')).toBeNull()
      cleanup()
    }
  })
})

describe('Plan it', () => {
  it('says first whether a planner is asked: most goals are one task', async () => {
    for (const [settings, said] of [
      [{}, 'forge makes one task of it, or has its planner split it when it is very long'],
      [{ gate: 'never' }, 'forge makes one task of it, and stops at the plan'],
      [{ gate: 'always' }, 'forge calls the planner alone'],
      [{ level: 'high' }, 'forge calls the planner alone'],
    ] as const) {
      await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: 'Refunds', repo: '/src/shop', ...settings } } })
      await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(said)
      cleanup()
    }
  })
})

describe('A goal that goes on from a finished run', () => {
  const GOAL = 'What should this run do?'
  const after = { key: 'k1', title: 'Carts that remember' }

  it('says which, is planned with Enter on that run’s work, and is not talked over', async () => {
    const { h, bodies } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { repo: '/src/shop', after } } })
    expect(screen.getByRole('list', { name: 'Goes with the message' })).toHaveTextContent('Goes on from Carts that remember')
    // A chat reads the repository, which may not have that run's work.
    expect(screen.queryByRole('button', { name: /Talk it over/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Model/ })).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: GOAL }), 'Refunds too{Enter}')
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('It goes on from the work of “Carts that remember”.')
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Refunds too', after: 'k1' }])
    await confirm(h, 'Plan it', { plan: 'p1' })
    // The next goal starts from nothing.
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: '', after: null }), { timeout: 2000 })
  })

  it('goes on from nothing once the chip is taken off', async () => {
    const { bodies } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: 'Refunds', repo: '/src/shop', after } } })
    await userEvent.click(screen.getByRole('button', { name: 'Leave out Carts that remember' }))
    expect(screen.queryByRole('list', { name: 'Goes with the message' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument() // it can be talked over first again
    await userEvent.click(screen.getByRole('button', { name: /Plan it/ }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Refunds' }]))
  })
})

describe('Earlier goals', () => {
  const GOAL = 'What should this run do?'
  const runs = [
    runSummary({ key: 'k1', goal: 'Paginate the product search', repo_root: '/src/shop', repo: '/src/shop', updated: NOW - 60, task_count: 3 }),
    runSummary({ key: 'k2', goal: 'Paginate the product search', repo_root: '/src/shop', repo: '/src/shop', updated: NOW - 600, task_count: 3 }),
    runSummary({ key: 'k3', goal: 'Dark mode for the blog', repo_root: '/src/blog', repo: '/src/blog', updated: NOW - 6000, task_count: 2 }),
    runSummary({ key: 'k4', goal: 'A plan that waits', repo_root: '/src/shop', repo: '/src/shop', approval: 'waiting', task_count: 2 }),
  ]
  const list = () => within(screen.getByRole('region', { name: 'Earlier goals' }))

  it('lists each goal of the repository once, and writes the whole goal of the one pressed', async () => {
    const { h } = await panel(<StartRunPanel />, { routes: { '/api/runs/k1': { request: 'Paginate the product search\n\nCursor, not offset.' } } })
    h.send('runs', { runs })
    expect(list().getAllByRole('button').map((b) => b.title)).toEqual(['Paginate the product search\nWrite this goal again'])
    await userEvent.click(list().getByRole('button'))
    await waitFor(() => expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('Paginate the product search\n\nCursor, not offset.'))
  })

  it('lists the goals of all repositories while none is picked, and picks the one of the goal pressed', async () => {
    const { h } = await panel(<StartRunPanel />)
    h.send('runs', { runs: runs.map((run) => ({ ...run, repo_branch: null })) }) // forge finds none of them now
    expect(screen.getByRole('button', { name: 'Pick a repository' })).toBeInTheDocument()
    expect(list().getAllByRole('button').map((b) => b.title)).toEqual(['Paginate the product search\nWrite this goal again', 'Dark mode for the blog\nWrite this goal again'])
    await userEvent.click(list().getByRole('button', { name: /Dark mode/ }))
    expect(await screen.findByRole('button', { name: /^Repository\s*blog/ })).toBeInTheDocument()
    expect(list().getAllByRole('button')).toHaveLength(1)
  })

  it('gives back what was being written with Undo', async () => {
    const said = vi.spyOn(toast, 'add')
    const { h } = await panel(<StartRunPanel />, { values: { 'newrun.draft': { goal: 'Half a goal', repo: '/src/blog' } } })
    h.send('runs', { runs })
    await userEvent.click(list().getByRole('button', { name: /Dark mode/ }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('Dark mode for the blog'))
    const notice = said.mock.calls[0][0]
    expect(notice.title).toBe('This goal took the place of the one you were writing')
    act(() => (notice.actionProps as { onClick: () => void }).onClick())
    expect(screen.getByRole('textbox', { name: GOAL })).toHaveValue('Half a goal')
  })
})

describe('Plan settings', () => {
  it('says beside a plan at work that they are for the next one, and offers no other plan of its goal', async () => {
    await panel(<PlanSettingsPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ state: 'planning' }) } })
    expect(await screen.findByRole('heading', { name: 'For your next plan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan again' })).not.toBeInTheDocument()
  })

  it('offers nothing of a plan that is gone', async () => {
    await panel(<PlanSettingsPanel />, { values: { 'newrun.plan': 'p1' } })
    expect(await screen.findByRole('heading', { name: 'For your next plan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plan again' })).not.toBeInTheDocument()
  })

  it('plans a plan’s goal again with every setting that differs from the profile, whatever goal is being written', async () => {
    const { h, bodies } = await panel(<PlanSettingsPanel />, {
      values: { 'newrun.draft': { goal: 'Another goal', repo: '/src/blog' }, 'newrun.plan': 'p1', 'newrun.goals': [{ plan: 'p1', goal: 'Paginate the product search\n\nCursor, not offset.' }] },
      routes: { [PLAN_PATH]: plan(), '/app/models': SCAN },
    })
    const again = await screen.findByRole('button', { name: 'Plan again' }, { timeout: 2000 })
    const profiles = screen.getByRole('combobox', { name: 'Profile' })
    await within(profiles).findByRole('option', { name: 'cheap' }) // the profiles come after the plan on a slow machine
    await userEvent.selectOptions(profiles, 'cheap')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Split' }), 'high')
    await findModel(screen.getByRole('button', { name: "Planner: sol, the profile's" }), 'opus xhigh')
    expect(screen.getByRole('button', { name: 'Planner: opus xhigh' })).toBeInTheDocument()
    // Picking how finely to split asks for a plan, and doing without a plan leaves nothing to split.
    const makes = screen.getByRole('combobox', { name: 'Make a plan' })
    expect(makes).toHaveValue('always')
    await userEvent.selectOptions(makes, 'auto')
    expect(screen.getByRole('combobox', { name: 'Split' })).toHaveValue('')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Split' }), 'high')
    expect(makes).toHaveValue('always')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Tasks at once' }), { target: { value: '2' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Time limit' }), { target: { value: '30' } })
    await userEvent.click(again)
    expect(await screen.findByText('Plan this goal again?')).toBeInTheDocument()
    expect(bodies).toEqual([
      {
        kind: 'run.plan',
        repo: '/src/shop',
        goal: 'Paginate the product search\n\nCursor, not offset.',
        planner: 'opus:xhigh',
        profile: 'cheap',
        decompose_level: 'high',
        gate: 'always',
        max_parallel: 2,
        timeout: 1800,
      },
    ])
    // The goal being written on Describe is left alone.
    await confirm(h, 'Plan it', { plan: 'p2' })
    await waitFor(() => expect(h.store.selection.getPlan()).toBe('p2'))
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Another goal', repo: '/src/blog' }), { timeout: 2000 })
  })

  it('plans a stage of a larger goal again as that stage, with nothing its models would come from', async () => {
    const stage = plan({ follows: { key: 'k0', plan_dir: '/plans/k0', goal: 'Carts that remember', stage: 2 } })
    const { bodies } = await panel(<PlanSettingsPanel />, {
      values: { 'newrun.plan': 'p1', 'newrun.draft': { goal: '', repo: '/src/shop', profile: 'cheap', gate: 'always' } },
      routes: { [PLAN_PATH]: stage },
    })
    // The models of its tasks do not come here: the rest is not held up for them beyond a second.
    expect(await screen.findByText(/^Its models are those of the run before it\./, {}, { timeout: 2000 })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Profile' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Make a plan' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Who does what' })).toBeNull()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Split' }), 'low')
    await userEvent.click(screen.getByRole('button', { name: 'Plan again' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'run.next', plan: 'k0', decompose_level: 'low' }]))
  })

  it('offers no key to plan on Describe, where the composer has it', async () => {
    await panel(<PlanSettingsPanel />)
    expect(screen.getByRole('combobox', { name: 'Profile' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Plan it|Plan again/ })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Goal' })).toBeNull()
  })

  it('changes the models of a plan that waits, by difficulty, before anything starts', async () => {
    const detail = runDetail({ key: 'p1', approval: 'waiting', tasks: [task({ id: 'api-cursor', status: 'PENDING' })] })
    const { h, bodies } = await panel(<PlanSettingsPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: plan(), '/api/runs/p1/controls': controlsAnswer(), '/api/agents?run=p1': { agents: [] }, '/app/models': SCAN },
    })
    await screen.findByRole('button', { name: 'Plan again' }, { timeout: 2000 })
    h.send('run:p1', detail)
    const models = within(await screen.findByRole('region', { name: 'The models of this plan' }))
    await userEvent.click(models.getAllByRole('button', { name: /^Change the/ })[0])
    await waitFor(() => expect(models.getByRole('button', { name: /^Another model than haiku/ })).toBeEnabled())
    await pickModel(models.getByRole('button', { name: /^Another model than haiku/ }), 'opus')
    await userEvent.click(models.getByRole('button', { name: 'Use this model' }))
    await waitFor(() => expect(bodies).toEqual([expect.objectContaining({ kind: 'control.models', run: 'p1', dwarf: 'opus:medium' })]))
  })

  it('shows the models of a plan that has just been made together with the words around them', async () => {
    let answer = (_: unknown) => {}
    let made = plan({ state: 'planning', tasks: undefined })
    const { h } = await panel(<PlanSettingsPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [`GET ${PLAN_PATH}`]: () => new Response(JSON.stringify(made)), 'GET /api/runs/p1/controls': () => new Promise((resolve) => (answer = resolve)), '/api/agents?run=p1': { agents: [] } },
    })
    expect(await screen.findByRole('heading', { name: 'For your next plan' })).toBeInTheDocument()
    const profile = screen.getByRole('combobox', { name: 'Profile' })
    made = plan()
    h.send('plans', { at: 2 })
    await waitFor(() => expect(JSON.stringify(h.ws.sent)).toContain('run:p1'))
    h.send('run:p1', runDetail({ key: 'p1', approval: 'waiting', tasks: [task({ id: 'api-cursor', status: 'PENDING' })] }))
    await waitFor(() => expect(h.fetch).toHaveBeenCalledWith('/api/runs/p1/controls', expect.anything()))
    // The models are being read: nothing moves the settings yet.
    expect(screen.getByRole('heading', { name: 'For your next plan' })).toBeInTheDocument()
    await act(async () => answer(new Response(JSON.stringify(controlsAnswer()))))
    expect(await screen.findByRole('region', { name: 'The models of this plan' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'To plan it again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plan again' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Profile' })).toBe(profile)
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

  it('offers no profile that forge cannot use, and says when the default is one', async () => {
    // One slip in a file written by hand: a word where forge wants a list.
    const odd = { name: 'odd', default: true, problems: ['routing.dwarf.low: not a list of forge model specs'], body: { routing: { planner: 'opus:high', dwarf: { low: 'sol' } } } }
    const rest = SETUP.profiles.profiles.map((p) => ({ ...p, default: false }))
    await panel(<PlanSettingsPanel />, { routes: { '/app/setup': { profiles: { default: { name: 'odd' }, profiles: [...rest, odd] } } } })
    expect(await screen.findByText('forge cannot use the default profile, odd. Until it is mended, a run that names none stops.')).toBeInTheDocument()
    const profiles = screen.getByRole('combobox', { name: 'Profile' })
    expect(within(profiles).getByRole('option', { name: 'odd (cannot be used)' })).toBeDisabled()
    await userEvent.selectOptions(profiles, 'balanced')
    expect(screen.queryByText(/forge cannot use the default profile/)).toBeNull()
  })

  it('says when the default profile is not here, also where forge routes models by itself', async () => {
    const rest = SETUP.profiles.profiles.map((p) => ({ ...p, default: false }))
    await panel(<PlanSettingsPanel />, { routes: { '/app/setup': { profiles: { default: { name: 'gone' }, profiles: rest }, setup: { answers: { routing: { planner: 'opus' } } } } } })
    expect(await screen.findByText('The default profile, gone, is not here. Until another is, a run that names none stops.')).toBeInTheDocument()
  })

  it('stands from its first frame: with the profiles as they were the last time, and room for them the first time', async () => {
    let say = (_: unknown) => {}
    const slow = { 'GET /app/setup': () => new Promise((resolve) => (say = resolve)) }
    await panel(<PlanSettingsPanel />, { routes: slow })
    const who = screen.getByRole('region', { name: 'Who does what' })
    expect(who).toHaveAttribute('aria-busy', 'true')
    for (const level of ['Low', 'Medium', 'High']) expect(within(who).getByText(level)).toBeInTheDocument()
    await act(async () => say(new Response(JSON.stringify(SETUP))))
    await waitFor(() => expect(who).not.toHaveAttribute('aria-busy'))
    cleanup()

    await panel(<PlanSettingsPanel />, { routes: slow })
    expect(screen.getByRole('option', { name: 'Default (balanced)' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Who does what' })).toHaveTextContent(/sol/)
    // What forge says now stands in its place.
    await act(async () => say(new Response(JSON.stringify({ profiles: { default: { name: 'cheap' }, profiles: [{ name: 'cheap', default: true, body: { routing: { planner: 'sol' } } }] } }))))
    expect(await screen.findByRole('option', { name: 'Default (cheap)' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'balanced' })).toBeNull()
  })

  it('shows who does what in the chosen profile', async () => {
    await panel(<PlanSettingsPanel />)
    const box = await screen.findByRole('region', { name: 'Who does what' })
    expect(within(box).getAllByText('opus').length).toBeGreaterThan(0)
    expect(within(box).getAllByText('sol').length).toBeGreaterThan(0)
  })
})

describe('Approval', () => {
  const PROMPT = 'Add a pager under the results.\n\n## Acceptance criteria\n\n- It keeps the query.'
  const waiting = { [PLAN_PATH]: plan(), '/api/runs/p1/tasks/ui-pager': taskDetail({ run: 'p1', id: 'ui-pager', texts: { ...taskDetail().texts, prompt: PROMPT, approach: null } }) }
  const detail = () =>
    runDetail({
      key: 'p1',
      goal: 'Paginate the product search',
      request: 'Paginate the product search\n\nCursor, not offset.',
      approval: 'waiting',
      waves: [['api-cursor', 'ui-pager'], ['docs']],
      tasks: plan().tasks!.map((t) => task({ ...t, status: 'PENDING', executions: [] })),
    })

  it('shows the plan that waits, wave by wave, and what it starts', async () => {
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: waiting })
    expect(await screen.findByText('Waits for your approval')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Paginate the product search' })).toBeInTheDocument()
    expect(screen.getByText('3 tasks in 2 waves')).toBeInTheDocument()
    const list = within(screen.getByRole('region', { name: "The plan's tasks" }))
    const wave = (name: string) => within(list.getByRole('region', { name })).getAllByRole('button').map((b) => b.dataset.task)
    expect(wave('Wave 1')).toEqual(['api-cursor', 'ui-pager'])
    expect(wave('Wave 2')).toEqual(['docs'])
    expect(list.getByRole('heading', { name: 'Wave 1 2 side by side' })).toBeInTheDocument()
    expect(list.getByRole('heading', { name: 'Wave 2 after wave 1' })).toBeInTheDocument()
    expect(screen.getByText('Starts with 2 of 3 tasks')).toBeInTheDocument()
    expect(screen.getByText(inFull(/forge-parallel\.sh run .* --max-parallel 3/))).toBeInTheDocument()
  })

  it('says who will see the pages that it changes, and lets forge look at them where nobody would', async () => {
    const { setting: _, ...state } = unseen()
    const routes = {
      ...waiting,
      [PLAN_PATH]: plan({ screens: { ...state, tasks: ['ui-pager'], unasked: [] } }),
      '/api/projects': { projects: [{ id: 's1', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0 }] },
      '/app/screens?project=s1': unseen(),
    }
    const { bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes })
    const says = "Nobody will see the pages that ui-pager changes: they need the project's own server (npm run dev), which nobody has allowed forge to start."
    await waitFor(() => expect(document.querySelector('[data-slot=nobody-looked]')).toHaveTextContent(says))
    fireEvent.click(await screen.findByRole('button', { name: 'Let forge start it' }))
    expect(await screen.findByText('Let forge start the server of shop?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'screens.on', project: 's1', start: 'npm run dev' }]))
    cleanup()
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { ...routes, [PLAN_PATH]: plan({ screens: null }) } })
    expect(await screen.findByText('Waits for your approval')).toBeInTheDocument()
    expect(document.querySelector('[data-slot=nobody-looked]')).toBeNull()
  })

  it('shows what a task is told, its approach too, only once it has both', async () => {
    let say = (_: Response) => {}
    const told = taskDetail({ run: 'p1', id: 'api-cursor', texts: { ...taskDetail().texts, prompt: PROMPT, approach: 'Reuse the list.' } })
    const { h } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: plan(), 'GET /api/runs/p1/tasks/api-cursor': () => new Promise<Response>((answer) => (say = answer)) },
    })
    await screen.findByText('Waits for your approval')
    h.send('run:p1', detail())
    const brief = within(await screen.findByRole('region', { name: 'The task api-cursor' }))
    expect(await brief.findByText('Reading what its dwarf is told.')).toBeInTheDocument()
    expect(brief.queryByRole('region')).toBeNull()
    await act(async () => say(new Response(JSON.stringify(told))))
    expect((await brief.findAllByRole('region')).map((part) => part.getAttribute('aria-label'))).toEqual(['The approach', 'What its dwarf is told'])
  })

  it('says of a model that forge tries on a task which one it stands in for', async () => {
    const [first] = plan().tasks!
    const route = [
      { chosen: first.dwarf, default: 'sol:low', explored: false },
      { chosen: first.dwarf, default: 'opus:xhigh', explored: true },
    ]
    const shown = async (picks: typeof route) => {
      cleanup()
      const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan(), 'GET /api/runs/p1/tasks/api-cursor': taskDetail({ run: 'p1', id: 'api-cursor' }) } })
      await screen.findByText('Waits for your approval')
      const run = detail()
      h.send('run:p1', { ...run, tasks: run.tasks.map((t) => (t.id === 'api-cursor' ? { ...t, explored: true, route: picks } : t)) })
      const brief = await screen.findByRole('region', { name: 'The task api-cursor' })
      await within(brief).findByRole('region', { name: 'What its dwarf is told' })
      return brief.textContent
    }
    expect(await shown(route)).toContain('in place of opus xhigh: forge tries another model now and then, to learn how it does')
    // A model that somebody chose since, and one that forge would have picked anyway.
    expect(await shown([{ ...route[1], chosen: 'haiku:low' }])).not.toContain('in place of')
    expect(await shown(route.slice(0, 1))).not.toContain('in place of')
  })

  it('shows the tasks in the groups their planner made, with what each makes', async () => {
    const groups = [
      { id: 'search', title: 'The search', goal: 'Results come page by page.', members: ['ui-pager', 'api-cursor'], review: 'task' },
    ]
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ groups }) } })
    const list = within(await screen.findByRole('region', { name: "The plan's tasks" }))
    const tasksOf = (name: string) => within(list.getByRole('region', { name })).getAllByRole('button').map((b) => b.dataset.task)
    expect(list.getByRole('heading', { name: 'The search Results come page by page.' })).toBeInTheDocument()
    expect(tasksOf('The search')).toEqual(['api-cursor', 'ui-pager'])
    expect(tasksOf('The other tasks')).toEqual(['docs'])
  })

  it('says which run it goes on from, and keeps that when the goal is changed', async () => {
    const chained = plan({ follows: { key: 'k0', plan_dir: '/plans/k0', goal: 'Carts that remember', stage: null } })
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: chained } })
    expect(await screen.findByRole('link', { name: 'Carts that remember' })).toHaveAttribute('href', '#/runs/k0/tasks')
    expect(screen.queryByText(/^Stage/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Edit the goal' }))
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Paginate the product search', after: { key: 'k0', title: 'Carts that remember' } }), { timeout: 2000 })
  })

  it('says which chat it was planned from, and keeps that when the goal is changed', async () => {
    const planned = plan({ origin: { kind: 'chat', key: 'c1', title: 'A faster search', message: 3 } })
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: planned } })
    expect(await screen.findByRole('link', { name: 'A faster search' })).toHaveAttribute('href', '#/chats/c1')
    await userEvent.click(screen.getByRole('button', { name: 'Edit the goal' }))
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Paginate the product search', chat: { key: 'c1', goal: 3 } }), { timeout: 2000 })
  })

  it('says which agent’s chat it was planned in, once its run can be read', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: waiting })
    await screen.findByText('Paginate the product search')
    h.send('run:p1', { ...detail(), origin: { kind: 'session', harness: 'claude', session: 's-1' } })
    expect(await screen.findByRole('link', { name: 'a chat with Claude' })).toHaveAttribute('href', '#/runs/p1/chat')
  })

  it('says which part of its goal it is, and what is planned after it', async () => {
    const later = [{ title: 'Orders from a cart.', goal: '' }, { title: 'Receipts', goal: '' }]
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ later }) } })
    expect(await screen.findByText('Stage 1 of 3 of its goal. Planned after it: Orders from a cart and Receipts.')).toBeInTheDocument()
    cleanup()
    const stage = plan({ later: [], follows: { key: 'k0', plan_dir: '/plans/k0', goal: 'Carts that remember', stage: 3 } })
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: stage } })
    expect(await screen.findByText('Stage 3 of 3 of its goal.')).toBeInTheDocument()
    // Its goal is a part of the one before it: it is not written alone, and does not come back to the composer.
    expect(screen.queryByRole('button', { name: 'Edit the goal' })).toBeNull()
    const said = vi.spyOn(toast, 'add')
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('The stage can be planned again from the run before it.')
    await confirm(h, 'Discard')
    await waitFor(() => expect(h.store.selection.getPlan()).toBeNull())
    expect(said).not.toHaveBeenCalled()
    expect(h.saved.get('newrun.draft')).toBeUndefined()
  })

  it('says that a goal taken for one task went by no planner, and may touch the whole repository', async () => {
    const one = plan({ planner: null, waves: 1, tasks: [{ id: 'task', title: 'Paginate the product search', difficulty: 'medium', deps: [], files: ['.'], dwarf: 'sol', qa: 'opus', wave: 1 }] })
    const { h } = await panel(<ApprovalPanel />, { routes: { [PLAN_PATH]: one } })
    act(() => h.store.openPlan('p1'))
    expect(await screen.findByText('no planner asked: the goal goes to its dwarf as it is')).toBeInTheDocument()
    expect(screen.getByText('one task')).toBeInTheDocument()
    expect(screen.queryByText(/planned by/)).toBeNull()
    expect(screen.getByText('anywhere in the repository')).toBeInTheDocument()
  })

  it('opens the task picked: its files, what it waits for, and what its dwarf is told', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: waiting })
    // The first task is there to read from the start.
    expect(await screen.findByRole('region', { name: 'The task api-cursor' })).toHaveTextContent('nothing: it can start at once')
    h.send('run:p1', detail())
    fireEvent.keyDown(document.querySelector('[data-task="api-cursor"]')!, { key: 'Tab' })
    document.querySelector<HTMLElement>('[data-task="api-cursor"]')!.focus()
    await userEvent.keyboard('{ArrowDown}')
    const pager = await screen.findByRole('region', { name: 'The task ui-pager' })
    expect(document.querySelector('[data-task="ui-pager"]')).toHaveFocus()
    expect(pager).toHaveTextContent('web/results.tsx')
    expect(pager).toHaveTextContent('web/pager.tsx')
    expect(await within(pager).findByRole('heading', { name: 'Acceptance criteria' })).toBeInTheDocument()
    expect(within(pager).getByText('It keeps the query.')).toBeInTheDocument()
    // Then goes to the task that waits on it.
    await userEvent.click(within(pager).getByRole('button', { name: 'docs' }))
    expect(screen.getByRole('region', { name: 'The task docs' })).toHaveTextContent('api-cursor')
  })

  // cart is split into its code, which is split once more, and its tests, which wait for the code.
  const SPLIT = [
    { id: 'cart', title: 'A cart', difficulty: 'medium', deps: [], files: ['shop/cart.py'], dwarf: 'opus:high', qa: 'opus', wave: 1 },
    { id: 'docs', title: 'docs', difficulty: 'low', deps: ['cart'], files: ['docs/cart.md'], dwarf: 'sol', qa: 'opus', wave: 2 },
  ]
  const inner = splitTask([partTask('lines', { dwarf: 'sol' }), partTask('rules', { dwarf: 'haiku' })], { id: 'cart-code', title: 'The module', status: 'PENDING', executions: [] })
  const inParts = () =>
    runDetail({
      key: 'p1',
      approval: 'waiting',
      waves: [['cart'], ['docs']],
      tasks: [
        splitTask([inner, partTask('cart-tests', { dwarf: 'haiku:high', deps: ['cart-code'], files: ['tests/test_cart.py'] })], { ...SPLIT[0], status: 'PENDING', executions: [] }),
        task({ ...SPLIT[1], status: 'PENDING', executions: [] }),
      ],
    })
  const told = (run: string, id: string, prompt: string) => ({ [`/api/runs/${run}/tasks/${id}`]: taskDetail({ run, id, texts: { ...taskDetail().texts, prompt, approach: null } }) })
  const split = (values = {}) =>
    panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1', ...values },
      routes: { [PLAN_PATH]: plan({ tasks: SPLIT }), ...told('p1', 'cart', 'A cart that keeps its lines.'), ...told('cart-parts', 'cart-tests', 'Test what the cart refuses.') },
    })

  it('has the parts of a task that is split under it, at every level, and says what the task itself is for', async () => {
    const { h } = await split()
    const list = within(await screen.findByRole('region', { name: "The plan's tasks" }))
    expect(screen.getByText('Starts with 1 of 2 tasks, one after the other')).toBeInTheDocument()
    h.send('run:p1', inParts())
    const parts = within(list.getByRole('list', { name: 'The parts of cart' }))
    expect(within(parts.getByRole('list', { name: 'The parts of cart-code' })).getAllByRole('button').map((b) => b.dataset.task)).toEqual(['cart/cart-code/lines', 'cart/cart-code/rules'])
    // Who does it is said of its parts: the task itself has no dwarf until its whole is sent back.
    expect(document.querySelector('[data-task="cart"]')).toHaveTextContent('cart A cart in 2 parts')
    expect(document.querySelector('[data-task="cart/cart-tests"]')).toHaveTextContent('cart-tests The cart-tests haiku high')
    // Its first part starts as two.
    expect(screen.getByText('Starts with 2 of 4 tasks, then up to 3 at once')).toBeInTheDocument()
    const cart = screen.getByRole('region', { name: 'The task cart' })
    expect(cart).toHaveTextContent('The module and its tests can be written side by side.')
    expect(cart).toHaveTextContent('only if the whole is sent back')
    expect(within(await within(cart).findByRole('region', { name: 'What the whole is checked against' })).getByText('A cart that keeps its lines.')).toBeInTheDocument()
    await userEvent.click(within(cart).getByRole('button', { name: 'cart-code' }))
    expect(screen.getByRole('region', { name: 'The task cart/cart-code' })).toHaveTextContent('nothing: it starts with cart')
  })

  it('says what starts for a plan of one task that is split into parts', async () => {
    const [cart] = inParts().tasks
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ tasks: [SPLIT[0]] }) } })
    await screen.findByText('Starts 1 dwarf in 1 worktree')
    h.send('run:p1', { ...inParts(), waves: [['cart']], tasks: [cart] })
    await userEvent.click(screen.getByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText(/: up to 2 dwarves at first, each task in its own worktree and reviewed before it merges\./)).toBeInTheDocument()
  })

  it('opens a part as a task: what its dwarf is told is in the plan of the parts, and the arrow keys reach it', async () => {
    const { h } = await split()
    await screen.findByRole('region', { name: "The plan's tasks" })
    h.send('run:p1', inParts())
    document.querySelector<HTMLElement>('[data-task="cart/cart-code/rules"]')!.focus()
    await userEvent.keyboard('{ArrowDown}')
    const part = await screen.findByRole('region', { name: 'The task cart/cart-tests' })
    expect(within(part).getByRole('heading', { name: 'cart-tests' })).toBeInTheDocument()
    expect(part).toHaveTextContent('A part of cart')
    expect(within(await within(part).findByRole('region', { name: 'What its dwarf is told' })).getByText('Test what the cart refuses.')).toBeInTheDocument()
    // What it waits for, and what waits for that, go by their short names.
    await userEvent.click(within(part).getByRole('button', { name: 'cart-code' }))
    const code = screen.getByRole('region', { name: 'The task cart/cart-code' })
    expect(within(code).getByRole('button', { name: 'cart-tests' })).toBeInTheDocument()
    // On the map its task stands for it.
    await userEvent.click(screen.getByRole('button', { name: 'Map' }))
    expect(within(screen.getByRole('list', { name: 'The plan, wave by wave' })).getByRole('button', { name: /in 2 parts/, pressed: true })).toHaveTextContent('cart')
    expect(screen.getByRole('region', { name: 'The task cart/cart-code' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('region', { name: 'The task cart/cart-code' })).getAllByRole('button', { name: 'cart' })[0])
    expect(screen.getByRole('region', { name: 'The task cart' })).toBeInTheDocument()
  })

  it('draws the plan with its lines once forge lists it, and shows the goal it is read against', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: waiting })
    await screen.findByText('Waits for your approval')
    expect(screen.getByRole('button', { name: 'Map' })).toBeDisabled()
    h.send('run:p1', detail())
    await userEvent.click(screen.getByRole('button', { name: 'Map' }))
    const map = within(screen.getByRole('list', { name: 'The plan, wave by wave' }))
    await userEvent.click(map.getByRole('button', { name: /ui-pager/ }))
    expect(screen.getByRole('region', { name: 'The task ui-pager' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'The whole goal' }))
    expect(screen.getByRole('region', { name: 'The whole goal' })).toHaveTextContent('Cursor, not offset.')
  })

  it('puts the goal back in the composer to edit it', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: waiting })
    await screen.findByText('Waits for your approval')
    h.send('run:p1', detail())
    await userEvent.click(screen.getByRole('button', { name: 'Edit the goal' }))
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Paginate the product search\n\nCursor, not offset.', repo: '/src/shop' }), { timeout: 2000 })
    expect(h.store.selection.getPlan()).toBeNull()
  })

  const DESIGN = { id: 'design', name: 'Design', about: 'Draws the screens', skill: 'forge-design', tools: 21 }
  const SVG = { id: 'svg', name: 'SVG Studio', about: 'Draws icons', skill: 'forge-svg', tools: 1 }
  const WITH = { extensions: [DESIGN, SVG], tasks: { 'ui-pager': ['design'] }, first: [] }

  it('says which extension a task works with, takes it away, and gives it another one', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { ...waiting, [PLAN_PATH]: plan({ extensions: WITH }) } })
    await screen.findByRole('region', { name: "The plan's tasks" })
    expect(document.querySelector('[data-task="ui-pager"]')).toHaveTextContent('Design')
    expect(document.querySelector('[data-task="api-cursor"]')).not.toHaveTextContent('Design')
    await userEvent.click(document.querySelector('[data-task="ui-pager"]')!)
    const its = within(await screen.findByRole('list', { name: 'The extensions that ui-pager works with' }))
    expect(its.getByText('Design').closest('li')).toHaveAttribute('title', 'Draws the screens\nIts dwarf gets its skill and 21 tools while the app is open.')
    await userEvent.click(its.getByRole('button', { name: 'Take Design away' }))
    expect(await screen.findByText('Take Design away from ui-pager?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.extensions', run: 'p1', task: 'ui-pager', take: ['design'] }])
    const read = () => h.fetch.mock.calls.filter(([path]) => path === PLAN_PATH).length
    const before = read()
    await confirm(h, 'Take it away')
    await waitFor(() => expect(read()).toBeGreaterThan(before)) // the plan is read again at once
    await userEvent.click(its.getByRole('button', { name: 'Add an extension' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /SVG Studio/ }))
    expect(await screen.findByText('Let ui-pager work with SVG Studio?')).toBeInTheDocument()
    expect(bodies[1]).toEqual({ kind: 'control.extensions', run: 'p1', task: 'ui-pager', give: ['svg'] })
  })

  it('says nothing of extensions where the plan can use none', async () => {
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { ...waiting, [PLAN_PATH]: plan({ extensions: null }) } })
    expect(await screen.findByRole('region', { name: 'The task api-cursor' })).not.toHaveTextContent('Works with')
  })

  it('says what goes into the branch first, on the page and as it is approved, and counts it no more among what is not seen', async () => {
    const first = [{ repo: '', path: 'design/boards/shop', files: 2 }]
    const dirty = { '/api/projects/checkout?folder=%2Fsrc%2Fshop': { branch: 'main', dirty: { total: 3, paths: ['design/boards/shop/a.html', 'design/boards/shop/board.json', 'notes.txt'] } } }
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { ...waiting, ...dirty, [PLAN_PATH]: plan({ goal: 'Build design/boards/shop', extensions: { ...WITH, first } }) } })
    expect(await screen.findByText('Goes into your branch first: design/boards/shop')).toBeInTheDocument()
    expect(screen.getByText(/Approving commits these 2 files and nothing else\./)).toBeInTheDocument()
    expect(await screen.findByText('One file in this project is not committed')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText(/^forge first commits design\/boards\/shop to your branch\. Then forge starts the run/)).toBeInTheDocument()
  })

  it('approves and runs through the confirm dialog, and the app goes to the run', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1', 'newrun.draft': { goal: 'Paginate the product search', repo: '/src/shop' } },
      routes: { [PLAN_PATH]: plan() },
    })
    const openRun = vi.spyOn(h.store, 'openRun')
    await userEvent.click(await screen.findByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText('Approve and run 3 tasks?')).toBeInTheDocument()
    expect(screen.getByText(/^forge starts the run in the background: up to 2 dwarves at first, each task in its own worktree and reviewed before it merges\./)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.start', plan: 'p1' }])
    await confirm(h, 'Approve and run')
    // The composer held this plan's own goal: it is spent. Another goal being written stays.
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: '', repo: '/src/shop' }), { timeout: 2000 })
    // At its tasks, also when the run looked at before was left at its controls.
    expect(openRun).toHaveBeenCalledWith('p1', 'tasks')
  })

  it('says what starts for a plan of one task: one dwarf, and a reviewer', async () => {
    const [first] = plan().tasks!
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ tasks: [first] }) } })
    await userEvent.click(await screen.findByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText('Approve and run 1 task?')).toBeInTheDocument()
    expect(screen.getByText(/: one dwarf in a worktree of its own, and a reviewer reads what it did before it merges\./)).toBeInTheDocument()
  })

  it('says how a plan goes on after its first task: one after the other, or several at once', async () => {
    const planned = (id: string, wave: number) => ({ ...plan().tasks![0], id, wave, deps: wave > 1 ? ['a'] : [] })
    const chain = [planned('a', 1), planned('b', 2), planned('c', 3)]
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ tasks: chain, waves: 3 }) } })
    expect(await screen.findByText('Starts with 1 of 3 tasks, one after the other')).toBeInTheDocument()
    cleanup()
    const wide = [planned('a', 1), ...['b', 'c', 'd', 'e'].map((id) => planned(id, 2))]
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ tasks: wide, waves: 2 }) } })
    expect(await screen.findByText('Starts with 1 of 5 tasks, then up to 3 at once')).toBeInTheDocument()
  })

  it('takes the other plans of the goal off the list of what needs you, and says so before', async () => {
    const run = (key: string, over: Partial<RunSummary> = {}) => runSummary({ key, goal: 'Paginate the product search', repo: '/src/shop', repo_root: '/src/shop', approval: 'waiting', updated: 50, ...over })
    const runs = [run('p1'), run('p0'), run('p2', { goal: 'Paginate the orders' }), run('p3', { repo: '/src/other', repo_root: '/src/other' }), run('p4', { approval: undefined })]
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan() } })
    h.send('runs', { runs })
    await userEvent.click(await screen.findByRole('button', { name: /Approve and run/ }))
    expect(await screen.findByText(/The other plan of this goal no longer asks for you, and stays in Runs until you discard it\.$/)).toBeInTheDocument()
    expect(h.saved.get('needs.aside')).toBeUndefined()
    await confirm(h, 'Approve and run')
    await waitFor(() => expect(h.saved.get('needs.aside')).toEqual({ p0: 50 }), { timeout: 2000 })
  })

  it('while forge plans: what the planner does, and Stop and discard, which asks first', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: planning() } })
    expect(await screen.findByText(/Only the planner is at work/)).toBeInTheDocument()
    expect(await screen.findByRole('log', { name: "The planner's log" })).toHaveTextContent('Reading the search module first.')
    expect(screen.queryByRole('region', { name: "The plan's tasks" })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Stop and discard' }))
    expect(await screen.findByText('Stop planning and discard this plan?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.discard', plan: 'p1' }])
    await confirm(h, 'Stop and discard')
    await waitFor(() => expect(h.store.selection.getPlan()).toBeNull())
  })

  const failed = (over: Partial<Plan> = {}) =>
    planning({
      state: 'failed',
      plan: { exit: 4, log: `${DIR}/plan.log` },
      log: ['forge: auto: the planner failed'],
      request: 'Paginate the product search\n\nCursor, not offset.',
      failure: { text: 'Claude answered without a plan.', code: 4, cause: 'no_plan', harness: 'claude', said: 'Which of the **two** searches?', log: 'one\ntwo' },
      ...over,
    })

  it('says in a sentence why there is no plan, with what the planner said instead', async () => {
    await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: failed() } })
    const why = await screen.findByRole('region', { name: 'Why there is no plan' })
    expect(within(why).getByText('Claude answered without a plan.')).toBeInTheDocument()
    expect(within(why).getByText(/^Say more in the goal, or have it done as one task/)).toBeInTheDocument()
    expect(within(why).getByText('two').tagName).toBe('STRONG')
    expect(within(why).getByRole('button', { name: 'Plan again' })).toBeEnabled()
    expect(within(why).getByRole('button', { name: 'Discard' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit the goal' })).toBeInTheDocument()
    // What it did until then, under it; forge's own log only where the planner left none.
    expect(screen.getByRole('log', { name: "The planner's log" })).toHaveTextContent('Reading the search module first.')
    expect(within(why).queryByText('What it said')).toBeNull()
  })

  it('has a terminal with the line typed that lets git read a folder of another user’s', async () => {
    const trust = 'git config --global --add safe.directory /src/shop'
    const { h } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: failed({ failure: { text: 'shop belongs to another user.', code: 3, cause: 'not_yours', words: trust } }), 'POST /app/terminals': TERMINAL },
    })
    const why = await screen.findByRole('region', { name: 'Why there is no plan' })
    expect(within(why).getByText(trust)).toBeInTheDocument()
    await userEvent.click(within(why).getByRole('button', { name: 'Open a terminal' }))
    await waitFor(() => expect(opened(h)).toEqual([{ typed: trust, title: 'Trust this folder' }]))
  })

  it('signs in to a planner that is signed out before it plans again', async () => {
    const { h } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: failed({ failure: { text: 'Claude is not signed in.', code: 8, cause: 'auth', harness: 'claude', hint: 'log in to claude again' } }), 'POST /app/terminals': TERMINAL },
    })
    const why = await screen.findByRole('region', { name: 'Why there is no plan' })
    // Planned again as it is, it fails again: the key that signs in is the one that moves the page on.
    expect(within(why).getByRole('button', { name: 'Sign in to Claude' })).toHaveAttribute('data-variant', 'default')
    expect(within(why).getByRole('button', { name: 'Plan again' })).toHaveAttribute('data-variant', 'outline')
    expect(within(why).getByText('Another planner can do it: pick one in Plan settings.')).toBeInTheDocument()
    await userEvent.click(within(why).getByRole('button', { name: 'Sign in to Claude' }))
    await waitFor(() => expect(opened(h)).toEqual([{ typed: 'claude auth login', title: 'Sign in to Claude' }]))
  })

  it('says when a limit lifts, and gives the end of the log where the planner did nothing', async () => {
    const reset = Date.now() / 1000 + 1800
    await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: { [PLAN_PATH]: failed({ planner_events: [], failure: { text: "Claude's usage limit is reached.", code: 8, cause: 'usage_limit', harness: 'claude', reset_at: reset, log: 'one\ntwo' } }) },
    })
    const why = await screen.findByRole('region', { name: 'Why there is no plan' })
    expect(within(why).getByText(/^It lifts at .*, in (30|29)m\. Another planner can do it: pick one in Plan settings\.$/)).toBeInTheDocument()
    expect(screen.queryByRole('log')).toBeNull()
    await userEvent.click(within(why).getByText('What it said'))
    expect(await within(why).findByRole('group', { name: 'The end of its log' })).toHaveTextContent('one two')
  })

  it('plans the whole goal again in the place of the planning that failed', async () => {
    const { h, bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: failed(), '/app/plans/p2?log=40&events=60': planning({ key: 'p2' }) } })
    await userEvent.click(await screen.findByRole('button', { name: 'Plan again' }))
    expect(await screen.findByText(/It takes the place of the one that failed\.$/)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the product search\n\nCursor, not offset.', replaces: 'p1' }])
    await confirm(h, 'Plan it', { plan: 'p2' })
    await waitFor(() => expect(window.location.hash).toBe('#/plans/p2'))
  })

  it.each([
    ['no_commit', 'shop has no commit yet.', 'Make the first commit', 'Make the commit'],
    ['not_git', 'shop is not a git repository.', 'Make it a repository', 'Make it one'],
  ])('makes the folder ready where that kept it from being planned (%s), and plans it again', async (cause, text, key, action) => {
    const asked: { kind: string }[] = []
    const { h } = await panel(<ApprovalPanel />, {
      values: { 'newrun.plan': 'p1' },
      routes: {
        [PLAN_PATH]: failed({ failure: { text, code: 3, cause } }),
        'POST /app/commands': (body: { kind: string }) => prepared(body, { id: `c${asked.push(body)}` }),
      },
    })
    await userEvent.click(await screen.findByRole('button', { name: key }))
    await waitFor(() => expect(asked).toEqual([{ kind: 'repository.start', dir: '/src/shop' }]))
    await waitFor(() => expect(screen.getByRole('button', { name: action })).toBeEnabled())
    await confirm(h, action)
    expect(await screen.findByRole('alertdialog', { name: 'Plan this goal again?' })).toBeInTheDocument()
    await waitFor(() => expect(asked[1]).toMatchObject({ kind: 'run.plan', replaces: 'p1' }))
    // Whoever does not plan it now is not asked for the same once more.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByRole('button', { name: key })).toBeNull()
    expect(screen.getByRole('button', { name: 'Plan again' })).toBeEnabled()
  })

  it('plans a stage again as that stage, and any other on the same run’s work', async () => {
    const follows = { key: 'k0', plan_dir: '/plans/k0', goal: 'Carts that remember', stage: 2 }
    const { bodies } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: failed({ follows }) } })
    await userEvent.click(await screen.findByRole('button', { name: 'Plan again' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'run.next', plan: 'k0', replaces: 'p1' }]))
    cleanup()
    const other = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: failed({ follows: { ...follows, stage: null } }) } })
    await userEvent.click(await screen.findByRole('button', { name: 'Plan again' }))
    await waitFor(() => expect(other.bodies).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the product search\n\nCursor, not offset.', after: 'k0', replaces: 'p1' }]))
  })

  it('a discarded plan gives its goal back: in the empty composer, else behind a notice', async () => {
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: failed() } })
    const leave = vi.spyOn(h.store, 'leavePlan').mockReturnValue(true) // Describe shows next
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    await confirm(h, 'Discard')
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Paginate the product search\n\nCursor, not offset.', repo: '/src/shop' }), { timeout: 2000 })
    expect(leave).toHaveBeenCalledWith('p1')
  })

  it('keeps the goal being written when a plan is discarded, and offers the plan’s own', async () => {
    const add = vi.spyOn(toast, 'add')
    const { h } = await panel(<ApprovalPanel />, { values: { 'newrun.plan': 'p1', 'newrun.draft': { goal: 'Another one', repo: '/src/other' } }, routes: { [PLAN_PATH]: failed() } })
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    await confirm(h, 'Discard')
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'The plan is thrown away' })))
    expect(h.saved.get('newrun.draft')).toBeUndefined()
    const { actionProps } = add.mock.calls.at(-1)![0] as { actionProps: { onClick: () => void } }
    act(() => actionProps.onClick())
    await waitFor(() => expect(h.saved.get('newrun.draft')).toMatchObject({ goal: 'Paginate the product search\n\nCursor, not offset.', repo: '/src/shop' }), { timeout: 2000 })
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
    expect(await screen.findByRole('heading', { name: 'This plan is gone', level: 2 })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Write a new goal' }))
    expect(h.store.selection.getPlan()).toBeNull()
  })

  it('with no plan at all: how one comes to be here', async () => {
    await panel(<ApprovalPanel />, { routes: { '/app/plans': { plans: [plan({ key: 'p2', state: 'started', goal: 'Ran already' })] } } })
    expect(screen.getByText('No plan waits for you')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Plans that did not run' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Write a goal' }))
    expect(window.location.hash).toBe('#/home')
  })

  it('with no plan picked: the plans that did not run, made here or by a command', async () => {
    const { h } = await panel(<ApprovalPanel />, {
      routes: { '/app/plans': { plans: [planning({ key: 'p1' }), plan({ key: 'p2', state: 'started', goal: 'Ran already' })] } },
    })
    expect(screen.getByText('Pick the plan to read')).toBeInTheDocument()
    h.send('runs', { runs: [runSummary({ key: 'p3', goal: 'Made in a terminal', approval: 'waiting', counts: { PENDING: 2 }, task_count: 2 })] })
    const list = await screen.findByRole('list', { name: 'Plans that did not run' })
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Paginate the product search\s*Planning/),
      expect.stringMatching(/^Made in a terminal\s*Waits for you/),
    ])
    await userEvent.click(within(list).getAllByRole('button')[0])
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

  it('says that the planner has just started while it logged nothing, and why a planning came to nothing', async () => {
    const at = { value: planning({ planner_events: [] }) }
    await panel(<PlannerPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [`GET ${PLAN_PATH}`]: () => at.value } })
    const log = await screen.findByRole('log', { name: "The planner's log" })
    expect(log).toHaveTextContent('Nothing logged yet: the planner has just started.')
    at.value = planning({ state: 'failed', planner_events: [], failure: { text: 'Grok is not installed.', code: 3, words: 'Not found' } })
    await waitFor(() => expect(log).toHaveTextContent('Not founderrorGrok is not installed.'), { timeout: 4000 })
  })

  it('ends with the plan it wrote, told in a line', async () => {
    const wrote = 'Here it is.\n\n```forge-plan\n{"tasks": [{"id": "api-cursor"}, {"id": "ui-pager"}]}\n```\n'
    await panel(<PlannerPanel />, { values: { 'newrun.plan': 'p1' }, routes: { [PLAN_PATH]: plan({ planner_events: [{ kind: 'message', text: wrote }] }) } })
    const log = await screen.findByRole('log', { name: "The planner's log" })
    await waitFor(() => expect(log).toHaveTextContent(`3 tasks in 2 waves, written to ${DIR}`))
    expect(log).toHaveTextContent('Here it is. Wrote a plan of 2 tasks: api-cursor, ui-pager.')
    expect(log).not.toHaveTextContent('"tasks"')
    expect(screen.getByText('Planned')).toBeInTheDocument()
  })

  it('waits for a plan to be picked', async () => {
    await panel(<PlannerPanel />)
    expect(screen.getByText(/When you plan a goal/)).toBeInTheDocument()
  })
})
