// The bell (board 21): what waits for the user, from the runs and the terminals, then what happened, read once
// opened; what a note opens; the key that goes to what waits, one after the other; a toast for a note that is new
// while the page looks, told once and gone once read; and no system notification before the user ticked them on and
// the browser allowed them.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { syncPanels } from '@/lib/extensions'
import { SYSTEM_KEY, type Note, type NoteList } from '@/lib/notifications'
import { wantedTerminal, terminalShown, type TerminalInfo } from '@/lib/terminals'
import { appWindow, noteWord } from '@/test/app-window'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { Bell } from './Bell'
import { contextOf } from './extension-frames'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const MINUTE = 60_000
// A little before now: the page's clock is a tick behind, and an age that a test reads must not stand on the minute.
const NOW = Date.now() - MINUTE / 3

function note(id: string, over: Partial<Note> = {}): Note {
  return {
    id,
    kind: 'run-ended',
    title: 'Finished: Remove the legacy XML exporter',
    meta: 'catalog-service · 2 tasks · the final review passes',
    lamp: 'green',
    at: NOW - 60 * MINUTE,
    run: 'k1',
    read: false,
    ...over,
  }
}

function listOf(notes: Note[], fresh?: string[]): NoteList {
  return { notes, unread: notes.filter((n) => !n.read).length, kinds: [], ...(fresh ? { fresh } : {}) }
}

const question = (id: string, over: Partial<Note> = {}) =>
  note(id, {
    kind: 'needs-you',
    title: 'Which date column decides the payout day?',
    meta: 'ledger-import · Reconcile payouts',
    lamp: 'hollow-red',
    at: NOW - 12 * MINUTE,
    run: 'k2',
    task: 'reconcile',
    waiting: true,
    ...over,
  })

async function renderBell(values: Record<string, unknown> = {}): Promise<PanelHarness> {
  return renderPanel(
    <Toaster>
      <Bell />
    </Toaster>,
    { values, routes: { 'POST /app/notifications/read': listOf([]), 'POST /app/notifications/clear': listOf([]) } },
  )
}

function posted(h: PanelHarness, path: string): unknown[] {
  return h.fetch.mock.calls.filter(([p, init]) => p === path && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

const claude = (id: string, over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  title: 'claude · shop',
  command: ['claude'],
  dir: '/src/shop',
  harness: 'claude',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 1,
  started: new Date(NOW).toISOString(),
  running: true,
  attached: 0,
  turn: 'asks',
  turn_since: new Date(NOW - 3 * MINUTE).toISOString(),
  ...over,
})

const terminals = (...sessions: TerminalInfo[]) => ({ sessions, max: 16, read_only: false })

const rowsOf = (pop: HTMLElement, name: string) => within(within(pop).getByRole('list', { name })).getAllByRole('button').map((row) => row.textContent)

async function openBell() {
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }))
  return await screen.findByRole('dialog', { name: 'Notifications' })
}

