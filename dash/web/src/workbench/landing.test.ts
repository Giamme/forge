import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview-react'
import { landingSides, showLanding, type Zone } from './landing'
import { endTabDrag, startTabDrag } from './tab-drag'
import { endSessionDrag, startSessionDrag } from './tiles'

const page = document.documentElement
const zoom = (value: number) => page.style.setProperty('--fd-zoom', String(value))

beforeEach(() => zoom(1))
afterEach(() => {
  endTabDrag()
  endSessionDrag()
  page.removeAttribute('style')
  document.body.replaceChildren()
})

// box is an element with a place in the window.
function box(className: string, left: number, top: number, within: Element = document.body): HTMLElement {
  const element = within.appendChild(document.createElement('div'))
  element.className = className
  element.getBoundingClientRect = () => ({ left, top }) as DOMRect
  return element
}

describe('the side of a panel under the pointer', () => {
  const zones = new Set(['top', 'bottom', 'left', 'right', 'center'] as const)

  // over is where the pointer is on something of 1000 by 500 of the desk's pixels, given in those.
  function over(x: number, y: number, element: Element, accepted: ReadonlySet<Zone['position']> = zones) {
    const z = Number(page.style.getPropertyValue('--fd-zoom'))
    const event = { currentTarget: element } as unknown as DragEvent
    return landingSides.resolve({ x: x * z, y: y * z, width: 1000, height: 500, zones: accepted, event })?.position ?? null
  }

  it.each([0.75, 0.9, 1, 1.25])('reaches in a fifth from each side, at an interface size of %s', (z) => {
    zoom(z)
    const content = box('dv-content-container', 0, 0, box('dv-groupview', 0, 0))
    expect([over(195, 250, content), over(205, 250, content)]).toEqual(['left', 'center'])
    expect([over(805, 250, content), over(795, 250, content)]).toEqual(['right', 'center'])
    expect([over(500, 95, content), over(500, 105, content)]).toEqual(['top', 'center'])
    expect([over(500, 405, content), over(500, 395, content)]).toEqual(['bottom', 'center'])
  })

  it.each([0.75, 0.9, 1, 1.25])('is the edge of the whole page only in its last 10 pixels, at an interface size of %s', (z) => {
    zoom(z)
    const dock = box('dv-shell', 0, 0)
    expect([over(8, 250, dock), over(12, 250, dock)]).toEqual(['left', 'center'])
    expect([over(992, 250, dock), over(988, 250, dock)]).toEqual(['right', 'center'])
    expect([over(500, 8, dock), over(500, 12, dock)]).toEqual(['top', 'center'])
    expect([over(500, 492, dock), over(500, 488, dock)]).toEqual(['bottom', 'center'])
  })

  it('is not one of the page while that shows one panel: its sides are that panel’s', () => {
    const grid = box('dv-dockview', 0, 0)
    box('dv-groupview', 0, 0, grid)
    expect(over(5, 250, grid)).toBeNull()
    box('dv-groupview', 500, 0, grid)
    expect(over(5, 250, grid)).toBe('left')
  })

  it('is one that takes the panel, or none', () => {
    const content = box('dv-content-container', 0, 0, box('dv-groupview', 0, 0))
    expect(over(100, 250, content, new Set(['center'] as const))).toBe('center')
    expect(over(500, 250, content, new Set(['left'] as const))).toBeNull()
  })
})

describe('the landing zone', () => {
  const titles: Record<string, string> = { tasks: 'Tasks', changes: 'Changes', inspector: 'Inspector' }
  const dock = () => box('dv-shell', 288, 164)

  type Panel = { id: string; group: { id: string } }
  const panels: Record<string, Panel> = { tasks: { id: 'tasks', group: { id: '1' } }, changes: { id: 'changes', group: { id: '1' } } }
  const groups: Record<string, { panels: Panel[] }> = { '1': { panels: Object.values(panels) }, '2': { panels: [{ id: 'inspector', group: { id: '2' } }] } }
  const api = { getPanel: (id: string) => panels[id], getGroup: (id: string) => groups[id] } as unknown as DockviewApi

  // land lets something hang over a panel and says what the zone says, or null where none shows.
  function land(zone: { position: Zone['position']; group?: string; active?: string; location?: object; data?: { groupId: string; panelId?: string | null }; element?: Element; kind?: Zone['kind']; target?: Element }) {
    const preventDefault = vi.fn()
    const element = zone.element ?? box('dv-groupview', 288, 164, dock())
    showLanding(
      api,
      {
        kind: zone.kind ?? 'content',
        position: zone.position,
        group: zone.kind === 'edge' ? undefined : { id: zone.group ?? '2', element, activePanel: zone.active ? { id: zone.active } : undefined, api: { location: zone.location ?? { type: 'grid' } } },
        nativeEvent: { target: zone.target ?? element },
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
    expect(land({ position: 'center', kind: 'edge' })).toBe('"Changes, here"') // on a page without a panel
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
    startSessionDrag({ id: 't1', title: 'claude' } as Parameters<typeof startSessionDrag>[0])
    expect(land({ position: 'right', active: 'tasks' })).toBe('"claude, right of Tasks"')
  })

  it('has no words for what it does not know, nor on a row of tabs', () => {
    expect(land({ position: 'right', active: 'tasks' })).toBe('none')
    startTabDrag('changes')
    expect(land({ position: 'left', kind: 'tab', active: 'inspector' })).toBe('none')
  })

  it('is where the panel is, whatever the interface size', () => {
    startTabDrag('changes')
    const shell = dock()
    const pane = box('dv-groupview', 1148, 704, shell)
    const tab = box('dv-tab', 788, 704, pane)
    const off = () => page.style.getPropertyValue('--landing-off')
    zoom(0.9)
    land({ position: 'center', active: 'inspector', element: pane })
    expect(off()).toBe('95.56px 60.00px')
    land({ position: 'left', kind: 'tab', active: 'inspector', element: pane, target: tab })
    expect(off()).toBe('55.56px 60.00px')
    zoom(1.25)
    land({ position: 'center', active: 'inspector', element: pane })
    expect(off()).toBe('-172.00px -108.00px')
    zoom(1)
    land({ position: 'center', active: 'inspector', element: pane })
    expect(off()).toBe('0.00px 0.00px')
  })
})
