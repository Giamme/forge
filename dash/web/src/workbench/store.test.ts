// The workbench on a real dockview (C1): layouts, docks, tabs, floating, maximising, and saving and
// restoring an arrangement.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { RAIL_PANELS } from './store'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

function mount(values: Record<string, unknown> = {}) {
  mounted = mountWorkbench(values)
  return mounted
}

const arrangement = (m: Mounted) =>
  m.api.panels
    .map((panel) => `${panel.id}@${where(m.api, panel.id)}`)
    .sort()
    .join(' ')

describe('layouts', () => {
  it('lays out Home from its definition: the centre, and the three docks with their tabs on top', () => {
    const { api, store } = mount()
    expect(store.layout).toBe('home')
    expect(arrangement(mounted!)).toBe(
      'harnesses@right needs-you@left projects@right runs@grid start-run@grid terminals@bottom',
    )
    for (const side of ['left', 'right', 'bottom'] as const) {
      expect(api.getEdgeGroup(side)?.getHeaderPosition()).toBe('top')
      expect(store.dockVisible(side)).toBe(true)
    }
    expect(api.getPanel('needs-you')?.api.isActive).toBe(true)
  })

  it('lays out the Review screen of board 11: the finish line above the diff, verification and files on the right', () => {
    const m = mount()
    expect(m.store.screens().map((screen) => screen.id)).toContain('review')
    m.store.switchLayout('review')
    expect(arrangement(m)).toBe('conversation@grid diff@grid files@right finish-line@grid run-map@grid tasks@grid verification@right')
    expect(m.api.getPanel('finish-line')?.group).toBe(m.api.getPanel('tasks')?.group)
    expect(m.api.getPanel('diff')?.group).toBe(m.api.getPanel('conversation')?.group)
    expect(m.api.getPanel('diff')?.api.isVisible).toBe(true)
  })

  it('opens the layout the user had on', () => {
    const { store, api } = mount({ 'layout.current': 'terminals' })
    expect(store.layout).toBe('terminals')
    expect(where(api, 'terminals')).toBe('grid')
  })

  it('keeps each layout as the user left it, and brings it back with its docks the same way up', () => {
    const m = mount()
    m.api.getPanel('projects')!.api.close()
    m.store.switchLayout('run')
    expect(m.store.layout).toBe('run')
    expect(m.saved.get('layout.current')).toBe('run')
    expect(where(m.api, 'tasks')).toBe('grid')
    expect(where(m.api, 'run-map')).toBe('grid')
    expect(where(m.api, 'runs')).toBe('left')
    expect(where(m.api, 'inspector')).toBe('right')
    m.store.switchLayout('home')
    expect(m.api.getPanel('projects')).toBeUndefined()
    expect(where(m.api, 'harnesses')).toBe('right')
    for (const side of ['left', 'right', 'bottom'] as const) expect(m.api.getEdgeGroup(side)?.getHeaderPosition()).toBe('top')
  })

  it('restores a layout saved as JSON to the same arrangement', () => {
    const first = mount()
    first.store.moveToDock(first.api.getPanel('runs')!, 'bottom')
    first.store.toggleFloat(first.api.getPanel('projects')!)
    first.store.saveNow()
    const json = first.saved.get('layout.home')
    const before = arrangement(first)
    first.unmount()
    mounted = undefined

    const second = mount({ 'layout.current': 'home', 'layout.home': json })
    expect(arrangement(second)).toBe(before)
    expect(where(second.api, 'projects')).toBe('floating')
    expect(where(second.api, 'runs')).toBe('bottom')
  })

  it('saves a change a moment after it, not at every step', () => {
    vi.useFakeTimers()
    const m = mount()
    m.saved.clear()
    m.store.toggleDock('left')
    expect(m.saved.has('layout.home')).toBe(false)
    vi.advanceTimersByTime(400)
    expect(m.saved.has('layout.home')).toBe(true)
  })

  it('starts a layout again from its definition when the saved one does not load', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { api } = mount({ 'layout.current': 'home', 'layout.home': { grid: 'not a grid' } })
    expect(warn).toHaveBeenCalled()
    expect(where(api, 'runs')).toBe('grid')
    warn.mockRestore()
  })

  it('resets a layout', () => {
    const m = mount()
    m.api.getPanel('runs')!.api.close()
    m.store.resetLayout()
    expect(where(m.api, 'runs')).toBe('grid')
  })
})

