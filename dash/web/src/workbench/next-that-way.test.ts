// The keys that go from panel to panel (Alt Shift and an arrow), on a real dockview whose groups are given a
// place: jsdom lays nothing out.
import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import { afterEach, describe, expect, it } from 'vitest'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { boxThatWay, neighbour, type Box } from './next-that-way'

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom })

describe('boxThatWay', () => {
  // A wide panel over two narrow ones, a pane on the right of them all, 6 px apart.
  const top = box(0, 0, 900, 200)
  const left = box(0, 206, 300, 700)
  const right = box(306, 206, 900, 700)
  const pane = box(906, 0, 1200, 700)
  const others = (from: Box) => Object.entries({ top, left, right, pane }).filter(([, b]) => b !== from)

  it('goes to what is next on that side', () => {
    expect(boxThatWay(left, others(left), 'right')).toBe('right')
    expect(boxThatWay(right, others(right), 'left')).toBe('left')
    expect(boxThatWay(right, others(right), 'right')).toBe('pane')
    expect(boxThatWay(left, others(left), 'up')).toBe('top')
  })

  it('takes the one that shares more of the side, of two as near', () => {
    expect(boxThatWay(top, others(top), 'down')).toBe('right')
    expect(boxThatWay(pane, others(pane), 'left')).toBe('right')
  })

  it('finds nothing past the last one', () => {
    expect(boxThatWay(pane, others(pane), 'right')).toBeUndefined()
    expect(boxThatWay(top, others(top), 'up')).toBeUndefined()
    expect(boxThatWay(left, others(left), 'down')).toBeUndefined()
  })
})

describe('neighbour', () => {
  type Location = DockviewGroupPanel['api']['location']
  const group = (id: string, location: Pick<Location, 'type'> & { position?: string }, place: Box) =>
    ({ id, api: { location }, panels: [{}], element: { getBoundingClientRect: () => place } }) as unknown as DockviewGroupPanel
  const dock = (...groups: DockviewGroupPanel[]) => ({ groups, isEdgeGroupVisible: () => true }) as unknown as DockviewApi

  it('goes from a panel in a window of its own to the page, whatever the side', () => {
    const small = group('small', { type: 'grid' }, box(0, 0, 300, 700))
    const large = group('large', { type: 'grid' }, box(306, 0, 1200, 700))
    const own = group('own', { type: 'popout' }, box(0, 0, 500, 400))
    for (const direction of ['left', 'right', 'up', 'down'] as const) expect(neighbour(dock(small, large, own), own, direction)?.id).toBe('large')
  })

  it('leaves out a panel that the pane of a narrow window covers whole, but goes on from it', () => {
    const covered = group('covered', { type: 'grid' }, box(600, 0, 820, 700))
    const seen = group('seen', { type: 'grid' }, box(306, 0, 594, 700))
    const pane = group('pane', { type: 'edge', position: 'right' }, box(460, 0, 820, 700))
    const page = dock(covered, seen, pane)
    expect(neighbour(page, pane, 'left')?.id).toBe('seen')
    expect(neighbour(page, seen, 'right')?.id).toBe('pane')
    expect(neighbour(page, covered, 'left')?.id).toBe('seen')
  })

  it('leaves out what a maximised panel hides', () => {
    const shown = group('shown', { type: 'grid' }, box(0, 0, 1200, 700))
    const hidden = group('hidden', { type: 'grid' }, box(0, 0, 0, 0))
    expect(neighbour(dock(shown, hidden), shown, 'right')).toBeUndefined()
    expect(neighbour(dock(shown, hidden), shown, 'left')).toBeUndefined()
  })
})

