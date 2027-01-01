// A narrow window (Z28, the Narrow board): under 1,100 px the sidebar lays over the page, starts closed
// and closes after a choice; under 900 px the detail pane does the same; widening brings both back.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { useWorkbench, WorkbenchProvider } from './context'
import { useDetailOver } from './detail-over'
import { DETAIL_OVER, narrowWindow, NarrowWindow, SIDEBAR_OVER, useNarrow } from './narrow'
import { PageHeader } from './PageHeader'
import { Sidebar } from './Sidebar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  act(() => narrowWindow.setWidth(0))
  vi.unstubAllGlobals()
})

function DetailOver() {
  const store = useWorkbench()
  const root = useRef<HTMLDivElement>(null)
  useNarrow()
  const laid = useDetailOver(store, root)
  return (
    <div ref={root} data-testid="workbench" data-detail-over={laid.over || undefined} style={laid.over ? laid.style : undefined}>
      <div className="dv-shell" />
    </div>
  )
}

function renderShell(hash: string, values: Record<string, unknown> = {}) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] } })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Sidebar />
        <PageHeader />
        <DetailOver />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

describe('the narrow window', () => {
  it('counts widths at the default interface size, and an unknown width as wide', () => {
    const w = new NarrowWindow()
    expect([w.sidebarOver(), w.detailOver()]).toEqual([false, false])
    w.setWidth(SIDEBAR_OVER - 1)
    expect([w.sidebarOver(), w.detailOver()]).toEqual([true, false])
    w.setWidth(DETAIL_OVER - 1)
    expect([w.sidebarOver(), w.detailOver()]).toEqual([true, true])
    w.setSidebarOpen(true)
    w.setWidth(DETAIL_OVER - 10) // no threshold crossed: it stays open
    expect(w.isSidebarOpen()).toBe(true)
    w.setWidth(SIDEBAR_OVER + 1) // crossed: closed again
    expect(w.isSidebarOpen()).toBe(false)
  })

  it('lays the sidebar over the page, closed until asked for, and closes it after a choice', async () => {
    const m = renderShell('#/runs/all')
    expect(screen.getByRole('complementary', { name: 'Runs sidebar' })).not.toHaveAttribute('data-over')
    act(() => narrowWindow.setWidth(1000))
    expect(screen.queryByRole('complementary', { name: 'Runs sidebar' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Show the sidebar' }))
    const side = screen.getByRole('complementary', { name: 'Runs sidebar' })
    expect(side).toHaveAttribute('data-over', 'true')
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Filter runs' })).toHaveFocus())
    expect(m.saved.has('sidebar.hidden')).toBe(false) // the wide window's choice is left alone

    // a choice: a row that goes elsewhere
    await userEvent.click(screen.getByRole('link', { name: /^All runs/ }))
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Runs sidebar' })).toBeNull())

    // a click beside it, and Esc
    await userEvent.click(screen.getByRole('button', { name: 'Show the sidebar' }))
    fireEvent.pointerDown(document.querySelector('[data-slot=sidebar-scrim]')!)
    expect(screen.queryByRole('complementary', { name: 'Runs sidebar' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Show the sidebar' }))
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Filter runs' }), { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'Runs sidebar' })).toBeNull()

    // wide again: the sidebar is back in its place
    act(() => narrowWindow.setWidth(1300))
    expect(screen.getByRole('complementary', { name: 'Runs sidebar' })).not.toHaveAttribute('data-over')
  })

  it('closes the detail pane of a page under 900 px, lays it over on request, and opens it again once wide', async () => {
    const m = renderShell('#/runs/all')
    expect(m.store.regionShown('detail')).toBe(true)
    act(() => narrowWindow.setWidth(850))
    await waitFor(() => expect(m.store.regionShown('detail')).toBe(false))
    expect(m.store.isChanged()).toBe(false) // a region toggle, not a change to the arrangement

    // asked for, then a click beside it closes it
    act(() => m.store.toggleRegion('detail'))
    expect(m.store.regionShown('detail')).toBe(true)
    fireEvent.pointerDown(screen.getByTestId('workbench'))
    expect(m.store.regionShown('detail')).toBe(false)

    act(() => narrowWindow.setWidth(1440))
    await waitFor(() => expect(m.store.regionShown('detail')).toBe(true))
  })

  // The page showed a frame long at a width that was not its own, and was no longer where one had scrolled to.
  it('gives the dock the room of the pane, or takes it back, before anything is drawn', () => {
    const m = renderShell('#/runs/all')
    act(() => narrowWindow.setWidth(850))
    const root = screen.getByTestId('workbench')
    const over = () => parseFloat(root.style.getPropertyValue('--fd-detail-over')) || 0
    const dock = root.firstElementChild as HTMLElement
    dock.style.padding = '0 8px 8px' // the gap around the docks
    Object.defineProperties(dock, { clientWidth: { get: () => 790 + over() }, clientHeight: { value: 800 } })
    const sizes = vi.spyOn(m.store, 'resize')
    act(() => m.store.toggleRegion('detail'))
    expect(over()).toBeGreaterThan(200)
    expect(sizes.mock.calls).toEqual([[774 + over(), 792]])
    act(() => m.store.toggleRegion('detail'))
    expect(sizes.mock.calls.slice(1)).toEqual([[774, 792]])
    act(() => narrowWindow.setWidth(1440)) // the pane stands beside the page now, and dockview has its own way there
    act(() => m.store.go('#/home'))
    expect(sizes).toHaveBeenCalledTimes(2)
  })

  it('keeps the detail pane as the wide window had it, for the next launch too', () => {
    const paneOf = (m: Mounted) => (m.saved.get('page.runs.all') as { edgeGroups: { right: { visible: boolean } } }).edgeGroups.right
    let m = renderShell('#/runs/all')
    act(() => narrowWindow.setWidth(850))
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => m.store.saveNow())
    expect(paneOf(m).visible).toBe(true)
    // The app starts in a narrow window, which another page then widens.
    const saved = Object.fromEntries(m.saved)
    cleanup()
    m.unmount()
    m = renderShell('#/runs/all', saved)
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => m.store.go('#/home'))
    act(() => narrowWindow.setWidth(1440))
    act(() => m.store.go('#/runs/all'))
    expect(m.store.regionShown('detail')).toBe(true)

    // One the user hid stays hidden, though they looked at it meanwhile.
    act(() => m.store.toggleRegion('detail'))
    act(() => narrowWindow.setWidth(850))
    act(() => m.store.toggleRegion('detail'))
    act(() => m.store.saveNow())
    expect(paneOf(m).visible).toBe(false)
    fireEvent.pointerDown(screen.getByTestId('workbench'))
    act(() => narrowWindow.setWidth(1440))
    expect(m.store.regionShown('detail')).toBe(false)
  })

  it('starts each page with the pane closed, and leaves it so when a change is undone', async () => {
    const m = renderShell('#/runs/all')
    act(() => narrowWindow.setWidth(850))
    act(() => m.store.toggleRegion('detail'))
    act(() => m.store.go('#/library/skills'))
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => m.store.go('#/runs/all'))
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => m.store.resetPage())
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => m.store.undo())
    expect(m.store.regionShown('detail')).toBe(false)
    act(() => narrowWindow.setWidth(1440))
    expect(m.store.regionShown('detail')).toBe(true)
  })
})
