// Workspaces and the move from today's shell (Z24): new (blank, from a template, a copy), delete with Undo,
// a workspace's own run, and the one-time move, tried on arrangements today's app makes.
import { createDockview, type DockviewApi } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { PrefsStore } from '@/lib/prefs'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { History } from './history'
import { build, LAYOUT_BY_ID } from './layouts'
import { MOVED_KEY, planV1, V1_KEY, workspaceIdOf, type Moved } from './migrate-v1'
import { registry } from './registry'
import { isArrangement, LayoutsStore, type SavedLayout } from './saved-layouts'
import { WorkbenchStore, working } from './store'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.restoreAllMocks()
})

function mount(values: Record<string, unknown> = {}, layouts: SavedLayout[] = [], hash = '') {
  mounted = mountWorkbench(values, layouts, hash)
  mounted.store.setRuns([
    { key: 'k1', repo: 'shop', repo_root: '/src/shop' },
    { key: 'k2', repo: 'shop', repo_root: '/src/shop' },
  ])
  return mounted
}

function restart(m: Mounted): Mounted {
  const hash = window.location.hash
  m.unmount()
  mounted = undefined
  return mount(Object.fromEntries(m.saved), [...m.layouts.values()], hash)
}

const settled = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const hash = () => window.location.hash

// todays is an arrangement as today's app keeps it: one of its built-in layouts, laid out by the same
// builder, changed by the user (change), with the panels version it writes beside it.
function todays(id: string, change?: (api: DockviewApi) => void): Record<string, unknown> {
  const element = document.createElement('div')
  document.body.append(element)
  const api = createDockview(element, { createComponent: () => ({ element: document.createElement('div'), init: () => {} }) })
  api.layout(1396, 830)
  build(api, LAYOUT_BY_ID[id])
  change?.(api)
  const json = { ...(api.toJSON() as unknown as Record<string, unknown>), forge_panels: 1 }
  api.dispose()
  element.remove()
  return json
}

// The user closed the Inspector and moved the Map beside Tasks.
const reshaped = (api: DockviewApi) => {
  api.getPanel('inspector')?.api.close()
  const map = api.getPanel('run-map')!
  map.api.moveTo({ group: api.getPanel('tasks')!.group, position: 'right' })
}

const savedLayout = (id: string, name: string, arrangement: Record<string, unknown>): SavedLayout => ({ id, name, panels: 1, arrangement, saved: 1797000000 })

