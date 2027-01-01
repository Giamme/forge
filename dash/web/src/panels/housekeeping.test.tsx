// Housekeeping (H5, H6, board 18): the worktrees forge's runs left behind, with only what forge's rules
// let go ticked for removal, a removal that runs only after its dry run was shown, and Storage: the disk
// report with its compact.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { TAB_SETTINGS } from '@/lib/settings'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { notOnPage } from '@/test/settings'
import { projectHref, type PageTab } from '@/workbench/pages'
import DiskPanel from './disk'
import ProjectDetailPanel from './project-detail'
import WorktreesPanel from './worktrees'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const now = Date.now() / 1000
const MB = 1024 * 1024
const GB = 1024 * MB
const REPO = '/code/payments-api'
const WT = `${REPO}/.forge-worktrees`

function worktree(name: string, status: string, over: Record<string, unknown> = {}) {
  const [run, task] = name.split('/')
  return {
    path: `${WT}/${name}`,
    repo: REPO,
    run: `key-${run}`,
    run_id: `20261217-0451-${run}`,
    task,
    branch: `forge/20261217-0451-${run}/${task}`,
    kind: 'task',
    status,
    merged: null,
    head: 'abc1234def',
    commit: { sha: 'abc1234def5678', time: now - 7 * 3600, subject: 'add the exporter' },
    created: now - 8 * 3600,
    removed: null,
    derived: false,
    locked: null,
    size: 36 * MB,
    commands: [],
    note: '',
    ...over,
  }
}

const WORKTREES = {
  rows: [
    worktree('52e6/tests', 'in_use', { size: 41 * MB, note: 'its run 20261217-0451-52e6 is active' }),
    worktree('3c1a/ledger-import', 'dirty', { size: 52 * MB, commands: [{ label: 'see what is uncommitted', command: `git -C ${WT}/3c1a/ledger-import status` }] }),
    worktree('77b0/retry-backoff', 'failed', { size: 61 * MB }),
    worktree('9d42/exporter', 'finished', { merged: true }),
    worktree('9d42/docs', 'finished', { merged: true }),
    worktree('1f08/charts', 'missing', {
      repo: '/code/web-dashboard',
      size: null,
      commands: [{ label: 'forget the missing folder', command: `git -C /code/web-dashboard worktree remove ${WT}/1f08/charts` }],
    }),
    worktree('0aa1/old', 'removed', { size: null, derived: true }),
  ],
  truncated: false,
  repos: [REPO, '/code/web-dashboard'],
  notes: [],
  computed: now - 20,
  totals: { count: 7, on_disk: 6, bytes: 262 * MB, by_status: {} },
  sizes_pending: 0,
}

function prepared(id: string, kind: string): CommandState {
  return { id, kind, line: `forge ${kind}`, copy: `forge ${kind}`, state: 'prepared', output: [], prepared: 1, timeout: 300 }
}

async function render(ui: React.ReactNode, routes: Record<string, unknown> = {}, at?: string) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    at,
    routes: {
      '/api/worktrees': WORKTREES,
      '/api/projects': { projects: [{ id: 'p1', name: 'payments-api', root: REPO, exists: true, runs: 3, live: 0 }] },
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body.dry_run ? 'dry' : 'real', String(body.kind))
      },
      'POST /app/commands/dry/run': { ...prepared('dry', 'x'), state: 'running' },
      ...routes,
    },
  })
  return { h, bodies }
}

const grid = () => screen.getByLabelText('Worktrees', { selector: 'table' })
const row = (name: string) => {
  const found = within(grid())
    .getAllByRole('row')
    .find((r) => r.getAttribute('data-row') === `${WT}/${name}`)
  if (!found) throw new Error(`no row ${name}`)
  return found
}

