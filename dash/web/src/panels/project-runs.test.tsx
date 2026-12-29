// A project's Runs tab and strip (Z14): the runs in the project's folder with the project's numbers over them,
// and what starts there: a terminal and New run here.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookAgain } from '@/lib/fresh'
import { draftNow } from '@/lib/plans'
import { projectNow, runsIn, sameFolder } from '@/lib/projects'
import { appWindow } from '@/test/app-window'
import { fakeSocket, Providers } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { useWorkbench, WorkbenchProvider } from '@/workbench/context'
import { projectHref } from '@/workbench/pages'
import { ProjectStrip } from '@/workbench/ProjectStrip'
import ProjectRunsPanel from './project-runs'

afterEach(() => {
  vi.restoreAllMocks()
})

const [PAY, SHOP] = ['1a2b3c4d', '5e6f7a8b'] // ids as forge-ui makes them
const PROJECTS = {
  projects: [
    { id: PAY, name: 'payments-api', root: '/src/payments-api', exists: true, runs: 2, live: 1, last: 1_765_800_000, open_findings: 3 },
    { id: SHOP, name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0, last: 1_765_700_000 },
  ],
}

const runs = [
  runSummary({ key: 'k1', repo: '/src/payments-api/', repo_root: '/src/payments-api/', updated: 100 }),
  runSummary({ key: 'k2', goal: 'Paginate the search', repo: '/src/shop', repo_root: '/src/shop', updated: 300 }),
  runSummary({ key: 'k3', goal: 'Fix payout rounding', repo: '/src/payments-api', repo_root: null, updated: 200 }),
]

// asks is a run in payments-api with a task that waits for your answer.
const asks = (over = {}) =>
  runSummary({ key: 'k4', updated: 400, task_statuses: [{ id: 'limits', status: 'NEEDS_INPUT', difficulty: 'low', title: 'Limits', accepted: false }], ...over })

describe('what a project does now', () => {
  const at = { root: '/src/payments-api', exists: true, live: 1 }

  it('is what asks for you first, then its runs at work', () => {
    expect(projectNow(at, runs, 500)).toMatchObject({ lamp: 'amber', word: '1 run at work', alert: false })
    expect(projectNow(at, [...runs, asks()], 500)).toMatchObject({ lamp: 'hollow-red', word: '1 needs you', waits: 1, alert: true })
    expect(projectNow({ ...at, live: 0 }, runs, 500)).toMatchObject({ lamp: 'off', word: 'Idle' })
    expect(projectNow({ ...at, exists: false }, [...runs, asks()], 500)).toMatchObject({ lamp: 'hollow-red', word: 'Folder gone' })
  })

  it('leaves out what waits in another project', () => {
    expect(projectNow({ ...at, live: 0 }, [asks({ repo: '/src/shop', repo_root: '/src/shop' })], 500).waits).toBe(0)
  })
})

describe('runs in a project', () => {
  it('compares folders as forge writes them', () => {
    expect(sameFolder('/src/a/', '/src/a')).toBe(true)
    expect(sameFolder('C:\\src\\A', 'c:/src/a')).toBe(true)
    expect(sameFolder('/src/A', '/src/a')).toBe(false)
    expect(sameFolder(null, '/src/a')).toBe(false)
  })

  it('lists the runs of the folder, the newest first', () => {
    expect(runsIn(runs, '/src/payments-api').map((r) => r.key)).toEqual(['k3', 'k1'])
  })
})

const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .flatMap((row) => row.getAttribute('data-row') ?? [])

// Three runs that ended: two on one day of the last week, one the day before.
const DAY = 86_400
const noon = Math.floor(new Date().setHours(12, 0, 0, 0) / 1000) - 3 * DAY
const done = (key: string, updated: number, minutes: number) =>
  runSummary({
    key,
    goal: key,
    updated,
    created: updated - minutes * 60,
    task_count: 1,
    counts: { MERGED: 1 },
    task_statuses: [{ id: 't', status: 'MERGED', difficulty: 'easy', title: 'T', accepted: false }],
  })
const ended = [done('e1', noon, 10), done('e2', noon - 60, 20), done('e3', noon - DAY, 60)]