describe('the move from today’s shell (Z24)', () => {
  it('makes a changed built-in layout a workspace named after it, and keeps the old settings under layouts.v1', async () => {
    const run = todays('run', reshaped)
    const m = mount({
      'layout.current': 'run',
      'layouts.changed': ['run'],
      'layout.run': run,
      'layout.home': todays('home'),
      'rail.labels': true,
      'layouts.locked': true,
      'layouts.places': { run: { inspector: { at: 'edge', side: 'right', index: 0 } }, 'runs/run': { verification: { at: 'edge', side: 'right', index: 1 } } },
    })
    await settled()
    const id = workspaceIdOf('run')
    expect(m.layouts.get(id)?.name).toBe('Run')
    expect(m.prefs.get('layout.run')).toBeUndefined()
    expect(m.prefs.get('layout.home')).toBeUndefined()
    expect(m.prefs.get('layout.current')).toBeUndefined()
    expect(m.prefs.get('layouts.changed')).toBeUndefined()
    expect(m.prefs.get('rail.labels')).toBeUndefined()
    expect(m.prefs.get('layouts.locked')).toBeUndefined()
    expect(m.store.barLabels()).toBe(true)
    // A page's places stay; a layout's go with the rest.
    expect(m.prefs.get('layouts.places')).toEqual({ 'runs/run': { verification: { at: 'edge', side: 'right', index: 1 } } })
    const v1 = m.prefs.get(V1_KEY) as Record<string, unknown>
    expect(Object.keys(v1.shapes as object).sort()).toEqual(['home', 'run'])
    expect(v1).toMatchObject({ current: 'run', changed: ['run'], locked: true, railLabels: true })
    expect((m.prefs.get(MOVED_KEY) as Moved).layouts).toEqual([{ from: 'Run', name: 'Run', address: `#/workspaces/${id}` }])

    // The workspace is the layout as the user left it: left dock and all.
    m.store.go(`#/workspaces/${id}`)
    expect(m.store.hasPanel('inspector')).toBe(false)
    expect(m.api.getPanel('run-map')?.group.id).not.toBe(m.api.getPanel('tasks')?.group.id)
    expect(where(m.api, 'runs')).toBe('left')
    expect(where(m.api, 'session')).toBe('bottom')
  })

  it('can run twice without harm: the second launch finds nothing to move', async () => {
    let m = mount({ 'layouts.changed': ['run'], 'layout.run': todays('run', reshaped) })
    await settled()
    const layouts = [...m.layouts.keys()]
    const moved = m.prefs.get(MOVED_KEY)
    m = restart(m)
    await settled()
    expect([...m.layouts.keys()]).toEqual(layouts)
    expect(m.prefs.get(MOVED_KEY)).toEqual(moved)
    expect(planV1((key) => m.prefs.get(key), m.prefs.keys(), [...m.layouts.values()])).toBeNull()
  })

  it('gives a saved layout the shape the user left it in, marked Customized, so Reset brings back the saved one', async () => {
    const id = 'u-night12345'
    const kept = todays('run')
    const left = todays('run', reshaped)
    const m = mount({ 'layouts.changed': [id], [`layout.${id}`]: left }, [savedLayout(id, 'Night watch', kept)])
    await settled()
    expect(m.prefs.get(working(`workspace:${id}`))).toEqual(left)
    expect((m.prefs.get(MOVED_KEY) as Moved).layouts).toEqual([{ from: 'Night watch', name: 'Night watch', address: `#/workspaces/${id}` }])
    m.store.go(`#/workspaces/${id}`)
    expect(m.store.isChanged()).toBe(true)
    expect(m.store.hasPanel('inspector')).toBe(false)
    m.store.resetPage()
    expect(m.store.hasPanel('inspector')).toBe(true)
  })

  it('waits for the user’s layouts when they cannot be read: the shape a layout was left in goes to its workspace', async () => {
    const id = 'u-night12345'
    const left = todays('run', reshaped)
    const prefs = new PrefsStore(async () => {})
    const layouts = new LayoutsStore({ put: async () => ({}), remove: async () => ({}) })
    const history = new History()
    new WorkbenchStore(prefs, layouts, history)
    prefs.replace({ 'layouts.changed': [id], [`layout.${id}`]: left })
    layouts.giveUp()
    await settled()
    expect(prefs.keys().sort()).toEqual([`layout.${id}`, 'layouts.changed'])
    // Another window has them read.
    layouts.replace({ layouts: [savedLayout(id, 'Night watch', todays('run'))], read_only: false })
    await settled()
    expect(prefs.get(working(`workspace:${id}`))).toEqual(left)
    expect((prefs.get(MOVED_KEY) as Moved).layouts).toHaveLength(1)
    history.dispose()
  })

  it('names a moved layout apart from a workspace that has its name', async () => {
    const m = mount({ 'layouts.changed': ['run'], 'layout.run': todays('run') }, [savedLayout('u-mine123456', 'Run', todays('review'))])
    await settled()
    expect(m.layouts.get(workspaceIdOf('run'))?.name).toBe('Run 2')
  })

  it('moves nothing for a user new to the app', async () => {
    const m = mount()
    await settled()
    expect(m.prefs.get(V1_KEY)).toBeUndefined()
    expect(m.prefs.get(MOVED_KEY)).toBeUndefined()
    expect(m.layouts.size).toBe(0)
  })
})

