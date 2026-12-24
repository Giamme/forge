// Guard rails (Z26): one Undo history for arrangement changes, 20 deep, in a notice, the page menu and its keys, with
// Redo; navigation and the app's own changes make no step; a panel the app no longer has leaves its place.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { TerminalInfo } from '@/lib/terminals'
import { fakeWindows, mountWorkbench, where, type Mounted } from '@/test/workbench'
import { registry } from './registry'
import { working, type Place } from './store'
import { gridOrder } from './terminal-views'
import { tileId } from './tiles'
import { describeChange, UNDO_DEPTH } from './undo-steps'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.restoreAllMocks()
})

function mount(values: Record<string, unknown> = {}) {
  mounted = mountWorkbench(values)
  mounted.store.setRuns([{ key: 'k1', repo: 'shop', repo_root: '/src/shop' }])
  return mounted
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('Undo (Z26)', () => {
  it('undoes a move, with its words in a notice and in the page menu', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    expect(m.store.canUndo()).toBe(false)
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    expect(where(m.api, 'change-log')).toBe('bottom')
    expect(m.store.undoLabel()).toBe('Moved Change log to the drawer')
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Moved Change log to the drawer' }))
    expect(m.store.isChanged()).toBe(true)
    m.store.undo()
    expect(where(m.api, 'change-log')).toBe('right')
    expect(m.store.isChanged()).toBe(false)
    expect(m.store.canUndo()).toBe(false)
  })

  it('undoes a tab dropped at the edge of the page, in one step', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const tasks = m.api.getPanel('tasks')!
    m.store.dropFromHeader('run-map', tasks.group, 'right')
    await settled()
    m.store.dropFromHeader('conversation', undefined, 'bottom')
    await settled()
    const conversation = m.api.getPanel('conversation')!
    expect(conversation.group.panels).toHaveLength(1)
    expect(conversation.group.width).toBeGreaterThanOrEqual(tasks.group.width + m.api.getPanel('run-map')!.group.width)
    m.store.undo()
    expect(m.api.getPanel('conversation')!.group.id).toBe(m.api.getPanel('tasks')!.group.id)
    expect(m.api.getPanel('run-map')!.group.id).not.toBe(m.api.getPanel('tasks')!.group.id)
    m.store.undo()
    expect(m.store.isChanged()).toBe(false)
  })

  it('undoes a close, an Add panel and a Reset, newest first', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.api.getPanel('change-log')!.api.close()
    await settled()
    expect(m.store.undoLabel()).toBe('Closed Change log')
    m.store.addFromHeader('worktrees')
    await settled()
    expect(m.store.undoLabel()).toBe('Added Worktrees')
    m.store.resetPage()
    expect(m.store.undoLabel()).toBe('Reset the Run page')
    m.store.undo()
    expect(m.store.hasPanel('worktrees')).toBe(true)
    m.store.undo()
    expect(m.store.hasPanel('worktrees')).toBe(false)
    m.store.undo()
    expect(where(m.api, 'change-log')).toBe('right')
    expect(m.store.canUndo()).toBe(false)
  })

  it('says what Add panel did, with Undo beside it, and nothing of a panel the app opens', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.openPanel('chats')
    await settled()
    expect(m.store.undoLabel()).toBe('Added Chats')
    expect(add).not.toHaveBeenCalled()
    m.store.addFromHeader('worktrees')
    await settled()
    const notice = add.mock.lastCall![0] as { title: string; actionProps: { onClick: () => void } }
    expect(notice.title).toBe('Added Worktrees')
    notice.actionProps.onClick()
    expect(m.store.hasPanel('worktrees')).toBe(false)
    expect(m.store.hasPanel('chats')).toBe(true)
  })

  // The notice shown last: its title, what else it says, and its Undo.
  const notices = () => {
    const add = vi.spyOn(toast, 'add')
    return () => {
      const { title, description, actionProps } = add.mock.lastCall![0] as { title: string; description?: string; actionProps: { onClick: () => void } }
      return { title, description, undo: actionProps.onClick }
    }
  }
  const runs = { command: ['/bin/zsh'], dir: '/src/shop' }
  const shell = (id: string, title: string): TerminalInfo => ({ ...runs, id, title, opener: 'you', cols: 80, rows: 24, pid: 100, started: '2026-12-21T10:00:00Z', running: true, attached: 1 })
  const launch = { ...runs, title: 'the server' }

  it('brings a closed tile back as it was: its name, its launch record, its place, and the others left alone', async () => {
    const notice = notices()
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    for (const n of [1, 2, 3]) m.store.openTile(shell(`t${n}`, n === 1 ? 'the server' : `shell ${n}`), { focus: false })
    await settled()
    const before = JSON.stringify(m.api.toJSON().grid)
    const others = ['t2', 't3'].map((id) => m.api.getPanel(tileId(id)))
    m.api.getPanel(tileId('t1'))!.api.close()
    await settled()
    expect(notice().title).toBe('Closed the server')
    expect(m.store.undoLabel()).toBe('Closed the server')
    notice().undo()
    expect(m.api.getPanel(tileId('t1'))).toMatchObject({ title: 'the server', params: { launch } })
    expect(JSON.stringify(m.api.toJSON().grid)).toBe(before)
    expect(['t2', 't3'].map((id) => m.api.getPanel(tileId(id)))).toEqual(others)
  })

  it('brings back a closed tile alone once the page has changed since', async () => {
    const notice = notices()
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    for (const n of [1, 2]) m.store.openTile(shell(`t${n}`, n === 1 ? 'the server' : 'shell 2'), { focus: false })
    await settled()
    m.api.getPanel(tileId('t1'))!.api.close()
    await settled()
    const { undo } = notice()
    m.store.moveTo(m.api.getPanel(tileId('t2'))!, 'drawer')
    await settled()
    undo()
    await settled()
    expect(m.api.getPanel(tileId('t1'))).toMatchObject({ title: 'the server', params: { launch } })
    expect(where(m.api, tileId('t2'))).toBe('bottom')
    // It came back as a change of its own: each Undo takes one back, the newest first.
    expect(m.store.undoLabel()).toBe('Added the server')
    m.store.undo()
    expect(m.store.hasPanel(tileId('t1'))).toBe(false)
    m.store.undo()
    expect(where(m.api, tileId('t2'))).toBe('grid')
    m.store.undo()
    expect(m.store.hasPanel(tileId('t1'))).toBe(true)
  })

  it('brings a panel of the left dock back to it', async () => {
    const notice = notices()
    const m = mount()
    m.store.go('#/library/skills')
    await settled()
    m.api.addEdgeGroup('left', { id: 'dock-left', initialSize: 260 })
    for (const id of ['chats', 'worktrees']) m.api.addPanel({ id, component: id, title: id, position: { referenceGroup: 'dock-left' } })
    await settled()
    const close = async () => {
      m.api.getPanel('chats')!.api.close()
      await settled()
      expect(m.store.hasPanel('chats')).toBe(false)
    }
    await close()
    notice().undo()
    expect(where(m.api, 'chats')).toBe('left')
    await settled()
    await close()
    const { undo } = notice()
    m.store.moveTo(m.api.getPanel('worktrees')!, 'drawer') // the dock is empty now
    await settled()
    undo()
    expect(where(m.api, 'chats')).toBe('left')
    expect(m.api.isEdgeGroupVisible('left')).toBe(true)
  })

  it('goes back to the page it is about when its Undo is pressed on another', async () => {
    const notice = notices()
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.api.getPanel('change-log')!.api.close()
    await settled()
    const closed = notice()
    m.store.go('#/library/skills')
    await settled()
    closed.undo()
    expect(window.location.hash).toBe('#/runs/k1/tasks')
    expect(where(m.api, 'change-log')).toBe('right')
    await settled()
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    const moved = notice()
    m.store.resetPage()
    const reset = notice()
    m.store.go('#/library/skills')
    await settled()
    reset.undo()
    expect(window.location.hash).toBe('#/runs/k1/tasks')
    expect(where(m.api, 'change-log')).toBe('bottom')
    m.store.go('#/library/skills')
    await settled()
    moved.undo()
    expect(window.location.hash).toBe('#/runs/k1/tasks')
    expect(where(m.api, 'change-log')).toBe('right')
    // Undone already: it goes nowhere.
    m.store.go('#/library/skills')
    moved.undo()
    expect(window.location.hash).toMatch(/^#\/library\/skills/)
  })

  it('names a panel opened in its own window, and docks it again; closing that window is no change', async () => {
    const notice = notices()
    const windows = fakeWindows()
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const inspector = () => m.api.getPanel('inspector')!
    const tabs = inspector().group.panels.map((panel) => panel.id)
    expect(tabs.at(-1)).not.toBe('inspector')
    await m.store.popout(inspector())
    await settled()
    expect(where(m.api, 'inspector')).toBe('popout')
    expect(notice().title).toBe('Opened Inspector in its own window')
    notice().undo()
    expect(where(m.api, 'inspector')).toBe('right')
    expect(windows[0].closed).toBe(true)
    expect(m.store.canUndo()).toBe(false)
    await settled()
    await m.store.popout(inspector())
    await settled()
    expect(m.store.canUndo()).toBe(true)
    windows[1].close()
    await settled()
    expect(where(m.api, 'inspector')).toBe('right')
    // At its own place among the tabs, not after them.
    expect(inspector().group.panels.map((panel) => panel.id)).toEqual(tabs)
    expect(m.store.canUndo()).toBe(false)
    // Out of its window to another place, and closed in one.
    await m.store.popout(inspector())
    m.store.moveTo(inspector(), 'drawer')
    await settled()
    expect(m.store.undoLabel()).toBe('Moved Inspector to the drawer')
    await m.store.popout(inspector())
    inspector().api.close()
    await settled()
    expect(m.store.undoLabel()).toBe('Closed Inspector')
    m.store.undo()
    expect(where(m.api, 'inspector')).toBe('bottom')
  })

  it('opens a panel that is alone in the detail pane in its own window too, and docks it again', async () => {
    const close = vi.spyOn(toast, 'close')
    const windows = fakeWindows()
    const m = mount()
    m.store.go('#/library/agents/list')
    await settled()
    const agent = () => m.api.getPanel('agent-check')!
    expect(where(m.api, 'agent-check')).toBe('right')
    expect(agent().group.panels).toHaveLength(1)
    await m.store.popout(agent())
    await settled()
    expect(where(m.api, 'agent-check')).toBe('popout')
    expect(m.store.undoLabel()).toBe('Opened Agent in its own window')
    expect(windows[0].document.title).toBe('Agent · Forge')
    // The pane it left goes, and the page is as it was but for the window: not Customized.
    expect(m.api.isEdgeGroupVisible('right')).toBe(false)
    expect(m.store.isChanged()).toBe(false)
    windows[0].close()
    await settled()
    expect(where(m.api, 'agent-check')).toBe('right')
    expect(m.api.isEdgeGroupVisible('right')).toBe(true)
    expect(m.api.getEdgeGroup('right')?.isCollapsed()).toBe(false)
    expect(m.store.canUndo()).toBe(false)
    expect(close).toHaveBeenCalledOnce()
    expect(m.store.isChanged()).toBe(false)
  })

  it('takes a pane away with the last panel moved out of it, and Undo brings both back', async () => {
    const m = mount()
    m.store.go('#/library/agents/list')
    await settled()
    m.store.moveTo(m.api.getPanel('agent-check')!, 'main')
    await settled()
    expect(where(m.api, 'agent-check')).toBe('grid')
    expect(m.api.isEdgeGroupVisible('right')).toBe(false)
    expect(m.store.isChanged()).toBe(true)
    m.store.undo()
    expect(where(m.api, 'agent-check')).toBe('right')
    expect(m.api.isEdgeGroupVisible('right')).toBe(true)
    expect(m.api.getEdgeGroup('right')?.isCollapsed()).toBe(false)
    m.store.moveTo(m.api.getPanel('agent-check')!, 'main')
    await settled()
    m.store.moveTo(m.api.getPanel('agent-check')!, 'detail')
    expect(where(m.api, 'agent-check')).toBe('right')
    expect(m.api.isEdgeGroupVisible('right')).toBe(true)
    expect(m.api.getEdgeGroup('right')?.isCollapsed()).toBe(false)
  })

  it('says so when the browser opens no window, and leaves the panel where it is', async () => {
    const add = vi.spyOn(toast, 'add')
    vi.spyOn(window, 'open').mockReturnValue(null)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    await m.store.popout(m.api.getPanel('inspector')!)
    await settled()
    expect(where(m.api, 'inspector')).toBe('right')
    expect(m.store.canUndo()).toBe(false)
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'The browser opened no window' }))
  })

  it(`keeps ${UNDO_DEPTH} steps`, async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const panel = () => m.api.getPanel('change-log')!
    for (let i = 0; i < UNDO_DEPTH + 5; i++) {
      m.store.moveTo(panel(), i % 2 ? 'detail' : 'drawer')
      await settled()
    }
    let undone = 0
    while (m.store.canUndo()) {
      m.store.undo()
      undone++
    }
    expect(undone).toBe(UNDO_DEPTH)
  })

  it('makes no step for going somewhere, and keeps each page’s steps to it', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    m.store.go('#/library/skills')
    await settled()
    expect(m.store.canUndo()).toBe(false)
    m.store.go('#/runs/k1/tasks')
    await settled()
    expect(m.store.undoLabel()).toBe('Moved Change log to the drawer')
  })

  it('does again what was undone, one by one, until the page changes', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const at = () => where(m.api, 'change-log')
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    m.store.moveTo(m.api.getPanel('change-log')!, 'main')
    await settled()
    expect(m.store.canRedo()).toBe(false)
    m.store.run({ kind: 'undo' })
    m.store.run({ kind: 'undo' })
    await settled()
    expect([at(), m.store.isChanged(), m.store.redoLabel()]).toEqual(['right', false, 'Moved Change log to the drawer'])
    m.store.run({ kind: 'redo' })
    await settled()
    expect([at(), m.store.isChanged(), m.store.undoLabel(), m.store.redoLabel()]).toEqual(['bottom', true, 'Moved Change log to the drawer', 'Moved Change log into the tabs of Tasks'])
    m.store.redo()
    await settled()
    expect([at(), m.store.canRedo()]).toEqual(['grid', false])
    m.store.undo()
    expect(at()).toBe('bottom')
    await settled()
    // Another change: what was undone is over.
    m.store.moveTo(m.api.getPanel('inspector')!, 'drawer')
    await settled()
    expect(m.store.canRedo()).toBe(false)
    m.store.redo()
    expect(at()).toBe('bottom')
  })

  it('has one notice for the changes of a page, whose key is about the last, and is Redo once pressed', async () => {
    const add = vi.spyOn(toast, 'add')
    const last = () => add.mock.lastCall![0] as unknown as { id: string; title: string; actionProps: { children: string; onClick: () => void } }
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    const { id } = last()
    m.store.moveTo(m.api.getPanel('inspector')!, 'drawer')
    await settled()
    expect(last()).toMatchObject({ id, title: 'Moved Inspector to the drawer', actionProps: { children: 'Undo' } })
    last().actionProps.onClick()
    await settled()
    expect(last()).toMatchObject({ id, title: 'Undone: Moved Inspector to the drawer', actionProps: { children: 'Redo' } })
    expect([where(m.api, 'inspector'), where(m.api, 'change-log')]).toEqual(['right', 'bottom'])
    last().actionProps.onClick()
    await settled()
    expect(last()).toMatchObject({ id, title: 'Moved Inspector to the drawer', actionProps: { children: 'Undo' } })
    expect(where(m.api, 'inspector')).toBe('bottom')
  })

  it('undoes a change and all since from its notice, and Redo does them again one by one', async () => {
    const notice = notices()
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.resetPage()
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    const { undo } = notice()
    m.store.moveTo(m.api.getPanel('inspector')!, 'drawer')
    await settled()
    undo()
    await settled()
    expect(notice().title).toBe('Undone: 2 changes')
    expect([where(m.api, 'change-log'), where(m.api, 'inspector')]).toEqual(['right', 'right'])
    m.store.redo()
    await settled()
    expect([where(m.api, 'change-log'), where(m.api, 'inspector')]).toEqual(['bottom', 'right'])
    m.store.redo()
    await settled()
    expect([where(m.api, 'change-log'), where(m.api, 'inspector')]).toEqual(['bottom', 'bottom'])
  })

  it('takes the notice of a move away when the app opens a panel by itself, which its key would close too', async () => {
    vi.spyOn(toast, 'add').mockReturnValue('')
    const close = vi.spyOn(toast, 'close')
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.moveTo(m.api.getPanel('change-log')!, 'drawer')
    await settled()
    m.store.openPanel('chats')
    await settled()
    expect(close).toHaveBeenCalledOnce()
    // That of a close brings back what was closed and nothing else, so it stays.
    close.mockClear()
    m.api.getPanel('change-log')!.api.close()
    await settled()
    m.store.openPanel('worktrees')
    await settled()
    expect(close).not.toHaveBeenCalled()
  })

  it('brings no tile back whose terminal the user ended, with Undo, Redo or the notice of its close', async () => {
    const notice = notices()
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    for (const n of [4, 5, 6]) m.store.openTile(shell(`t${n}`, `shell ${n}`), { focus: false })
    await settled()
    m.api.getPanel(tileId('t4'))!.api.close()
    await settled()
    const { undo } = notice()
    m.store.tileEnded(tileId('t4')) // ended from the sidebar
    m.store.tileEnded(tileId('t5')) // and one that the view shows
    const tiles = () => m.api.panels.map((panel) => panel.id)
    expect(tiles()).toEqual([tileId('t6')])
    undo()
    await settled()
    expect(tiles()).toEqual([tileId('t6')])
    while (m.store.canUndo()) m.store.undo()
    await settled()
    while (m.store.canRedo()) m.store.redo()
    await settled()
    expect(tiles().filter((id) => id !== tileId('t6'))).toEqual([])
  })

  it('names a move beside another panel and into its tabs', () => {
    const titles: Record<string, string> = { changes: 'Changes', tasks: 'Tasks', map: 'Map' }
    const title = (id: string) => titles[id] ?? id
    const before = new Map<string, Place>([
      ['tasks', { at: 'grid' as const, group: 'g1', index: 0 }],
      ['changes', { at: 'grid' as const, group: 'g1', index: 1 }],
      ['map', { at: 'grid' as const, group: 'g2', index: 0 }],
    ])
    const beside = new Map<string, Place>([...before, ['changes', { at: 'grid' as const, group: 'g3', index: 0, beside: { panel: 'tasks', direction: 'right' as const } }]])
    expect(describeChange(before, beside, title)?.label).toBe('Moved Changes beside Tasks')
    const by = (direction: 'left' | 'above' | 'below') => new Map<string, Place>([...before, ['changes', { at: 'grid', group: 'g3', index: 0, beside: { panel: 'tasks', direction } }]])
    expect(describeChange(before, by('left'), title)?.label).toBe('Moved Changes beside Tasks')
    expect(describeChange(before, by('above'), title)?.label).toBe('Moved Changes above Tasks')
    expect(describeChange(before, by('below'), title)?.label).toBe('Moved Changes below Tasks')
    const tabs = new Map<string, Place>([...before, ['changes', { at: 'grid' as const, group: 'g2', index: 1 }]])
    expect(describeChange(before, tabs, title)?.label).toBe('Moved Changes into the tabs of Map')
    expect(describeChange(before, before, title)).toBeNull()
  })

  it('names the tab that went past others, which only made room for it', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const { group } = m.api.getPanel('tasks')!
    const tabs = group.panels.map(({ id }) => id)
    expect(tabs.length).toBeGreaterThan(3)
    m.api.getPanel('run-map')!.api.moveTo({ group, index: tabs.length - 1 })
    await settled()
    expect(group.panels.map(({ id }) => id)).toEqual([...tabs.filter((id) => id !== 'run-map'), 'run-map'])
    expect(m.store.undoLabel()).toBe('Moved Map')
  })

  it("calls a tab of the page by the page's word for it, wherever it stands on that page", async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.dropFromHeader('run-map', undefined, 'bottom')
    await settled()
    expect(m.store.undoLabel()).toBe('Moved Map below Tasks')
    expect(m.store.nameOf('run-map')).toBe('Map')
    expect(m.api.getPanel('run-map')!.title).toBe('Run map') // what it is called on any other page
    m.store.go('#/home')
    await settled()
    expect(m.store.nameOf('run-map')).toBe('Run map')
  })

  it('takes a tab of the page dropped on an edge of the page along that edge, and back', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const main = () => gridOrder(m.api).map((group) => group.panels.map(({ id }) => id).join(' '))
    const before = main()
    expect(before).toHaveLength(1)
    m.store.dropFromHeader('run-changes', undefined, 'bottom')
    await settled()
    expect(main()).toEqual([before[0].replace(' run-changes', ''), 'run-changes'])
    expect(m.store.undoLabel()).toBe('Moved Changes below Tasks')
    m.store.undo()
    expect(main()).toEqual(before)
  })

  it('says where several went that were dragged together', () => {
    const title = (id: string) => ({ map: 'Map', 'terminal:one': 'claude' })[id] ?? id
    const grid = (group: string, index: number, beside?: string): Place => ({ at: 'grid', group, index, ...(beside && { beside: { panel: beside, direction: 'right' } }) })
    const before = new Map<string, Place>([['terminal:one', grid('g1', 0)], ['terminal:two', grid('g2', 0)], ['terminal:three', grid('g2', 1)], ['map', grid('g3', 0)]])
    const with_ = (...places: [string, Place][]) => describeChange(before, new Map([...before, ...places]), title)?.label
    expect(with_(['terminal:two', grid('g1', 1)], ['terminal:three', grid('g1', 2)])).toBe('Moved 2 terminals into the tabs of claude')
    expect(with_(['terminal:two', grid('g4', 0, 'map')], ['terminal:three', grid('g4', 1, 'map')])).toBe('Moved 2 terminals beside Map')
    expect(with_(['terminal:two', { at: 'edge', side: 'bottom', index: 0 }], ['terminal:three', { at: 'edge', side: 'bottom', index: 1 }])).toBe('Moved 2 terminals to the drawer')
    expect(with_(['terminal:two', { at: 'popout' }], ['terminal:three', { at: 'popout' }])).toBe('Opened 2 terminals in a window of their own')
    expect(with_(['terminal:two', { at: 'floating' }], ['map', { at: 'floating' }])).toBe('Floated 2 panels')
    expect(with_(['terminal:two', grid('g1', 1)], ['terminal:three', { at: 'floating' }])).toBe('Moved 2 terminals')
    expect(describeChange(before, new Map([...before].filter(([id]) => !id.startsWith('terminal:t'))), title)?.label).toBe('Closed 2 terminals')
  })
})