describe('the Runs tab', () => {
  it('lists the picked project’s runs', async () => {
    const h = await renderPanel(<ProjectRunsPanel />, { values: { 'projects.picked': PAY }, routes: { '/api/projects': PROJECTS } })
    h.send('runs', { runs })
    const table = await screen.findByLabelText('Runs in payments-api', { selector: 'table' })
    // The newest first. Which repository each is in goes without saying here.
    expect(rowsOf(table)).toEqual(['k3', 'k1'])
    expect(within(table).queryByRole('columnheader', { name: /Repository/ })).toBeNull()
    // What the list has no use for is the extensions' sections': as much while somebody looks for a run.
    const room = () => table.closest<HTMLElement>('[style*="--runs-room"]')!.style.getPropertyValue('--runs-room')
    const whole = room()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a run' }), { target: { value: 'payout' } })
    expect(rowsOf(table)).toEqual(['k3'])
    expect(screen.getByText('1 of 2 runs')).toBeInTheDocument()
    expect(room()).toBe(whole)
  })

  it('stays about the project whose page it is on, whichever another window picks', async () => {
    const h = await renderPanel(<ProjectRunsPanel />, { at: projectHref(PAY), values: { 'projects.picked': PAY }, routes: { '/api/projects': PROJECTS } })
    h.send('runs', { runs })
    expect(rowsOf(await screen.findByLabelText('Runs in payments-api', { selector: 'table' }))).toEqual(['k3', 'k1'])
    act(() => h.prefs.replace({ 'projects.picked': SHOP }))
    expect(rowsOf(screen.getByLabelText('Runs in payments-api', { selector: 'table' }))).toEqual(['k3', 'k1'])
  })

  it('puts the project’s numbers over them, each a way to its tab', async () => {
    const h = await renderPanel(<ProjectRunsPanel />, { values: { 'projects.picked': PAY }, routes: { '/api/projects': PROJECTS } })
    h.send('runs', { runs: ended })
    expect(await screen.findByRole('link', { name: '3' })).toHaveAttribute('href', `#/projects/${PAY}/findings`)
    expect(screen.getByRole('link', { name: 'Empty' })).toHaveAttribute('href', `#/projects/${PAY}/memory`)
    // Half of them took less than this: 10, 20 and 60 minutes.
    expect(screen.getByTitle(/^Half of the runs/)).toHaveTextContent('A run takes20m')
    expect(screen.getByTitle('sonnet worked in 3 runs: show them')).toBeInTheDocument()
  })

  it('keeps the runs that ended on the day you press', async () => {
    const h = await renderPanel(<ProjectRunsPanel />, { values: { 'projects.picked': PAY }, routes: { '/api/projects': PROJECTS } })
    h.send('runs', { runs: ended })
    const table = await screen.findByLabelText('Runs in payments-api', { selector: 'table' })
    expect(rowsOf(table)).toHaveLength(3)
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Runs that ended, by day' })).getByRole('option', { name: /: 2 finished$/ }))
    expect(rowsOf(table)).toEqual(['e1', 'e2'])
    fireEvent.click(screen.getByRole('button', { name: /show every day/ }))
    expect(rowsOf(table)).toHaveLength(3)
  })
})

