// Terminals views (Z21): the page's tabs, each an arrangement of its own; the six tilings with Undo;
// the session sidebar (in this view, other sessions, ended today) and sessions dragged onto a view.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo, TerminalList } from '@/lib/terminals'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { Sidebar } from './Sidebar'
import { copyName, freeName, gridOrder, slotsOf, viewId, viewNameProblem, viewsOf, VIEWS_KEY } from './terminal-views'
import { tileId } from './tiles'

let mounted: Mounted | undefined
afterEach(() => {
  cleanup()
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function info(id: string, more: Partial<TerminalInfo> = {}): TerminalInfo {
  return {
    id,
    title: `shell ${id}`,
    command: ['/bin/zsh'],
    dir: '/home/me/code/api',
    opener: 'you',
    cols: 80,
    rows: 24,
    pid: 100,
    started: new Date().toISOString(),
    running: true,
    attached: 1,
    ...more,
  }
}

const VIEWS = [
  { id: 'scratch', name: 'Scratch' },
  { id: 'deploys', name: 'Deploys' },
]

describe('the views setting', () => {
  it('reads the views it keeps, else the one default view', () => {
    expect(viewsOf(undefined)).toEqual([{ id: 'scratch', name: 'Scratch' }])
    expect(viewsOf([])).toEqual([{ id: 'scratch', name: 'Scratch' }])
    expect(viewsOf([{ id: 'Bad Id', name: 'x' }, { id: 'ok', name: ' ' }, { id: 'a', name: 'A' }, { id: 'a', name: 'Again' }])).toEqual([{ id: 'a', name: 'A' }])
  })

  it('makes ids from names, names copies, and says what is wrong with a name', () => {
    expect(viewId('Auth run', VIEWS)).toBe('auth-run')
    expect(viewId('Deploys', VIEWS)).toBe('deploys-2')
    expect(viewId('!!!', VIEWS)).toBe('view')
    expect(copyName('Deploys', VIEWS)).toBe('Deploys copy')
    expect(copyName('Deploys', [...VIEWS, { id: 'x', name: 'Deploys copy' }])).toBe('Deploys copy 2')
    expect(viewNameProblem(' ', VIEWS)).toBe('A view needs a name.')
    expect(viewNameProblem('deploys', VIEWS)).toBe('Another view has that name.')
    expect(viewNameProblem('Deploys', VIEWS, 'deploys')).toBeNull()
    expect(viewNameProblem('x'.repeat(41), VIEWS)).toMatch(/40 characters/)
    // Cut at 32 characters, an id does not end in the dash between two words.
    expect(viewId('Rate limits for the search endpoint', VIEWS)).toBe('rate-limits-for-the-search-endpo')
    expect(viewId('Rate limits for the search page, the index', VIEWS)).toBe('rate-limits-for-the-search-page')
  })

  it('names copies of a view whose name is as long as a name may be', () => {
    const long = 'Add auth: middleware and the token model' // 40 characters
    expect(long).toHaveLength(40)
    // Each copy's end stays whole and the name is cut, after a word: a cut end would make every copy the same name,
    // and the search for a free one would never end.
    const views = [{ id: 'auth', name: long }]
    const names: string[] = []
    for (let i = 0; i < 12; i++) {
      const name = copyName(long, views)
      names.push(name)
      views.push({ id: `copy-${i}`, name })
    }
    expect(names.slice(0, 2)).toEqual(['Add auth: middleware and the token… copy', 'Add auth: middleware and the… copy 2'])
    expect(names.at(-1)).toBe('Add auth: middleware and the… copy 12')
    expect(new Set(names).size).toBe(12)
    for (const name of names) expect(name.length).toBeLessThanOrEqual(40)
  })

  it('takes a run’s goal for a name, cut after a whole word', () => {
    expect(freeName('Add retry with exponential backoff to the exporter', [])).toBe('Add retry with exponential backoff to…')
    expect(freeName('Reconcile payouts, invoices, refunds and credit notes', [])).toBe('Reconcile payouts, invoices, refunds…')
    expect(freeName('a'.repeat(60), [])).toBe(`${'a'.repeat(39)}…`)
    expect(freeName('Export invoices', [])).toBe('Export invoices')
  })

  it('shares tiles among a preset’s slots in their order', () => {
    expect(slotsOf(5, 2)).toEqual([0, 0, 0, 1, 1])
    expect(slotsOf(3, 4)).toEqual([0, 1, 2])
    expect(slotsOf(6, 1)).toEqual([0, 0, 0, 0, 0, 0])
    expect(slotsOf(4, 4)).toEqual([0, 1, 2, 3])
  })
})

describe('views', () => {
  it('shows the first view at the bare address, and each view keeps its own tiles', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: VIEWS }, [], '#/terminals')
    const m = mounted
    expect(window.location.hash).toBe('#/terminals/scratch')
    m.store.openTile(info('t1'))
    m.store.go('#/terminals/deploys')
    expect(m.store.terminalView()?.name).toBe('Deploys')
    expect(m.api.panels).toHaveLength(0)
    m.store.openTile(info('t2'))
    m.store.go('#/terminals/scratch')
    expect(m.api.panels.map((p) => p.id)).toEqual([tileId('t1')])
    expect(m.store.viewHolding('t2')?.id).toBe('deploys')
    expect(m.store.viewHolding('t1')).toBeNull() // the view shown holds it: no other view
  })

  it('goes to the first view from a view that is gone', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: VIEWS }, [], '#/terminals/nope')
    expect(window.location.hash).toBe('#/terminals/scratch')
  })

  it('makes, renames, duplicates and deletes views; the last one stays', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    m.store.openTile(info('t2'))
    const id = m.store.addTerminalView('Auth run')
    expect(id).toBe('auth-run')
    expect(window.location.hash).toBe('#/terminals/auth-run')
    m.store.renameTerminalView('auth-run', 'Auth')
    expect(m.store.terminalViews().map((v) => v.name)).toEqual(['Scratch', 'Auth'])

    m.store.go('#/terminals/scratch')
    const copy = m.store.duplicateTerminalView('scratch')
    expect(copy).toBe('scratch-copy')
    expect(m.store.terminalViews().map((v) => v.name)).toEqual(['Scratch', 'Scratch copy', 'Auth'])
    expect(window.location.hash).toBe('#/terminals/scratch-copy')
    expect(m.api.panels.map((p) => p.id).sort()).toEqual([tileId('t1'), tileId('t2')])

    m.store.deleteTerminalView('scratch-copy')
    expect(window.location.hash).toBe('#/terminals/auth-run')
    expect(m.saved.has('page.terminals.scratch-copy')).toBe(false)
    m.store.deleteTerminalView('auth-run')
    m.store.deleteTerminalView('scratch')
    expect(m.store.terminalViews().map((v) => v.id)).toEqual(['scratch'])
  })

  it('leaves nothing of a deleted view to a new one of the same name', async () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.addTerminalView('Auth run')
    await settled()
    m.store.openTile(info('t1'))
    await settled()
    expect(m.store.undoLabel()).toBe('Added shell t1')
    m.store.setLocked(true)
    m.store.deleteTerminalView('auth-run')
    expect(m.store.lockedKeys()).toEqual([])
    expect(m.store.addTerminalView('Auth run')).toBe('auth-run')
    expect(m.store.locked()).toBe(false)
    expect(m.api.panels).toHaveLength(0)
    expect(m.store.canUndo()).toBe(false)
  })
})

