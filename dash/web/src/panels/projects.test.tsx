// The Projects screen (H1, board 14): all projects, the picked one's findings grid (filters, boxes and the
// `forge findings` commands, asked first), its memories (forget runs its dry run first), and the detail pane
// beside them.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { CommandState } from '@/lib/commands'
import { diffURL } from '@/lib/diff'
import { lookAgain } from '@/lib/fresh'
import { appWindow } from '@/test/app-window'
import { drags } from '@/test/drops'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runDetail, runSummary } from '@/test/runs'
import { projectHref, type PageTab } from '@/workbench/pages'
import FindingsPanel from './findings'
import MemoriesPanel from './memories'
import ProjectDetailPanel from './project-detail'
import ProjectRunsPanel from './project-runs'
import ProjectsPanel from './projects'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const now = Date.now() / 1000
const ID = '1a2b3c4d'

const PROJECTS = {
  projects: [
    { id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, runs: 4, live: 1, last: now - 60, checkouts: 2, open_findings: 2, memory_lines: 3 },
    { id: 'deadbeef', name: 'old-site', root: '/work/old-site', exists: false, runs: 1, live: 0, last: now - 86400 * 40 },
  ],
}

const finding = (fp: string, status: string, severity: string, summary: string, extra: Record<string, unknown> = {}) => ({
  fp,
  status,
  severity,
  summary,
  id: `qa-${fp}:0`,
  location: 'payments/refunds.py:42',
  run: 'k1',
  run_id: 'r-0042',
  task: 'refund-keys',
  reviewer: 'opus:xhigh',
  at: now - 3600,
  count: 1,
  ...extra,
})

const FINDINGS = {
  id: ID,
  rows: [
    finding('aaaaaaaaaaaa', 'open', 'P1', 'Refund retries reuse the key', {
      count: 3,
      attempt: 2,
      confidence: 'CONFIRMED',
      text: '- [P1][CONFIRMED] payments/refunds.py:42 — refund retries reuse the key, so a second refund is dropped without a word.',
      occurrences: [1, 2, 3].map((attempt) => ({ run: 'k1', run_id: 'r-0042', task: 'refund-keys', attempt, reviewer: 'opus:xhigh', at: now - 3600 * attempt })),
    }),
    finding('bbbbbbbbbbbb', 'to-file', 'P2', 'No test for the expired key', { location: 'tests/test_keys.py:9' }),
    finding('cccccccccccc', 'fixed', 'P0', 'Key leaks into the log'),
    finding('dddddddddddd', 'dismissed', 'P3', 'Docstring names the old column'),
  ],
  notes: [],
}

const MEMORIES = {
  id: ID,
  sources: [{ path: '/work/payments-api', root: true, ok: true, max_lines: 40, memory: [{ category: 'trap', lines: [{ text: 'Refund keys are per merchant [payments/refunds.py]' }] }] }],
  differs: false,
  learnings: [
    { category: 'trap', key: 'refund-keys', text: 'Refund keys are per merchant [payments/refunds.py]', count: 3, states: { '/work/payments-api': 'in_memory' }, rows: [{ role: 'dwarf' }] },
    { category: 'verify', key: 'run-tests', text: 'Run make test before you say it is done', count: 1, states: { '/work/payments-api': 'waiting' }, rows: [{ role: 'person' }] },
  ],
  notes: [],
}

function prepared(id: string, body: { kind: string }): CommandState {
  return { id, kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function render(ui: React.ReactNode, values: Record<string, unknown> = {}, at?: string, memories: unknown = MEMORIES, findings: unknown = FINDINGS) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values,
    at,
    routes: {
      'GET /api/projects': PROJECTS,
      [`/api/projects/${ID}`]: { id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, live: 1, checkouts: [{ path: '/work/payments-api', exists: true, runs: 4, root: true }], runs: [] },
      [`GET /api/projects/${ID}/findings`]: findings, // an answer, or a function that gives the one of now
      [`GET /api/projects/${ID}/memories`]: memories,
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body.dry_run ? 'dry' : 'real', body as { kind: string })
      },
    },
  })
  return { h, bodies }
}

const rows = () =>
  within(screen.getByLabelText('payments-api findings', { selector: 'table' }))
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-row'))

