// A panel popped out into its own window (finding 6 of the review of #451): the window closes with the page
// it was opened from, and the panel is back where it came from, in the page kept, in an Undo step and in a
// copy alike.
import type { SerializedDockview } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeWindows, mountWorkbench, where, type Mounted } from '@/test/workbench'
import { windowOver, withPopoutsHome } from './popouts'

type Popout = NonNullable<SerializedDockview['popoutGroups']>[number]

const leaf = (id: string, views: string[], more: object = {}) => ({ type: 'leaf' as const, data: { id, views, ...(views.length && { activeView: views[0] }) }, size: 500, ...more })
const popout = (id: string, views: string[], from: string | undefined): Popout => ({ data: { id, views, activeView: views.at(-1) }, gridReferenceGroup: from, url: '/popout.html', position: { left: 0, top: 0, width: 400, height: 300 } })

function arrangement(more: object): SerializedDockview {
  return {
    grid: { root: { type: 'branch', data: [leaf('g1', ['tasks', 'run-map'])], size: 800 }, width: 1000, height: 800, orientation: 'HORIZONTAL' },
    panels: {},
    activeGroup: 'out',
    ...more,
  } as unknown as SerializedDockview
}

describe('the window of a panel', () => {
  it.each([
    ['as large as the panel was, and over it', [300, 40, 700, 700], [300, 40, 700, 700]],
    ['with the room of a floating one for what stood in a narrow column', [60, 40, 225, 700], [60, 40, 480, 700]],
    ['and to the left of it where the app’s window ends', [1055, 640, 225, 160], [800, 440, 480, 360]],
  ])('opens %s', (_, [x, y, width, height], [left, top, wide, high]) => {
    vi.stubGlobal('innerWidth', 1280)
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('screenX', 100)
    vi.stubGlobal('screenY', 20)
    expect(windowOver(new DOMRect(x, y, width, height))).toEqual({ left: 100 + left, top: 20 + top, width: wide, height: high })
    vi.unstubAllGlobals()
  })

  it('is asked of the browser with that room', async () => {
    fakeWindows()
    const m = mountWorkbench({}, [], '#/runs/k1/tasks')
    await m.store.popout(m.api.getPanel('inspector')!)
    expect(vi.mocked(window.open).mock.lastCall![2]).toMatch(/width=480,height=360/)
    m.unmount()
  })
})

describe('the panels of a popped-out window, in an arrangement', () => {
  it('go back to the tabs they came from, in front', () => {
    const json = withPopoutsHome(arrangement({ popoutGroups: [popout('out', ['findings'], 'g1')] }))
    expect(json.popoutGroups).toBeUndefined()
    expect(json.grid.root).toMatchObject({ data: [{ data: { id: 'g1', views: ['tasks', 'run-map', 'findings'], activeView: 'findings' } }] })
    expect(json.activeGroup).toBe('g1')
  })

  it('show the group they left empty, and what holds it', () => {
    const root = { type: 'branch', data: [leaf('g1', ['tasks']), { type: 'branch', data: [leaf('g2', [], { visible: false, size: 300 })], size: 400, visible: false }], size: 800 }
    const json = withPopoutsHome(arrangement({ grid: { root, width: 1000, height: 800, orientation: 'HORIZONTAL' }, popoutGroups: [popout('out', ['findings'], 'g2')] }))
    expect(json.grid.root).toEqual({
      type: 'branch',
      data: [leaf('g1', ['tasks']), { type: 'branch', data: [leaf('g2', ['findings'], { size: 300 })], size: 400 }],
      size: 800,
    })
  })

  it('go back to a dock: one left empty shows again, one the user hid stays hidden', () => {
    const docks = () => ({ right: { size: 300, visible: false, group: { id: 'd1', views: [] } }, bottom: { size: 200, visible: false, group: { id: 'd2', views: ['terminals'], activeView: 'terminals' } } })
    const json = withPopoutsHome(arrangement({ edgeGroups: docks(), popoutGroups: [popout('out', ['inspector'], 'd1'), popout('out2', ['triage'], 'd2')] }))
    expect(json.edgeGroups).toMatchObject({
      right: { visible: true, group: { views: ['inspector'], activeView: 'inspector' } },
      bottom: { visible: false, group: { views: ['terminals', 'triage'], activeView: 'triage' } },
    })
  })

  it('float again when they floated by themselves, and join a floating window they left', () => {
    const floating = [{ data: { id: 'f1', views: ['diff'], activeView: 'diff' }, position: { top: 1, left: 1, width: 300, height: 200 } }]
    const json = withPopoutsHome(arrangement({ floatingGroups: floating, popoutGroups: [popout('out', ['findings'], undefined), popout('out2', ['files'], 'f1')] }))
    expect(json.floatingGroups).toEqual([
      { data: { id: 'f1', views: ['diff', 'files'], activeView: 'files' }, position: { top: 1, left: 1, width: 300, height: 200 } },
      { data: { id: 'out', views: ['findings'], activeView: 'findings' }, position: { top: 80, left: 120, width: 480, height: 360 } },
    ])
    expect(json.activeGroup).toBe('out')
  })

  it('go to the page’s tabs when the group they came from is gone, else to the first group, else to one of their own', () => {
    const root = { type: 'branch', data: [leaf('g1', ['tasks']), leaf('g2', ['run-map'])], size: 800 }
    const grid = { root, width: 1000, height: 800, orientation: 'HORIZONTAL' }
    const gone = () => structuredClone(arrangement({ grid, popoutGroups: [popout('out', ['findings'], 'gone')] }))
    expect(withPopoutsHome(gone(), 'g2').grid.root).toMatchObject({ data: [{ data: { views: ['tasks'] } }, { data: { views: ['run-map', 'findings'] } }] })
    expect(withPopoutsHome(gone()).grid.root).toMatchObject({ data: [{ data: { views: ['tasks', 'findings'] } }, { data: { views: ['run-map'] } }] })
    const empty = arrangement({ grid: { ...grid, root: { type: 'branch', data: [], size: 800 } }, popoutGroups: [popout('out', ['findings'], 'gone')] })
    expect(withPopoutsHome(empty).grid.root).toEqual({ type: 'branch', data: [leaf('out', ['findings'], { size: 1000 })], size: 800 })
  })

  it('all go back from a window split in two', () => {
    const split = { grid: { root: { type: 'branch', data: [leaf('out', ['findings']), leaf('out2', ['files', 'diff'])], size: 300 }, width: 400, height: 300, orientation: 'HORIZONTAL' }, gridReferenceGroup: 'g1', position: null }
    const json = withPopoutsHome(arrangement({ popoutGroups: [split] }))
    expect(json.grid.root).toMatchObject({ data: [{ data: { views: ['tasks', 'run-map', 'findings', 'files', 'diff'], activeView: 'findings' } }] })
  })
})