describe('tilings', () => {
  const open = (m: Mounted, n: number) => {
    for (let i = 1; i <= n; i++) m.store.openTile(info(`t${i}`), { focus: false })
  }
  const shape = (m: Mounted) => gridOrder(m.api).map((g) => g.panels.map((p) => p.id.replace('terminal:', '')).join(' '))

  it('lays the tiles out in their order, each a change of the page', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    open(m, 5)
    const [a, b, c, d, e] = shape(m)
    act(() => m.store.tileAs('columns'))
    expect(shape(m)).toEqual([`${a} ${b} ${c}`, `${d} ${e}`])
    const [left, right] = gridOrder(m.api)
    expect(Math.abs(left.width - right.width)).toBeLessThan(12)
    expect(m.store.undoLabel()).toBe('Tiled: two columns')
    expect(m.store.isChanged()).toBe(true)

    act(() => m.store.tileAs('grid'))
    expect(shape(m)).toEqual([`${a} ${b}`, c, d, e])
    act(() => m.store.tileAs('one'))
    expect(shape(m)).toEqual([[a, b, c, d, e].join(' ')])
    act(() => m.store.tileAs('three'))
    expect(shape(m)).toEqual([`${a} ${b}`, `${c} ${d}`, e])
    const widths = gridOrder(m.api).map((g) => g.width)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(12)
    act(() => m.store.tileAs('main'))
    expect(shape(m)).toEqual([`${a} ${b}`, `${c} ${d}`, e])
    expect(gridOrder(m.api)[0].width).toBeGreaterThan(gridOrder(m.api)[1].width)
    act(() => m.store.tileAs('rows'))
    expect(shape(m)).toEqual([`${a} ${b} ${c}`, `${d} ${e}`])
    expect(gridOrder(m.api)[0].height).toBeLessThan(500)
  })

  it('takes a session dropped on a tile beside it, or as its tab', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    const group = m.api.getPanel(tileId('t1'))!.group
    m.store.dropSession(info('t2'), group, 'bottom')
    expect(gridOrder(m.api)).toHaveLength(2)
    m.store.dropSession(info('t3'), group, 'center')
    expect(m.api.getPanel(tileId('t3'))!.group.id).toBe(group.id)
    // One the view shows moves there.
    m.store.dropSession(info('t3'), m.api.getPanel(tileId('t2'))!.group, 'center')
    expect(m.api.getPanel(tileId('t3'))!.group.id).toBe(m.api.getPanel(tileId('t2'))!.group.id)
  })

  it('takes one dropped on an edge of the page along the whole of that edge', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    // On an empty page any place is the page's.
    m.store.dropSession(info('t1'), undefined, 'left')
    expect(gridOrder(m.api)).toHaveLength(1)
    m.store.dropSession(info('t2'), m.api.getPanel(tileId('t1'))!.group, 'bottom')
    m.store.dropSession(info('t3'), undefined, 'left')
    expect(gridOrder(m.api).map((group) => group.activePanel?.id)).toEqual(['t3', 't1', 't2'].map(tileId))
    const [along, upper, lower] = gridOrder(m.api)
    expect(along.height).toBeGreaterThan(upper.height + lower.height - 2)
    // One that shows already goes there too, and one alone on its page is along every edge as it is.
    m.store.dropSession(info('t2'), undefined, 'top')
    expect(gridOrder(m.api).map((group) => group.activePanel?.id)).toEqual(['t2', 't3', 't1'].map(tileId))
    for (const id of ['t1', 't3']) m.api.getPanel(tileId(id))!.api.close()
    const group = m.api.getPanel(tileId('t2'))!.group.id
    m.store.dropSession(info('t2'), undefined, 'right')
    expect(gridOrder(m.api).map(({ id }) => id)).toEqual([group])
  })
})