const RUNS = {
  runs: [
    runSummary({ key: 'k1', goal: 'Idempotent refunds', repo: '/work/payments-api', repo_root: '/work/payments-api', updated: now - 60 }),
    runSummary({
      key: 'k0',
      goal: 'Rate limits',
      repo: '/work/payments-api',
      repo_root: '/work/payments-api',
      updated: now - 86400,
      counts: { MERGED: 1 },
      task_count: 1,
      task_statuses: [{ id: 'limits', status: 'MERGED', difficulty: 'easy', title: 'Limits', accepted: false }],
    }),
  ],
}

describe('All projects', () => {
  const table = () => screen.findByLabelText('Projects', { selector: 'table' })
  const lines = async () =>
    within(await table())
      .getAllByRole('row')
      .filter((row) => row.hasAttribute('data-row'))

  it('says that findings are still being counted, not that there are none', async () => {
    const h = await renderPanel(<ProjectsPanel />, {
      routes: { '/api/projects': { projects: [{ ...PROJECTS.projects[0], open_findings: null }], counting: true } },
    })
    h.send('runs', RUNS)
    const [line] = await lines()
    expect(within(line).getByTitle('forge still counts them').textContent).toBe('…')
  })

  it('says what each project does now, how its runs ended and what is open there, the ones at work first', async () => {
    const { h } = await render(<ProjectsPanel />)
    h.send('runs', RUNS)
    const [first, second] = await lines()
    expect(within(first).getByRole('link', { name: 'payments-api' })).toHaveAttribute('href', `#/projects/${ID}/runs`)
    expect(within(first).getByText('1 run at work')).toBeInTheDocument()
    expect(within(first).getByTitle('Its last run: 1 finished')).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: '2' })).toHaveAttribute('href', `#/projects/${ID}/findings`)
    expect(within(second).getByText('Folder gone')).toBeInTheDocument()
  })

  it('counts a plan at its approval as something that waits for you', async () => {
    const { h } = await render(<ProjectsPanel />)
    h.send('runs', { runs: [...RUNS.runs, runSummary({ key: 'k2', goal: 'Partial refunds', repo: '/work/payments-api', repo_root: '/work/payments-api', approval: 'waiting', updated: now - 60, counts: { PENDING: 3 }, task_statuses: [] })] })
    const [first] = await lines()
    expect(within(first).getByText('1 needs you')).toBeInTheDocument()
  })

  it('opens a project’s page with a double click or Enter', async () => {
    const { h } = await render(<ProjectsPanel />)
    const open = vi.spyOn(h.store, 'openProject').mockImplementation(() => {})
    const [first, second] = await lines()
    fireEvent.doubleClick(within(second).getByText('/work/old-site'))
    expect(open).toHaveBeenCalledWith('deadbeef')
    fireEvent.click(within(first).getByText('/work/payments-api'))
    fireEvent.keyDown(await table(), { key: 'Enter' })
    expect(open).toHaveBeenLastCalledWith(ID)
  })

  it('finds a project by its name or folder, and keeps the words for when you come back', async () => {
    const { h } = await render(<ProjectsPanel />)
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Find a project' }), { target: { value: 'old' } })
    expect(await lines()).toHaveLength(1)
    expect(screen.getByText('1 of 2 projects')).toBeInTheDocument()
    h.comeBack()
    expect(await screen.findByRole('searchbox', { name: 'Find a project' })).toHaveValue('old')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'nothing' } })
    expect(screen.getByText('No project has these words.')).toBeInTheDocument()
  })

  it('has the folders that were opened, which come off the list again until a run was in them', async () => {
    const notes = { id: '0badcafe', name: 'notes', root: '/work/notes', exists: true, git: false, runs: 0, live: 0, last: null, opened: now }
    const projects = [...PROJECTS.projects, notes]
    const h = await renderPanel(<ProjectsPanel />, {
      routes: {
        'GET /api/projects': () => ({ projects }),
        'POST /app/projects/close': () => {
          projects.pop()
          return {}
        },
      },
    })
    h.send('runs', RUNS)
    await userEvent.click(await screen.findByRole('button', { name: 'Open a folder' }))
    expect(h.store.openingFolder).toBe(true)
    // The one at work is first, then the newest: it was opened after the other one's last run.
    const entries = async (line: HTMLElement) => {
      fireEvent.contextMenu(line, { button: 2 })
      return within(await screen.findByRole('menu')).getAllByRole('menuitem')
    }
    const names = (items: HTMLElement[]) => items.map((item) => item.textContent)
    expect(names(await entries((await lines())[0]))).toEqual(expect.arrayContaining(['New run here']))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    const own = await entries((await lines())[1])
    expect(names(own)).toContain('New run here') // which makes the folder a repository first
    await userEvent.click(own.find((item) => item.textContent === 'Take it off the list')!)
    await waitFor(async () => expect(await lines()).toHaveLength(2))
    expect(screen.queryByText('/work/notes')).toBeNull()
  })

  it('has the system show a project’s folder, by its menu in the app’s own window', async () => {
    const own = appWindow('darwin', { folders: true })
    const h = await renderPanel(<ProjectsPanel />, { routes: { 'GET /api/projects': PROJECTS } })
    h.send('runs', RUNS)
    fireEvent.contextMenu((await lines())[0], { button: 2 })
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Show in Finder' }))
    expect(own.said('forge:show:KEY7:')).toEqual([expect.stringMatching(/^forge:show:KEY7:\d+:\/work\/payments-api$/)])
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    fireEvent.contextMenu((await lines())[1], { button: 2 })
    expect(await screen.findByRole('menuitem', { name: 'Copy its folder' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Show in Finder' })).toBeNull() // that folder is gone
  })

  it('opens the folders that are dropped on it in the app’s own window, also where no project is yet', async () => {
    const own = appWindow('darwin')
    const asked: unknown[] = []
    const said = vi.spyOn(toast, 'add').mockReturnValue('')
    const h = await renderPanel(<ProjectsPanel />, {
      routes: {
        'GET /api/projects': { projects: [] },
        'POST /app/projects/open': (body: { path: string }) => {
          asked.push(body)
          if (body.path === '/home/me') return new Response('{"error":"this is your home folder"}', { status: 400 })
          return { id: '0badcafe', name: 'notes', root: body.path }
        },
      },
    })
    const opened = vi.spyOn(h.store, 'openProject')
    const drop = (paths: string[]) => {
      expect(drags('drop', screen.getByRole('button', { name: 'Open a folder' }))).toBe(true)
      const [file] = own.said('forge:files:KEY7:')
      own.asks({ kind: 'files', id: file.split(':')[3], paths })
    }
    await screen.findByRole('button', { name: 'Open a folder' })
    // Several come onto the list, which stays, and the one that cannot be is told of. One alone shows its page.
    await act(async () => drop(['/work/shop', '/home/me', '/work/blog']))
    await waitFor(() => expect(asked).toEqual([{ path: '/work/shop' }, { path: '/home/me' }, { path: '/work/blog' }]))
    expect(said).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'The folder was not opened', description: 'This is your home folder.' }))
    expect(opened).not.toHaveBeenCalled()
    await act(async () => drop(['/work/notes']))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('0badcafe'))
  })
})