describe('Worktrees', () => {
  it("lists what is on disk with forge-ui's states, and boxes only on what forge lets go", async () => {
    await render(<WorktreesPanel />)
    await screen.findByLabelText('Worktrees', { selector: 'table' })
    expect(screen.getByRole('button', { name: /^On disk/ })).toHaveTextContent('On disk6')
    expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('All7')
    expect(within(grid()).getAllByRole('row').filter((r) => r.hasAttribute('data-row'))).toHaveLength(6)
    expect(within(row('3c1a/ledger-import')).getByText('uncommitted changes')).toBeInTheDocument()
    expect(within(row('77b0/retry-backoff')).getByText('failed task')).toBeInTheDocument()
    expect(within(row('1f08/charts')).getByText('missing on disk')).toBeInTheDocument()
    const boxes = within(grid()).getAllByRole('checkbox')
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual([`Select ${WT}/77b0/retry-backoff`, `Select ${WT}/9d42/exporter`, `Select ${WT}/9d42/docs`])
    expect(within(row('1f08/charts')).getByRole('button', { name: `Copy command: git -C /code/web-dashboard worktree remove ${WT}/1f08/charts` })).toHaveTextContent('Copy command')
    expect(within(row('3c1a/ledger-import')).getByRole('button', { name: 'Show status' })).toBeInTheDocument()
    expect(screen.getByText('Tick the failed and finished ones to remove them. Never with --force.')).toBeInTheDocument()
  })

  it('has the project’s own on its page, and says of the one you pick where it is and why it cannot go', async () => {
    const { h } = await render(
      <>
        <WorktreesPanel />
        <ProjectDetailPanel />
      </>,
      {},
      projectHref('p1'),
    )
    vi.spyOn(h.store, 'frontTab').mockReturnValue({ id: 'worktrees', title: 'Worktrees', panel: 'worktrees' } as PageTab)
    h.send('runs', { runs: [] }) // the pane reads the tab in front anew
    await screen.findByLabelText('Worktrees', { selector: 'table' })
    expect(screen.queryByRole('combobox', { name: 'Repository' })).toBeNull()
    expect(screen.getByRole('button', { name: /^On disk/ })).toHaveTextContent('On disk5')
    const states = within(await screen.findByRole('list', { name: 'Worktrees by state' })).getAllByRole('listitem')
    expect(states.map((li) => li.textContent)).toEqual(['in use41 MB1', 'uncommitted changes52 MB1', 'failed task61 MB1', 'finished72 MB2'])
    fireEvent.click(within(row('52e6/tests')).getByText('tests'))
    const detail = within(document.querySelector<HTMLElement>('[data-slot="worktree-detail"]')!)
    expect(detail.getByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(detail.getByText(/^It cannot go: /)).toBeInTheDocument()
    expect(detail.getByText('forge/20261217-0451-52e6/tests')).toBeInTheDocument()
    expect(detail.getByRole('button', { name: 'Open a terminal in it' })).toBeEnabled()
  })

  it('ticks the one in focus with Space, when it can go', async () => {
    await render(<WorktreesPanel />)
    const table = await screen.findByLabelText('Worktrees', { selector: 'table' })
    fireEvent.click(within(row('52e6/tests')).getByText('tests'))
    fireEvent.keyDown(table, { key: ' ' })
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
    fireEvent.click(within(row('77b0/retry-backoff')).getByText('retry-backoff'))
    fireEvent.keyDown(table, { key: ' ' })
    expect(within(row('77b0/retry-backoff')).getByRole('checkbox')).toBeChecked()
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('ticks all that can go with one key, which unticks them again', async () => {
    await render(<WorktreesPanel />)
    await screen.findByLabelText('Worktrees', { selector: 'table' })
    const ticked = () => within(grid()).getAllByRole<HTMLInputElement>('checkbox').filter((box) => box.checked).length
    const key = screen.getByRole('button', { name: /^Tick all that can go/ })
    key.focus()
    fireEvent.click(key)
    expect(ticked()).toBe(3)
    expect(key).toHaveTextContent('Untick them all')
    expect(key).toHaveFocus()
    fireEvent.click(key)
    expect(ticked()).toBe(0)
    expect(key).toHaveTextContent('Tick all that can go')
  })

  it('removes the ticked worktrees after their dry run, the merged branches too when chosen', async () => {
    const { h, bodies } = await render(<WorktreesPanel />)
    await screen.findByLabelText('Worktrees', { selector: 'table' })
    fireEvent.click(within(row('9d42/exporter')).getByRole('checkbox'))
    fireEvent.click(within(row('9d42/docs')).getByRole('checkbox'))
    expect(screen.getByRole('status')).toHaveTextContent('2 selected · 72 MB · both branches are merged')
    expect(screen.getByRole('group', { name: 'Command' })).toHaveTextContent(`forge worktrees rm ${WT}/9d42/exporter ${WT}/9d42/docs --dry-run`)
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Remove 2 worktrees?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toHaveLength(1))
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Also delete the 2 merged branches/ }))
    await waitFor(() => expect(bodies).toHaveLength(2))
    const paths = [`${WT}/9d42/exporter`, `${WT}/9d42/docs`]
    expect(bodies).toEqual([
      { kind: 'worktrees.rm', paths, branches: false, dry_run: true },
      { kind: 'worktrees.rm', paths, branches: true, dry_run: true },
    ])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/dry/run')).toBe(true))
    const report = { ok: true, dry_run: true, rows: paths.map((path) => ({ path, action: 'remove+branch', status: 'would-remove', reason: null })) }
    h.event('command:dry', { ...prepared('dry', 'worktrees.rm'), state: 'done', exit: 0, output: [{ stream: 'out', text: JSON.stringify(report) }] })
    expect(await within(dialog).findByText('2 worktrees would be removed (2 merged branches deleted).')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toHaveLength(3))
    expect(bodies[2]).toEqual({ kind: 'worktrees.rm', paths, branches: true })
  })

  it('shows every worktree forge knows, and one repository', async () => {
    await render(<WorktreesPanel />)
    await screen.findByLabelText('Worktrees', { selector: 'table' })
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    await waitFor(() => expect(within(grid()).getAllByRole('row').filter((r) => r.hasAttribute('data-row'))).toHaveLength(7))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '/code/web-dashboard' } })
    await waitFor(() => expect(within(grid()).getAllByRole('row').filter((r) => r.hasAttribute('data-row'))).toHaveLength(1))
    expect(row('1f08/charts')).toBeInTheDocument()
  })
})