describe('Alt Shift and an arrow on a run’s page', () => {
  let m: Mounted | undefined
  afterEach(() => {
    m?.unmount()
    m = undefined
  })

  // place gives each group its place: the page 900 px wide with the drawer under it, the detail pane beside.
  function place(boxes: Record<string, Box>) {
    for (const group of m!.api.groups) {
      const at = group.api.location
      const given = boxes[at.type === 'edge' ? at.position : at.type]
      if (given) group.element.getBoundingClientRect = () => ({ ...given, x: given.left, y: given.top, width: given.right - given.left, height: given.bottom - given.top }) as DOMRect
    }
  }
  const PLACES = { grid: box(0, 0, 900, 500), bottom: box(0, 506, 900, 700), right: box(906, 0, 1200, 700), floating: box(200, 100, 600, 400) }
  function open() {
    m = mountWorkbench({}, [], '#/runs/k1/tasks')
    m.store.setRuns([{ key: 'k1', repo: 'shop', repo_root: '/src/shop' }])
    place(PLACES)
    return m
  }
  const active = () => {
    const at = m!.api.activeGroup!.api.location
    return at.type === 'edge' ? at.position : at.type
  }
  const go = (direction: 'left' | 'right' | 'up' | 'down') => {
    m!.store.run({ kind: 'focus', direction })
    return active()
  }

  it('goes to the detail pane and the drawer too, and back', () => {
    open()
    m!.api.getPanel('tasks')!.api.setActive()
    expect(go('right')).toBe('right')
    expect(go('left')).toBe('grid')
    expect(go('down')).toBe('bottom')
    expect(go('right')).toBe('right')
    expect(go('right')).toBe('right') // nothing further
    expect(go('left')).toBe('grid')
  })

  it('leaves out a pane that is hidden, and finds the one that lies over the page of a narrow window', () => {
    open()
    m!.api.getPanel('tasks')!.api.setActive()
    m!.store.toggleRegion('detail')
    expect(go('right')).toBe('grid')
    m!.store.toggleRegion('detail')
    place({ ...PLACES, grid: box(0, 0, 900, 500), bottom: box(0, 506, 900, 700), right: box(580, 0, 900, 700) })
    expect(go('right')).toBe('right')
    expect(go('left')).toBe('grid')
  })

  it('goes past the last one to a panel that floats, and from it back to the page', () => {
    open()
    const map = m!.api.getPanel('run-map')!
    m!.store.toggleFloat(map)
    place(PLACES)
    m!.api.getPanel('tasks')!.api.setActive()
    expect(go('left')).toBe('floating')
    expect(go('down')).toBe('bottom')
    expect(go('up')).toBe('grid')
  })

  it('brings the cursor back to the field a key took it from, and leaves it there when nothing lies that way', () => {
    open()
    const tasks = m!.api.getPanel('tasks')!
    tasks.api.setActive()
    const field = document.createElement('textarea')
    tasks.group.element.querySelector('.dv-content-container')!.append(field)
    field.focus()
    go('left')
    expect(field).toHaveFocus()
    expect(go('right')).toBe('right')
    expect(field).not.toHaveFocus()
    expect(go('left')).toBe('grid')
    expect(field).toHaveFocus()
  })

  it('goes to the sidebar past the last panel on the left, to the row of what shows, and back', () => {
    open()
    m!.api.getPanel('tasks')!.api.setActive()
    const side = document.createElement('aside')
    side.dataset.slot = 'sidebar'
    side.innerHTML = '<input type="search" /><a data-slot="side-row" href="#/runs">All</a><a data-slot="side-row" href="#/runs/k1" aria-current="page">One</a>'
    document.body.append(side)
    go('left')
    expect(side.querySelector('[aria-current]')).toHaveFocus()
    go('down')
    expect(side.querySelector('[aria-current]')).toHaveFocus()
    expect(go('right')).toBe('grid')
    expect(side).not.toContainElement(document.activeElement as HTMLElement)
    expect(m!.api.activeGroup!.element).toContainElement(document.activeElement as HTMLElement)
    side.remove()
  })

  it('leaves them with the panel that comes to the front, by its address or by a key of the page, when it covers the one that had them', async () => {
    open()
    const { api, store } = m!
    const press = async (id: string, go: () => void) => {
      const panel = api.getPanel(id)!
      panel.api.setActive()
      const key = document.createElement('button')
      panel.view.content.element.append(key)
      key.focus()
      expect(key).toHaveFocus()
      go()
      expect(key.isConnected).toBe(false)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    await press('tasks', () => store.go('#/runs/k1/changes'))
    expect(api.activePanel?.id).toBe('run-changes')
    expect(api.activeGroup!.element).toContainElement(document.activeElement as HTMLElement)
    await press('run-changes', () => store.openPanel('tasks'))
    expect(api.activePanel?.id).toBe('tasks')
    expect(api.activeGroup!.element).toContainElement(document.activeElement as HTMLElement)
  })

  it('leaves them with what is next when a panel goes by its own cross, and takes them out of a dock that goes with its last', async () => {
    open()
    const { api } = m!
    const keyIn = (id: string) => {
      const panel = api.getPanel(id)!
      panel.api.setActive()
      const key = document.createElement('button')
      panel.view.content.element.append(key)
      key.focus()
      return key
    }
    const close = async (id: string) => {
      keyIn(id)
      api.getPanel(id)!.api.close()
      expect(document.body).toHaveFocus()
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    await close('run-changes')
    expect(api.activeGroup!.element).toContainElement(document.activeElement as HTMLElement)
    const before = keyIn('tasks')
    await close('session')
    expect(api.getPanel('terminals')!.group.element).toContainElement(document.activeElement as HTMLElement)
    await close('terminals')
    expect(api.isEdgeGroupVisible('bottom')).toBe(false)
    expect(before).toHaveFocus()

    // A cross in the dock's head is only out of sight with the dock, and a browser takes the keys from it a frame later.
    const cross = document.createElement('button')
    api.getPanel('inspector')!.group.element.append(cross)
    for (const id of ['inspector', 'task-controls']) api.getPanel(id)!.api.close()
    cross.focus()
    api.getPanel('change-log')!.api.close()
    expect(cross).toHaveFocus()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(before).toHaveFocus()
  })

  it('leaves the keys with a panel that a key floats, and with the next one once it is closed', () => {
    open()
    const tasks = m!.api.getPanel('tasks')!
    tasks.api.setActive()
    m!.store.run({ kind: 'float' })
    expect(active()).toBe('floating')
    expect(tasks.group.element).toContainElement(document.activeElement as HTMLElement)
    m!.store.run({ kind: 'close' })
    expect(m!.api.getPanel('tasks')).toBeUndefined()
    expect(m!.api.activeGroup!.element).toContainElement(document.activeElement as HTMLElement)
  })

  it('moves a panel out of the detail pane with Ctrl, and splits the page beside the pane', () => {
    open()
    m!.api.getPanel('change-log')!.api.setActive()
    m!.store.run({ kind: 'move', direction: 'left' })
    expect(where(m!.api, 'change-log')).toBe('grid')
    const groups = () => m!.api.groups.filter((g) => g.api.location.type === 'grid').length
    expect(groups()).toBe(1)
    m!.store.run({ kind: 'move', direction: 'right' })
    expect(where(m!.api, 'change-log')).toBe('grid')
    expect(groups()).toBe(2)
  })
})
