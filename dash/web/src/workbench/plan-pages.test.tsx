// The pages of plans and chats on a real workbench: each has its own address, a plan that started is a run, the key for a
// new chat begins one on Home, and a plan being made is listed where the user looks for it.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskAt, NEW_RUN } from '@/lib/chat-desk'
import type { RunSummary } from '@/lib/forge'
import type { Plan } from '@/lib/plans'
import ApprovalPanel from '@/panels/approval'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { AreaBar } from './AreaBar'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { Sidebar } from './Sidebar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const hash = () => window.location.hash
const plan = (over: Partial<Plan> = {}): Plan => ({ key: 'p1', app: true, plan_dir: '/plans/shop-1', state: 'waiting', repo: '/src/shop', goal: 'Paginate the product search', made: 1797000000, ...over })

async function renderShell({ values = {}, routes = {}, at = '' }: { values?: Record<string, unknown>; routes?: Record<string, unknown>; at?: string } = {}) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] }, '/api/runs': { runs: [] }, ...routes })
  mounted = mountWorkbench(values, [], at)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <AreaBar />
        <Sidebar />
        <PageHeader />
        <ApprovalPanel />
      </WorkbenchProvider>
    </Providers>,
  )
  // The settings the page reads on start arrive before the test changes any.
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  return m
}

// listRuns is forge's run list arriving on the stream.
function listRuns(list: RunSummary[]) {
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: list }, 1) }))
}

const tile = () => within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', { name: 'New chat' })
const runs = (state?: 'planned' | 'running') => [{ key: 'p1', repo: 'shop', repo_root: '/src/shop', state }]
const focus = () => deskAt(NEW_RUN).focus

describe('New chat', () => {
  it('goes to Home from anywhere, by the bar, the key and the sidebar, and gives its composer the keys', async () => {
    const m = await renderShell()
    const ways = [
      () => userEvent.click(tile()),
      () => act(async () => void m.store.run({ kind: 'new-chat' })),
      () => userEvent.click(within(screen.getByRole('complementary', { name: 'Chats sidebar' })).getByRole('link', { name: 'New chat' })),
    ]
    for (const way of ways) {
      act(() => m.store.openChat('c1'))
      expect(hash()).toBe('#/chats/c1')
      if (!m.store.regionShown('sidebar')) act(() => m.store.toggleRegion('sidebar'))
      const before = focus()
      await way()
      expect(hash()).toBe('#/home')
      expect(focus()).toBe(before + 1)
    }
    // Home is open already: its composer has the keys again.
    const before = focus()
    await userEvent.click(tile())
    expect(focus()).toBe(before + 1)
  })

  it('is marked while a chat is shown, and the chat has the whole width until the sidebar is asked for', async () => {
    const m = await renderShell()
    act(() => m.store.openChat('c1'))
    expect(tile()).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('complementary')).toBeNull()
    act(() => m.store.toggleRegion('sidebar'))
    expect(screen.getByRole('complementary', { name: 'Chats sidebar' })).toBeInTheDocument()
    // What was asked for here says nothing of the other pages, and theirs nothing of this.
    act(() => m.store.goArea('runs'))
    act(() => m.store.toggleRegion('sidebar'))
    expect(screen.queryByRole('complementary')).toBeNull()
    act(() => m.store.openChat('c2'))
    expect(screen.getByRole('complementary', { name: 'Chats sidebar' })).toBeInTheDocument()
  })
})

describe('the addresses of New run', () => {
  it('lead on: to the chat, to the plan, or to Home', async () => {
    const m = await renderShell()
    const leads: [string, string][] = [
      ['#/new/chat?chat=c1', '#/chats/c1'],
      ['#/new/plan?plan=p1', '#/plans/p1'],
      ['#/new/describe?plan=p1', '#/plans/p1'],
      ['#/new', '#/home'],
      ['#/new/chat', '#/home'],
      ['#/new/plan', '#/home'],
      ['#/plans', '#/runs/all'],
    ]
    for (const [from, to] of leads) {
      act(() => m.store.go(from))
      expect(hash(), from).toBe(to)
    }
  })
})

