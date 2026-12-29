import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview-react'
import { showLanding, type Zone } from './landing'
import { endTabDrag, startTabDrag } from './tab-drag'
import { endSessionDrag, startSessionDrag } from './tiles'

const page = document.documentElement

afterEach(() => {
  endTabDrag()
  endSessionDrag()
  page.removeAttribute('style')
})

describe('the landing zone', () => {
  const titles: Record<string, string> = { tasks: 'Tasks', changes: 'Changes', inspector: 'Inspector' }

  // Two panels beside each other, and a drawer.
  type Panel = { id: string; group: { id: string } }
  const panels: Record<string, Panel> = { tasks: { id: 'tasks', group: { id: '1' } }, changes: { id: 'changes', group: { id: '1' } } }
  const group = (id: string, inside: Panel[], location: object = { type: 'grid' }) => ({ id, panels: inside, api: { location, isVisible: true } })
  const groups = [group('1', Object.values(panels)), group('2', [{ id: 'inspector', group: { id: '2' } }]), group('3', [], { type: 'edge', position: 'bottom' })]
  const dock = (shown = groups) => ({ groups: shown, getPanel: (id: string) => panels[id], getGroup: (id: string) => groups.find((g) => g.id === id) }) as unknown as DockviewApi

  // land lets something hang over a panel and says what the zone says, or null where none shows.
  function land(zone: { position: Zone['position']; group?: string; active?: string; location?: object; data?: { groupId: string; panelId?: string | null }; kind?: Zone['kind'] }, api = dock()) {
    const preventDefault = vi.fn()
    showLanding(
      api,
      {
        kind: zone.kind ?? 'content',
        position: zone.position,
        group: zone.kind === 'edge' ? undefined : { id: zone.group ?? '2', activePanel: zone.active ? { id: zone.active } : undefined, api: { location: zone.location ?? { type: 'grid' } } },
        nativeEvent: { target: document.body },
        getData: () => zone.data,
        preventDefault,
      } as unknown as Zone,
      (id) => titles[id] ?? id,
    )
    return preventDefault.mock.calls.length ? null : page.style.getPropertyValue('--landing')
  }

  it('says where a tab of the page goes', () => {
    startTabDrag('changes')
    expect(land({ position: 'right', group: '1', active: 'tasks' })).toBe('"Changes, right of Tasks"')
    expect(land({ position: 'top', active: 'inspector' })).toBe('"Changes, above Inspector"')
    expect(land({ position: 'center', active: 'inspector' })).toBe('"Changes, as a tab with Inspector"')
    expect(land({ position: 'center', active: 'inspector', location: { type: 'edge', position: 'right' } })).toBe('"Changes, in the detail pane"')
    expect(land({ position: 'center', location: { type: 'edge', position: 'bottom' } })).toBe('"Changes, in the drawer"')
    expect(land({ position: 'center' })).toBe('"Changes, here"')
  })

  it('says where a tab goes that leaves its own place, or takes a side of the whole page', () => {
    startTabDrag('changes')
    expect(land({ position: 'right', group: '1', active: 'changes' })).toBe('"Changes, on the right"')
    expect(land({ position: 'bottom', group: '1', active: 'changes' })).toBe('"Changes, at the bottom"')
    expect(land({ position: 'right', kind: 'edge' })).toBe('"Changes, along the right side"')
    expect(land({ position: 'top', kind: 'edge' })).toBe('"Changes, along the top"')
    expect(land({ position: 'center', kind: 'edge' }, dock([]))).toBe('"Changes, here"') // on a page without a panel
  })

  it('leaves the edge of the page to its panel while that shows one: a side of the page is a side of it then', () => {
    startTabDrag('changes')
    const hidden = { ...groups[1], api: { ...groups[1].api, isVisible: false } }
    expect(land({ position: 'right', kind: 'edge' }, dock([groups[0], hidden, groups[2]]))).toBeNull()
    expect(land({ position: 'right', kind: 'edge' }, dock([groups[0], groups[1]]))).toBe('"Changes, along the right side"')
  })

  it('does not show where nothing would change', () => {
    startTabDrag('changes')
    expect(land({ position: 'center', group: '1', active: 'tasks' })).toBeNull()
    expect(land({ position: 'center', group: '2', active: 'inspector', data: { groupId: '2', panelId: 'inspector' } })).toBeNull()
  })

  it('names what is dragged: a tab of the dock, a whole panel or a terminal of the sidebar', () => {
    expect(land({ position: 'left', group: '1', active: 'tasks', data: { groupId: '2', panelId: 'inspector' } })).toBe('"Inspector, left of Tasks"')
    expect(land({ position: 'left', group: '1', active: 'tasks', data: { groupId: '2', panelId: null } })).toBe('"Inspector, left of Tasks"')
    expect(land({ position: 'bottom', active: 'inspector', data: { groupId: '1', panelId: null } })).toBe('"2 panels, below Inspector"')
    // The third of some shells has its number here too, as in the sidebar.
    startSessionDrag({ id: 't1', title: 'zsh', nth: 3, dir: '/home/dana/code/site' } as Parameters<typeof startSessionDrag>[0])
    expect(land({ position: 'right', active: 'tasks' })).toBe('"zsh 3, right of Tasks"')
  })

  it('has no words for what it does not know, nor on a row of tabs', () => {
    expect(land({ position: 'right', active: 'tasks' })).toBe('none')
    startTabDrag('changes')
    expect(land({ position: 'left', kind: 'tab', active: 'inspector' })).toBe('none')
  })
})
