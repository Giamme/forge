// Following a run (Z22): a Terminals view tied to a run, whose tasks at work join as tiles showing their
// sessions with the steer line; ended ones dim, and a switch hides them. The run page's key opens or
// makes this view.
import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DockviewPanelApi } from 'dockview-react'
import TaskSessionTile from '@/panels/task-session-tile'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, task } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { PANEL_BY_ID } from './panels'
import { gridOrder, VIEWS_KEY } from './terminal-views'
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

  it('hides the tiles of tasks no longer at work while the switch is on', () => {
    mounted = mountWorkbench({ [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] }, [], '#/terminals/auth')
    const m = mounted
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a', 'b']))
    m.store.setHideEnded('auth', true, ['b'])
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a']))
    expect(m.api.panels.map((p) => p.id)).toEqual([taskTileId('k1', 'a')])
    expect(m.store.canUndoClose()).toBe(false)
    m.store.setHideEnded('auth', false)
    m.store.syncFollow('auth', 'k1', at(['a', 'b'], ['a']))
    expect(m.api.panels.map((p) => p.id).sort()).toEqual([taskTileId('k1', 'a'), taskTileId('k1', 'b')])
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
    expect(await screen.findByRole('heading', { name: 'tests · dwarf' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Steer tests' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="task-tile"]')).not.toHaveAttribute('data-ended')
    h.send('run:k1', runDetail({ kind: 'plan', tasks: [{ ...working, status: 'MERGED', executions: [execution({ id: 'tests-dwarf-1', attempt: 1 })] }] }))
    expect(document.querySelector('[data-slot="task-tile"]')).toHaveAttribute('data-ended')
  })

  it('says so when its task is not in the run', async () => {
    const h = await renderPanel(<TaskSessionTile def={PANEL_BY_ID['task-session']} api={tileApi(taskTileId('k1', 'gone'))} />)
    h.send('run:k1', runDetail({ tasks: [task()] }))
    expect(await screen.findByText('gone is not a task of this run any more.')).toBeInTheDocument()
  })
})
