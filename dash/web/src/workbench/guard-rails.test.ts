// Guard rails (Z26): one Undo history for arrangement changes, 20 deep, in a notice and the page menu;
// navigation and the app's own changes make no step; a panel the app no longer has leaves its place.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { registry } from './registry'
import { working, type Place } from './store'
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
    const tabs = new Map<string, Place>([...before, ['changes', { at: 'grid' as const, group: 'g2', index: 1 }]])
    expect(describeChange(before, tabs, title)?.label).toBe('Moved Changes into the tabs of Map')
    expect(describeChange(before, before, title)).toBeNull()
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
    // An update took the Marketplace out: the kept page still names it.
    const text = JSON.stringify(kept).replaceAll('"skill-market"', '"skill-shop"').replaceAll('"Skill marketplace"', '"Skill shop"')
    m = mount({ [working('library/skills')]: { ...JSON.parse(text), forge_panels: 1 } })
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
})
