// Following a run (Z22): a Terminals view tied to a run, whose tasks at work join as tiles showing their
// sessions with the steer line; ended ones dim, and a switch hides them. The run page's key opens or
// makes this view.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DockviewPanelApi } from 'dockview-react'
import TaskSessionTile from '@/panels/task-session-tile'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, task, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { PANEL_BY_ID } from './panels'
import { Sidebar } from './Sidebar'
import { gridOrder, VIEWS_KEY } from './terminal-views'
import { TaskTileTitle } from './tile-chrome'
import { taskOf, taskTileId, TILE_MIN } from './tiles'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const at = (ids: string[], working: string[]) => ids.map((id) => ({ id, atWork: working.includes(id) }))

describe('a view that follows a run', () => {
  it('is made once per run, named after it', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.followRun('k1', 'Add auth: middleware and token model')
    expect(window.location.hash).toBe('#/terminals/add-auth-middleware-and-token-mo')
    expect(m.store.terminalView()).toMatchObject({ name: 'Add auth: middleware and token model', follows: 'k1' })
    m.store.go('#/terminals/scratch')
    m.store.followRun('k1', 'Add auth: middleware and token model')
    expect(m.store.terminalViews()).toHaveLength(2)
    expect(m.store.terminalView()?.follows).toBe('k1')
    // Another run with the same goal: a name of its own.
    m.store.followRun('k2', 'Add auth: middleware and token model')
    expect(m.store.terminalView()?.name).toBe('Add auth: middleware and token model 2')
  })

  it('tiles each task at work once; a tile the user closes stays closed', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    m.store.syncFollow('auth', 'k1', at(['a', 'b', 'c'], ['a', 'c']))
    expect(m.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'a'), taskTileId('k1', 'c')])
    expect(m.api.getPanel(taskTileId('k1', 'a'))?.title).toBe('a')
    expect(taskOf(taskTileId('k1', 'a'))).toEqual({ run: 'k1', task: 'a' })
    expect(m.store.terminalView()?.seen).toEqual(['a', 'c'])
    m.store.syncFollow('auth', 'k1', at(['a', 'b', 'c'], ['a', 'c']))
    expect(m.api.panels).toHaveLength(2)
    m.api.getPanel(taskTileId('k1', 'a'))!.api.close()
    m.store.syncFollow('auth', 'k1', at(['a', 'b', 'c', 'd'], ['a', 'c', 'd']))
    expect(m.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'c'), taskTileId('k1', 'd')])
    // Another view, or a view that follows another run, takes nothing.
    m.store.syncFollow('auth', 'k2', at(['x'], ['x']))
    expect(m.api.panels).toHaveLength(2)
  })

  it('tiles the parts of a task that was split, each by its path', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    m.store.syncFollow('auth', 'k1', at(['cart', 'cart/cart-code', 'cart/cart-tests'], ['cart/cart-code']))
    expect(m.api.panels.map((p) => [p.id, p.title])).toEqual([[taskTileId('k1', 'cart/cart-code'), 'cart/cart-code']])
    expect(taskOf(taskTileId('k1', 'cart/cart-code'))).toEqual({ run: 'k1', task: 'cart/cart-code' })
    m.store.setHideEnded('auth', true)
    m.store.syncFollow('auth', 'k1', at(['cart', 'cart/cart-code', 'cart/cart-tests'], ['cart/cart-tests']))
    expect(m.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'cart/cart-tests')])
  })

  it('gives new tiles room until one would be under 320 by 160, then makes them tabs', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    const ids = Array.from({ length: 24 }, (_, i) => `t${i + 1}`)
    m.store.syncFollow('auth', 'k1', at(ids, ids))
    expect(m.api.panels).toHaveLength(24)
    const groups = gridOrder(m.api)
    expect(groups.length).toBeLessThan(24)
    expect(groups.length).toBeGreaterThanOrEqual(12)
    for (const g of groups) {
      expect(g.width).toBeGreaterThanOrEqual(TILE_MIN.width)
      expect(g.height).toBeGreaterThanOrEqual(TILE_MIN.height)
    }
  })

  it('leaves the keys with the field the user writes in, at its caret, as tiles join and go', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a']))
    const mine = m.api.getPanel(taskTileId('k1', 'a'))!
    expect(m.api.activePanel).toBe(mine)
    const field = document.createElement('input')
    mine.view.content.element.append(field)
    field.value = 'Use the value date'
    field.focus()
    field.setSelectionRange(4, 9)
    const kept = () => {
      expect(m.api.activePanel).toBe(mine)
      expect(document.activeElement).toBe(field)
      expect([field.selectionStart, field.selectionEnd]).toEqual([4, 9])
    }
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a', 'b'])) // splits the tile written in
    expect(m.api.groups).toHaveLength(2)
    kept()
    m.store.setHideEnded('auth', true)
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a']))
    expect(m.api.groups).toHaveLength(1)
    kept()
  })

  it('joins as a tab behind the tile in front once there is no room for one more', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    const ids = Array.from({ length: 24 }, (_, i) => `t${i + 1}`)
    m.store.syncFollow('auth', 'k1', at(ids, ids.slice(0, 1)))
    const first = m.api.activePanel!
    m.store.syncFollow('auth', 'k1', at(ids, ids))
    const tabbed = m.api.groups.filter((g) => g.panels.length > 1)
    expect(tabbed.length).toBeGreaterThan(0)
    for (const group of tabbed) expect(group.activePanel).toBe(group.panels[0])
    expect(m.api.activePanel).toBe(first)
  })

  // mountView is the workbench on a view that follows the run k1, and the tasks its tiles show, by name.
  const mountView = (values: Record<string, unknown> = { [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }) => {
    mounted = mountWorkbench(values, [], '#/terminals/auth')
    return mounted
  }
  const tiled = (m: Mounted) => m.api.panels.map((p) => taskOf(p.id)?.task).sort()
  // now says which of the run's tasks are at work, as its live answer does; the switch as it is pressed.
  const now = (m: Mounted, ...working: string[]) => m.store.syncFollow('auth', 'k1', at(['a', 'b', 'c', 'd'], working))
  const hideEnded = (m: Mounted, on: boolean, ...working: string[]) => {
    m.store.setHideEnded('auth', on)
    now(m, ...working)
  }
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  it('hides the tiles of tasks no longer at work while the switch is on, and gives them back without it', () => {
    let m = mountView()
    now(m, 'a', 'b', 'c')
    now(m, 'a', 'c') // b ended before the switch went on
    hideEnded(m, true, 'a', 'c')
    expect(tiled(m)).toEqual(['a', 'c'])
    now(m, 'a') // c while it is on
    expect(tiled(m)).toEqual(['a'])
    expect(m.store.canUndo()).toBe(false)
    // What it hid outlives the page.
    m.unmount()
    m = mountView(Object.fromEntries(m.saved))
    now(m, 'a')
    expect(tiled(m)).toEqual(['a'])
    hideEnded(m, false, 'a')
    expect(tiled(m)).toEqual(['a', 'b', 'c']) // not d, which never was at work
  })

  it('gives a task’s tile back once it is at work again, and leaves the ones the user closed closed', () => {
    const m = mountView()
    now(m, 'a', 'b', 'c')
    m.api.getPanel(taskTileId('k1', 'c'))!.api.close()
    hideEnded(m, true, 'a')
    expect(tiled(m)).toEqual(['a'])
    now(m, 'a', 'b', 'c') // both retried
    expect(tiled(m)).toEqual(['a', 'b'])
    hideEnded(m, false, 'a', 'b', 'c')
    expect(tiled(m)).toEqual(['a', 'b'])
  })

  it('is copied with the tiles it hid and the ones the user closed', () => {
    const m = mountView()
    now(m, 'a', 'b', 'c')
    m.api.getPanel(taskTileId('k1', 'a'))!.api.close()
    hideEnded(m, true, 'a', 'b')
    const copy = m.store.duplicateTerminalView('auth')!
    m.store.syncFollow(copy, 'k1', at(['a', 'b', 'c'], ['a', 'b']))
    expect(tiled(m)).toEqual(['b'])
    m.store.setHideEnded(copy, false)
    m.store.syncFollow(copy, 'k1', at(['a', 'b', 'c'], ['a', 'b']))
    expect(tiled(m)).toEqual(['b', 'c'])
  })

  it('comes back from a Reset with the tasks at work, and from its Undo as it was', async () => {
    const m = mountView()
    now(m, 'a', 'b', 'c')
    await settled() // what the app opens and what the user closes are not of one moment
    m.api.getPanel(taskTileId('k1', 'a'))!.api.close()
    await settled()
    hideEnded(m, true, 'a', 'b')
    await settled()
    expect(tiled(m)).toEqual(['b'])
    expect(m.store.isChanged()).toBe(true)
    m.store.resetPage()
    now(m, 'a', 'b')
    await settled()
    expect(tiled(m)).toEqual(['a', 'b'])
    expect(m.store.isChanged()).toBe(false) // the tasks that joined are the view's own
    m.store.undo()
    await settled()
    expect(tiled(m)).toEqual(['b'])
    expect(m.store.isChanged()).toBe(true)
    hideEnded(m, false, 'a', 'b')
    expect(tiled(m)).toEqual(['b', 'c'])
  })

  it('keeps the tasks that joined since when a change is undone', async () => {
    const m = mountView()
    now(m, 'a', 'b')
    await settled()
    m.api.getPanel(taskTileId('k1', 'a'))!.api.close()
    await settled()
    now(m, 'a', 'b', 'c', 'd')
    now(m, 'a', 'b', 'c') // d joined, and ended
    await settled()
    expect(tiled(m)).toEqual(['b', 'c', 'd'])
    m.store.undo()
    now(m, 'a', 'b', 'c')
    expect(tiled(m)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('waits for a locked page, and catches up once it is unlocked', () => {
    const m = mountView()
    now(m, 'a')
    m.store.setLocked(true)
    now(m, 'a', 'b')
    expect(tiled(m)).toEqual(['a'])
    m.store.setLocked(false)
    expect(tiled(m)).toEqual(['a', 'b'])
  })

  it('lists its tasks in the sidebar, and its tilings lay them out', async () => {
    const m = mountView()
    stubFetch({ '/app/prefs': Object.fromEntries(m.saved), '/api/projects': { projects: [] } })
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <Sidebar />
          <PageHeader />
        </WorkbenchProvider>
      </Providers>,
    )
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'terminals', data: { sessions: [], read_only: false } }))
    const here = () => screen.getByRole('group', { name: 'In this view' })
    expect(here()).toHaveTextContent('No tile yet')
    expect(screen.getByRole('button', { name: 'Two columns' })).toBeDisabled()
    const run = (...tasks: [string, string][]) => ({ type: 'event', topic: 'run:k1', data: whole(runDetail({ key: 'k1', kind: 'plan', tasks: tasks.map(([id, status]) => task({ id, title: id, status, executions: [] })) })) })
    act(() => ws.deliver(run(['auth', 'RUNNING'], ['tests', 'RUNNING'], ['docs', 'PENDING'])))
    expect(await within(here()).findByRole('link', { name: /^running\s*auth$/ })).toHaveAttribute('aria-current', 'page')
    expect(within(here()).getAllByRole('link')).toHaveLength(2)
    await userEvent.click(within(here()).getByRole('link', { name: /^running\s*tests$/ }))
    expect(m.api.activePanel?.id).toBe(taskTileId('k1', 'tests'))
    await userEvent.click(screen.getByRole('button', { name: 'Two rows' }))
    expect(m.store.undoLabel()).toBe('Tiled: two rows')
  })
})