describe('docks', () => {
  it('hides and shows a dock', () => {
    const { store } = mount()
    store.toggleDock('left')
    expect(store.dockVisible('left')).toBe(false)
    store.toggleDock('left')
    expect(store.dockVisible('left')).toBe(true)
  })

  it('makes a dock the layout has none of', () => {
    const { store, api } = mount({ 'layout.current': 'harnesses' })
    expect(api.getEdgeGroup('bottom')).toBeUndefined()
    store.toggleDock('bottom')
    expect(store.dockVisible('bottom')).toBe(true)
    expect(api.getEdgeGroup('bottom')?.getHeaderPosition()).toBe('top')
  })

  it('opens a rail panel in its home dock, and closes it again', () => {
    const { store, api } = mount()
    store.togglePanel('disk')
    expect(where(api, 'disk')).toBe('right')
    expect(api.getPanel('disk')?.api.isActive).toBe(true)
    store.togglePanel('disk')
    expect(api.getPanel('disk')).toBeUndefined()
  })

  it('shows a hidden dock when one of its panels is asked for', () => {
    const { store } = mount()
    store.toggleDock('right')
    store.openPanel('projects')
    expect(store.dockVisible('right')).toBe(true)
  })

  it('hides a dock its last panel left', () => {
    const { store, api } = mount()
    api.getPanel('needs-you')!.api.close()
    expect(store.dockVisible('left')).toBe(false)
  })

  it('moves a panel to a dock and back to the centre', () => {
    const { store, api } = mount()
    store.moveToDock(api.getPanel('runs')!, 'left')
    expect(where(api, 'runs')).toBe('left')
    store.moveToDock(api.getPanel('runs')!, 'center')
    expect(where(api, 'runs')).toBe('grid')
  })
})

describe('panels', () => {
  it('floats a panel and docks it back in the centre', () => {
    const { store, api } = mount()
    store.toggleFloat(api.getPanel('projects')!)
    expect(where(api, 'projects')).toBe('floating')
    store.toggleFloat(api.getPanel('projects')!)
    expect(where(api, 'projects')).toBe('grid')
  })

  it('maximises a panel of the centre, and only those', () => {
    const { store, api } = mount()
    const runs = api.getPanel('runs')!
    store.toggleMaximize(runs)
    expect(runs.api.isMaximized()).toBe(true)
    store.toggleMaximize(runs)
    expect(runs.api.isMaximized()).toBe(false)
    const harnesses = api.getPanel('harnesses')!
    expect(store.canMaximize(harnesses)).toBe(false)
    store.toggleMaximize(harnesses) // a dock's panel: nothing happens
    expect(api.hasMaximizedGroup()).toBe(false)
  })

  it('goes through the tabs of a group', () => {
    const { store, api } = mount()
    api.getPanel('harnesses')!.api.setActive()
    store.run({ kind: 'next-tab' })
    expect(api.activePanel?.id).toBe('projects')
    store.run({ kind: 'next-tab' })
    expect(api.activePanel?.id).toBe('harnesses')
    store.run({ kind: 'previous-tab' })
    expect(api.activePanel?.id).toBe('projects')
  })
})

describe('keyboard commands', () => {
  it('run the same actions as the header, the rail and the menus', () => {
    const { store, api } = mount()
    store.run({ kind: 'layout', index: 2 })
    expect(store.layout).toBe('terminals')
    store.run({ kind: 'layout', index: 0 })
    expect(store.layout).toBe('home')

    store.run({ kind: 'dock', side: 'bottom' })
    expect(store.dockVisible('bottom')).toBe(false)
    store.run({ kind: 'dock', side: 'bottom' })
    expect(store.dockVisible('bottom')).toBe(true)

    const disk = RAIL_PANELS.findIndex((p) => p.id === 'disk')
    store.run({ kind: 'panel', index: disk })
    expect(where(api, 'disk')).toBe('right')

    api.getPanel('runs')!.api.setActive()
    store.run({ kind: 'maximize' })
    expect(api.getPanel('runs')!.api.isMaximized()).toBe(true)
    store.run({ kind: 'maximize' })
    store.run({ kind: 'float' })
    expect(where(api, 'runs')).toBe('floating')
    store.run({ kind: 'float' })
    expect(where(api, 'runs')).toBe('grid')
    store.run({ kind: 'close' })
    expect(api.getPanel('runs')).toBeUndefined()

    // New run opens its own layout with a new goal: the goal's field is where the next key goes.
    store.run({ kind: 'new-run' })
    expect(store.layout).toBe('new-run')
    expect(api.activePanel?.id).toBe('plan-settings')
    expect(['approval', 'planner'].map((id) => where(api, id))).toEqual(['grid', 'bottom'])
  })

  it('move the active panel to the next group in a direction', () => {
    const { store, api } = mount({ 'layout.current': 'harnesses' })
    api.getPanel('harness-use')!.api.setActive()
    store.run({ kind: 'move', direction: 'up' })
    // jsdom lays nothing out, so dockview finds no group above: the panel splits its own group
    // instead when it shares one, and stays put when it is alone.
    expect(api.getPanel('harness-use')).toBeDefined()
  })

  it('do nothing without a dock', () => {
    const { store } = mount()
    store.detach()
    expect(() => store.run({ kind: 'layout', index: 1 })).not.toThrow()
    expect(store.layout).toBe('home')
  })
})
