// What a Terminals view with no tile shows: a card for each harness and one for a shell, the sessions that run without
// a tile here, and the runs at work; a view that follows a run says what that run is doing. On a real workbench.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IWatermarkPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { RunSummary } from '@/lib/forge'
import { PICKED_KEY, type Report } from '@/lib/harnesses'
import type { TerminalInfo } from '@/lib/terminals'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { found, missing, report } from '@/test/harnesses'
import { runDetail, runSummary, task, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { Watermark } from './chrome'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { VIEWS_KEY } from './terminal-views'
import { taskTileId, tileId } from './tiles'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

function info(id: string, more: Partial<TerminalInfo> = {}): TerminalInfo {
  return {
    id,
    title: `shell ${id}`,
    command: ['/bin/bash'],
    dir: '/src/forge',
    opener: 'you',
    cols: 80,
    rows: 24,
    pid: 100,
    started: '2026-12-21T10:00:00Z',
    running: true,
    attached: 0,
    ...more,
  }
}

interface Shown {
  values?: Record<string, unknown>
  hash?: string
  harnesses?: Report | null
  sessions?: TerminalInfo[]
  readOnly?: boolean
  runs?: RunSummary[]
  routes?: Record<string, unknown>
}

async function show({ values = {}, hash = '#/terminals', harnesses = report(), sessions = [], readOnly = false, runs = [], routes = {} }: Shown = {}) {
  const fetch = stubFetch({ '/app/prefs': values, ...routes })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <PageHeader />
        <Watermark {...({} as IWatermarkPanelProps)} />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  const send = (topic: string, data: unknown) => act(() => ws.deliver({ type: 'event', topic, data }))
  act(() => ws.open())
  send('terminals', { sessions, max: 16, read_only: readOnly })
  if (harnesses) send('harnesses', harnesses)
  send('runs', whole({ runs }, 1))
  await settled() // the settings the app answers with take the place of the first ones
  const posted = () => fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path, init]) => ({ path, body: JSON.parse(String(init?.body)) as unknown }))
  return { ...m, m, send, posted }
}

const block = (name: string | RegExp) => within(screen.getByRole('region', { name }))
const open = () => block('Open a session')

