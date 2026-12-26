// The shell around a real workbench (Z4 to Z7): the area bar, the sidebar, the page header and the status
// bar; the names and tooltips of their controls.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStatus } from '@/lib/api'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { AppMenu } from './AppMenu'
import { AreaBar } from './AreaBar'
import { BAR_TILE } from './bar-tile'
import { WorkbenchProvider } from './context'
import { KeyboardMap } from './KeysSheet'
import { PageHeader } from './PageHeader'
import { Sidebar } from './Sidebar'
import { StatusBar } from './StatusBar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderShell(values: Record<string, unknown> = {}, status?: AppStatus, hash = '', projects: unknown[] = []) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects } })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <AreaBar waiting={2} />
        <Sidebar />
        <PageHeader />
        <StatusBar connection="open" status={status} working={1} />
        <AppMenu />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

const bar = () => screen.getByRole('navigation', { name: 'Areas' })
const tile = (name: string) => within(bar()).getByRole('link', { name })

describe('the area bar', () => {
  it('has New run, the seven areas and Settings, and marks the one open', () => {
    renderShell()
    const names = within(bar())
      .getAllByRole('link')
      .map((a) => a.getAttribute('aria-label'))
    expect(names).toEqual(['Forge, home', 'New run', 'Home, 2 waiting', 'Runs', 'Projects', 'Terminals', 'Library', 'Extensions', 'Workspaces', 'Settings'])
    expect(tile('Home, 2 waiting')).toHaveAttribute('aria-current', 'page')
    expect(tile('Runs')).not.toHaveAttribute('aria-current')
  })

  it('says on Terminals how many of them wait for you', () => {
    renderShell()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    const terminal = (id: string, over: object) => ({ id, title: 'claude', command: ['claude'], dir: '/src', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0, ...over })
    act(() => ws.deliver({ type: 'event', topic: 'terminals', data: { sessions: [terminal('a', { turn: 'asks' }), terminal('b', { turn: 'you', unseen: true }), terminal('c', { turn: 'work' })], max: 16, read_only: false } }))
    expect(tile('Terminals, 2 waiting')).toBeInTheDocument()
  })

  it('goes to an area on a click, and follows one gone to by key', async () => {
    const m = renderShell()
    await userEvent.click(tile('Library'))
    expect(window.location.hash).toBe('#/library/models')
    expect(tile('Library')).toHaveAttribute('aria-current', 'page')
    act(() => m.store.run({ kind: 'area', index: 1 }))
    expect(tile('Runs')).toHaveAttribute('aria-current', 'page')
  })

  it('scrolls to the open area in a low window, where New run, the notifications and Settings stay', async () => {
    const seen: (string | null)[] = []
    // In Chrome it answers with a promise, which is no way to leave an effect.
    Element.prototype.scrollIntoView = async function (this: Element) {
      if (bar().contains(this)) seen.push(this.getAttribute('aria-label'))
    } as unknown as Element['scrollIntoView']
    try {
      const m = renderShell()
      act(() => m.store.run({ kind: 'area', index: 4 }))
      expect(seen.at(-1)).toBe('Library')
      await userEvent.click(tile('Runs'))
      expect(seen.at(-1)).toBe('Runs')
      const scrolls = tile('Library').closest('.overflow-y-auto')!
      expect(scrolls).toContainElement(tile('Workspaces'))
      for (const name of ['New run', 'Settings']) expect(scrolls).not.toContainElement(tile(name))
      expect(scrolls).not.toContainElement(within(bar()).getByRole('button', { name: 'Notifications' }))
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('marks the open area with a filled tile and a ring, never a coloured edge', () => {
    expect(BAR_TILE).toMatch(/data-current:tile-raised/)
    expect(BAR_TILE).not.toMatch(/inset_[1-9]px_0_0|border-l/)
  })

  it('shows names under the icons only once the user turns them on', () => {
    const m = renderShell()
    expect(bar()).not.toHaveAttribute('data-labels')
    expect(bar()).toHaveClass('w-12')
    act(() => m.store.setBarLabels(true))
    expect(bar()).toHaveAttribute('data-labels', 'true')
    expect(bar()).toHaveClass('w-16')
    expect(tile('Runs')).toHaveTextContent('Runs')
  })

  it('moves between its tiles with the arrow keys', async () => {
    renderShell()
    tile('Runs').focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(tile('Projects')).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    expect(tile('Home, 2 waiting')).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{ArrowUp}') // past New run, round to the last
    expect(tile('Settings')).toHaveFocus()
  })

  it('is one stop of the Tab key, at the open area', async () => {
    const m = renderShell({}, undefined, '#/library/models')
    const stops = () => [...within(bar()).getAllByRole('link'), ...within(bar()).getAllByRole('button')].filter((key) => key.tabIndex === 0)
    expect(stops()).toEqual([tile('Library')])
    act(() => m.store.goArea('runs'))
    await waitFor(() => expect(stops()).toEqual([tile('Runs')]))
  })

  it('names each area and its key in a tooltip', async () => {
    renderShell()
    await userEvent.hover(tile('Runs'))
    await waitFor(() => expect(document.querySelector('[data-slot=tooltip-content]')).toHaveTextContent(/Runs\s*Alt Shift 2/))
  })
})

describe('the sidebar', () => {
  it('lists the open area’s items and marks the one shown', async () => {
    const m = renderShell()
    act(() => m.store.go('#/library/skills'))
    const side = screen.getByRole('complementary', { name: 'Library sidebar' })
    const skills = within(side).getByRole('group', { name: 'Skills' })
    expect(within(skills).getByRole('link', { current: 'page' })).toHaveTextContent('Installed')
    await userEvent.click(within(skills).getByRole('link', { name: 'Marketplace' }))
    expect(window.location.hash).toBe('#/library/skills/marketplace')
    expect(within(skills).getByRole('link', { current: 'page' })).toHaveTextContent('Marketplace')
  })

  it('is gone through like a tree: one stop, Left to the head of a group and to fold it, Right to open it', async () => {
    renderShell({}, undefined, '#/library/skills/marketplace')
    const side = screen.getByRole('complementary', { name: 'Library sidebar' })
    const skills = within(side).getByRole('group', { name: 'Skills' })
    const installed = () => within(skills).queryByRole('link', { name: 'Installed' })
    within(side).getByRole('searchbox', { name: 'Filter library' }).focus()
    await userEvent.tab()
    expect(within(skills).getByRole('link', { name: 'Marketplace' })).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    expect(installed()).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    const head = within(skills).getByRole('button', { name: 'Skills' })
    expect(head).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}') // open already
    expect(head).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowLeft}')
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(installed()).toBeNull()
    await userEvent.keyboard('{ArrowRight}{ArrowDown}')
    expect(installed()).toHaveFocus()
    await userEvent.tab()
    expect(within(side).getByRole('separator', { name: 'Sidebar width' })).toHaveFocus()
  })

  it('shows the row of what is open in a folded group too, and folds each list for itself', async () => {
    const m = renderShell({ 'sidebar.folds': { 'library/skills': true, 'settings.more': true } }, undefined, '#/library/skills/marketplace')
    const rows = (group: string) => within(screen.getByRole('group', { name: group })).queryAllByRole('link').map((row) => row.textContent?.trim())
    expect(screen.getByRole('button', { name: 'Skills' })).toHaveAttribute('aria-expanded', 'false')
    expect(rows('Skills')).toEqual(['Marketplace'])
    act(() => m.store.go('#/library/models'))
    expect(rows('Skills')).toEqual([])
    act(() => m.store.go('#/settings/storage'))
    expect(rows('forge and storage')).toEqual(['Storage'])
    await userEvent.click(screen.getByRole('button', { name: 'forge and storage' }))
    expect(rows('forge and storage')).toEqual(['forge configuration', 'Harness defaults', 'Storage'])
  })

  it('looks into the folded groups too, and a head folds what was found there for these words only', async () => {
    renderShell({ 'sidebar.folds': { 'library/skills': true, 'library/harnesses': true } }, undefined, '#/library/models')
    const side = screen.getByRole('complementary', { name: 'Library sidebar' })
    const filter = within(side).getByRole('searchbox', { name: 'Filter library' })
    const found = () => within(side).queryAllByRole('link', { name: 'Marketplace' }).length
    expect(found()).toBe(0)
    await userEvent.type(filter, 'market')
    expect(found()).toBe(2)
    await userEvent.click(within(side).getByRole('button', { name: 'Skills' }))
    expect(found()).toBe(1)
    await userEvent.type(filter, 'p')
    expect(found()).toBe(2)
    await userEvent.clear(filter)
    expect(found()).toBe(0)
  })

  it('brings what was opened elsewhere into sight, and stays where one has scrolled it since', () => {
    const came = vi.fn()
    Element.prototype.scrollIntoView = function (this: Element) {
      came(this.textContent?.trim())
    }
    try {
      const m = renderShell({}, undefined, '#/library/models')
      came.mockClear()
      act(() => m.store.go('#/library/harnesses/history'))
      expect(came).toHaveBeenLastCalledWith('History')
      const list = screen.getByRole('navigation', { name: 'Library: items' }).parentElement!
      list.scrollTop = 40
      fireEvent.scroll(list)
      came.mockClear()
      act(() => m.store.go('#/home'))
      act(() => m.store.go('#/library/harnesses/history'))
      expect(came).not.toHaveBeenCalledWith('History')
      expect(screen.getByRole('navigation', { name: 'Library: items' }).parentElement!.scrollTop).toBe(40)
      act(() => m.store.go('#/library/agents'))
      expect(came).toHaveBeenLastCalledWith('Agents')
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('lists the newest runs that have ended, and the one that is open, however old it is', () => {
    const ended = Array.from({ length: 40 }, (_, i) => runSummary({ key: `run${i}`, run_id: `run${i}`, goal: `Goal ${i}`, updated: 1000 - i, counts: { MERGED: 2 } }))
    const m = renderShell({}, undefined, '#/runs/run3/tasks')
    act(() => FakeWebSocket.last().open())
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'runs', data: whole({ runs: ended }) }))
    const recent = () => within(screen.getByRole('group', { name: 'Recent' })).getAllByRole('link')
    expect(recent()).toHaveLength(30)
    act(() => m.store.go('#/runs/run37/tasks'))
    expect(recent()).toHaveLength(31)
    expect(recent().at(-1)).toHaveAttribute('aria-current', 'page')
    expect(recent().at(-1)).toHaveTextContent('Goal 37')
  })

  it('says once that a run waits, though its lamp and its last word both tell it', () => {
    renderShell({}, undefined, '#/runs/all/table')
    act(() => FakeWebSocket.last().open())
    const waits = runSummary({ key: 'ask', run_id: 'ask', goal: 'Split the billing module', counts: { MERGED: 1, NEEDS_INPUT: 1 } })
    const failed = runSummary({ key: 'bad', run_id: 'bad', goal: 'Rename the flags', counts: { MERGED: 2 }, verification_status: 'FAIL' })
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'runs', data: whole({ runs: [waits, failed] }) }))
    const side = within(screen.getByRole('complementary', { name: 'Runs sidebar' }))
    expect(side.getByRole('link', { name: 'Needs you Split the billing module Needs input' })).toBeInTheDocument()
    expect(side.getByRole('link', { name: 'Failed Rename the flags Checks fail' })).toBeInTheDocument()
  })

  it('has a run that stopped among those that wait for you for as long as Home has it there', async () => {
    const now = Math.floor(Date.now() / 1000)
    const stopped = (key: string, updated: number) => runSummary({ key, run_id: key, goal: `Goal ${key}`, updated, counts: { MERGED: 1, FAIL: 1 } })
    const m = renderShell({}, undefined, '#/runs/all/table')
    act(() => FakeWebSocket.last().open())
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'runs', data: whole({ runs: [stopped('late', now - 60), stopped('old', now - 4 * 86_400)] }) }))
    const inGroup = (name: string) => within(screen.getByRole('group', { name })).getAllByRole('link').map((row) => row.textContent?.trim())
    expect(inGroup('Waiting for you')).toEqual(['Goal late 1 of 2'])
    expect(inGroup('Recent')).toEqual(['Goal old 1 of 2'])
    await act(async () => m.prefs.set('needs.aside', { late: now })) // "Not now" on Home
    expect(screen.queryByRole('group', { name: 'Waiting for you' })).toBeNull()
    expect(inGroup('Recent')).toEqual(['Goal late 1 of 2', 'Goal old 1 of 2'])
  })

  it('tells two plans of one goal apart by their size', () => {
    renderShell({}, undefined, '#/runs/all/table')
    act(() => FakeWebSocket.last().open())
    const plan = (key: string, tasks: number) => runSummary({ key, run_id: null, goal: 'Split the billing module', approval: 'waiting', counts: { PENDING: tasks }, task_count: tasks })
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'runs', data: whole({ runs: [plan('a', 7), plan('b', 1)] }) }))
    const side = within(screen.getByRole('complementary', { name: 'Runs sidebar' }))
    expect(side.getByRole('link', { name: 'Plan waiting Split the billing module 7 tasks' })).toBeInTheDocument()
    expect(side.getByRole('link', { name: 'Plan waiting Split the billing module 1 task' })).toBeInTheDocument()
  })

  it('has all projects over each of them, and says a lamp and a number in words too', async () => {
    const project = (id: string, name: string, over: object) => ({ id, name, root: `/work/${name}`, exists: true, runs: 2, live: 0, last: 100, ...over })
    renderShell({}, undefined, '#/projects/1a2b3c4d/findings', [project('1a2b3c4d', 'payments', { live: 1, open_findings: 3 }), project('deadbeef', 'old-site', { exists: false })])
    const side = screen.getByRole('complementary', { name: 'Projects sidebar' })
    const all = await within(side).findByRole('link', { name: 'All projects 2' })
    expect(all).not.toHaveAttribute('aria-current')
    expect(within(side).getByRole('link', { name: '1 run at work payments 3 open findings' })).toHaveAttribute('aria-current', 'page')
    expect(within(side).getByRole('link', { name: 'Folder gone old-site' })).toHaveAttribute('href', '#/projects/deadbeef/findings')
    await userEvent.click(all)
    expect(window.location.hash).toBe('#/projects/all')
    expect(all).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('navigation', { name: 'Where you are' })).toHaveTextContent(/Projects.*All projects/)
    // A page of one panel has no row of tabs, until a panel joins it.
    expect(screen.queryByRole('tablist', { name: 'Tabs of this page' })).toBeNull()
    act(() => mounted!.store.openPanel('worktrees'))
    expect(screen.getByRole('tablist', { name: 'Tabs of this page' })).toBeInTheDocument()
  })

  it('is not on Home, and hides on its button and comes back on the header’s', async () => {
    const m = renderShell()
    expect(screen.queryByRole('complementary', { name: /sidebar$/ })).toBeNull()
    act(() => m.store.go('#/settings'))
    await userEvent.click(screen.getByRole('button', { name: 'Hide the sidebar' }))
    expect(screen.queryByRole('complementary', { name: 'Settings sidebar' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show the sidebar' }))
    expect(screen.getByRole('complementary', { name: 'Settings sidebar' })).toBeInTheDocument()
  })

  it('is as wide as its edge is dragged, at any interface size, and keeps the width once it is let go', () => {
    const m = renderShell({ 'sidebar.widths': { runs: 220 } }, undefined, '#/settings')
    const set = vi.spyOn(m.prefs, 'set')
    const widths = () => set.mock.calls.filter(([key]) => key === 'sidebar.widths').map(([, value]) => value)
    const side = screen.getByRole('complementary', { name: 'Settings sidebar' })
    const edge = screen.getByRole('separator', { name: 'Sidebar width' })
    edge.setPointerCapture = () => {}
    expect(side).toHaveStyle({ width: '264px' })
    fireEvent.pointerDown(edge, { clientX: 300 })
    for (const clientX of [318, 336, 345]) fireEvent.pointerMove(edge, { clientX })
    // The desk is drawn at 90%: 45 px of the pointer are 50 of its own.
    expect(side).toHaveStyle({ width: '314px' })
    expect(widths()).toEqual([])
    fireEvent.pointerUp(edge, { clientX: 345 })
    expect(widths()).toEqual([{ runs: 220, settings: 314 }])
    expect(side).toHaveStyle({ width: '314px' })
    // As far as it goes, by its keys, and a click that drags nothing.
    fireEvent.pointerDown(edge, { clientX: 345 })
    fireEvent.pointerMove(edge, { clientX: 900 })
    fireEvent.pointerCancel(edge)
    expect(side).toHaveStyle({ width: '420px' })
    fireEvent.keyDown(edge, { key: 'ArrowLeft' })
    fireEvent.pointerDown(edge, { clientX: 400 })
    fireEvent.pointerUp(edge, { clientX: 400 })
    expect(widths()).toEqual([{ runs: 220, settings: 314 }, { runs: 220, settings: 420 }, { runs: 220, settings: 404 }])
    // Its usual width at a double click; no press on it takes the keys from where one types.
    expect(fireEvent.mouseDown(edge)).toBe(false)
    fireEvent.doubleClick(edge)
    expect(widths().at(-1)).toEqual({ runs: 220, settings: 264 })
    expect(side).toHaveStyle({ width: '264px' })
  })
})

describe('the page header', () => {
  it('says where the user is, with the page’s tabs, and a tab goes to its address', async () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all'))
    expect(screen.getByRole('navigation', { name: 'Where you are' })).toHaveTextContent(/Runs.*All runs/)
    const tabs = screen.getByRole('tablist', { name: 'Tabs of this page' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Table', 'Cloud'])
    await userEvent.click(within(tabs).getByRole('tab', { name: 'Cloud' }))
    expect(window.location.hash).toBe('#/runs/all/cloud')
    expect(within(tabs).getByRole('tab', { name: 'Cloud' })).toHaveAttribute('aria-selected', 'true')
  })

  it('gives the keys on from a tab to the one that comes to the front, and takes them from nobody else', () => {
    const m = renderShell({}, undefined, '#/runs/all')
    const tab = (name: string) => screen.getByRole('tab', { name })
    const page = m.store.pageKey()
    act(() => tab('Table').focus())
    act(() => m.store.go('#/runs/all/cloud'))
    expect(tab('Cloud')).toHaveFocus()
    expect(m.store.pageKey()).not.toBe(page) // so a palette that goes there does not give the keys back to where it opened
    act(() => tile('Library').focus())
    act(() => m.store.go('#/runs/all/table'))
    expect(tab('Table')).toHaveAttribute('aria-selected', 'true')
    expect(tile('Library')).toHaveFocus()
  })

  it('shows New run as three steps in place of tabs, and Describe as the form or the chat', async () => {
    const m = renderShell()
    act(() => m.store.go('#/new/describe'))
    expect(screen.queryByRole('tablist', { name: 'Tabs of this page' })).not.toBeInTheDocument()
    const steps = screen.getByRole('list', { name: 'Steps of a new run' })
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['1Describe', '2Plan', '3Approve'])
    expect(within(steps).getByRole('button', { name: /Describe/ }).closest('li')).toHaveAttribute('aria-current', 'step')
    expect(within(steps).getByRole('button', { name: /Plan/ })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Talk it over' }))
    expect(window.location.hash).toBe('#/new/chat')
    expect(screen.getByRole('button', { name: 'Talk it over' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows a panel added to New run as a tab after the steps, and a step is a click away again', async () => {
    const m = renderShell()
    act(() => m.store.go('#/new/describe'))
    act(() => m.store.addFromHeader('skills'))
    const steps = screen.getByRole('list', { name: 'Steps of a new run' })
    const describe = () => within(steps).getByRole('button', { name: /Describe/ })
    const added = screen.getByRole('tablist', { name: 'Panels you added' })
    expect(within(added).getAllByRole('tab').map((t) => [t.textContent, t.getAttribute('aria-selected')])).toEqual([['Skills', 'true']])
    expect(screen.getByRole('button', { name: 'More actions for Skills' })).toBeInTheDocument()
    // The step the address names is behind it, and comes back on a click.
    expect(window.location.hash).toBe('#/new/describe')
    expect(describe().closest('li')).not.toHaveAttribute('aria-current')
    await userEvent.click(describe())
    expect(m.store.shows('start-run')).toBe(true)
    expect(describe().closest('li')).toHaveAttribute('aria-current', 'step')
    await userEvent.click(within(added).getByRole('tab', { name: 'Skills' }))
    expect(m.store.shows('skills')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Talk it over' }))
    expect(m.store.shows('chat')).toBe(true)
    expect(within(added).getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'false')
  })

  it('brings a tab back to the front on a click, when a panel with no address of its own is before it', async () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all/table'))
    act(() => m.store.addFromHeader('skills'))
    const tabs = screen.getByRole('tablist', { name: 'Tabs of this page' })
    expect(within(tabs).getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(within(tabs).getByRole('tab', { name: 'Table' }))
    expect(within(tabs).getByRole('tab', { name: 'Table' })).toHaveAttribute('aria-selected', 'true')
    expect(m.store.shows('every-run')).toBe(true)
  })

  it('marks a page the user rearranged Customized, and Reset puts it back', async () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all'))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(document.querySelector('[data-slot=page-customized]')).toBeNull()
    act(() => m.store.openPanelBeside('worktrees'))
    await waitFor(() => expect(document.querySelector('[data-slot=page-customized]')).not.toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(m.store.hasPanel('worktrees')).toBe(false)
    expect(document.querySelector('[data-slot=page-customized]')).toBeNull()
  })

  it('has Undo in its menu, and Redo while there is something to do again', async () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all'))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    act(() => m.store.addFromHeader('worktrees'))
    const menu = async (item: RegExp) => {
      await userEvent.click(screen.getByRole('button', { name: 'More for this page' }))
      return screen.findByRole('menuitem', { name: item })
    }
    const undo = await menu(/^Undo: Added Worktrees/)
    expect(undo).toHaveTextContent(/Ctrl Z$/)
    expect(screen.queryByRole('menuitem', { name: /^Redo/ })).toBeNull()
    await userEvent.click(undo)
    expect(m.store.hasPanel('worktrees')).toBe(false)
    await userEvent.click(await menu(/^Redo: Added Worktrees/))
    expect(m.store.hasPanel('worktrees')).toBe(true)
  })

  it('shows and hides the detail pane and the drawer', async () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all'))
    const detail = screen.getByRole('button', { name: 'Show the detail pane' })
    const was = detail.getAttribute('aria-pressed')
    await userEvent.click(detail)
    expect(detail).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true')
  })
})

describe('names that are still being read', () => {
  it('are left out of the way to a run, and the extensions’ tabs have the names they were kept with', async () => {
    const m = renderShell({}, undefined, '#/runs/k1')
    const way = () => within(screen.getByRole('navigation', { name: 'Where you are' }))
    expect(way().queryByText('k1')).toBeNull()
    expect(document.title).toBe('Runs · Forge')
    act(() => void m.api.addPanel({ id: 'ext.ci.runs', component: 'extension', title: 'CI runs', position: { referenceGroup: m.store.tabsGroup! } }))
    const row = within(screen.getByRole('tablist', { name: 'Tabs of this page' }))
    expect(row.getByRole('tab', { name: 'CI runs' })).toBeInTheDocument()
    expect(row.getAllByRole('tab').at(-1)).toHaveTextContent('CI runs')
  })
})

describe('Back and Forward', () => {
  // The browser's own keys, which are others on a Mac.
  const keysOf = async (platform: string) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    const m = renderShell()
    act(() => m.store.go('#/library/skills'))
    await userEvent.hover(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(document.querySelector('[data-slot=tooltip-content]')).toHaveTextContent(/^Back/))
    const tip = document.querySelector('[data-slot=tooltip-content]')!.textContent
    const map = render(<KeyboardMap />)
    const row = (what: string) => within(map.container).getByText(what).closest('div')!.textContent
    return [tip, row('Back'), row('Forward')]
  }

  it('show Alt and an arrow', async () => {
    expect(await keysOf('Linux x86_64')).toEqual(['BackAlt ←', 'BackAlt ←', 'ForwardAlt →'])
  })

  it('show Cmd and a bracket on a Mac', async () => {
    expect(await keysOf('MacIntel')).toEqual(['Back⌘[', 'Back⌘[', 'Forward⌘]'])
  })
})

describe('names and tooltips', () => {
  it('gives every control of the bar, the sidebar and the header a name', () => {
    const m = renderShell()
    act(() => m.store.go('#/runs/all'))
    for (const control of [...screen.getAllByRole('button'), ...screen.getAllByRole('link')]) expect(control).toHaveAccessibleName()
  })
})

describe('the app menu', () => {
  it('switches the theme and saves the choice', async () => {
    const m = renderShell()
    await waitFor(() => expect(m.prefs.loaded).toBe(true))
    await userEvent.click(screen.getAllByRole('button', { name: 'Settings' }).at(-1)!)
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Light' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(m.prefs.get('theme')).toBe('light')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})

describe('the status bar', () => {
  const status: AppStatus = {
    app: 'forge-dash',
    version: '0.1.0',
    read_only: true,
    forge: { state: 'found', root: '/forge', version: '0.24', min_version: '0.24', source: 'hint' },
    python: { command: ['python3'], version: '3.12.3' },
    data_server: { state: 'down', restarts: 2, retry_in: 4, error: 'exit status 1' },
  } as AppStatus

  it('says the connection, the data server, the runs at work, read-only, the address and forge', () => {
    renderShell({}, status)
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent('Live')
    expect(bar).toHaveTextContent('forge data down, retry in 4 s')
    expect(bar).toHaveTextContent('1 run working')
    expect(bar).toHaveTextContent('Read only')
    expect(within(bar as HTMLElement).getByRole('button', { name: '#/home' })).toHaveAttribute('title', 'Copy this address: #/home')
    expect(bar).toHaveTextContent('forge 0.24')
  })
})
