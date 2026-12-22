// New run and its plans on a real workbench: its address names the plan it is about, a plan that started
// is a run and not New run's any more, and a plan being made is listed where the user looks for it.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

const tile = () => within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', { name: 'New run' })
const runs = (state?: 'planned' | 'running') => [{ key: 'p1', repo: 'shop', repo_root: '/src/shop', state }]

describe('the New run tile', () => {
  it('goes back to the plan that waits there, and opens a new goal once it was started here', async () => {
    const m = await renderShell()
    act(() => m.store.setRuns(runs('planned')))
    act(() => m.store.openPlan('p1'))
    act(() => m.store.goArea('home'))
    await userEvent.click(tile())
    expect(hash()).toBe('#/new/plan?plan=p1')
    // Approve and run: forge's list calls the run planned until its first task starts.
    act(() => {
      m.store.planStarted('p1')
      m.store.openRun('p1')
    })
    await userEvent.click(tile())
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('opens a new goal when the plan was started elsewhere: the run list says so', async () => {
    const m = await renderShell()
    act(() => m.store.openPlan('p1'))
    act(() => m.store.goArea('home'))
    act(() => m.store.setRuns(runs('running')))
    await userEvent.click(tile())
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('opens a new goal once the plan was discarded, which leaves another plan alone', async () => {
    const m = await renderShell()
    act(() => m.store.openPlan('p1'))
    act(() => m.store.goArea('home'))
    act(() => m.store.leavePlan('p1'))
    expect(hash()).toBe('#/home')
    await userEvent.click(tile())
    expect(hash()).toBe('#/new/describe')
    act(() => m.store.openPlan('p2'))
    act(() => m.store.leavePlan('p1')) // it took a while, and the person reads the next plan
    expect(hash()).toBe('#/new/plan?plan=p2')
    act(() => m.store.leavePlan('p2'))
    expect(hash()).toBe('#/new/describe')
  })

  it('opens a new goal when New run is already open', async () => {
    const m = await renderShell()
    act(() => m.store.openPlan('p1'))
    await userEvent.click(tile())
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })
})

describe('a new goal', () => {
  it('is what the key and the sidebar open, whatever plan New run showed', async () => {
    const m = await renderShell()
    act(() => m.store.openPlan('p1'))
    act(() => m.store.goArea('home'))
    act(() => m.store.run({ kind: 'new-run' }))
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
    act(() => m.store.openPlan('p1'))
    await userEvent.click(within(screen.getByRole('complementary', { name: 'New run sidebar' })).getByRole('link', { name: 'A new goal' }))
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('is what the bare address of New run shows', async () => {
    const m = await renderShell({ values: { 'newrun.plan': 'p1' }, at: '#/new' })
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })
})

describe('the plan New run shows', () => {
  it('stays the one its address names when the user goes back to a step', async () => {
    const m = await renderShell({ routes: { '/app/plans/p1?log=40&events=60': plan() } })
    act(() => m.store.openPlan('p1'))
    const steps = screen.getByRole('list', { name: 'Steps of a new run' })
    await waitFor(() => expect(within(steps).getByRole('button', { name: /Approve/ }).closest('li')).toHaveAttribute('aria-current', 'step'))
    await userEvent.click(within(steps).getByRole('button', { name: /Describe/ }))
    expect(hash()).toBe('#/new/describe?plan=p1')
    expect(m.store.selection.getPlan()).toBe('p1')
    await userEvent.click(screen.getByRole('button', { name: 'Talk it through' }))
    expect(hash()).toBe('#/new/chat?plan=p1')
    await userEvent.click(within(steps).getByRole('button', { name: /Approve/ }))
    expect(hash()).toBe('#/new/plan?plan=p1')
  })

  it('is in the address when picked in the list, and leaves it when it is gone', async () => {
    const m = await renderShell({ routes: { '/app/plans': { plans: [plan()] } }, at: '#/new/plan' })
    const list = await screen.findByRole('list', { name: 'Plans that did not run' })
    await userEvent.click(within(list).getByRole('button', { name: /Paginate the product search/ }))
    expect(hash()).toBe('#/new/plan?plan=p1')
    // Its read answers 404: it was discarded.
    await userEvent.click(await screen.findByRole('button', { name: 'Write a new goal' }))
    expect(hash()).toBe('#/new/describe')
    expect(m.store.selection.getPlan()).toBeNull()
  })

  it('is picked in place in a workspace that holds the panel', async () => {
    const m = await renderShell({ routes: { '/app/plans': { plans: [plan()] } } })
    await act(() => m.store.newWorkspace('Plans', { template: 'new-run' }))
    const at = hash()
    const list = await screen.findByRole('list', { name: 'Plans that did not run' })
    await userEvent.click(within(list).getByRole('button', { name: /Paginate the product search/ }))
    expect(m.store.selection.getPlan()).toBe('p1')
    expect(hash()).toBe(at)
  })
})

describe('a plan being made', () => {
  const made = (over: Partial<Plan> = {}) => plan({ key: 'p2', state: 'planning', goal: 'Add CSV export', plan: { pid: 1, log: null, started: 1797000000 }, ...over })
  const side = (name: string) => within(screen.getByRole('complementary', { name: `${name} sidebar` }))
  const rows = (name: string) => within(side(name).getByRole('region', { name: 'Plans' })).getAllByRole('link').map((a) => [a.textContent?.trim(), a.getAttribute('href')])

  it('is listed under Plans before forge lists it as a run, and leads back to it', async () => {
    const m = await renderShell({
      routes: { '/app/plans': { plans: [made(), made({ key: 'p3', state: 'failed', goal: 'Drop Python 3.9' }), plan({ key: 'p4', state: 'started' })] } },
      at: '#/new/describe',
    })
    await waitFor(() => expect(rows('New run')).toEqual([['Add CSV export Planning', '#/new/plan?plan=p2'], ['Drop Python 3.9 No plan', '#/new/plan?plan=p3']]))
    await userEvent.click(side('New run').getByRole('link', { name: /Add CSV export/ }))
    expect(m.store.selection.getPlan()).toBe('p2')
    expect(side('New run').getByRole('link', { name: /Add CSV export/ })).toHaveAttribute('aria-current', 'page')
    // Runs lists the one at work too, and not one whose planning ended.
    act(() => m.store.go('#/runs/all'))
    listRuns([])
    expect(rows('Runs')).toEqual([['Add CSV export Planning', '#/new/plan?plan=p2']])
    // Once made, forge lists it as a run: one row, the run's.
    listRuns([runSummary({ key: 'p2', goal: 'Add CSV export', approval: 'waiting', counts: { PENDING: 2 } })])
    expect(rows('Runs')).toEqual([[expect.stringContaining('Add CSV export'), '#/new/plan?plan=p2']])
    expect(rows('Runs')[0][0]).not.toContain('Planning')
  })

  it('has its goal in the breadcrumb, not its key', async () => {
    await renderShell({ routes: { '/app/plans/p2?log=40&events=60': made() }, at: '#/new/plan?plan=p2' })
    const trail = screen.getByRole('navigation', { name: 'Where you are' })
    await waitFor(() => expect(trail).toHaveTextContent(/New run.*Add CSV export.*Plan/))
    expect(trail).not.toHaveTextContent('p2')
  })
})