describe('a page with a popped-out panel', () => {
  let mounted: Mounted | undefined
  afterEach(() => {
    mounted?.unmount()
    mounted = undefined
    vi.restoreAllMocks()
  })

  // jsdom opens no window: the dock says, as it would, that the panel is in one. A region of the page that the panel left
  // empty is folded by then.
  function popOut(m: Mounted, id: string) {
    const real = m.api.toJSON.bind(m.api)
    const home = m.api.getPanel(id)!.group.id
    return vi.spyOn(m.api, 'toJSON').mockImplementation(() => {
      const json = structuredClone(real())
      const groups = [...Object.values(json.edgeGroups ?? {}).map((dock) => dock?.group), ...(json.grid.root.data as { data: unknown }[]).map((node) => node.data)] as { id: string; views: string[]; activeView?: string }[]
      const from = groups.find((group) => group?.id === home)!
      from.views = from.views.filter((view) => view !== id)
      if (from.activeView === id) from.activeView = from.views[0]
      for (const dock of Object.values(json.edgeGroups ?? {})) if (dock?.group === (from as unknown) && !from.views.length) Object.assign(dock, { collapsed: true, visible: false })
      return { ...json, activeGroup: 'out', popoutGroups: [popout('out', [id], home)] }
    })
  }

  it('has it back in its place after another page', () => {
    mounted = mountWorkbench({}, [], '#/runs/k1/tasks')
    const m = mounted
    expect(where(m.api, 'inspector')).toBe('right')
    const dock = popOut(m, 'inspector')
    m.store.go('#/home')
    dock.mockRestore()
    expect(m.api.getPanel('inspector')).toBeUndefined()
    m.store.go('#/runs/k1/tasks')
    expect(where(m.api, 'inspector')).toBe('right')
  })

  it('has it back open when it was alone in its pane', () => {
    mounted = mountWorkbench({}, [], '#/library/agents')
    const m = mounted
    expect(m.api.getPanel('agent-check')!.group.panels).toHaveLength(1)
    const dock = popOut(m, 'agent-check')
    m.store.go('#/home')
    dock.mockRestore()
    m.store.go('#/library/agents')
    expect(where(m.api, 'agent-check')).toBe('right')
    expect(m.api.isEdgeGroupVisible('right')).toBe(true)
    expect(m.api.getEdgeGroup('right')!.isCollapsed()).toBe(false)
  })

  it('has it back in its place after Undo of a reset', () => {
    mounted = mountWorkbench({}, [], '#/runs/k1/tasks')
    const m = mounted
    m.api.addFloatingGroup(m.api.getPanel('inspector')!)
    m.store.moveTo(m.api.getPanel('inspector')!, 'drawer')
    expect(where(m.api, 'inspector')).toBe('bottom')
    const dock = popOut(m, 'inspector')
    m.store.resetPage()
    dock.mockRestore()
    expect(where(m.api, 'inspector')).toBe('right')
    m.store.undo()
    expect(where(m.api, 'inspector')).toBe('bottom')
  })

  it('gives it to a copy of the workspace it is on', async () => {
    mounted = mountWorkbench()
    const m = mounted
    const id = await m.store.newWorkspace('One', { blank: true })
    m.store.addFromHeader('findings')
    m.store.addFromHeader('files')
    const dock = popOut(m, 'files')
    await m.store.newWorkspace('Two', { copy: id })
    dock.mockRestore()
    expect(m.store.workspaceName(m.store.workspaceShown()!)).toBe('Two')
    expect(m.api.panels.map((panel) => panel.id)).toEqual(['findings', 'files'])
  })
})
