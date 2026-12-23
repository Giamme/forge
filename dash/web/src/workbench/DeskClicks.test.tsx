// What a click on the workbench does, on a real dock: a panel's menu at the pointer, a middle click, a double click,
// the keys for a terminal, and the gaps between the panels.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo, TerminalList } from '@/lib/terminals'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { DeskClicks } from './DeskClicks'
import { REGION_SIZE } from './pages'
import { onPanelFocus } from './panel-focus'
import { gridOrder } from './terminal-views'
import { tileId } from './tiles'

let mounted: Mounted | undefined
const leave: (() => void)[] = []
afterEach(() => {
  leave.splice(0).forEach((undo) => undo())
  cleanup()
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
const shell = (id: string, more: Partial<TerminalInfo> = {}): TerminalInfo => ({ id, title: id, command: ['/bin/sh'], dir: '/src/shop', opener: 'you', cols: 80, rows: 24, pid: 1, started: '2026-12-21T10:00:00Z', running: true, attached: 1, ...more })

// desk puts the test's dock in the page of the app, where its clicks go up through the workbench's.
async function desk(hash: string, sessions: TerminalInfo[] = []) {
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], hash)
  const m = mounted
  const dock = document.body.lastElementChild!
  for (const s of sessions) m.store.openTile(s, { focus: false })
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <DeskClicks data-testid="desk" />
      </WorkbenchProvider>
    </Providers>,
  )
  screen.getByTestId('desk').append(dock)
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  await settled()
  const tab = (id: string) => dock.querySelector<HTMLElement>(`.dv-tab[data-tab-panel-id="${id}"]`)!
  const head = (id: string) => m.api.getPanel(id)!.group.element.querySelector<HTMLElement>('.dv-void-container')!
  // menu opens the menu of a panel, and says what is in it: its name, and its entries without their keys.
  const menu = async (at: HTMLElement) => {
    expect(fireEvent.contextMenu(at, { clientX: 40, clientY: 50 })).toBe(false) // not the browser's own
    const popup = await screen.findByRole('menu')
    act(() => ws.deliver({ type: 'event', topic: 'terminals', data: { sessions, max: 16, read_only: false } satisfies TerminalList }))
    const words = (of: Element) => [...of.childNodes].filter((node) => !(node instanceof HTMLElement && node.dataset.slot === 'dropdown-menu-shortcut')).map((node) => node.textContent).join('')
    const entries = within(popup).getAllByRole('menuitem')
    return {
      name: words(popup.querySelector('[data-slot="dropdown-menu-label"]')!),
      entries: entries.map(words),
      free: entries.filter((entry) => entry.getAttribute('aria-disabled') !== 'true').map(words),
    }
  }
  return { m, tab, head, dock, menu }
}

describe('a panel’s head', () => {
  it('opens the panel’s menu at a right click, on its tab or beside it, and never takes the keys', async () => {
    const { m, tab, head, menu } = await desk('#/runs/k1/tasks')
    expect(fireEvent.mouseDown(tab('change-log'), { button: 2 })).toBe(false) // the press moves no focus
    expect(await menu(tab('change-log'))).toMatchObject({
      name: 'Change log',
      entries: ['Float', 'Open in its own window', 'Move to the main area', 'Move to the drawer', 'Close'],
    })
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to the drawer' }))
    expect(where(m.api, 'change-log')).toBe('bottom')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())

    expect((await menu(head('change-log'))).entries).toContain('Move to the detail pane')
    await userEvent.click(screen.getByRole('menuitem', { name: /^Close/ }))
    expect(m.api.getPanel('change-log')).toBeUndefined()
  })

  it('closes a tab that has a key for it at a middle click, not from beside it, nor on a locked page', async () => {
    const { m, tab, head } = await desk('#/terminals', [shell('c0')])
    const id = tileId('c0')
    const press = (at: HTMLElement, button: number) => fireEvent(at, new MouseEvent('auxclick', { bubbles: true, button }))
    expect(fireEvent.mouseDown(tab(id), { button: 1 })).toBe(false) // no scrolling by the pointer
    press(head(id), 1)
    press(tab(id), 2)
    m.store.setLocked(true)
    press(tab(id), 1)
    expect(m.api.getPanel(id)).toBeDefined()
    m.store.setLocked(false)
    press(tab(id), 1)
    expect(m.api.getPanel(id)).toBeUndefined()
    // A page's own panel has no such key: it goes from its menu.
    m.store.go('#/runs/k1/tasks')
    press(tab('change-log'), 1)
    expect(m.api.getPanel('change-log')).toBeDefined()
  })

  it('has the panel fill the page at a double click, and puts it back', async () => {
    const { m, tab, head } = await desk('#/terminals', [shell('c1'), shell('c2')])
    const panel = m.api.getPanel(tileId('c1'))!
    fireEvent.doubleClick(tab(tileId('c1')))
    expect(panel.api.isMaximized()).toBe(true)
    fireEvent.doubleClick(head(tileId('c1')))
    expect(panel.api.isMaximized()).toBe(false)
  })
})