describe('a panel the app no longer has (Z26)', () => {
  it('leaves a gone panel in its place, named after it, which closes like any panel', async () => {
    const add = vi.spyOn(toast, 'add')
    let m = mount()
    m.store.go('#/library/skills')
    await settled()
    const kept = JSON.parse(JSON.stringify(m.api.toJSON())) as { panels: Record<string, { id: string; title?: string }>; grid: unknown }
    m.unmount()
    mounted = undefined
    // An update took the Marketplace out: the page the user had arranged still names it.
    const text = JSON.stringify(kept).replaceAll('"skill-market"', '"skill-shop"').replaceAll('"Skill marketplace"', '"Skill shop"')
    m = mount({ [working('library/skills')]: { ...JSON.parse(text), forge_panels: 1 }, 'pages.changed': ['library/skills'] })
    m.store.go('#/library/skills')
    const gone = m.api.getPanel('gone:skill-shop')
    expect(gone?.title).toBe('Skill shop')
    expect(gone?.params).toEqual({ was: 'skill-shop' })
    expect(add).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'This page lost a panel' }))
    gone!.api.close()
    expect(m.api.getPanel('gone:skill-shop')).toBeUndefined()
  })
})

describe('a locked page (Z26)', () => {
  it('closes nothing by key', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.setLocked(true)
    m.api.getPanel('change-log')!.api.setActive()
    m.store.run({ kind: 'close' })
    expect(m.store.hasPanel('change-log')).toBe(true)
  })

  it('says why a key does nothing in it, and unlocks it', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.api.getPanel('change-log')!.api.setActive()
    m.store.setLocked(true)
    m.store.run({ kind: 'focus', direction: 'left' }) // changes nothing in the page
    expect(add).not.toHaveBeenCalled()
    m.api.getPanel('change-log')!.api.setActive()
    m.store.run({ kind: 'float' })
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'page-locked', title: 'This page is locked' }))
    expect(where(m.api, 'change-log')).not.toBe('floating')
    const { actionProps } = add.mock.lastCall![0] as { actionProps: { onClick: () => void } }
    actionProps.onClick()
    expect(m.store.locked()).toBe(false)
    add.mockClear()
    m.store.run({ kind: 'float' })
    expect(add).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'page-locked' }))
    expect(where(m.api, 'change-log')).toBe('floating')
  })
})