describe('the bell', () => {
  it('shows what waits first, then what happened, newest first, and reads it once opened', async () => {
    document.title = 'Forge'
    const h = await renderBell()
    h.event('notifications', listOf([question('n3'), note('n2', { title: 'Failed: Paginate the product search', meta: 'catalog-service', lamp: 'red', at: NOW - 41 * MINUTE }), note('n1', { read: true })]))
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread, one needs you' })).toBeInTheDocument()
    expect(document.title).toBe('(2) Forge')
    const pop = await openBell()
    expect(rowsOf(pop, 'Needs you')).toEqual(['Unread: Which date column decides the payout day?ledger-import · Reconcile payouts12m'])
    expect(rowsOf(pop, 'What happened')).toEqual([
      'Unread: Failed: Paginate the product searchcatalog-service41m',
      'Finished: Remove the legacy XML exportercatalog-service · 2 tasks · the final review passes1h',
    ])
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toEqual([{ all: true }]))

    // The keys stand on the first row, not on Clear, and the arrows go on from there.
    const rows = within(pop).getAllByRole('button').filter((button) => button.dataset.note)
    await waitFor(() => expect(rows[0]).toHaveFocus())
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' })
    expect(rows[1]).toHaveFocus()
    fireEvent.keyDown(rows[1], { key: 'End' })
    expect(rows[2]).toHaveFocus()

    // Once read, the list says so: the count goes, and so does the tab title's.
    h.event('notifications', listOf([question('n3', { read: true }), note('n1', { read: true })]))
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    expect(document.title).toBe('Forge')
  })

  it('counts the news quietly, and in red once one of the unread waits for the person', async () => {
    const h = await renderBell()
    const said = () => {
      const bell = screen.getByRole('button', { name: /^Notifications/ })
      return [bell.getAttribute('aria-label'), !!bell.querySelector('.bg-lamp-red')]
    }
    h.event('notifications', listOf([note('n1', { lamp: 'red' }), question('n3', { read: true })]))
    expect(said()).toEqual(['Notifications, 1 unread', false])
    h.event('notifications', listOf([note('n1'), question('n3'), question('n4')]))
    expect(said()).toEqual(['Notifications, 3 unread, 2 need you', true])
    h.event('notifications', listOf([note('n1'), question('n3', { waiting: false })])) // answered elsewhere
    expect(said()).toEqual(['Notifications, 2 unread', false])
  })

  it('has what waits also when no note tells of it, as Home counts it, and Clear leaves it there', async () => {
    const h = await renderBell()
    const asking = { id: 'reconcile', status: 'NEEDS_INPUT', difficulty: null, title: 'Reconcile payouts', accepted: false }
    h.send('runs', {
      runs: [
        runSummary({ key: 'k2', goal: 'Import the ledger', repo_root: '/src/ledger', counts: { NEEDS_INPUT: 2 }, task_statuses: [asking, { ...asking, id: 'dates', title: 'Read the dates' }] }),
        runSummary({ key: 'k4', goal: 'Paginate the search', repo_root: '/src/shop', approval: 'waiting', updated: NOW / 1000 - 41 * 60, counts: {}, task_count: 6, task_statuses: [] }),
      ],
    })
    h.event('terminals', terminals(claude('t1'), claude('t2', { turn: 'work' })))
    h.event('notifications', listOf([question('n3', { run: 'k2', task: 'reconcile' }), note('n1')]))
    const pop = await openBell()
    expect(rowsOf(pop, 'Needs you')).toEqual([
      'claude asks you somethingshop3m',
      'Unread: Which date column decides the payout day?ledger-import · Reconcile payouts12m',
      'Plan ready: Paginate the search6 tasks · shop41m',
      'dates has a questionledger · Read the dates', // since when, nobody knows
    ])
    fireEvent.click(within(pop).getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(posted(h, '/app/notifications/clear')).toEqual([{ keep: expect.arrayContaining(['n3']) }]))
    expect((posted(h, '/app/notifications/clear')[0] as { keep: string[] }).keep).not.toContain('n1')
  })

  it('shows the first five of what waits, and all of it when asked', async () => {
    const h = await renderBell()
    h.event('terminals', terminals(...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i) => claude(id, { name: `Session ${i + 1}`, turn_since: new Date(NOW - (i + 1) * MINUTE).toISOString() }))))
    h.event('notifications', listOf([]))
    const pop = await openBell()
    expect(rowsOf(pop, 'Needs you')).toHaveLength(6) // five, and the key for the others
    fireEvent.click(within(pop).getByRole('button', { name: '2 more' }))
    expect(rowsOf(pop, 'Needs you').map((row) => row!.replace(/ asks.*/, ''))).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `Session ${n}`))
  })

  it('leads to the terminal a note is of: its tile, else the drawer, and nowhere once it is closed', async () => {
    const h = await renderBell()
    const tile = vi.spyOn(h.store, 'showTile').mockReturnValue(false)
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    h.event('terminals', terminals(claude('t1')))
    h.event('notifications', listOf([note('n9', { kind: 'terminal', title: 'claude asks you something', terminal: 't1', waiting: true, run: undefined }), note('n8', { kind: 'terminal', title: 'npm run build is done', terminal: 't0', run: undefined })]))
    let pop = await openBell()
    expect(within(pop).queryByRole('button', { name: /npm run build/ })).toBeNull()
    expect(within(pop).getByText('npm run build is done')).toBeInTheDocument()
    fireEvent.click(within(pop).getByRole('button', { name: /claude asks you something/ }))
    expect(tile).toHaveBeenLastCalledWith('t1')
    expect(open).toHaveBeenLastCalledWith('terminals')
    expect(wantedTerminal()).toEqual({ id: 't1', keys: true })
    act(() => terminalShown('t1'))
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toContainEqual({ ids: ['n9'] }))

    open.mockClear()
    tile.mockReturnValue(true)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())
    pop = await openBell()
    fireEvent.click(within(pop).getByRole('button', { name: /claude asks you something/ }))
    expect(open).not.toHaveBeenCalled()
  })

  it('goes to what waits, one after the other, with one key', async () => {
    const h = await renderBell()
    vi.spyOn(h.store, 'go').mockImplementation(() => {})
    const tile = vi.spyOn(h.store, 'showTile').mockReturnValue(true)
    const next = () => act(() => h.store.run({ kind: 'waiting' }))
    next()
    expect(await screen.findByText('Nothing waits for you')).toBeInTheDocument()

    h.event('terminals', terminals(claude('t1'), claude('t2', { turn_since: new Date(NOW - 9 * MINUTE).toISOString() })))
    h.event('notifications', listOf([question('n3', { read: true })])) // 12 minutes ago
    next()
    expect(tile).toHaveBeenLastCalledWith('t1')
    next()
    expect(tile).toHaveBeenLastCalledWith('t2')
    next()
    expect(h.store.selection.get()).toMatchObject({ run: 'k2', task: 'reconcile' })
    next()
    expect(tile).toHaveBeenLastCalledWith('t1')
    expect(tile).toHaveBeenCalledTimes(3)
    // One that was answered is no longer in the list, which starts at its head again.
    h.event('terminals', terminals(claude('t2', { turn_since: new Date(NOW - 9 * MINUTE).toISOString() })))
    next()
    expect(tile).toHaveBeenLastCalledWith('t2')
  })

  it('opens what a note is about, and reads it', async () => {
    const h = await renderBell()
    const go = vi.spyOn(h.store, 'go')
    const openPlan = vi.spyOn(h.store, 'openPlan')
    h.event('notifications', listOf([question('n3', { read: true }), note('n2', { kind: 'plan-ready', title: 'Plan ready: Paginate', run: 'k4' })]))
    let pop = await openBell()
    fireEvent.click(within(pop).getByRole('button', { name: /Which date column/ }))
    expect(h.store.selection.get()).toMatchObject({ run: 'k2', task: 'reconcile' })
    expect(go).toHaveBeenCalledWith('#/home')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())

    pop = await openBell()
    fireEvent.click(within(pop).getByRole('button', { name: /Plan ready/ }))
    expect(openPlan).toHaveBeenCalledWith('k4')
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toContainEqual({ ids: ['n2'] }))
  })

  it('leads from a harness’s update to the harnesses, and from Forge’s own to where it is brought', async () => {
    const h = await renderBell()
    const go = vi.spyOn(h.store, 'go').mockImplementation(() => {})
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const update = (id: string, harness: string) => note(id, { kind: 'harness-update', title: `${harness} 9.9 is ready`, meta: 'You have 9.8', lamp: 'hollow-green', harness, run: undefined })
    h.event('notifications', listOf([update('n6', 'forge'), update('n7', 'codex')]))
    fireEvent.click(within(await openBell()).getByRole('button', { name: /codex 9\.9 is ready/ }))
    expect(open).toHaveBeenLastCalledWith('harnesses')
    expect(go).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())
    fireEvent.click(within(await openBell()).getByRole('button', { name: /forge 9\.9 is ready/ }))
    expect(go).toHaveBeenLastCalledWith('#/settings/about?setting=updates-of-forge')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("opens the confirm dialog with a trigger's offered command, and runs nothing before", async () => {
    const prepared = { id: 'c1', kind: 'extension.act', extension: 'github', trigger: 'run.ended #12', line: 'gh pr create --head fix/login', copy: 'gh pr create --head fix/login', state: 'prepared', output: [], prepared: 1, timeout: 30 }
    const h = await renderPanel(
      <Toaster>
        <Bell />
      </Toaster>,
      { routes: { 'POST /app/notifications/read': listOf([]), 'POST /app/commands': prepared } },
    )
    const offer = { key: 'built-in:github', project: '/home/me/shop', action: 'pr-create', fields: { branch: 'fix/login' }, line: 'gh pr create --head fix/login', trigger: 'run.ended #12' }
    h.event('notifications', listOf([note('n5', { kind: 'extension', title: 'Open a pull request', meta: 'GitHub · run.ended #12 · gh pr create --head fix/login', lamp: 'hollow-amber', extension: 'github', offer, run: undefined })]))
    const pop = await openBell()
    fireEvent.click(within(pop).getByRole('button', { name: /Open a pull request.*Review the command/ }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Open a pull request?')
    expect(dialog).toHaveTextContent('GitHub offers to run this after a run ended in its project')
    await waitFor(() =>
      expect(posted(h, '/app/commands')).toEqual([
        { kind: 'extension.act', extension: 'built-in:github', project: '/home/me/shop', action: 'pr-create', fields: { branch: 'fix/login' }, trigger: 'run.ended #12' },
      ]),
    )
    expect(h.fetch.mock.calls.some(([path]) => String(path).endsWith('/run'))).toBe(false)
  })

  it('leads from an extension’s note to the page it names, about its project, or to its first one', async () => {
    const panels = [
      { id: 'main', title: 'Map', page: 'index.html', role: 'main' as const },
      { id: 'changes', title: 'Changes', page: 'changes.html', role: 'main' as const },
    ]
    const h = await renderPanel(
      <Toaster>
        <Bell />
      </Toaster>,
      { routes: { 'POST /app/notifications/read': listOf([]), '/api/projects': { projects: [{ id: 'p2', name: 'shop', root: '/src/shop', exists: true, runs: 0, live: 0 }] } } },
    )
    const map = { key: 'built-in:map', id: 'map', name: 'Map', frame: '/ext/map/KEY/', source: 'built-in', state: 'on', manifest: { forge_dash_extension: 1, id: 'map', name: 'Map', panels } }
    act(() => syncPanels([map as never]))
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const pick = vi.spyOn(h.store, 'pickProject').mockImplementation(() => {})
    const told = (over: Partial<Note>) => note('n7', { kind: 'extension', title: 'A cycle came', meta: 'Map', extension: 'map', run: undefined, ...over })
    const press = async (over: Partial<Note>) => {
      h.event('notifications', listOf([told(over)]))
      fireEvent.click(within(await openBell()).getByRole('button', { name: /A cycle came/ }))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull())
    }
    await press({ opens: { panel: 'changes', context: { run: 'k1' }, project: '/src/shop' } })
    await waitFor(() => expect(open.mock.calls).toEqual([['ext.map.changes']]))
    expect(pick).toHaveBeenCalledWith('p2')
    expect(contextOf('built-in:map', 'changes')).toEqual({ context: { run: 'k1' }, from: 'bell' })
    // A page that is gone by now, and a note that names none.
    await press({ opens: { panel: 'old' } })
    await press({})
    expect(open.mock.calls.slice(1)).toEqual([['ext.map.main'], ['ext.map.main']])
    act(() => syncPanels([]))
  })

  it('tells a note that is new while the page looks as a toast, once', async () => {
    const h = await renderBell()
    const fresh = question('n10', { at: NOW })
    h.event('notifications', listOf([fresh], ['n10']))
    expect(await screen.findByText('Which date column decides the payout day?')).toBeInTheDocument()
    const toast = document.querySelector('[data-slot=toast]')!
    expect(within(toast as HTMLElement).getByRole('button', { name: 'Show' })).toBeInTheDocument()
    // The same change again, and the list a page that subscribes later gets: nothing more.
    h.event('notifications', listOf([fresh], ['n10']))
    h.event('notifications', listOf([fresh]))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.querySelectorAll('[data-slot=toast]')).toHaveLength(1)

    // A burst shows three, then counts the rest.
    const burst = ['n11', 'n12', 'n13', 'n14', 'n15'].map((id, i) => note(id, { title: `Finished: Run ${i + 1}`, at: NOW }))
    h.event('notifications', listOf(burst, burst.map((n) => n.id)))
    expect(await screen.findByText('2 more in the bell')).toBeInTheDocument()
    expect(screen.getByText('Finished: Run 3')).toBeInTheDocument()
    expect(screen.queryByText('Finished: Run 4')).toBeNull()

    // Read in the list, a note has no toast any more.
    h.event('notifications', listOf(burst.map((n) => ({ ...n, read: true }))))
    await waitFor(() => expect(screen.queryByText('Finished: Run 3')).toBeNull())
  })

  it('says what became of what waited, and that a plan did not come', async () => {
    const h = await renderBell()
    h.event(
      'notifications',
      listOf([
        question('n4', { waiting: false, read: true }),
        note('n3', { kind: 'plan-ready', title: 'Plan ready: Paginate the search', meta: '3 tasks · shop', lamp: 'hollow-red', run: 'k4', read: true }),
        note('n2', { kind: 'plan-ready', title: 'No plan: Orders', meta: 'shop · Claude is not signed in', lamp: 'red', run: 'k5', read: true }),
      ]),
    )
    expect(rowsOf(await openBell(), 'What happened')).toEqual([
      'Which date column decides the payout day?ledger-import · Reconcile payouts · answered12m',
      'Plan ready: Paginate the search3 tasks · shop · approved1h',
      'No plan: Ordersshop · Claude is not signed in1h',
    ])
  })

  it('shows no toast for the run, the plan or the chat on the page, which says it itself, and reads its notes', async () => {
    const looks = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const h = await renderBell()
    const titles = () => [...document.querySelectorAll('[data-slot=toast]:not([data-ending-style])')].map((toast) => toast.textContent)
    act(() => h.store.go('#/runs/k1/changes'))
    const [here, there] = [note('n40', { title: 'Finished: Orders', at: NOW }), note('n41', { title: 'Finished: Prices', at: NOW, run: 'k2' })]
    h.event('notifications', listOf([here, there], ['n40', 'n41']))
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toEqual([{ ids: ['n40'] }]))
    expect(titles()).toEqual([expect.stringContaining('Finished: Prices')])

    // The plan that New run shows is one of them, and an extension's own note about the run is not.
    act(() => h.store.go('#/new/plan?plan=k3'))
    const plan = note('n42', { kind: 'plan-ready', title: 'No plan: Refunds', lamp: 'red', at: NOW, run: 'k3' })
    h.event('notifications', listOf([plan], ['n42']))
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toContainEqual({ ids: ['n42'] }))
    expect(titles().join()).not.toContain('Refunds')

    // Nor for the answer in the chat it shows.
    act(() => h.store.openChat('c1'))
    const answer = (id: string, chat: string) => note(id, { kind: 'chat', title: `Answer ready: ${chat}`, at: NOW, run: undefined, chat })
    h.event('notifications', listOf([answer('n44', 'c1'), answer('n45', 'c2')], ['n44', 'n45']))
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toContainEqual({ ids: ['n44'] }))
    expect(titles().join()).not.toContain('Answer ready: c1')
    // That of another chat leads to it.
    const toast = (await screen.findByText('Answer ready: c2')).closest<HTMLElement>('[data-slot=toast]')!
    fireEvent.click(within(toast).getByRole('button', { name: 'Show' }))
    expect(window.location.hash).toBe('#/new/chat?chat=c2')
    act(() => h.store.go('#/new/plan?plan=k3'))

    // In another window's shade the page tells it as any other does, and reads it once the person is back.
    looks.mockReturnValue(false)
    const later = note('n43', { title: 'The checks fail: Refunds', lamp: 'red', at: NOW, run: 'k3' })
    h.event('notifications', listOf([later], ['n43']))
    await waitFor(() => expect(titles().join()).toContain('The checks fail: Refunds'))
    expect(posted(h, '/app/notifications/read')).not.toContainEqual({ ids: ['n43'] })
    looks.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toContainEqual({ ids: ['n43'] }))
  })

  it('shows no toast for what waits while the list of what needs you is in sight, on Home or elsewhere', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const list = document.body.appendChild(document.createElement('div'))
    list.dataset.slot = 'needs-you'
    let top = 200
    list.getBoundingClientRect = () => ({ top, bottom: top + 300 }) as DOMRect
    try {
      const h = await renderBell()
      const titles = () => [...document.querySelectorAll('[data-slot=toast]:not([data-ending-style])')].map((toast) => toast.textContent)
      act(() => h.store.go('#/home'))
      const news = [question('n60', { at: NOW, title: 'Which key signs it?' }), note('n61', { kind: 'plan-ready', title: 'Plan ready: Refunds', at: NOW, run: 'k3', waiting: true }), note('n62', { title: 'Finished: Prices', at: NOW, run: 'k2' })]
      h.event('notifications', listOf(news, news.map((n) => n.id)))
      await waitFor(() => expect(posted(h, '/app/notifications/read')).toEqual([{ ids: ['n60', 'n61'] }]))
      expect(titles()).toEqual([expect.stringContaining('Finished: Prices')]) // the list does not have that one
      // Scrolled away, it says nothing.
      top = -400
      h.event('notifications', listOf([question('n63', { at: NOW, title: 'Which date counts?' })], ['n63']))
      await waitFor(() => expect(titles().join()).toContain('Which date counts?'))
      expect(posted(h, '/app/notifications/read')).toHaveLength(1)
    } finally {
      list.remove()
    }
  })

  it('leaves a plan that was taken off the list among what happened', async () => {
    const h = await renderBell({ 'needs.aside': { k3: NOW / 1000 } })
    h.send('runs', { runs: [runSummary({ key: 'k3', goal: 'Refunds', approval: 'waiting', updated: NOW / 1000, counts: { PENDING: 1 }, task_statuses: [] })] })
    h.event('notifications', listOf([note('n70', { kind: 'plan-ready', title: 'Plan ready: Refunds', meta: '1 task · shop', lamp: 'hollow-red', run: 'k3', waiting: true, read: true })]))
    const pop = await openBell()
    expect(within(pop).queryByRole('list', { name: 'Needs you' })).toBeNull()
    expect(rowsOf(pop, 'What happened')).toEqual(['Plan ready: Refunds1 task · shop1h'])
  })

  it('has one toast for a terminal, with what it says now, which goes once the person looked', async () => {
    const h = await renderBell()
    const said = (id: string, over: Partial<Note>) => note(id, { kind: 'terminal', terminal: 't5', run: undefined, meta: 'shop', at: NOW, waiting: true, ...over })
    h.event('notifications', listOf([said('n30', { title: 'claude waits for you' })], ['n30']))
    expect(await screen.findByText('claude waits for you')).toBeInTheDocument()
    h.event('notifications', listOf([said('n31', { title: 'claude asks you something' })], ['n31']))
    expect(await screen.findByText('claude asks you something')).toBeInTheDocument()
    expect(screen.queryByText('claude waits for you')).toBeNull()
    expect(document.querySelectorAll('[data-slot=toast]')).toHaveLength(1)
    // They went there: the app forgets a note that it waits.
    h.event('notifications', listOf([]))
    await waitFor(() => expect(document.querySelectorAll('[data-slot=toast]:not([data-ending-style])')).toHaveLength(0))
  })

  it('shows no system notification before the user allowed them', async () => {
    const shown: { title: string; options?: NotificationOptions }[] = []
    class FakeNotification {
      static permission: NotificationPermission = 'default'
      static requestPermission = vi.fn(async () => {
        FakeNotification.permission = 'granted'
        return 'granted' as NotificationPermission
      })
      onclick: (() => void) | null = null
      constructor(title: string, options?: NotificationOptions) {
        shown.push({ title, options })
      }
      close() {}
    }
    vi.stubGlobal('Notification', FakeNotification)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const h = await renderBell()

    h.event('notifications', listOf([note('n20', { at: NOW })], ['n20']))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(shown).toHaveLength(0)
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled()
    expect(document.querySelectorAll('[data-slot=toast]')).toHaveLength(0) // nobody looks

    const pop = await openBell()
    const tick = within(pop).getByRole('checkbox', { name: 'Also as system notifications' })
    expect(tick).not.toBeChecked()
    fireEvent.click(tick)
    await waitFor(() => expect(tick).toBeChecked())
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1)
    expect(h.prefs.get('notifications.system')).toBe(true)

    h.event('notifications', listOf([note('n21', { title: 'Finished: Paginate the product search', meta: 'catalog-service', at: NOW })], ['n21']))
    await waitFor(() => expect(shown).toHaveLength(1))
    expect(shown[0]).toEqual({ title: 'Finished: Paginate the product search', options: { body: 'catalog-service', tag: 'n21', icon: '/favicon.svg' } })
  })

  it('has the app’s own window show them, take each back once it is read or answered, and hears of a press', async () => {
    const own = appWindow('darwin', { notes: 'granted' })
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const h = await renderBell({ [SYSTEM_KEY]: true })
    const done = note('n51', { title: 'Finished: Paginate the product search', meta: 'catalog-service', at: NOW })
    h.event('notifications', listOf([done, question('n50')], ['n50', 'n51']))
    expect(own.said('forge:notes:')).toEqual([
      noteWord({ show: { id: 'n51', title: 'Finished: Paginate the product search', body: 'catalog-service' } }),
      noteWord({ show: { id: 'n50', title: 'Which date column decides the payout day?', body: 'ledger-import · Reconcile payouts' } }),
    ])

    const openRun = vi.spyOn(h.store, 'openRun').mockImplementation(() => {})
    own.asks({ kind: 'note', id: 'n51' })
    expect(openRun).toHaveBeenCalledWith('k1', undefined, undefined)
    expect(posted(h, '/app/notifications/read')).toEqual([{ ids: ['n51'] }])
    own.asks({ kind: 'note', id: 'n49' }) // one that the app has forgotten
    expect(openRun).toHaveBeenCalledTimes(1)

    h.event('notifications', listOf([{ ...done, read: true }, question('n50')]))
    expect(own.said('forge:notes:')).toEqual([noteWord({ gone: ['n51'] })])
    h.event('notifications', listOf([{ ...done, read: true }, question('n50', { waiting: false })])) // unread, and answered elsewhere
    expect(own.said('forge:notes:')).toEqual([noteWord({ gone: ['n50'] })])
  })

  it('does not offer system notifications where the browser blocks them: Settings says why', async () => {
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'denied'
        static requestPermission = vi.fn()
      },
    )
    const h = await renderBell()
    h.event('notifications', listOf([]))
    const pop = await openBell()
    expect(within(pop).queryByRole('checkbox')).toBeNull()
    expect(within(pop).getByText('Nothing yet. Runs and terminals are watched while the app is open.')).toBeInTheDocument()
    const go = vi.spyOn(h.store, 'go').mockImplementation(() => {})
    fireEvent.click(within(pop).getByRole('button', { name: 'What the bell tells you' }))
    expect(go).toHaveBeenCalledWith('#/settings/notifications')
  })
})