const STORAGE = {
  state: 'ready',
  error: null,
  started: null,
  progress: null,
  data: {
    repo: null,
    computed: now - 240,
    complete: true,
    runs: [
      {
        path: '/runs/payments-api/20261217-0451-52e6',
        run_id: '20261217-0451-52e6',
        repo: REPO,
        updated: now - 3600,
        total: 4 * GB,
        snapshots: 2 * GB,
        snapshot_count: 4,
        logs: 1 * GB,
        gz: 0,
        compressible: 1 * GB,
        strays: 0,
        other: 1 * GB,
        reclaimable: 2 * GB,
        complete: true,
        commands: [],
        key: 'k1',
      },
      {
        path: '/runs/catalog/20261216-1200-77b0',
        run_id: '20261216-1200-77b0',
        repo: '/code/catalog',
        updated: now - 86400,
        total: 2 * GB,
        snapshots: 0,
        logs: 1 * GB,
        gz: 0,
        strays: 0,
        other: 1 * GB,
        reclaimable: 1 * GB,
        commands: [],
        key: 'k2',
      },
    ],
    strays: [],
    worktrees: [{ path: `${WT}/9d42/exporter`, bytes: 3 * GB, repo: REPO }],
    data_home: { path: '/data/forge', bytes: 1 * GB, parts: { dataset: 1 * GB } },
    totals: { runs: 6 * GB, worktrees: 3 * GB, data_home: 1 * GB, reclaimable: 3 * GB },
    commands: [{ label: 'the same report in the terminal', command: 'forge du --all' }],
  },
}

