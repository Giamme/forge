// Opening a run from anywhere: the address goes first and picks the run and its task, so Back returns
// to the page the run was opened from, a workspace keeps the run it shows, and a run's panel opened from
// another page is about the task picked.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast, Toaster } from '@/components/ui/toast'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { Bell } from './Bell'
import { useOpenConversation, WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(at = '') {
  mounted = mountWorkbench({}, [], at)
  mounted.store.setRuns(['k1', 'k2', 'k3', 'k4'].map((key) => ({ key, repo: 'shop', repo_root: '/src/shop' })))
  return mounted
}

const hash = () => window.location.hash

async function back(m: Mounted, to: string) {
  act(() => m.store.back())
  await waitFor(() => expect(hash()).toBe(to))
}

describe('a run opened from a page', () => {
  it('leaves that page in the history: Back returns to it, with its run and task', async () => {
    const m = mount('#/runs/k1/changes?task=t1')
    m.store.openRun('k2')
    expect(hash()).toBe('#/runs/k2/changes')
    expect(m.store.selection.get()).toEqual({ run: 'k2', task: null })
    m.store.openTask('k3', 't9')
    expect(hash()).toBe('#/runs/k3/tasks?task=t9')
    expect(m.store.selection.get()).toEqual({ run: 'k3', task: 't9' })
    await back(m, '#/runs/k2/changes')
    await back(m, '#/runs/k1/changes?task=t1')
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 't1' })
  })

  it('leaves a workspace showing the run it showed', async () => {
    const m = mount()
    const id = await m.store.newWorkspace('Watch', { template: 'run' })
    m.store.selection.pickRun('k1')
    const at = `#/workspaces/${id}?run=k1`
    expect(hash()).toBe(at)
    m.store.openRun('k3')
    expect(hash()).toBe('#/runs/k3/tasks')
    expect(m.prefs.get('workspaces.picked')).toEqual({ [id]: { run: 'k1' } })
    await back(m, at)
    expect(m.store.selection.get().run).toBe('k1')
  })
})

describe('a run picked on a run’s page', () => {
  it('is a page of its own in the history, with the task picked; a list walked with the arrows leaves the one it stopped at', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_797_000_000_000 })
    const m = mount('#/runs/k1/changes?task=t1')
    m.store.selection.pickTask('t2', 'k2')
    expect(hash()).toBe('#/runs/k2/changes?task=t2')
    await back(m, '#/runs/k1/changes?task=t1')
    vi.setSystemTime(1_797_000_010_000)
    for (const key of ['k2', 'k3', 'k4']) {
      vi.setSystemTime(Date.now() + 200)
      m.store.selection.pickRun(key)
    }
    expect(hash()).toBe('#/runs/k4/changes')
    vi.setSystemTime(Date.now() + 5000)
    m.store.selection.pickRun('k3')
    await back(m, '#/runs/k4/changes')
    await back(m, '#/runs/k1/changes?task=t1')
  })
})

describe('the plan of a task that was split', () => {
  it('shows on the page of its run, at the tab shown and with the same part picked, in its own place in the history', async () => {
    const m = mount('#/home')
    m.store.go('#/runs/parts/changes?task=cart-code')
    m.store.openWhole('k1', 'cart')
    expect(hash()).toBe('#/runs/k1/changes?task=cart%2Fcart-code')
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'cart/cart-code' })
    await back(m, '#/home')
    // With none picked it is the task.
    m.store.go('#/runs/parts')
    m.store.openWhole('k1', 'cart')
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'cart' })
    // The user went elsewhere in the meantime.
    m.store.go('#/home')
    m.store.openWhole('k1', 'cart')
    expect(hash()).toBe('#/home')
  })
})

describe('what is picked on a page', () => {
  const front = (m: Mounted) => m.api.activePanel?.id

  it('leaves the page as it is: the panel in use keeps the keys, and a pane the user hid stays hidden', () => {
    const m = mount('#/runs/k1/tasks')
    m.api.getPanel('inspector')!.api.setActive()
    m.store.selection.pickTask('auth')
    expect(hash()).toBe('#/runs/k1/tasks?task=auth')
    expect(front(m)).toBe('inspector')
    m.store.selection.pickRun('k2')
    expect(hash()).toBe('#/runs/k2/tasks')
    expect(front(m)).toBe('inspector')
    // The page's own tab, in a pane the user hid: a pick leaves it there, and going to it shows it.
    m.store.moveTo(m.api.getPanel('tasks')!, 'drawer')
    m.store.toggleRegion('drawer')
    m.store.selection.pickTask('api')
    expect(m.store.regionShown('drawer')).toBe(false)
    m.store.openTask('k2', 'api')
    expect(m.store.regionShown('drawer')).toBe(true)
    expect(front(m)).toBe('tasks')
  })

  it('shows the arrangement of the run’s project, when each has its own, at the same tab', () => {
    mounted = mountWorkbench({ 'layouts.per-project': true }, [], '#/runs/k1/map')
    const m = mounted
    m.store.setRuns([{ key: 'k1', repo: 'shop' }, { key: 'k2', repo: 'site' }])
    m.api.getPanel('inspector')!.api.setActive()
    m.store.selection.pickRun('k2')
    expect(hash()).toBe('#/runs/k2/map')
    expect(m.store.key).toBe('runs/run@site')
    expect(front(m)).toBe('run-map')
  })

  it('keeps the keys in the filter a run list’s address had set, and in a pane when the list of projects comes', () => {
    const m = mount('#/runs/all/table?show=waiting')
    m.api.getPanel('run-filters')!.api.setActive()
    m.store.leaveRunFilter()
    expect(hash()).toBe('#/runs/all/table')
    expect(front(m)).toBe('run-filters')
    m.store.go('#/projects/shop/runs')
    m.api.getPanel('triage')!.api.setActive()
    m.store.setProjects(['shop'])
    expect(m.prefs.get('projects.picked')).toBe('shop')
    expect(front(m)).toBe('triage')
  })
})