describe('a task tile', () => {
  const tileApi = (id: string) => ({ id }) as unknown as DockviewPanelApi

  it('shows the task’s session with its steer line, and dims once the task ended', async () => {
    const working = task({ id: 'tests', status: 'RUNNING', executions: [execution({ id: 'tests-dwarf-1', attempt: 1, state: 'running', ended: null, duration_s: null })] })
    const h = await renderPanel(<TaskSessionTile def={PANEL_BY_ID['task-session']} api={tileApi(taskTileId('k1', 'tests'))} />, {
      routes: { '/api/runs/k1/executions/tests-dwarf-1/transcript': { execution: 'tests-dwarf-1', role: 'dwarf', state: 'running', attempt: 1, spec: null, harness: null, source: 'log', events: [], truncated: false, warnings: [] } },
    })
    h.send('run:k1', runDetail({ kind: 'plan', tasks: [working] }))
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(screen.getByText('Try 1, at work')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'A word to tests' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="task-tile"]')).not.toHaveAttribute('data-ended')
    h.send('run:k1', runDetail({ kind: 'plan', tasks: [{ ...working, status: 'MERGED', executions: [execution({ id: 'tests-dwarf-1', attempt: 1 })] }] }))
    expect(document.querySelector('[data-slot="task-tile"]')).toHaveAttribute('data-ended')
  })

  it('is named once, with its state and its title, in its tab', async () => {
    const working = task({ id: 'tests', title: 'End-to-end auth tests', status: 'RUNNING', executions: [execution({ id: 'tests-dwarf-1', attempt: 1, state: 'running', ended: null, duration_s: null })] })
    const api = { ...tileApi(taskTileId('k1', 'tests')), title: 'tests', onDidGroupChange: () => ({ dispose() {} }) } as unknown as DockviewPanelApi
    const h = await renderPanel(
      <>
        <div className="dv-tab" role="tab">
          <TaskTileTitle api={api} run="k1" task="tests" />
        </div>
        <TaskSessionTile def={PANEL_BY_ID['task-session']} api={api} />
      </>,
      { routes: { '/api/runs/k1/executions/tests-dwarf-1/transcript': { execution: 'tests-dwarf-1', role: 'dwarf', state: 'running', attempt: 1, spec: null, harness: null, source: 'log', events: [], truncated: false, warnings: [] } } },
    )
    h.send('run:k1', runDetail({ kind: 'plan', tasks: [working] }))
    const tab = await screen.findByRole('tab', { name: 'tests End-to-end auth tests' })
    expect(within(tab).getByRole('img', { name: 'running' })).toHaveAttribute('data-state', 'amber')
    // The bar over the session keeps the name for a screen reader alone, and the state is in the step's words.
    expect(screen.getByRole('heading', { name: 'tests' })).toHaveClass('sr-only')
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })

  it('says so when its task is not in the run', async () => {
    const h = await renderPanel(<TaskSessionTile def={PANEL_BY_ID['task-session']} api={tileApi(taskTileId('k1', 'gone'))} />)
    h.send('run:k1', runDetail({ tasks: [task()] }))
    expect(await screen.findByText('gone is not a task of this run any more.')).toBeInTheDocument()
  })
})
