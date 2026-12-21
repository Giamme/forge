// A narrow window (Z28, the Narrow board): under 1,100 px the sidebar lays over the page, starts closed
// and closes after a choice; under 900 px the detail pane does the same; widening brings both back.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  useDetailOver(store, root)
  return <div ref={root} data-testid="workbench" />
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
    await userEvent.click(screen.getByRole('link', { name: /Filter the runs/ }))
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
})