describe('Findings', () => {
  it('without a project lead to one: a folder to open, or a run to start', async () => {
    const h = await renderPanel(<FindingsPanel />, { routes: { '/api/projects': { projects: [] } } })
    h.send('runs', { runs: [] })
    expect(await screen.findByText('No project yet. Open a folder, or start a run in a repository.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open a folder' }))
    expect(h.store.openingFolder).toBe(true)
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeInTheDocument()
  })

  it('shows the open findings first, and every state on request', async () => {
    await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    // open counts the ones kept to file
    expect(rows()).toHaveLength(2)
    expect(within(rows()[0]).getByText('Refund retries reuse the key')).toBeInTheDocument()
    expect(within(rows()[0]).getByText('3×')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    expect(rows()).toHaveLength(4)
    fireEvent.change(screen.getByRole('combobox', { name: 'Severity' }), { target: { value: 'P0' } })
    expect(rows()).toHaveLength(1)
    expect(within(rows()[0]).getByText('Fixed')).toBeInTheDocument()
  })

  it('counts what it lists: a second review’s findings only when they are asked for', async () => {
    const shadow = finding('eeeeeeeeeeee', 'shadow', 'P2', 'The second reviewer saw this', { kind: 'shadow' })
    await render(<FindingsPanel />, {}, undefined, MEMORIES, { ...FINDINGS, rows: [...FINDINGS.rows, shadow] })
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    const states = () => within(screen.getByRole('group', { name: 'State' })).getAllByRole('button').map((key) => key.textContent)
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    expect(states()).toEqual(['All4', 'Open2', 'To file1', 'Fixed1', 'Dismissed1'])
    expect(screen.getByText('4 of 4 shown')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Second reviews 1' }))
    expect(states()).toEqual(['All5', 'Open2', 'To file1', 'Fixed1', 'Dismissed1', 'Second review1'])
    expect(screen.getByText('5 of 5 shown')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Second review/ }))
    expect(rows()).toHaveLength(1)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Second reviews 1' })) // no state holds only them now
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'true')
    expect(rows()).toHaveLength(4)
  })

  it('asks for no second reviews where there are none', async () => {
    await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    expect(screen.queryByRole('checkbox', { name: /Second reviews/ })).toBeNull()
  })

  it('dismisses the picked findings with a reason, through forge findings dismiss', async () => {
    const { bodies } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: No test for the expired key' }))
    expect(screen.getByText('2 findings picked')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    const reason = screen.getByLabelText('Why it needs no work')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.change(reason, { target: { value: 'covered by the gateway' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Dismiss 2 findings?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'findings.dismiss', project: ID, fps: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], reason: 'covered by the gateway' }])
  })

  it('keeps the findings picked and the reason half written while another page shows', async () => {
    const { h } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    fireEvent.change(screen.getByLabelText('Why it needs no work'), { target: { value: 'covered by' } })
    h.comeBack()
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    expect(screen.getByText('1 finding picked')).toBeInTheDocument()
    expect(screen.getByLabelText('Why it needs no work')).toHaveValue('covered by')
  })

  it.each([
    ['', '3f9a0c1'],
    [' of SHA-256', '3f9a0c1b'.repeat(8)],
  ])('marks a finding fixed by a commit%s when the reason is one', async (_, commit) => {
    const { bodies } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark fixed' }))
    fireEvent.change(screen.getByLabelText('Why, or the commit that fixed it'), { target: { value: commit } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'findings.fix', project: ID, fps: ['aaaaaaaaaaaa'], commit }])
  })
})