// renderTerminals draws the sidebar and the page header on the Terminals page, with the app's terminals.
async function renderTerminals(sessions: TerminalInfo[], values: Record<string, unknown> = {}) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] }, 'POST /app/terminals': info('t9') })
  mounted = mountWorkbench(values, [], '#/terminals')
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Sidebar />
        <PageHeader />
      </WorkbenchProvider>
    </Providers>,
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  const send = (value: TerminalList) => act(() => ws.deliver({ type: 'event', topic: 'terminals', data: value }))
  send({ sessions, max: 16, read_only: false })
  return { m, send }
}

describe('the session sidebar', () => {
  it('lists this view’s tiles, the other sessions and those that ended today', async () => {
    const sessions = [info('t1', { title: 'zsh' }), info('t2', { title: 'claude', harness: 'claude' }), info('t3', { title: 'deploy' }), info('t4', { title: 'old', running: false, exit_code: 0, ended: new Date().toISOString() })]
    const { m, send } = await renderTerminals(sessions, { [VIEWS_KEY]: VIEWS, 'page.terminals.deploys': { grid: { root: { type: 'branch', data: [] }, width: 0, height: 0, orientation: 'HORIZONTAL' }, panels: { [tileId('t3')]: { id: tileId('t3') } } } })
    act(() => {
      m.store.openTile(sessions[0])
    })
    const side = screen.getByRole('complementary', { name: 'Terminals sidebar' })
    const group = (name: string) => within(within(side).getByRole('group', { name })).getAllByRole('link').map((a) => a.textContent?.trim())
    expect(group('In this view')).toEqual(['zsh api'])
    expect(group('Other sessions')).toEqual(['claude api', 'deploy api · in Deploys'])
    expect(group('Ended today')).toEqual(['old api exit 0'])
    // What a program says it is doing takes the folder's place, and is found by its words.
    send({ sessions: sessions.map((s) => (s.id === 't2' ? { ...s, said: 'Fix the login tests' } : s)), max: 16, read_only: false })
    expect(group('Other sessions')[0]).toBe('claude Fix the login tests')

    // A session no view holds: a tile here. One another view holds: that view.
    await userEvent.click(within(side).getByRole('link', { name: /claude/ }))
    expect(m.api.getPanel(tileId('t2'))).toBeDefined()
    await userEvent.click(within(side).getByRole('link', { name: /deploy/ }))
    expect(window.location.hash).toBe('#/terminals/deploys')
  })

  it('says how long a terminal has been at work or waits for the person, and marks one that has something to say', async () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    await renderTerminals([
      info('s1', { title: 'claude', harness: 'claude', said: 'Fix the login tests', turn: 'work', turn_since: ago(3) }),
      info('s2', { title: 'claude', harness: 'claude', nth: 2, turn: 'you', turn_since: ago(12), unseen: true }),
      info('s3', { title: 'zsh' }),
    ])
    const rows = within(screen.getByRole('group', { name: 'Other sessions' })).getAllByRole('link')
    expect(rows.map((row) => row.textContent?.trim())).toEqual(['claude Fix the login tests 3m', 'claude 2 api 12m', 'zsh api'])
    expect(rows.map((row) => within(row).getByRole('img').getAttribute('aria-label'))).toEqual(['at work', 'waits for you', 'open'])
  })

  it('has a menu for each session: rename it, end it, take it off the view or the list', async () => {
    const { m } = await renderTerminals([info('m1', { title: 'zsh' }), info('m2', { title: 'bash', runs: 'make' }), info('m3', { title: 'old', running: false, exit_code: 1, ended: new Date().toISOString() })])
    act(() => {
      m.store.openTile('m1', { focus: false })
    })
    const menu = async (name: RegExp) => {
      fireEvent.contextMenu(screen.getByRole('link', { name }))
      const popup = await screen.findByRole('menu')
      return within(popup).getAllByRole('menuitem').map((entry) => entry.textContent)
    }
    expect(await menu(/zsh/)).toEqual(['Take it off this view', 'Rename…', 'End the terminal'])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Take it off this view' }))
    expect(m.api.getPanel(tileId('m1'))).toBeUndefined()
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(await menu(/make/)).toEqual(['Rename…', 'End the terminal…'])
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(await menu(/old/)).toEqual(['Rename…', 'Take it off the list'])
  })

  it('has New terminal, which opens the launcher', async () => {
    await renderTerminals([])
    const side = screen.getByRole('complementary', { name: 'Terminals sidebar' })
    expect(within(side).getByText('No tile yet.')).toBeInTheDocument()
    await userEvent.click(within(side).getByRole('button', { name: 'New terminal' }))
    expect(await screen.findByRole('form', { name: 'Open a terminal' })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'New terminal' })).toBeInTheDocument()
  })
})

