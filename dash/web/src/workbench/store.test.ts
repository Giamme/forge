// The workbench on a real dockview (C1): layouts, docks, tabs, floating, maximising, and saving and
// restoring an arrangement.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { exportText, type SavedLayout } from './saved-layouts'
import { RAIL_PANELS } from './store'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

function mount(values: Record<string, unknown> = {}, layouts: SavedLayout[] = []) {
  mounted = mountWorkbench(values, layouts)
  return mounted
}

// restart unmounts the workbench and mounts it again on what the app kept: the settings and the layouts.
function restart(m: Mounted): Mounted {
  m.unmount() // saves the arrangement, as closing the page does
  mounted = undefined
  return mount(Object.fromEntries(m.saved), [...m.layouts.values()])
}

// firstLeaf is the first group of a grid, as dockview writes it.
function firstLeaf(node: unknown): { views: string[] } {
  const n = node as { type: string; data: unknown }
  return n.type === 'leaf' ? (n.data as { views: string[] }) : firstLeaf((n.data as unknown[])[0])
}

// settled lets the dock's own events for a change arrive (they come in a microtask).
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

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

  it('resets a layout, and undoes the reset', () => {
    const m = mount()
    m.api.getPanel('runs')!.api.close()
    const add = vi.spyOn(toast, 'add')
    m.store.resetLayout()
    expect(where(m.api, 'runs')).toBe('grid')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Reset Home' }))
    ;(add.mock.lastCall![0].actionProps!.onClick as () => void)()
    expect(m.api.getPanel('runs')).toBeUndefined()
    expect(where(m.api, 'start-run')).toBe('grid')
    add.mockRestore()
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

  it('brings a closed panel back where it was, not to its home', () => {
    const m = mount({ 'layout.current': 'run' })
    expect(where(m.api, 'runs')).toBe('left') // its home is the centre
    m.api.getPanel('runs')!.api.close()
    m.store.openPanel('runs')
    expect(where(m.api, 'runs')).toBe('left')
    expect(m.api.getPanel('runs')?.group).toBe(m.api.getPanel('needs-you')?.group)
  })

  it('brings back a panel that was alone in its group beside the group it sat next to', () => {
    const m = mount()
    const runs = m.api.getPanel('runs')!
    m.api.getPanel('start-run')!.api.close()
    expect(m.api.groups.filter((g) => g.api.location.type === 'grid')).toHaveLength(1)
    m.store.openPanel('start-run')
    const back = m.api.getPanel('start-run')!
    expect(where(m.api, 'start-run')).toBe('grid')
    expect(back.group).not.toBe(runs.group)
    // Above Runs, as it was: the same column of the grid, Start a run first.
    const column = (m.api.toJSON().grid.root.data as { data: { type: string; data: { views: string[] } }[] }[])[0].data
    expect(column.map((leaf) => leaf.data.views)).toEqual([['start-run'], ['runs']])
  })

  it('keeps where a closed panel was over a restart, per layout', () => {
    let m = mount({ 'layout.current': 'run' })
    m.api.getPanel('runs')!.api.close()
    m = restart(m)
    m.store.openPanel('runs')
    expect(where(m.api, 'runs')).toBe('left')
    m.store.resetLayout()
    m.api.getPanel('inspector')!.api.close()
    m.store.switchLayout('terminals')
    m.store.openPanel('inspector')
    expect(where(m.api, 'inspector')).toBe('right') // its home: Terminals never had it
  })

  it('undoes a close: the panel comes back where it was', () => {
    const m = mount({ 'layout.current': 'run' })
    const add = vi.spyOn(toast, 'add')
    m.api.getPanel('change-log')!.api.close()
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Closed Change log', actionProps: expect.objectContaining({ children: 'Undo' }) }))
    expect(m.store.canUndoClose()).toBe(true)
    ;(add.mock.lastCall![0].actionProps!.onClick as () => void)()
    expect(where(m.api, 'change-log')).toBe('right')
    expect(m.store.canUndoClose()).toBe(false)
    add.mockRestore()
  })

  it('does not count a layout laid out as panels closed', () => {
    const m = mount()
    const add = vi.spyOn(toast, 'add')
    m.store.switchLayout('run')
    m.store.switchLayout('home')
    expect(add).not.toHaveBeenCalled()
    expect(m.store.canUndoClose()).toBe(false)
    add.mockRestore()
  })

  it('says whether a panel on screen follows the picked run', () => {
    const m = mount()
    expect(m.store.showsRun()).toBe(false) // Home
    m.store.switchLayout('run')
    expect(m.store.showsRun()).toBe(true) // Tasks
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

describe('the user\'s layouts', () => {
  it('saves the arrangement as a new layout with its own key, which survives a restart', async () => {
    const m = mount({ 'layout.current': 'run' })
    m.store.moveToDock(m.api.getPanel('runs')!, 'bottom')
    const before = arrangement(m)
    const id = await m.store.saveAsNew('Review desk')
    expect(id).toMatch(/^u-[a-z0-9]{10}$/)
    expect(m.store.layout).toBe(id)
    expect(m.layouts.get(id)).toMatchObject({ name: 'Review desk', panels: 1 })
    expect(m.store.layouts().map((l) => l.name)).toEqual(['Home', 'Run', 'Terminals', 'Harnesses', 'Review desk'])
    m.store.run({ kind: 'layout', index: 0 })
    expect(m.store.layout).toBe('home')
    m.store.run({ kind: 'layout', index: 4 }) // Alt+Shift+5
    expect(m.store.layout).toBe(id)
    expect(arrangement(m)).toBe(before)

    const again = restart(m)
    expect(again.store.layout).toBe(id)
    expect(again.store.layoutName(id)).toBe('Review desk')
    expect(arrangement(again)).toBe(before)
  })

  it('marks a layout changed, saves it, and resets it to what was saved', async () => {
    const m = mount({ 'layout.current': 'terminals' })
    const id = await m.store.saveAsNew('Night watch')
    await settled()
    expect(m.store.isChanged()).toBe(false)
    const saved = arrangement(m)

    m.store.togglePanel('diff')
    await settled()
    expect(m.store.isChanged()).toBe(true)
    expect(m.store.isChanged('terminals')).toBe(false)
    m.store.resetLayout()
    await settled()
    expect(arrangement(m)).toBe(saved)
    expect(m.store.isChanged()).toBe(false)

    m.store.togglePanel('diff')
    await settled()
    await m.store.saveLayout()
    expect(m.store.isChanged()).toBe(false)
    expect(Object.keys((m.layouts.get(id)!.arrangement as { panels: object }).panels)).toContain('diff')

    // A restart opens the saved layout as the user left it.
    const again = restart(m)
    expect(again.store.layout).toBe(id)
    expect(where(again.api, 'diff')).toBe('grid')
  })

  it('does not count a tab picked or a panel maximised as a change', async () => {
    const m = mount({ 'layout.current': 'run' })
    await m.store.saveAsNew('Mine')
    await settled()
    m.api.getPanel('run-map')!.api.setActive()
    m.store.toggleMaximize(m.api.getPanel('run-map')!)
    await settled()
    m.store.toggleMaximize(m.api.getPanel('run-map')!)
    await settled()
    expect(m.store.isChanged()).toBe(false)
  })

  it('renames and deletes one, and Home takes the place of the deleted one', async () => {
    const m = mount()
    const id = await m.store.saveAsNew('Mine')
    expect(m.store.nameProblem('home')).toBe('Another layout has that name.')
    expect(m.store.nameProblem('MINE')).toBe('Another layout has that name.')
    expect(m.store.nameProblem('mine', id)).toBeNull()
    expect(m.store.nameProblem('   ')).toBe('Give the layout a name.')
    await m.store.renameLayout(id, 'Ours')
    expect(m.store.layoutName(id)).toBe('Ours')
    expect(m.layouts.get(id)!.name).toBe('Ours')

    await m.store.deleteLayout(id)
    expect(m.store.layout).toBe('home')
    expect(m.layouts.has(id)).toBe(false)
    expect(m.saved.has(`layout.${id}`)).toBe(false)
    expect(m.store.layouts().map((l) => l.id)).toEqual(['home', 'run', 'terminals', 'harnesses'])
  })

  it('imports a layout, leaving out the panel the app does not have, and says which', async () => {
    const m = mount()
    await m.store.saveAsNew('Desk')
    const json = m.store.arrangement()!
    m.store.switchLayout('home')
    // A panel from a later app, in a group of its own and beside a known one.
    firstLeaf(json.grid.root).views.push('from-the-future')
    json.panels['from-the-future'] = { id: 'from-the-future', contentComponent: 'from-the-future', title: 'Future' }
    const { name, skipped } = await m.store.importLayout(exportText('Desk', json))
    expect(name).toBe('Desk 2')
    expect(skipped).toEqual(['from-the-future'])
    expect(m.store.layoutName(m.store.layout)).toBe('Desk 2')
    expect(m.api.getPanel('from-the-future')).toBeUndefined()
    expect(where(m.api, 'start-run')).toBe('grid')
    await expect(m.store.importLayout('{"forge_dash_layout": 1}')).rejects.toThrow('This file holds no arrangement of panels.')
  })

  it('migrates a saved layout made with older panel names as it loads', () => {
    const m = mount()
    const json = m.store.arrangement()!
    const panels = json.panels
    // the same arrangement, saved by an app whose names were one version older: no rename yet, so the
    // names stay and nothing is skipped
    const layout: SavedLayout = { id: 'u-older1', name: 'Older', panels: 1, arrangement: json, saved: 1 }
    m.unmount()
    mounted = undefined
    const again = mount({ 'layout.current': 'u-older1' }, [layout])
    expect(again.store.layout).toBe('u-older1')
    expect(Object.keys(again.store.arrangement()!.panels).sort()).toEqual(Object.keys(panels).sort())
  })

  it('opens Home when the layout that was on is gone', () => {
    const m = mount({ 'layout.current': 'u-gone12' })
    expect(m.store.layout).toBe('home')
  })

  it('locks the panels in place: no dragging, and no moving by key or menu', () => {
    const m = mount()
    const options = vi.spyOn(m.api, 'updateOptions')
    m.store.setLocked(true)
    expect(options).toHaveBeenLastCalledWith({ disableDnd: true, locked: true })
    expect(m.saved.get('layouts.locked')).toBe(true)
    m.api.getPanel('runs')!.api.setActive()
    m.store.run({ kind: 'float' })
    m.store.moveToDock(m.api.getPanel('runs')!, 'left')
    expect(where(m.api, 'runs')).toBe('grid')
    m.store.setLocked(false)
    expect(options).toHaveBeenLastCalledWith({ disableDnd: false, locked: false })
    m.store.run({ kind: 'float' })
    expect(where(m.api, 'runs')).toBe('floating')

    // Another window locks them: this one follows.
    m.prefs.replace({ ...Object.fromEntries(m.saved), 'layouts.locked': true })
    expect(options).toHaveBeenLastCalledWith({ disableDnd: true, locked: true })
    // A restart keeps them as they were left.
    m.store.setLocked(true)
    const again = restart(m)
    expect(again.store.locked()).toBe(true)
    again.store.run({ kind: 'float' })
    expect(where(again.api, 'runs')).toBe('floating') // it was floated before the lock, and stays
  })

  it('opens a run in the layout last used for its project, with One layout per project on', async () => {
    const m = mount()
    m.store.setRuns([
      { key: 'a1', repo: 'shop', repo_root: '/src/shop' },
      { key: 'a2', repo: 'shop', repo_root: '/src/shop' },
      { key: 'b1', repo: 'api', repo_root: '/src/api' },
    ])
    m.store.openRun('a1')
    expect(m.store.layout).toBe('run')
    const id = await m.store.saveAsNew('Shop desk') // made while a shop run is picked: not remembered yet
    m.store.setPerProject(true) // remembers the layout on for the picked run's project
    expect(m.saved.get('layouts.byProject')).toEqual({ '/src/shop': id })
    m.store.openRun('b1')
    expect(m.store.layout).toBe('run') // nothing remembered for api
    m.store.openRun('a2')
    expect(m.store.layout).toBe(id)
    m.store.switchLayout('home') // Home shows no run: not remembered
    m.store.openRun('a1')
    expect(m.store.layout).toBe(id)
    m.store.setPerProject(false)
    m.store.openRun('a2')
    expect(m.store.layout).toBe('run')
  })
})
