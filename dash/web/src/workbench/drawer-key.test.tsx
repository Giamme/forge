// The key at the right of the drawer's head puts the drawer away, whatever is in front there: nothing is taken off the page,
// which counts as unchanged.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { afterEach, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { HeaderActions } from './chrome'
import { WorkbenchProvider } from './context'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

// head draws the head of the group that panel is in.
function head(panel: string, address: string): Mounted {
  stubFetch({ '/app/prefs': {} })
  const m = (mounted = mountWorkbench({}, [], address))
  const activePanel = m.api.getPanel(panel)!
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <HeaderActions {...({ api: activePanel.group.api, containerApi: m.api, activePanel } as unknown as IDockviewHeaderActionsProps)} />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

const keys = () => [...document.querySelectorAll('[data-slot=panel-actions] button')].map((key) => key.getAttribute('aria-label'))

it('puts the drawer away as it is, from any panel in it', async () => {
  const m = head('session', '#/runs/k1/tasks')
  expect(m.store.regionShown('drawer')).toBe(true)
  const panels = m.api.panels.map((panel) => panel.id)
  await userEvent.click(screen.getByRole('button', { name: 'Hide the drawer' }))
  expect(m.store.regionShown('drawer')).toBe(false)
  expect(m.api.panels.map((panel) => panel.id)).toEqual(panels)
  expect(m.store.customized()).toBe(false)
})

it('is there for the terminals too, which close as a panel elsewhere', () => {
  const m = head('terminals', '#/home')
  act(() => m.store.toggleRegion('drawer'))
  expect(m.store.regionShown('drawer')).toBe(true)
  expect(keys().at(-1)).toBe('Hide the drawer')
  expect(keys()).not.toContain('Close Terminals')
})

it('is no key of the detail pane', () => {
  head('inspector', '#/runs/k1/tasks')
  expect(keys()).not.toContain('Hide the drawer')
})
