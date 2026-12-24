// A panel in jsdom with what it stands on in the app: the settings, the socket that brings forge's runs,
// and a workbench store (with no dock attached: the commands a panel gives are spied on).
import { act, render, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview-react'
import { Fragment, type ReactNode } from 'react'
import { expect } from 'vitest'
import type { PrefsStore } from '@/lib/prefs'
import { WorkbenchProvider } from '@/workbench/context'
import { WorkbenchStore } from '@/workbench/store'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from './fakes'
import { testPrefs } from './prefs'
import { whole } from './runs'

// noDock stands in for the dock of a panel whose test has none.
export const noDock = { getPanel: () => undefined, onDidRemovePanel: () => ({ dispose() {} }) } as unknown as DockviewApi

export interface PanelHarness {
  prefs: PrefsStore
  store: WorkbenchStore
  saved: Map<string, unknown> // what the panel saved in the settings
  ws: FakeWebSocket
  fetch: ReturnType<typeof stubFetch>
  // send delivers a whole value on topic, as the app does when a page subscribes.
  send(topic: string, value: unknown): void
  // event delivers a raw stream message on topic: an update, a heartbeat, an error.
  event(topic: string, message: unknown): void
  // comeBack builds the panel anew, as another page and back does.
  comeBack(): void
}

// renderPanel draws ui with settings values, forge answers for the fetches in routes (path → answer),
// and the socket open. page is the page it stands on, by its key ("projects/project"): none unless given.
export async function renderPanel(
  ui: ReactNode,
  { values = {}, routes = {}, page: on = '' }: { values?: Record<string, unknown>; routes?: Record<string, unknown>; page?: string } = {},
): Promise<PanelHarness> {
  const fetch = stubFetch({ '/app/prefs': values, ...routes })
  const { prefs, saved } = testPrefs()
  prefs.replace(values)
  window.history.replaceState(null, '', '/')
  const store = new WorkbenchStore(prefs)
  store.key = on
  const socket = fakeSocket()
  let visit = 1
  const page = () => (
    <Providers socket={socket} prefs={prefs}>
      <WorkbenchProvider store={store}>
        <Fragment key={visit}>{ui}</Fragment>
      </WorkbenchProvider>
    </Providers>
  )
  const { rerender } = render(page())
  // The settings the provider reads on start arrive before the test changes any.
  await waitFor(() => expect(fetch.mock.calls.some(([path]) => path === '/app/prefs')).toBe(true))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  let seq = 1
  return {
    prefs,
    store,
    saved,
    ws,
    fetch,
    send(topic, value) {
      act(() => ws.deliver({ type: 'event', topic, data: whole(value, seq++) }))
    },
    event(topic, message) {
      act(() => ws.deliver({ type: 'event', topic, data: message }))
    },
    comeBack() {
      visit++
      rerender(page())
    },
  }
}