describe('a view with no tile', () => {
  it('has a card for each harness of this machine and one for a shell, and opens what it says', async () => {
    const h = await show({ routes: { 'POST /app/harnesses/claude/sessions': info('t1', { title: 'claude · forge · sol', harness: 'claude' }) }, runs: [runSummary({ key: 'k1', repo: '/src/forge', repo_root: '/src/forge' })] })
    expect(open().getAllByRole('heading', { level: 3 }).map((name) => name.textContent)).toEqual(['codex', 'claude', 'openclaude', 'opencode', 'grok', 'Shell'])
    expect(open().getByText(/^Not on this machine: antigravity\./)).toBeInTheDocument()
    expect(open().getByRole('link', { name: 'Install one' })).toHaveAttribute('href', '#/library/harnesses/marketplace')
    // The folder is one for all of them, the model one for each.
    fireEvent.change(open().getByRole('combobox', { name: 'In' }), { target: { value: '/src/forge' } })
    fireEvent.change(open().getByRole('combobox', { name: 'Model of the claude session' }), { target: { value: 'sol' } })
    await userEvent.click(open().getByRole('button', { name: 'Open claude' }))
    await waitFor(() => expect(h.api.getPanel(tileId('t1'))?.title).toBe('claude · forge · sol'))
    expect(h.posted()).toEqual([{ path: '/app/harnesses/claude/sessions', body: { dir: '/src/forge', model: 'sol' } }])
    expect(h.saved.get('terminal.launch.harness')).toBe('claude')
    expect(h.saved.get('terminal.launch.models')).toBeUndefined() // the pick is for this session
  })

  it('opens a shell, and says why when it does not start', async () => {
    const add = vi.spyOn(toast, 'add')
    let answer: unknown = new Response(JSON.stringify({ error: 'the terminal did not open', detail: '16 terminals are open: close one first' }), { status: 429 })
    const h = await show({ routes: { 'POST /app/terminals': () => answer } })
    await userEvent.click(open().getByRole('button', { name: 'New terminal' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'The terminal did not start', description: '16 terminals are open: close one first.' })))
    expect(open().getByRole('button', { name: 'New terminal' })).toBeEnabled()
    answer = info('t1')
    await userEvent.click(open().getByRole('button', { name: 'New terminal' }))
    await waitFor(() => expect(h.api.getPanel(tileId('t1'))).toBeDefined())
    expect(h.posted().at(-1)).toEqual({ path: '/app/terminals', body: {} })
  })

  it('starts each harness with the model Settings has for it, and says what is wrong with one', async () => {
    const h = await show({
      values: { 'terminal.launch.models': { codex: 'luna', claude: 'gone' } },
      harnesses: report({ harnesses: [found('codex'), found('claude', { state: 'off-path' }), found('grok', { models: null }), missing('opencode')] }),
    })
    expect(open().getByRole('combobox', { name: 'Model of the codex session' })).toHaveValue('luna')
    expect(open().getByRole('combobox', { name: 'Model of the claude session' })).toHaveValue('') // claude has no such model
    expect(open().queryByRole('combobox', { name: 'Model of the grok session' })).not.toBeInTheDocument()
    expect(open().getByText('With its own default model')).toBeInTheDocument()
    // The word of what is wrong goes to that harness in the Library.
    await userEvent.click(open().getByRole('link', { name: 'not on PATH' }))
    expect(window.location.hash).toBe('#/library/harnesses/installed')
    expect(h.saved.get(PICKED_KEY)).toBe('claude')
  })

  it('says so when no harness is here, when it looks for them, and when nothing may open', async () => {
    const h = await show({ harnesses: null })
    expect(open().getByText('Looking for the harnesses of this machine.')).toBeInTheDocument()
    expect(open().getByRole('button', { name: 'New terminal' })).toBeEnabled()
    h.send('harnesses', report({ harnesses: [missing('claude'), missing('codex')] }))
    expect(open().getByText(/^No harness was found on this machine\. forge works with claude and codex\./)).toBeInTheDocument()
    act(() => h.store.setLocked(true))
    expect(open().getByText(/^This view is locked/)).toBeInTheDocument()
    expect(open().getByRole('button', { name: 'New terminal' })).toBeDisabled()
    act(() => h.store.setLocked(false))
    h.send('terminals', { sessions: [], max: 16, read_only: true })
    expect(open().getByText('The app is read-only: it opens no terminal.')).toBeInTheDocument()
    expect(open().getByRole('button', { name: 'New terminal' })).toBeDisabled()
  })

  it('lists the sessions that run without a tile here, and shows one', async () => {
    const h = await show({
      values: { [VIEWS_KEY]: [{ id: 'scratch', name: 'Scratch' }, { id: 'deploys', name: 'Deploys' }], 'page.terminals.deploys': { panels: { [tileId('t2')]: {} } } },
      sessions: [info('t1', { title: 'claude · forge', harness: 'claude' }), info('t2', { title: 'deploy' }), info('t3', { running: false, exit_code: 0 })],
    })
    const rows = block('Still running 2').getAllByRole('button')
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringMatching(/^ claude\s+forge .*Show here$/), expect.stringMatching(/^ deploy\s+forge .*Go to Deploys$/)])
    h.send('terminals', { sessions: [info('t1', { title: 'claude · forge', harness: 'claude', said: 'Fix the login tests' })], max: 16, read_only: false })
    expect(rows[0]).toHaveTextContent(/claude Fix the login tests forge/)
    await userEvent.click(rows[0])
    expect(h.api.getPanel(tileId('t1'))?.title).toBe('claude · forge')
  })

  it('follows a run at work, in the view that does already when there is one', async () => {
    const h = await show({
      runs: [
        runSummary({ key: 'k1', goal: 'Export invoices', updated: 20 }),
        runSummary({ key: 'k2', goal: 'Paginate search', updated: 30, counts: { MERGED: 1, RUNNING: 3 } }),
        runSummary({ key: 'k3', goal: 'Done long ago', counts: { MERGED: 2 } }),
      ],
    })
    const rows = block('Follow a run 2').getAllByRole('button')
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringMatching(/Paginate search.*3 at work Follow$/), expect.stringMatching(/Export invoices.*1 at work Follow$/)])
    await userEvent.click(rows[1])
    expect(h.store.terminalView()).toMatchObject({ name: 'Export invoices', follows: 'k1' })
    act(() => h.store.go('#/terminals/scratch'))
    expect(block('Follow a run 2').getByRole('button', { name: /Export invoices/ })).toHaveTextContent('Go to its view')
  })

  it('is never Customized: its tiles are the user’s own, and taking them off has an Undo', async () => {
    const h = await show()
    act(() => void h.store.openTile(info('t1')))
    await settled()
    expect(screen.queryByText('Customized')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'More for this page' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Take every tile off this view' }))
    expect(h.api.getPanel(tileId('t1'))).toBeUndefined()
    expect(h.store.undoLabel()).toBe('Took every tile off Scratch')
    act(() => h.store.undo())
    await settled()
    expect(h.api.getPanel(tileId('t1'))).toBeDefined()
  })
})

describe('a view that follows a run, with no tile', () => {
  const follow = (values: Record<string, unknown> = {}, runs: RunSummary[] = []) =>
    show({ hash: '#/terminals/auth', values: { [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1', ...values }] }, runs })
  const run = (...tasks: [string, string][]) => runDetail({ key: 'k1', goal: 'Add auth', tasks: tasks.map(([id, status]) => task({ id, title: id, status, executions: [] })) })

  it('says what the run is doing, and opens it', async () => {
    const h = await follow({}, [runSummary({ key: 'k1', goal: 'Add auth' })])
    expect(screen.getByText('Reading the run')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Open a session' })).not.toBeInTheDocument()
    h.send('run:k1', whole(run(['auth', 'PENDING'])))
    expect(screen.getByText('No task is at work')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open the run' })).toHaveFocus() // who came by a key goes on by one
    expect(screen.getByText('The next task of Add auth that starts joins this view as a tile.')).toBeInTheDocument()
    h.send('runs', whole({ runs: [runSummary({ key: 'k1', goal: 'Add auth', counts: { MERGED: 2 } })] }, 2))
    expect(screen.getByText('This run has ended')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open the run' }))
    expect(window.location.hash).toContain('#/runs/k1')
  })

  it('brings back the tiles the user closed, and the ended ones it hides', async () => {
    const h = await follow({ seen: ['auth', 'docs'], hidden: ['docs'], hideEnded: true })
    h.send('run:k1', whole(run(['auth', 'RUNNING'], ['docs', 'MERGED'])))
    expect(screen.getByText('You closed its tiles')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show the tasks at work' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 ended task' }))
    h.store.syncFollow('auth', 'k1', [{ id: 'auth', atWork: true }, { id: 'docs', atWork: false }])
    expect(h.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'docs')])
    await userEvent.click(screen.getByRole('button', { name: 'Show the tasks at work' }))
    expect(h.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'auth')])
  })
})
