// The counts on a page's tabs: the problems of an extension and the open findings of a project, so a tab says
// whether it is worth a look before it is opened.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionList } from '@/lib/extensions'
import { extension } from '@/test/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function tabsAt(address: string, routes: Record<string, unknown> = {}) {
  stubFetch({ '/app/prefs': {}, ...routes })
  mounted = mountWorkbench({}, [], address)
  render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>
        <PageHeader />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  return ws
}

const names = () => within(screen.getByRole('tablist', { name: 'Tabs of this page' })).getAllByRole('tab').map((tab) => tab.textContent?.trim())

describe('the counts on a page’s tabs', () => {
  it('say how many problems an extension has, as soon as its list is here', () => {
    const ws = tabsAt('#/extensions/manage/github')
    expect(names()).toEqual(['Overview', 'Problems', 'Activity'])
    const problems = [{ file: 'forge-extension.json', problem: 'it is no JSON' }]
    act(() => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions: [extension({ state: 'problems', problems })] } satisfies ExtensionList }))
    expect(names()).toEqual(['Overview', 'Problems 1', 'Activity'])
    act(() => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions: [extension({ state: 'on' })] } satisfies ExtensionList }))
    expect(names()).toEqual(['Overview', 'Problems', 'Activity']) // none is no number
  })

  it('say how many findings of a project are open', async () => {
    tabsAt('#/projects/shop', { '/api/projects': { projects: [{ id: 'shop', name: 'shop', root: '/src/shop', runs: 3, open_findings: 7 }] } })
    await waitFor(() => expect(names()).toContain('Findings 7'))
  })
})