describe('a project that no run was in yet', () => {
  const NOTES = { id: PAY, name: 'notes', root: '/src/notes', exists: true, runs: 0, live: 0, last: null, opened: 5 }

  it('starts one, makes a folder without a repository one first, and comes off the list again', async () => {
    let list = [{ ...NOTES, git: true }]
    const command = { id: 'c1', kind: 'repository.start', line: 'git init /src/notes', copy: '', state: 'prepared', output: [], prepared: 1, timeout: 300 }
    const h = await renderPanel(<ProjectRunsPanel />, {
      routes: {
        'GET /api/projects': () => ({ projects: list }),
        'POST /app/projects/close': {},
        'POST /app/commands': command,
        'POST /app/commands/c1/run': command,
      },
    })
    h.send('runs', { runs: [] })
    const go = vi.spyOn(h.store, 'go')
    await userEvent.click(await screen.findByRole('button', { name: 'New run here' }))
    expect(go).toHaveBeenCalledWith('#/new/describe')
    list = [{ ...NOTES, git: false }]
    h.event('projects', { at: 1 })
    expect(await screen.findByText('A run needs a git repository, and this folder is none yet.')).toBeInTheDocument()
    const key = screen.getByRole('button', { name: 'Make it a repository' })
    await userEvent.click(key)
    const yes = await screen.findByRole('button', { name: 'Make it one' })
    await waitFor(() => expect(yes).toBeEnabled())
    await userEvent.click(yes)
    list = [{ ...NOTES, git: true }]
    h.event('command:c1', { ...command, state: 'done', exit: 0 })
    // The next step takes its place, under the hand that made it.
    await waitFor(() => expect(key).toHaveTextContent('New run here'))
    await waitFor(() => expect(key).toHaveFocus())
    // One may be made in a terminal too: the page looks again when somebody comes back to it.
    list = [{ ...NOTES, git: false }]
    h.event('projects', { at: 2 })
    await waitFor(() => expect(key).toHaveTextContent('Make it a repository'))
    list = [{ ...NOTES, git: true }]
    act(() => lookAgain())
    await waitFor(() => expect(key).toHaveTextContent('New run here'))
    await userEvent.click(screen.getByRole('button', { name: 'Take it off the list' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/projects/close')).toBe(true))
    const [, sent] = h.fetch.mock.calls.find(([path]) => path === '/app/projects/close')!
    expect(JSON.parse(String(sent!.body))).toEqual({ root: '/src/notes' })
    // One that a run was in is there by it, opened or not.
    list = [{ ...NOTES, runs: 1, git: true }]
    h.event('projects', { at: 3 })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Take it off the list' })).toBeNull())
  })

  it('offers no run in a folder that is gone', async () => {
    const Both = () => (
      <>
        <ProjectStrip store={useWorkbench()} id={PAY} />
        <ProjectRunsPanel />
      </>
    )
    const h = await renderPanel(<Both />, { values: { 'projects.picked': PAY }, routes: { '/api/projects': { projects: [{ ...NOTES, exists: false, git: null }] } } })
    h.send('runs', { runs: [] })
    expect(await screen.findByText('The folder of notes is gone')).toBeInTheDocument()
    expect(screen.getByText('It was moved, renamed or deleted. Once it is back, a run can start here.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take it off the list' })).toBeEnabled()
    const strip = screen.getByRole('region', { name: 'This project' })
    expect(within(strip).getByText('This folder is gone.')).toBeInTheDocument()
    expect(within(strip).queryByRole('button')).toBeNull()
  })

  it('asks to make a folder without a repository one before a run starts there', async () => {
    const Strip = () => <ProjectStrip store={useWorkbench()} id={PAY} />
    await renderPanel(<Strip />, { routes: { '/api/projects': { projects: [{ ...NOTES, git: false }] }, 'POST /app/commands': () => new Promise(() => {}) } })
    const strip = await screen.findByRole('region', { name: 'This project' })
    await userEvent.click(within(strip).getByRole('button', { name: 'New run here' }))
    expect(await screen.findByRole('alertdialog', { name: 'Make notes a git repository?' })).toBeInTheDocument()
  })
})

describe('the project strip', () => {
  it('names the folder and starts New run in the project', async () => {
    const h = await renderPanel(<div />, { routes: { '/api/projects': PROJECTS, [`/api/projects/${PAY}`]: { id: PAY, name: 'payments-api', root: '/src/payments-api', exists: true, live: 1, checkouts: [{ path: '/src/payments-api', exists: true, branch: 'main', runs: 2, root: true }], runs: [] } } })
    render(
      <Providers socket={fakeSocket()} prefs={h.prefs}>
        <WorkbenchProvider store={h.store}>
          <ProjectStrip store={h.store} id={PAY} />
        </WorkbenchProvider>
      </Providers>,
    )
    const strip = await screen.findByRole('region', { name: 'This project' })
    expect(strip).toHaveTextContent('/src/payments-api')
    expect(await within(strip).findByText('main')).toBeInTheDocument()
    const go = vi.spyOn(h.store, 'go')
    await userEvent.click(within(strip).getByRole('button', { name: 'New run here' }))
    expect(go).toHaveBeenCalledWith('#/new/describe')
    expect(draftNow(h.prefs).repo).toBe('/src/payments-api')
  })

  it('has the system show the folder, in the app’s own window', async () => {
    const own = appWindow('linux', { folders: true })
    const Strip = () => <ProjectStrip store={useWorkbench()} id={PAY} />
    await renderPanel(<Strip />, { routes: { '/api/projects': PROJECTS } })
    await userEvent.click(await screen.findByRole('button', { name: 'Show in the file manager: the project’s folder' }))
    expect(own.said('forge:show:KEY7:')).toEqual([expect.stringMatching(/^forge:show:KEY7:\d+:\/src\/payments-api$/)])
  })

  it('says the branch that the folder is on now, after one was checked out in a terminal', async () => {
    let branch: string | null = 'main'
    const detail = () => ({ id: PAY, name: 'payments-api', root: '/src/payments-api', exists: true, live: 0, checkouts: [{ path: '/src/payments-api', exists: true, branch, runs: 2, root: true }], runs: [] })
    const Strip = () => <ProjectStrip store={useWorkbench()} id={PAY} />
    await renderPanel(<Strip />, { routes: { '/api/projects': PROJECTS, [`GET /api/projects/${PAY}`]: detail } })
    expect(await screen.findByText('main')).toBeInTheDocument()
    branch = 'fix/refunds'
    act(() => lookAgain())
    expect(await screen.findByText('fix/refunds')).toBeInTheDocument()
    branch = null // a commit, no branch
    act(() => lookAgain())
    await waitFor(() => expect(screen.queryByText('fix/refunds')).toBeNull())
    expect(screen.queryByText('main')).toBeNull()
  })

  it('says when something there waits for you', async () => {
    const Strip = () => <ProjectStrip store={useWorkbench()} id={PAY} />
    const h = await renderPanel(<Strip />, { routes: { '/api/projects': PROJECTS } })
    const strip = await screen.findByRole('region', { name: 'This project' })
    h.send('runs', { runs })
    expect(await within(strip).findByLabelText('1 run at work')).toBeInTheDocument()
    expect(strip).not.toHaveTextContent('needs you')
    h.send('runs', { runs: [...runs, asks()] })
    expect(within(strip).getByLabelText('1 needs you')).toBeInTheDocument()
    expect(strip).toHaveTextContent('2 runs, 1 at work, 1 needs you')
  })

  it('starts nothing in a folder that is gone, and says so', async () => {
    const Strip = () => <ProjectStrip store={useWorkbench()} id={PAY} />
    await renderPanel(<Strip />, { routes: { '/api/projects': { projects: [{ ...PROJECTS.projects[0], exists: false }] } } })
    const strip = await screen.findByRole('region', { name: 'This project' })
    expect(within(strip).getByLabelText('Folder gone')).toBeInTheDocument()
    expect(strip).toHaveTextContent('This folder is gone. What ran in it can still be read.')
    expect(within(strip).queryAllByRole('button')).toHaveLength(0)
  })

  it('opens a terminal in the folder, a shell or a harness of yours', async () => {
    const h = await renderPanel(<div />, { routes: { '/api/projects': PROJECTS, 'POST /app/terminals': { id: 't1', title: 'zsh', dir: '/src/payments-api', command: [], opener: 'you', harness: '', cols: 80, rows: 24, pid: 1, running: true, started: '', attached: 0 } } })
    const socket = fakeSocket()
    render(
      <Providers socket={socket} prefs={h.prefs}>
        <WorkbenchProvider store={h.store}>
          <ProjectStrip store={h.store} id={PAY} />
        </WorkbenchProvider>
      </Providers>,
    )
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    await userEvent.click(await screen.findByRole('button', { name: 'Terminal' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'A plain shell' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('terminals'))
    const [, init] = h.fetch.mock.calls.find(([path, i]) => path === '/app/terminals' && i?.method === 'POST')!
    expect(JSON.parse(String(init!.body))).toEqual({ dir: '/src/payments-api' })
  })
})