describe('a tile’s head', () => {
  it('gives its terminal the keys at a click and at Enter, and leaves those of its own keys alone', async () => {
    const { tab, head } = await desk('#/terminals', [shell('c3')])
    const focus = vi.fn()
    leave.push(onPanelFocus(tileId('c3'), focus))
    focus.mockClear()
    await userEvent.click(tab(tileId('c3')))
    expect(focus).toHaveBeenCalledTimes(1)
    await userEvent.click(head(tileId('c3')))
    expect(focus).toHaveBeenCalledTimes(2)
    tab(tileId('c3')).focus()
    fireEvent.keyDown(tab(tileId('c3')), { key: 'Enter' })
    expect(focus).toHaveBeenCalledTimes(3)
    fireEvent.keyDown(tab(tileId('c3')), { key: 'ArrowRight' })
    const key = head(tileId('c3')).appendChild(document.createElement('button'))
    fireEvent.click(key)
    expect(focus).toHaveBeenCalledTimes(3)
  })

  it('gives its terminal the keys after a drag, dropped or not, and takes them from no field', async () => {
    const { m, tab, dock } = await desk('#/terminals', [shell('c13'), shell('c14')])
    const focus = vi.fn()
    leave.push(onPanelFocus(tileId('c14'), focus))
    focus.mockClear()
    m.api.getPanel(tileId('c14'))!.api.setActive()
    tab(tileId('c14')).focus() // as the press does that begins the drag
    fireEvent.dragEnd(tab(tileId('c14')))
    await settled()
    expect(focus).toHaveBeenCalledTimes(1)
    m.api.getPanel(tileId('c14'))!.group.api.moveTo({ group: m.api.getPanel(tileId('c13'))!.group, position: 'left' })
    fireEvent.drop(dock)
    await settled()
    expect(focus).toHaveBeenCalledTimes(2)
    // A text that is dropped in a field has the keys there.
    const field = dock.appendChild(document.createElement('input'))
    field.focus()
    fireEvent.drop(field)
    await settled()
    expect(focus).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(field)
  })

  it('has what one can do with the terminal in its menu', async () => {
    const { tab, menu } = await desk('#/terminals', [shell('c4'), shell('c5')])
    expect((await menu(tab(tileId('c4')))).entries).toEqual([
      'Split right',
      'Split down',
      'Maximise',
      'Float',
      'Open in its own window',
      'Move to the detail pane',
      'Move to the drawer',
      'Rename…',
      'End the terminal',
      'Close the tile',
    ])
  })

  it('changes nothing on a locked page', async () => {
    const { m, tab, menu } = await desk('#/terminals', [shell('c6')])
    act(() => m.store.setLocked(true))
    expect(await menu(tab(tileId('c6')))).toMatchObject({ name: 'c6 (this page is locked)', free: ['Maximise', 'Rename…', 'End the terminal'] })
  })
})

describe('the gap between two panels', () => {
  // The page has no layout here: a box is as wide and as high as dockview says it is.
  const laidOut = () => {
    for (const [side, name] of [['offsetWidth', 'width'], ['offsetHeight', 'height']] as const) {
      vi.spyOn(HTMLElement.prototype, side, 'get').mockImplementation(function (this: HTMLElement) {
        return parseFloat(this.style[name]) || 0
      })
    }
  }
  const gap = (dock: Element, direction: 'horizontal' | 'vertical') => dock.querySelector<HTMLElement>(`.dv-grid-view .dv-${direction} > .dv-sash-container > .dv-sash`)!

  it('evens out the row or the column it is in at a double click', async () => {
    const { m, dock } = await desk('#/terminals', [shell('c7'), shell('c8'), shell('c9'), shell('c10')])
    laidOut()
    const [first] = gridOrder(m.api)
    first.api.setSize({ width: 400 })
    first.api.setSize({ height: 200 })
    fireEvent.doubleClick(gap(dock, 'horizontal'))
    const widths = gridOrder(m.api).map((group) => group.width)
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2)
    expect(first.height).toBeLessThan(210)
    fireEvent.doubleClick(gap(dock, 'vertical'))
    const heights = gridOrder(m.api).map((group) => group.height)
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(2)
  })

  it('gives a dock its usual size again', async () => {
    const { m, dock } = await desk('#/runs/k1/tasks')
    laidOut()
    const pane = m.api.getPanel('inspector')!.group
    const usual = pane.width
    expect(usual).toBeGreaterThan(REGION_SIZE.detail - 10)
    pane.api.setSize({ width: 600 })
    expect(pane.width).toBeGreaterThan(usual)
    const beside = [...dock.querySelectorAll('.dv-sash')].find((sash) => !sash.closest('.dv-grid-view') && sash.closest('.dv-split-view-container')!.classList.contains('dv-horizontal'))
    fireEvent.doubleClick(beside!)
    expect(pane.width).toBe(usual)
  })

  it('takes no keys at a press', async () => {
    const { dock } = await desk('#/terminals', [shell('c11'), shell('c12')])
    expect(fireEvent.mouseDown(gap(dock, 'horizontal'))).toBe(false)
  })
})