describe('workspaces (Z24)', () => {
  it('makes one from a template: laid out as the layout was, and kept as a real arrangement', async () => {
    const m = mount()
    const id = await m.store.newWorkspace('My run', { template: 'run' })
    expect(hash()).toBe(`#/workspaces/${id}`)
    expect(m.store.hasPanel('tasks')).toBe(true)
    expect(where(m.api, 'inspector')).toBe('right')
    await settled()
    expect(isArrangement(m.layouts.get(id)?.arrangement)).toBe(true)
    expect(m.store.isChanged()).toBe(false)
  })

  it('makes a blank one', async () => {
    const m = mount()
    const id = await m.store.newWorkspace('Empty', { blank: true })
    expect(m.api.panels).toHaveLength(0)
    await settled()
    expect(isArrangement(m.layouts.get(id)?.arrangement)).toBe(true)
  })

  it('takes a blank one as it is filled, not as Customized, till the user keeps it as it is', async () => {
    const m = mount()
    await m.store.newWorkspace('Desk', { blank: true })
    await settled()
    m.store.addFromHeader('chats')
    await settled()
    expect([m.store.isChanged(), m.store.customized()]).toEqual([true, false])
    await m.store.saveWorkspace()
    m.store.addFromHeader('findings')
    await settled()
    expect(m.store.customized()).toBe(true)
  })

  it('duplicates one as it is now, under a name of its own', async () => {
    const m = mount()
    const id = await m.store.newWorkspace('Desk', { template: 'run' })
    await settled()
    m.api.getPanel('inspector')!.api.close()
    await settled()
    expect(m.store.copyNameOf(id)).toBe('Desk copy')
    const copy = await m.store.newWorkspace(m.store.copyNameOf(id), { copy: id })
    expect(hash()).toBe(`#/workspaces/${copy}`)
    expect(m.store.hasPanel('tasks')).toBe(true)
    expect(m.store.hasPanel('inspector')).toBe(false)
  })

  it('deletes one with Undo, which brings it back as it was left', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    const id = await m.store.newWorkspace('Desk', { template: 'run' })
    await settled()
    m.api.getPanel('inspector')!.api.close()
    await settled()
    m.store.showRunHere('k1')
    m.store.setLocked(true)
    await m.store.deleteWorkspace(id)
    expect(m.layouts.has(id)).toBe(false)
    expect(hash()).toBe('#/workspaces')
    // Nothing is left of it in the settings: Settings lists the locked pages.
    expect(m.store.lockedKeys()).toEqual([])
    expect([...m.saved].filter(([, value]) => JSON.stringify(value).includes(id))).toEqual([])
    const notice = add.mock.calls.map(([n]) => n).find((n) => n.title === 'Deleted Desk')!
    ;(notice.actionProps as { onClick: () => void }).onClick()
    await settled()
    expect(m.layouts.get(id)?.name).toBe('Desk')
    expect(hash()).toBe(`#/workspaces/${id}?run=k1`)
    expect(m.store.hasPanel('tasks')).toBe(true)
    expect(m.store.hasPanel('inspector')).toBe(false)
    expect(m.store.locked()).toBe(true)
    expect(m.store.undoLabel()).toBe('Closed Inspector')
  })

  it('takes its pins off the bar along with it, and puts them back where they were', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    const id = await m.store.newWorkspace('Desk', { blank: true })
    m.store.addBarView({ name: 'Runs', icon: 'pulse', address: '#/runs/all' })
    m.store.addBarView({ name: 'My desk', icon: 'star', address: `#/workspaces/${id}?run=k1` })
    m.store.addBarView({ name: 'Skills', icon: 'book', address: '#/library/skills' })
    await m.store.deleteWorkspace(id)
    expect(m.store.barViews().map((v) => v.name)).toEqual(['Runs', 'Skills'])
    const notice = add.mock.lastCall![0]
    expect(notice).toMatchObject({ title: 'Deleted Desk', description: 'It is off the bar too.' })
    ;(notice.actionProps as { onClick: () => void }).onClick()
    await settled()
    expect(m.store.barViews().map((v) => v.name)).toEqual(['Runs', 'My desk', 'Skills'])
    // One without a pin says nothing of pins.
    await m.store.deleteWorkspace(await m.store.newWorkspace('Other', { blank: true }))
    expect(add.mock.lastCall![0].description).toBeUndefined()
  })

  describe('draws the tab strip of every group, since the page header shows no tabs there', () => {
    // The panels of the groups whose strip is hidden.
    const hidden = (m: Mounted) => m.api.groups.filter((g) => g.header.hidden).map((g) => g.panels.map((p) => p.id))

    it('back from another page, after a reset, an undo and a restart', async () => {
      let m = mount()
      const id = await m.store.newWorkspace('Night', { template: 'review' })
      await settled()
      expect(hidden(m)).toEqual([])
      m.store.go('#/home')
      m.store.go(`#/workspaces/${id}`)
      await settled()
      expect(hidden(m)).toEqual([])
      m.api.getPanel('run-map')!.api.close()
      await settled()
      m.store.undo()
      expect(m.store.hasPanel('run-map')).toBe(true)
      expect(hidden(m)).toEqual([])
      m.store.resetPage()
      expect(hidden(m)).toEqual([])
      m = restart(m)
      expect(m.store.workspaceShown()).toBe(id)
      expect(hidden(m)).toEqual([])
    })

    it('in a blank one, once panels are added', async () => {
      const m = mount()
      await m.store.newWorkspace('Empty', { blank: true })
      await settled()
      m.store.addFromHeader('skills')
      m.store.addFromHeader('models')
      await settled()
      expect(m.api.getPanel('models')!.group.id).toBe(m.api.getPanel('skills')!.group.id)
      expect(hidden(m)).toEqual([])
    })

    it('in one made of a page, whose tabs the header drew', async () => {
      let m = mount()
      m.store.go('#/runs/k1/tasks')
      expect(hidden(m)[0]).toContain('tasks')
      const id = await m.store.saveAsWorkspace('Watch')
      expect(hidden(m)).toEqual([])
      expect(m.layouts.get(id)?.arrangement).not.toHaveProperty('forge_tabs')
      await m.store.saveWorkspace()
      m = restart(m)
      expect(m.store.hasPanel('tasks')).toBe(true)
      expect(hidden(m)).toEqual([])
    })

    it('in one that an earlier build kept with the header’s group in it', async () => {
      const id = 'u-night12345'
      const kept = todays('review')
      const group = (Object.values(kept.grid as object).find((v) => v?.type === 'branch') as { data: { data: { id: string } }[] }).data[0].data.id
      const m = mount({ [working(`workspace:${id}`)]: { ...kept, forge_tabs: group } }, [savedLayout(id, 'Night watch', { ...kept, forge_tabs: group })], `#/workspaces/${id}`)
      expect(m.store.hasPanel('finish-line')).toBe(true)
      expect(hidden(m)).toEqual([])
      m.store.resetPage()
      expect(hidden(m)).toEqual([])
    })
  })

  it('shows a run of its own: its address names it, and it comes back to it', async () => {
    const m = mount()
    const one = await m.store.newWorkspace('One', { template: 'run' })
    m.store.go(`#/workspaces/${one}?run=k1`)
    expect(m.store.selection.get().run).toBe('k1')
    const two = await m.store.newWorkspace('Two', { template: 'review' })
    m.store.selection.pickRun('k2')
    expect(hash()).toBe(`#/workspaces/${two}?run=k2`)
    m.store.go(`#/workspaces/${one}`)
    expect(hash()).toBe(`#/workspaces/${one}?run=k1`)
    expect(m.store.selection.get().run).toBe('k1')
  })

  it('names the task picked in it too, so an address of it goes to that task', async () => {
    const m = mount()
    const id = await m.store.newWorkspace('Desk', { template: 'review' })
    m.store.go(`#/workspaces/${id}?run=k1&task=t1`)
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 't1' })
    m.store.go(`#/workspaces/${id}?run=k1&task=t2`)
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 't2' })
    m.store.selection.pickTask('t3')
    expect(hash()).toBe(`#/workspaces/${id}?run=k1&task=t3`)
    // Back from another page, it is on the task it was on.
    m.store.go('#/home')
    m.store.go(`#/workspaces/${id}`)
    expect(hash()).toBe(`#/workspaces/${id}?run=k1&task=t3`)
    // Another run has other tasks.
    m.store.selection.pickRun('k2')
    expect(hash()).toBe(`#/workspaces/${id}?run=k2`)
  })
})
