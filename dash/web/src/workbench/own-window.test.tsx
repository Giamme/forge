// A panel in a window of its own: its menu opens there, where its keys are, not in the app's window.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { afterEach, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { fakeWindows, mountWorkbench, type Mounted } from '@/test/workbench'
import { HeaderActions, Tab } from './chrome'
import { WorkbenchProvider } from './context'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('has its menu there, and in the app’s window once it is back', async () => {
  const windows = fakeWindows()
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], '#/runs/k1/tasks')
  const m = mounted
  const panel = m.api.getPanel('inspector')!
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <HeaderActions {...({ api: panel.group.api, containerApi: m.api, activePanel: panel } as unknown as IDockviewHeaderActionsProps)} />
      </WorkbenchProvider>
    </Providers>,
  )
  const items = (at: Document) => within(at.body).queryAllByRole('menuitem').map((item) => item.textContent)
  const press = () => userEvent.click(screen.getByRole('button', { name: 'More actions for Inspector' }))

  await act(() => m.store.popout(panel))
  await press()
  await waitFor(() => expect(items(windows[0].document)).toContain('Move to the drawer')) // it opens with the next frame
  expect(items(document)).toEqual([])
  fireEvent.keyDown(within(windows[0].document.body).getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(items(windows[0].document)).toEqual([]))

  act(() => windows[0].close())
  await press()
  await waitFor(() => expect(items(document)).toContain('Move to the drawer'))
})

it('has its whole title there, and the page’s word for it on the page', async () => {
  const windows = fakeWindows()
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], '#/runs/k1/tasks')
  const m = mounted
  const panel = m.api.getPanel('run-map')!
  act(() => m.store.dropFromHeader('run-map', undefined, 'bottom'))
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Tab api={panel.api} containerApi={m.api} params={{}} tabLocation="header" />
      </WorkbenchProvider>
    </Providers>,
  )
  expect(screen.getByText('Map')).toBeInTheDocument()
  await act(() => m.store.popout(panel))
  expect(screen.getByText('Run map')).toBeInTheDocument()
  act(() => windows[0].close())
  expect(await screen.findByText('Map')).toBeInTheDocument()
})