const lines = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('listitem')

describe('Storage', () => {
  it('shows what forge takes, by kind, by project and by run, and what can go', async () => {
    const { h } = await render(<DiskPanel />, { '/api/storage': STORAGE })
    h.send('runs', { runs: [runSummary({ key: 'k1', goal: 'Add an exporter' })] })
    expect(await screen.findByText('10 GB')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Every repository forge ran in, measured 4 min ago.')
    expect(screen.getByText('About 3.0 GB can go')).toBeInTheDocument()
    expect(notOnPage(TAB_SETTINGS.storage)).toEqual(['Models of extensions']) // each is found by name; no extension keeps a model here

    // the largest first, each with its share of the whole
    expect(lines('What takes the space').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Worktrees.*3\.0 GB30%$/),
      expect.stringMatching(/^Review snapshots.*2\.0 GB20%$/),
      expect.stringMatching(/^Logs.*2\.0 GB20%$/),
      expect.stringMatching(/^Prompts, changes and verdicts.*2\.0 GB20%$/),
      expect.stringMatching(/^forge’s data.*1\.0 GB10%$/),
    ])

    const projects = lines('By project')
    expect(projects.map((li) => li.textContent)).toEqual([expect.stringMatching(/^payments-api1 run · about 2\.0 GB can go/), expect.stringMatching(/^catalog1 run · about 1\.0 GB can go/)])
    expect(within(projects[0]).getByRole('link', { name: 'payments-api' })).toHaveAttribute('href', expect.stringMatching(/^#\/projects\/p1/))
    expect(within(projects[0]).getByRole('button', { name: 'Compact payments-api' })).toBeInTheDocument()
    expect(within(projects[1]).queryByRole('button')).toBeNull() // no project of forge-ui's

    // a run by its title, or by its id when forge-ui does not list it
    const runs = lines('Largest runs')
    expect(within(runs[0]).getByRole('link', { name: 'Add an exporter' })).toHaveAttribute('href', expect.stringMatching(/^#\/runs\/k1/))
    expect(runs[1]).toHaveTextContent(/^20261216-1200-77b0catalog · 1 d ago · 1\.0 GB can go2\.0 GB$/)
    expect(lines('forge’s data')).toHaveLength(1)
  })

  it('counts a run that worked in several repositories in each, and names them all', async () => {
    const { data } = STORAGE
    const both = { ...data, runs: data.runs.map((run, n) => (n ? run : { ...run, repos: [REPO, '/code/catalog'] })) }
    await render(<DiskPanel />, { '/api/storage': { ...STORAGE, data: both } })
    await screen.findByText('10 GB')
    expect(lines('By project').map((li) => li.textContent)).toEqual([expect.stringMatching(/^payments-api1 run · about 2\.0 GB can go/), expect.stringMatching(/^catalog2 runs · about 3\.0 GB can go/)])
    expect(lines('Largest runs')[0]).toHaveTextContent(/payments-api \+ catalog · 1 h ago/)
  })

  it('says so when nothing can go', async () => {
    const packed = { ...STORAGE.data, runs: STORAGE.data.runs.map((run) => ({ ...run, reclaimable: 0 })), totals: { ...STORAGE.data.totals, reclaimable: 0 } }
    await render(<DiskPanel />, { '/api/storage': { ...STORAGE, data: packed } })
    expect(await screen.findByText('Nothing can go now: every finished run is packed.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Compact/ })).toBeNull()
  })

  it('offers what can go now, and says what waits for runs that are at work or have just changed', async () => {
    const [one, two] = STORAGE.data.runs
    const held = { ...STORAGE.data, runs: [{ ...one, held: 'recent' }, two], totals: { ...STORAGE.data.totals, reclaimable: 1 * GB, later: 2 * GB } }
    await render(<DiskPanel />, { '/api/storage': { ...STORAGE, data: held } })
    const offer = (await screen.findByText('About 1.0 GB can go')).parentElement
    expect(offer).toHaveTextContent('Every run stays viewable. 2.0 GB more can go later, from runs that are at work or changed in the last hour.')
    expect(lines('By project').map((li) => li.textContent)).toEqual([expect.stringMatching(/^payments-api1 run\d/), expect.stringMatching(/^catalog1 run · about 1\.0 GB can go/)])
    expect(screen.queryByRole('button', { name: 'Compact payments-api' })).toBeNull()
    expect(lines('Largest runs')[0]).toHaveTextContent('2.0 GB can go later')
    cleanup()

    const all = { ...held, runs: held.runs.map((run) => ({ ...run, held: 'active' })), totals: { ...held.totals, reclaimable: 0, later: 3 * GB } }
    await render(<DiskPanel />, { '/api/storage': { ...STORAGE, data: all } })
    expect(await screen.findByText('Nothing can go now. About 3.0 GB can go later, from runs that are at work or changed in the last hour.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Compact/ })).toBeNull()
  })

  it('compacts after the dry run said what it frees', async () => {
    const { h, bodies } = await render(<DiskPanel />, { '/api/storage': STORAGE })
    fireEvent.click(await screen.findByRole('button', { name: 'Compact' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Compact every finished run?')).toBeInTheDocument()
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/dry/run')).toBe(true))
    const report = { ok: true, dry_run: true, bytes_freed: 3 * GB, runs: [{ status: 'would-compact' }, { status: 'would-compact' }, { status: 'nothing' }, { status: 'recent' }] }
    h.event('command:dry', { ...prepared('dry', 'disk.compact'), state: 'done', exit: 0, output: [{ stream: 'out', text: JSON.stringify(report) }] })
    expect(await within(dialog).findByText('Would free 3.0 GB across 2 runs; 1 run at work or changed less than an hour ago is left for later.')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies).toEqual([
      { kind: 'disk.compact', all: true, dry_run: true },
      { kind: 'disk.compact', all: true },
    ])
  })

  it("compacts one repository's runs by its project", async () => {
    const { bodies } = await render(<DiskPanel />, { '/api/storage': STORAGE })
    fireEvent.click(await screen.findByRole('button', { name: 'Compact payments-api' }))
    expect(await screen.findByText('Compact the finished runs of payments-api?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'disk.compact', project: 'p1', dry_run: true }]))
  })

  it('says how far a measurement got, and measures again on demand', async () => {
    let state: unknown = { state: 'measuring', error: null, started: now, progress: { done: 2, of: 9 }, data: null }
    await render(<DiskPanel />, {
      'GET /api/storage': () => state,
      'GET /api/storage?refresh=1': () => (state = { ...STORAGE, state: 'measuring' }),
    })
    expect(await screen.findByText('Run 3 of 9. Every file is visited, so a large one takes a while.')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Measured' })).toHaveAttribute('aria-valuenow', String(2 / 9))
    expect(screen.getByText('Measuring')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Measure/ })).toBeNull() // there is nothing yet to measure again
    state = STORAGE
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('measured 4 min ago'), { timeout: 4000 })
    expect(screen.queryByRole('progressbar')).toBeNull()
    // the old numbers stay until the new ones are there, and the page says that they come
    fireEvent.click(screen.getByRole('button', { name: 'Measure again' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Measuring again…'))
    expect(screen.getByText('10 GB')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Measure again' })).toBeDisabled()
    state = { ...STORAGE, data: { ...STORAGE.data, computed: Date.now() / 1000, totals: { ...STORAGE.data.totals, runs: 7 * GB } } }
    expect(await screen.findByText('11 GB', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('measured just now')
  }, 15_000)
})