describe('an agent at work, followed', () => {
  it('shows its session on its run’s page when the page is about another run', async () => {
    const m = mount('#/runs/k1/changes')
    m.store.openSession('k2', 't2')
    expect(hash()).toBe('#/runs/k2/changes?task=t2')
    expect(m.store.shows('session')).toBe(true)
    await back(m, '#/runs/k1/changes')

    const id = await m.store.newWorkspace('Watch', { template: 'run' })
    m.store.showRunHere('k1')
    m.store.openSession('k3', null)
    expect(hash()).toBe('#/runs/k3/changes')
    await back(m, `#/workspaces/${id}?run=k1`)
  })

  it('shows its session on any other page there, and in a workspace that shows its run', async () => {
    const m = mount('#/library/models')
    m.store.openSession('k2', 't2')
    expect(hash()).toBe('#/library/models')
    expect(m.store.selection.get()).toEqual({ run: 'k2', task: 't2' })
    expect(m.store.shows('session')).toBe(true)
    const id = await m.store.newWorkspace('Watch', { template: 'run' })
    m.store.openSession('k2', 't3')
    expect(hash()).toBe(`#/workspaces/${id}?run=k2&task=t3`)
    expect(m.store.selection.get()).toEqual({ run: 'k2', task: 't3' })
  })
})

describe('a question in the bell', () => {
  it('opened on a run’s page, leaves that page in the history', async () => {
    const m = mount('#/runs/k1/changes')
    stubFetch({ '/app/prefs': {}, 'POST /app/notifications/read': {} })
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <Toaster>
            <Bell />
          </Toaster>
        </WorkbenchProvider>
      </Providers>,
    )
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    const question = { id: 'n1', kind: 'needs-you', title: 'Which date column?', at: Date.now(), run: 'k2', task: 't2', waiting: true, read: true, lamp: 'hollow-red' }
    act(() => ws.deliver({ type: 'event', topic: 'notifications', data: { notes: [question], unread: 0, kinds: [] } }))
    await userEvent.click(screen.getByRole('button', { name: /^Notifications/ }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Notifications' })).getByRole('button', { name: /Which date column/ }))
    expect(hash()).toBe('#/home')
    expect(m.store.selection.get()).toEqual({ run: 'k2', task: 't2' })
    await back(m, '#/runs/k1/changes')
  })
})

describe('a run’s panel opened from another page', () => {
  it('is about the task picked', () => {
    const m = mount('#/home')
    m.store.selection.pickTask('t2', 'k1')
    m.store.openPanel('verification')
    expect(hash()).toBe('#/runs/k1/verification?task=t2')
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 't2' })
  })

  it('with no run picked, shows All runs to open one from, and adds nothing there', () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount('#/library/models')
    m.store.openPanel('tasks')
    expect(hash()).toBe('#/runs/all')
    expect(m.api.getPanel('tasks')).toBeUndefined()
    expect(add.mock.calls.map(([notice]) => notice.title)).toEqual(['Open a run first'])
    // Asked for again on that page, it says so again.
    m.store.openPanel('verification')
    expect(hash()).toBe('#/runs/all')
    expect(m.api.getPanel('verification')).toBeUndefined()
    expect(add).toHaveBeenCalledTimes(2)
  })

  it('shows the step of the conversation it was opened at', async () => {
    const m = mount('#/home')
    function Open() {
      const open = useOpenConversation('k1')
      return <button onClick={() => open('t2', 'dwarf-1', 12)}>Open the turn</button>
    }
    render(
      <WorkbenchProvider store={m.store}>
        <Open />
      </WorkbenchProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Open the turn' }))
    expect(hash()).toBe('#/runs/k1/conversation?task=t2')
    expect(m.store.selection.getConvo()).toMatchObject({ run: 'k1', task: 't2', execution: 'dwarf-1', event: 12 })
  })
})

describe('Shows, in a workspace', () => {
  it('shows a run that is picked already, and the workspace keeps it', async () => {
    const m = mount('#/home')
    m.store.selection.pickRun('k1')
    const id = await m.store.newWorkspace('Watch', { template: 'run' })
    expect(hash()).toBe(`#/workspaces/${id}`)
    stubFetch({ '/app/prefs': {}, '/api/projects': { projects: [] } })
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <PageHeader />
        </WorkbenchProvider>
      </Providers>,
    )
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: [runSummary({ key: 'k1', goal: 'Paginate the search' })] }) }))
    // Its panels show the picked run, so that is what it says.
    expect(screen.getByRole('button', { name: /^Shows/ })).toHaveTextContent('Paginate the search')
    await userEvent.click(screen.getByRole('button', { name: /^Shows/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Paginate the search/ }))
    expect(hash()).toBe(`#/workspaces/${id}?run=k1`)
    expect(m.prefs.get('workspaces.picked')).toEqual({ [id]: { run: 'k1' } })
  })
})
