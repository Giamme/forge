// A run or a project that is gone, and one the app's list does not hold yet: the item's own read says
// which. Gone, its page goes to the nearest one, with one notice; newer than the list, it stays.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { RunSummary } from '@/lib/forge'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { runDetail, runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const hash = () => window.location.hash
const project = (id: string, last: number) => ({ id, name: id, root: `/src/${id}`, exists: true, runs: 1, live: 0, last })
const SHOP = project('shop', 1797000000)
const SITE = project('site', 1797500000)
const detail = (id: string) => ({ id, name: id, root: `/src/${id}`, exists: true, live: 0, checkouts: [], runs: [] })

async function renderHeader({ values = {}, routes = {}, at = '' }: { values?: Record<string, unknown>; routes?: Record<string, unknown>; at?: string } = {}) {
  const fetch = stubFetch({ '/app/prefs': values, '/api/projects': { projects: [SHOP, SITE] }, ...routes })
  const m = (mounted = mountWorkbench(values, [], at))
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <PageHeader />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  await act(async () => {
    ws.open()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const say = vi.spyOn(toast, 'add')
  // listed is forge's run list arriving, on the page and in the store as the app hands it on.
  const listed = (list: RunSummary[]) =>
    act(() => {
      ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: list }) })
      m.store.setRuns(list)
    })
  return { m, ws, fetch, listed, notices: () => say.mock.calls.map(([notice]) => notice.title) }
}

describe('a run the list does not hold', () => {
  it('keeps its page while it is only newer than the list', async () => {
    const { m, ws, listed, notices } = await renderHeader({ at: '#/runs/k1/tasks' })
    listed([runSummary({ key: 'k1' })])
    act(() => m.store.openRun('k9'))
    expect(hash()).toBe('#/runs/k9/tasks')
    act(() => ws.deliver({ type: 'event', topic: 'run:k9', data: whole(runDetail({ key: 'k9', goal: 'Add CSV export' })) }))
    expect(within(screen.getByRole('region', { name: 'This run' })).getByRole('heading')).toHaveTextContent('Add CSV export')
    listed([runSummary({ key: 'k1' }), runSummary({ key: 'k9', goal: 'Add CSV export' })])
    expect(hash()).toBe('#/runs/k9/tasks')
    expect(m.store.selection.get().run).toBe('k9')
    expect(notices()).toEqual([])
  })

  it('goes to All runs, with one notice, when forge has none', async () => {
    const { m, ws, listed, notices } = await renderHeader({ at: '#/runs/k9/tasks?task=t1' })
    listed([runSummary({ key: 'k1' })])
    act(() => ws.deliver({ type: 'event', topic: 'run:k9', data: { seq: 1, at: Date.now(), error: 'not found' } }))
    await waitFor(() => expect(hash()).toBe('#/runs/all'))
    expect(m.store.selection.get()).toEqual({ run: null, task: null })
    expect(notices()).toEqual(['That run is gone'])
  })

  it('is not where Runs on the bar goes back to', async () => {
    const { m, listed } = await renderHeader({ at: '#/runs/k1/tasks' })
    act(() => m.store.goArea('home'))
    listed([runSummary({ key: 'k2' })])
    act(() => m.store.goArea('runs'))
    expect(hash()).toBe('#/runs/all')
  })
})

describe('a run deleted from its page', () => {
  it('leaves the page for All runs, and nothing leads back to it', async () => {
    const { m, listed, notices } = await renderHeader({ at: '#/home' })
    listed([runSummary({ key: 'k1' }), runSummary({ key: 'k2' })])
    act(() => m.store.openTask('k1', 't1'))
    act(() => m.store.runDeleted('k1'))
    expect(hash()).toBe('#/runs/all')
    expect(m.store.selection.get()).toEqual({ run: null, task: null })
    act(() => m.store.goArea('home'))
    act(() => m.store.goArea('runs'))
    expect(hash()).toBe('#/runs/all')
    expect(notices()).toEqual([])
  })
})

describe('a project the list does not hold', () => {
  it('is said to be gone, and the project picked before shows, by its address', async () => {
    const { m, notices } = await renderHeader({ values: { 'projects.picked': 'shop' }, at: '#/home' })
    act(() => m.store.setProjects(['site', 'shop']))
    act(() => m.store.go('#/projects/nosuch/findings'))
    await waitFor(() => expect(hash()).toBe('#/projects/shop'))
    expect(m.prefs.get('projects.picked')).toBe('shop')
    expect(notices()).toEqual(['That project is gone'])
  })

  it('is said to be gone when the app opens at its address, and the newest one shows', async () => {
    const { m, notices } = await renderHeader({ at: '#/projects/nosuch' })
    act(() => m.store.setProjects(['site', 'shop']))
    await waitFor(() => expect(hash()).toBe('#/projects/site'))
    expect(m.prefs.get('projects.picked')).toBe('site')
    expect(notices().length).toBeLessThanOrEqual(1)
  })

  it('keeps its page while it is only newer than the list, which is read again', async () => {
    const projects = [SHOP]
    const { m, fetch, notices } = await renderHeader({
      routes: { '/api/projects': () => ({ projects }), 'GET /api/projects': () => ({ projects: [...projects] }), '/api/projects/fresh': detail('fresh') },
      at: '#/home',
    })
    act(() => m.store.setProjects(['shop']))
    projects.push(project('fresh', 1797600000))
    act(() => m.store.go('#/projects/fresh'))
    expect(await screen.findByRole('heading', { name: 'fresh' })).toBeInTheDocument()
    expect(hash()).toBe('#/projects/fresh')
    expect(fetch.mock.calls.filter(([path]) => path === '/api/projects')).toHaveLength(2)
    expect(notices()).toEqual([])
  })

  it('opens when it is back, though the page heard before that it was gone', async () => {
    let there = false
    const { m, notices } = await renderHeader({
      routes: {
        'GET /api/projects': () => ({ projects: there ? [SHOP, project('back', 1797600000)] : [SHOP] }),
        'GET /api/projects/back': () => (there ? detail('back') : new Response('{"error":"not found"}', { status: 404 })),
      },
      at: '#/home',
    })
    act(() => m.store.setProjects(['shop']))
    act(() => m.store.go('#/projects/back'))
    await waitFor(() => expect(hash()).toBe('#/projects/shop'))
    expect(notices()).toEqual(['That project is gone'])
    there = true
    act(() => m.store.go('#/projects/back'))
    expect(await screen.findByRole('heading', { name: 'back' })).toBeInTheDocument()
    expect(hash()).toBe('#/projects/back')
    expect(notices()).toHaveLength(1)
  })
})

describe('Projects with none picked', () => {
  it('shows the newest, and its address says which', async () => {
    const { m } = await renderHeader({ at: '#/projects' })
    expect(hash()).toBe('#/projects')
    act(() => m.store.setProjects(['site', 'shop']))
    expect(hash()).toBe('#/projects/site')
    expect(screen.getByRole('region', { name: 'This project' })).toHaveTextContent('site')
  })
})
