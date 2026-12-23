// The bell (board 21): the list of what needs the user or ended, read once opened; what a note opens;
// a toast for a note that is new while the page looks, told once; and no system notification before
// the user ticked them on and the browser allowed them.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { syncPanels } from '@/lib/extensions'
import type { Note, NoteList } from '@/lib/notifications'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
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
    title: 'Remove the legacy XML exporter finished',
    meta: 'catalog-service · 2 tasks merged · final review passed',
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

async function renderBell(): Promise<PanelHarness> {
  return renderPanel(
    <Toaster>
      <Bell />
    </Toaster>,
    { routes: { 'POST /app/notifications/read': listOf([]), 'POST /app/notifications/clear': listOf([]) } },
  )
}

function posted(h: PanelHarness, path: string): unknown[] {
  return h.fetch.mock.calls.filter(([p, init]) => p === path && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

async function openBell() {
  fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }))
  return await screen.findByRole('dialog', { name: 'Notifications' })
}

describe('the bell', () => {
  it("shows board 21's list, newest first, and reads it once opened", async () => {
    document.title = 'forge'
    const h = await renderBell()
    h.event(
      'notifications',
      listOf([
        question('n3'),
        note('n2', { kind: 'plan-ready', title: 'Plan ready: Paginate the product search', meta: '6 tasks · catalog-service', lamp: 'off', at: NOW - 41 * MINUTE }),
        note('n1', { read: true }),
      ]),
    )
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument()
    expect(document.title).toBe('(2) forge')
    const pop = await openBell()
    const rows = within(within(pop).getByRole('list', { name: 'All notifications' })).getAllByRole('button')
    expect(rows.map((row) => row.textContent)).toEqual([
      'Unread: Which date column decides the payout day?ledger-import · Reconcile payouts12m',
      'Unread: Plan ready: Paginate the product search6 tasks · catalog-service41m',
      'Remove the legacy XML exporter finishedcatalog-service · 2 tasks merged · final review passed1h',
    ])
    await waitFor(() => expect(posted(h, '/app/notifications/read')).toEqual([{ all: true }]))

    fireEvent.click(within(pop).getByRole('button', { name: 'Needs you 1' }))
    const needs = within(pop).getByRole('list', { name: 'What needs you' })
    expect(within(needs).getAllByRole('button')).toHaveLength(1)

    // Once read, the list says so: the count goes, and so does the tab title's.
    h.event('notifications', listOf([question('n3', { read: true }), note('n1', { read: true })]))
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    expect(document.title).toBe('forge')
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
    const burst = ['n11', 'n12', 'n13', 'n14', 'n15'].map((id, i) => note(id, { title: `Run ${i + 1} finished`, at: NOW }))
    h.event('notifications', listOf(burst, burst.map((n) => n.id)))
    expect(await screen.findByText('2 more in the bell')).toBeInTheDocument()
    expect(screen.getByText('Run 3 finished')).toBeInTheDocument()
    expect(screen.queryByText('Run 4 finished')).toBeNull()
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

    h.event('notifications', listOf([note('n21', { title: 'Paginate the product search finished', meta: 'catalog-service', at: NOW })], ['n21']))
    await waitFor(() => expect(shown).toHaveLength(1))
    expect(shown[0]).toEqual({ title: 'Paginate the product search finished', options: { body: 'catalog-service', tag: 'n21', icon: '/favicon.svg' } })
  })

  it('says when the browser blocks system notifications', async () => {
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'denied'
        static requestPermission = vi.fn()
      },
    )
    await renderBell()
    const pop = await openBell()
    expect(within(pop).getByRole('checkbox', { name: 'Also as system notifications' })).toBeDisabled()
    expect(within(pop).getByText(/The browser blocks them for this page/)).toBeInTheDocument()
    expect(within(pop).getByText('Nothing yet. Runs are watched while the app is open.')).toBeInTheDocument()
  })
})