describe('the page of a plan', () => {
  it('is where Runs was last, until the plan is a run or thrown away', async () => {
    const m = await renderShell()
    act(() => m.store.setRuns(runs('planned')))
    act(() => m.store.openPlan('p1'))
    act(() => m.store.goArea('home'))
    act(() => m.store.goArea('runs'))
    expect(hash()).toBe('#/plans/p1')
    act(() => m.store.goArea('home'))
    act(() => m.store.setRuns(runs('running')))
    act(() => m.store.goArea('runs'))
    expect(hash()).toBe('#/runs/all')
    act(() => m.store.openPlan('p3'))
    act(() => m.store.goArea('home'))
    act(() => m.store.leavePlan('p3'))
    act(() => m.store.goArea('runs'))
    expect(hash()).toBe('#/runs/all')
  })

  it('gives way to Home once the plan was discarded, which leaves another plan alone', async () => {
    const m = await renderShell()
    act(() => m.store.openPlan('p1'))
    act(() => m.store.openPlan('p2'))
    act(() => expect(m.store.leavePlan('p1')).toBe(false)) // it took a while, and the person reads the next plan
    expect(hash()).toBe('#/plans/p2')
    act(() => expect(m.store.leavePlan('p2')).toBe(true))
    expect(hash()).toBe('#/home')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('says that a plan is gone, and leads to a new goal', async () => {
    const m = await renderShell({ at: '#/plans/p1' })
    await userEvent.click(await screen.findByRole('button', { name: 'Write a new goal' }))
    expect(hash()).toBe('#/home')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('has no part in a workspace that holds the panel: a plan is picked in place there', async () => {
    const m = await renderShell({ routes: { '/app/plans': { plans: [plan()] } } })
    await act(() => m.store.newWorkspace('Plans', { template: 'new-run' }))
    const at = hash()
    const list = await screen.findByRole('list', { name: 'Plans that did not run' })
    await userEvent.click(within(list).getByRole('button', { name: /Paginate the product search/ }))
    expect(m.store.selection.getPlan()).toBe('p1')
    expect(hash()).toBe(at)
  })
})

describe('the list of chats', () => {
  const chat = (key: string, over: object = {}) => ({ key, chat_dir: `/chats/${key}`, repo: '/src/shop', model: 'opus:high', title: `Chat ${key}`, made: 1797000000, updated: 1797000000, state: 'idle', count: 2, ...over })

  it('has them all, whoever answers in them, and names the one that is open', async () => {
    const about = { extension: 'design', key: 'built-in:design', chat: 'designer', title: 'Designer' }
    const m = await renderShell({ routes: { '/app/chats': { chats: [chat('c1'), chat('c2', { about, state: 'replying' })] } }, at: '#/chats/c1' })
    act(() => m.store.toggleRegion('sidebar'))
    const side = within(screen.getByRole('complementary', { name: 'Chats sidebar' }))
    await waitFor(() => expect(within(side.getByRole('group', { name: 'Chats' })).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/chats/c1', '#/chats/c2']))
    expect(side.getByRole('link', { name: 'Chat c1' })).toHaveAttribute('aria-current', 'page')
    expect(side.getByRole('link', { name: 'The model is answering Chat c2' })).not.toHaveAttribute('aria-current')
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Where you are' })).toHaveTextContent(/Chats.*Chat c1/))
  })
})

describe('a plan being made', () => {
  const made = (over: Partial<Plan> = {}) => plan({ key: 'p2', state: 'planning', goal: 'Add CSV export', plan: { pid: 1, log: null, started: 1797000000 }, ...over })
  const side = (name: string) => within(screen.getByRole('complementary', { name: `${name} sidebar` }))
  const rows = (name: string) => within(side(name).getByRole('group', { name: 'Plans' })).getAllByRole('link').map((a) => [a.textContent?.trim(), a.getAttribute('href')])

  it('is listed under Plans before forge lists it as a run, and leads back to it', async () => {
    const m = await renderShell({
      routes: { '/app/plans': { plans: [made(), made({ key: 'p3', state: 'failed', goal: 'Drop Python 3.9' }), plan({ key: 'p4', state: 'started' })] } },
      at: '#/runs/all',
    })
    listRuns([])
    // One whose planning ended is not listed: Home says it.
    await waitFor(() => expect(rows('Runs')).toEqual([['Add CSV export Planning', '#/plans/p2']]))
    await userEvent.click(side('Runs').getByRole('link', { name: /Add CSV export/ }))
    expect(m.store.selection.getPlan()).toBe('p2')
    expect(side('Runs').getByRole('link', { name: /Add CSV export/ })).toHaveAttribute('aria-current', 'page')
    // Once made, forge lists it as a run: one row, the run's.
    listRuns([runSummary({ key: 'p2', goal: 'Add CSV export', approval: 'waiting', counts: { PENDING: 2 } })])
    expect(rows('Runs')).toEqual([[expect.stringContaining('Add CSV export'), '#/plans/p2']])
    expect(rows('Runs')[0][0]).not.toContain('Planning')
  })

  it('has its goal in the breadcrumb, not its key', async () => {
    await renderShell({ routes: { '/app/plans/p2?log=40&events=60': made() }, at: '#/plans/p2' })
    const trail = screen.getByRole('navigation', { name: 'Where you are' })
    await waitFor(() => expect(trail).toHaveTextContent(/Runs.*Add CSV export/))
    expect(trail).not.toHaveTextContent('p2')
  })
})