describe('the views row', () => {
  it('has the views as tabs, New view, the view’s menu, and the tilings', async () => {
    const { m } = await renderTerminals([info('t1')], { [VIEWS_KEY]: VIEWS })
    const tabs = screen.getByRole('tablist', { name: 'Views' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Scratch', 'Deploys'])
    expect(within(tabs).getByRole('tab', { name: 'Scratch' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('navigation', { name: 'Where you are' })).toHaveTextContent('Scratch')
    // No tile: the tilings wait.
    expect(screen.getByRole('button', { name: 'Two columns' })).toBeDisabled()
    act(() => {
      m.store.openTile(info('t1'))
      m.store.openTile(info('t2'))
    })
    await userEvent.click(screen.getByRole('button', { name: 'Two rows' }))
    expect(gridOrder(m.api)).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'One tile' }))
    expect(gridOrder(m.api)).toHaveLength(1)

    await userEvent.click(within(tabs).getByRole('tab', { name: 'Deploys' }))
    expect(window.location.hash).toBe('#/terminals/deploys')

    // The keys are in the name from the start, and again when it will not do: what is typed next replaces it.
    await userEvent.click(screen.getByRole('button', { name: 'New view' }))
    const ask = await screen.findByRole('alertdialog', { name: 'New view' })
    const name = within(ask).getByLabelText('Name')
    await waitFor(() => expect(name).toHaveFocus())
    await userEvent.click(within(ask).getByRole('button', { name: 'Make the view' }))
    expect(within(ask).getByText('A view needs a name.')).toBeInTheDocument()
    expect(name).toHaveFocus()
    await userEvent.keyboard('deploys')
    await userEvent.click(within(ask).getByRole('button', { name: 'Make the view' }))
    expect(name).toHaveAccessibleDescription('Another view has that name.')
    await userEvent.keyboard('Auth run{Enter}')
    await waitFor(() => expect(window.location.hash).toBe('#/terminals/auth-run'))
    expect(within(screen.getByRole('tablist', { name: 'Views' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Scratch', 'Deploys', 'Auth run'])

    await userEvent.click(screen.getByRole('button', { name: 'More for the view Auth run' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete…' }))
    const del = await screen.findByRole('alertdialog', { name: 'Delete the view Auth run?' })
    await userEvent.click(within(del).getByRole('button', { name: 'Delete the view' }))
    await waitFor(() => expect(window.location.hash).toBe('#/terminals/deploys'))
  })

  it('renames a view by a double click on its tab, and has its menu at a right click', async () => {
    await renderTerminals([], { [VIEWS_KEY]: VIEWS })
    const names = () => within(screen.getByRole('tablist', { name: 'Views' })).getAllByRole('tab').map((t) => t.textContent)
    const choose = async (view: string, entry: string) => {
      fireEvent.contextMenu(screen.getByRole('tab', { name: view }))
      await userEvent.click(await screen.findByRole('menuitem', { name: entry }))
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    }
    await choose('Deploys', 'Move left')
    expect(names()).toEqual(['Deploys', 'Scratch'])
    expect(window.location.hash).toBe('#/terminals/scratch') // the view shown stays
    fireEvent.contextMenu(screen.getByRole('tab', { name: 'Deploys' }))
    expect(await screen.findByRole('menuitem', { name: 'Move left' })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    await choose('Deploys', 'Move right')
    expect(names()).toEqual(['Scratch', 'Deploys'])

    await userEvent.dblClick(screen.getByRole('tab', { name: 'Deploys' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Rename Deploys' })
    await waitFor(() => expect(within(ask).getByLabelText('Name')).toHaveFocus())
    await userEvent.keyboard('Releases{Enter}')
    await waitFor(() => expect(names()).toEqual(['Scratch', 'Releases']))
  })
})