describe('Findings, with the keys and on its own page', () => {
  it('ticks the row in focus with Space, and shows it in the diff its reviewer read with Enter', async () => {
    const { h } = await render(<FindingsPanel />)
    const table = await screen.findByLabelText('payments-api findings', { selector: 'table' })
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const diff = vi.spyOn(h.store.selection, 'pickDiff')
    fireEvent.click(rows()[1])
    fireEvent.keyDown(table, { key: ' ' })
    expect(screen.getByText('1 finding picked')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Pick: No test for the expired key' })).toBeChecked()
    fireEvent.keyDown(table, { key: 'Enter' })
    expect(open).toHaveBeenCalledWith('diff')
    expect(h.store.selection.get()).toEqual({ run: 'k1', task: 'refund-keys' })
    expect(diff).toHaveBeenCalledWith({ run: 'k1', url: diffURL.execution('k1', 'qa-bbbbbbbbbbbb'), finding: 'qa-bbbbbbbbbbbb:0' })
  })

  it('reads them again when a run of the project goes on, and when another program changed them', async () => {
    let kept = FINDINGS
    const { h } = await render(<FindingsPanel />, {}, undefined, MEMORIES, () => kept)
    h.send('runs', RUNS)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    await waitFor(() => expect(rows()).toHaveLength(2))
    const asked = () => h.fetch.mock.calls.filter(([path]) => path === `/api/projects/${ID}/findings`).length
    const before = asked()
    const [first, ...others] = RUNS.runs
    const elsewhere = runSummary({ key: 'k9', goal: 'A site', repo: '/work/old-site', repo_root: '/work/old-site' })
    h.send('runs', { runs: [{ ...first, updated: now }, ...others, elsewhere] }) // no task went on here
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(asked()).toBe(before)
    kept = { ...FINDINGS, rows: [...FINDINGS.rows, finding('eeeeeeeeeeee', 'open', 'P2', 'The retry has no limit')] }
    h.send('runs', { runs: [{ ...first, counts: { MERGED: 1 } }, ...others, elsewhere] })
    expect(await screen.findByText('The retry has no limit')).toBeInTheDocument()
    kept = FINDINGS // somebody dismissed it in a terminal
    act(() => lookAgain())
    await waitFor(() => expect(rows()).toHaveLength(2))
  })

  it('asks for no project where the page is one’s own', async () => {
    await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    expect(screen.getByRole('combobox', { name: 'Project' })).toBeInTheDocument()
    cleanup()
    await render(<FindingsPanel />, {}, projectHref(ID))
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull()
  })
})

describe('Memories', () => {
  it('gathers the learnings by kind, with who is told and what forge does with each', async () => {
    await render(<MemoriesPanel />)
    const traps = within(await screen.findByRole('region', { name: 'Known traps' }))
    expect(traps.getByText('For the planner, the dwarves and the reviewers')).toBeInTheDocument()
    expect(traps.getByText('Refund keys are per merchant')).toBeInTheDocument()
    expect(traps.getByText('payments/refunds.py')).toBeInTheDocument() // apart from its words
    expect(traps.getByText('Told to the agents')).toBeInTheDocument()
    expect(traps.getByText('Learned in 3 runs')).toBeInTheDocument()
    const checks = within(screen.getByRole('region', { name: 'Checks to run' }))
    expect(checks.getByText('For the planner and the dwarves')).toBeInTheDocument()
    expect(checks.getByText('Waits until a second run finds it too')).toBeInTheDocument()
    expect(checks.getByText('You added it')).toBeInTheDocument()
  })

  it('says of a learning that is not in memory.md now that nobody is told it', async () => {
    const without = { ...MEMORIES, sources: [{ ...MEMORIES.sources[0], memory: [] }] }
    await render(<MemoriesPanel />, {}, undefined, without)
    const traps = within(await screen.findByRole('region', { name: 'Known traps' }))
    expect(traps.getByText('Not in memory.md now: told again once an agent has worked here')).toBeInTheDocument()
    expect(traps.queryByText('Told to the agents')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Written by hand' })).toBeNull()
  })

  it('keeps a line that somebody wrote into memory.md, which forge drops when it writes the file again', async () => {
    const RESETS = 'The sandbox resets at midnight UTC [src/payments]'
    const SIGNED = 'Webhooks are signed twice in staging'
    const file = (texts: string[], learned = MEMORIES.learnings) => ({
      ...MEMORIES,
      sources: [{ ...MEMORIES.sources[0], memory: [{ category: 'trap', lines: [MEMORIES.learnings[0].text, ...texts].map((text) => ({ text })) }] }],
      learnings: learned,
    })
    let kept = file([RESETS, SIGNED])
    const { h, bodies } = await render(<MemoriesPanel />, {}, undefined, () => kept)
    const lines = () => within(screen.getByRole('list', { name: 'Lines written by hand' })).getAllByRole('listitem')
    await screen.findByRole('region', { name: 'Written by hand' })
    expect(lines().map((line) => line.textContent)).toEqual([
      'The sandbox resets at midnight UTCKeep itTold to the next agent, then droppedKnown trapsrc/payments',
      'Webhooks are signed twice in stagingKeep itTold to the next agent, then droppedKnown trap',
    ])
    fireEvent.click(within(lines()[0]).getByRole('button', { name: 'Keep it' }))
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Keep this line?' }))
    expect(bodies).toEqual([{ kind: 'memory.add', project: ID, category: 'trap', text: 'The sandbox resets at midnight UTC', paths: ['src/payments'] }])
    const lists = () => h.fetch.mock.calls.filter(([path]) => path === '/api/projects').length
    const before = lists()
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Keep it' })).toBeEnabled())
    fireEvent.click(dialog.getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/real/run')).toBe(true))
    // forge wrote the file again, with the line that is a learning now and without the other
    kept = file([RESETS], [...MEMORIES.learnings, { category: 'trap', key: 'the-sandbox-resets', text: RESETS, count: 1, states: { '/work/payments-api': 'in_memory' }, rows: [{ role: 'person' }] }])
    h.event('command:real', { ...prepared('real', { kind: 'memory.add' }), state: 'done', exit: 0 })
    await waitFor(() => expect(lines()).toHaveLength(1))
    expect(lines()[0]).toHaveTextContent('Webhooks are signed twice in staging')
    expect(lines()[0]).toHaveTextContent('Not told any more: forge wrote the file again')
    expect(within(screen.getByRole('list', { name: 'Learnings: Known traps' })).getByText('The sandbox resets at midnight UTC')).toBeInTheDocument()
    await waitFor(() => expect(lists()).toBeGreaterThan(before)) // the list of projects counts what each one's memory holds
    fireEvent.click(within(lines()[0]).getByRole('button', { name: 'Let it go' }))
    expect(screen.queryByRole('region', { name: 'Written by hand' })).toBeNull()
  })

  it('keeps a learning half written, a new one and a changed one, while another page shows', async () => {
    const { h } = await render(<MemoriesPanel />)
    const list = await screen.findByRole('list', { name: 'Learnings: Known traps' })
    fireEvent.click(within(list).getByRole('button', { name: /Edit/ }))
    fireEvent.change(within(list).getByRole('textbox'), { target: { value: 'Refund keys are per' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const form = () => screen.findByRole('form', { name: 'Add a learning' })
    fireEvent.change(within(await form()).getByLabelText('What forge should know'), { target: { value: 'Money is integer' } })
    h.comeBack()
    expect(within(await form()).getByLabelText('What forge should know')).toHaveValue('Money is integer')
    expect(within(await screen.findByRole('list', { name: 'Learnings: Known traps' })).getByRole('textbox')).toHaveValue('Refund keys are per')
  })

  it('leaves an edit, and the form of a new one, with Escape, and has the keys where they were', async () => {
    await render(<MemoriesPanel />)
    const edit = async () => (await screen.findAllByRole('button', { name: 'Edit' }))[0]
    const words = () => screen.queryByRole('textbox', { name: 'The learning' })
    fireEvent.click(await edit())
    const said = (words() as HTMLInputElement).value
    fireEvent.change(words()!, { target: { value: 'something else' } })
    fireEvent.keyDown(words()!, { key: 'Escape', isComposing: true })
    expect(words()).toHaveValue('something else')
    fireEvent.keyDown(words()!, { key: 'Escape' })
    expect(words()).toBeNull()
    expect(await edit()).toHaveFocus()
    fireEvent.click(await edit())
    expect(words()).toHaveValue(said)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await edit()).toHaveFocus()

    const add = screen.getByRole('button', { name: 'Add' })
    fireEvent.click(add)
    const field = () => screen.queryByRole('textbox', { name: 'What forge should know' })
    fireEvent.change(field()!, { target: { value: 'Money is cents' } })
    fireEvent.keyDown(field()!, { key: 'Escape' })
    expect(field()).toBeNull()
    expect(add).toHaveFocus()
    fireEvent.click(add)
    expect(field()).toHaveValue('Money is cents')
  })

  it('forgets a learning only after its dry run', async () => {
    const { bodies } = await render(<MemoriesPanel />)
    const list = await screen.findByRole('list', { name: 'Learnings: Known traps' })
    expect(within(list).getByText('Refund keys are per merchant')).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: /Forget/ }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Dry run first')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'memory.forget', project: ID, keys: ['trap:refund-keys'], dry_run: true }])
  })
})

describe('a project’s detail pane', () => {
  // beside draws a list of the project's page and the pane beside it, with that list's tab in front.
  async function beside(list: React.ReactNode, panel: string, memories?: unknown, findings?: unknown): Promise<PanelHarness> {
    const { h } = await render(
      <>
        {list}
        <ProjectDetailPanel />
      </>,
      {},
      projectHref(ID),
      memories,
      findings,
    )
    vi.spyOn(h.store, 'frontTab').mockReturnValue({ id: 'x', title: 'x', panel } as PageTab)
    h.send('runs', RUNS)
    return h
  }
  const pane = (slot: string) => within(document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!)

  it('says where the open findings are, and lists only the ones you press', async () => {
    await beside(<FindingsPanel />, 'findings')
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    await waitFor(() => expect(document.querySelector('[data-slot="finding-places"]')).not.toBeNull())
    const places = pane('finding-places')
    expect(within(places.getByRole('region', { name: 'Open, by severity' })).getAllByRole('button').map((b) => b.title)).toEqual(['1 open at P1: list only these', '1 open at P2: list only these'])
    fireEvent.click(places.getByTitle('tests/test_keys.py, 1 open: list only these'))
    expect(rows()).toHaveLength(1)
    expect(places.getByTitle('tests/test_keys.py, 1 open: list only these')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(places.getByTitle('tests/test_keys.py, 1 open: list only these'))
    expect(rows()).toHaveLength(2)
  })

  it('shows the picked finding in full: all its words, its rounds and what to do with it', async () => {
    const h = await beside(<FindingsPanel />, 'findings')
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(within(rows()[0]).getByText('Refund retries reuse the key'))
    const detail = pane('finding-detail')
    expect(detail.getByText('Refund retries reuse the key, so a second refund is dropped without a word.')).toBeInTheDocument()
    expect(detail.getByText('confirmed it')).toBeInTheDocument()
    expect(detail.getByRole('link', { name: 'Idempotent refunds' })).toHaveAttribute('href', '#/runs/k1/tasks?task=refund-keys')
    expect(detail.getByText('refund-keys · try 3')).toBeInTheDocument()
    expect(detail.getAllByRole('button').map((b) => b.textContent)).toEqual(['File as an issue', 'Dismiss', 'Mark fixed', 'See it in the diff'])
    // One key is the main one: to see it, and to go on while a title or a reason is asked for.
    const main = () => detail.getAllByRole('button').filter((b) => b.dataset.variant === 'default').map((b) => b.textContent)
    expect(main()).toEqual(['See it in the diff'])
    fireEvent.click(detail.getByRole('button', { name: 'Dismiss' }))
    expect(main()).toEqual(['Continue'])
    fireEvent.click(detail.getByRole('button', { name: 'Dismiss' }))
    expect(main()).toEqual(['See it in the diff'])
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    fireEvent.click(detail.getByRole('button', { name: 'See it in the diff' }))
    expect(open).toHaveBeenCalledWith('diff')
  })

  it.each([
    ['ada/payments', 'forge keeps a draft issue for it. “File as an issue” sends it to GitHub, once you have seen what it says.'],
    ['', 'forge keeps a draft issue for it. This project is not on GitHub, so it stays here.'],
  ])('says where the draft of a finding goes, in a project on GitHub at "%s"', async (repo, said) => {
    await beside(<FindingsPanel />, 'findings', undefined, { ...FINDINGS, repo })
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByText('No test for the expired key'))
    expect(pane('finding-detail').getByText(said)).toBeInTheDocument()
  })

  it('says how full the memory is and who is told what', async () => {
    await beside(<MemoriesPanel />, 'memories')
    await waitFor(() => expect(document.querySelector('[data-slot="memory-detail"]')).not.toBeNull())
    const detail = pane('memory-detail')
    expect(detail.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 of 40 lines used')).toBeInTheDocument()
    expect(detail.getByRole('progressbar', { name: 'Memory used' })).toBeInTheDocument()
    expect(detail.getByText('Reviewers')).toBeInTheDocument()
  })

  it('says of each checkout how much memory it has, none yet, or that it was not read', async () => {
    const sources = [
      ...MEMORIES.sources,
      { path: '/work/payments-api-new', root: false, ok: true, max_lines: 40, memory: null },
      { path: '/work/payments-api-locked', root: false, ok: false, max_lines: null, memory: null },
    ]
    await beside(<MemoriesPanel />, 'memories', { ...MEMORIES, sources })
    await waitFor(() => expect(document.querySelector('[data-slot="memory-detail"]')).not.toBeNull())
    const kept = within(pane('memory-detail').getByRole('region', { name: 'Where it is kept' }))
    expect(kept.getAllByRole('listitem').map((item) => item.lastElementChild?.textContent)).toEqual(['1 line', 'none yet', 'not read'])
  })

  it('shows the picked run beside the runs', async () => {
    const h = await beside(null, 'project-runs')
    h.send('run:k1', runDetail({ key: 'k1', goal: 'Idempotent refunds' }))
    expect(await screen.findByRole('heading', { name: 'Idempotent refunds' })).toBeInTheDocument()
    act(() => h.store.selection.pickRun('k0'))
    h.send('run:k0', runDetail({ key: 'k0', goal: 'Rate limits' }))
    expect(await screen.findByRole('heading', { name: 'Rate limits' })).toBeInTheDocument()
  })

  it('leaves it to the list to say that a project has no run yet', async () => {
    const h = await beside(<ProjectRunsPanel />, 'project-runs')
    act(() => h.send('runs', { runs: [] }))
    expect(await screen.findByText('The run you pick shows here.')).toBeInTheDocument()
    expect(screen.getAllByText(/No run in payments-api yet/)).toHaveLength(1)
  })
})
