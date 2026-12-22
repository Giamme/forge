// The Library sidebar (Z15): Models, Skills, Agents and Harnesses, with a count and an Updates group
// where harness updates are ready.
import { act, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { Sidebar } from './Sidebar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

// sidebar draws the Library's sidebar over a real workbench, and delivers the harnesses report.
function sidebar(value: unknown) {
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], '#/library/models')
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Sidebar />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'harnesses', data: value }))
}

const report = (ready: boolean) => ({
  at: 1,
  looked: [],
  harnesses: [{ id: 'codex', binary: 'codex', state: 'found', version: '0.164.0', channel: { kind: 'npm' }, skill: { state: 'linked' }, models: null }],
  scanning: false,
  checking: false,
  checks: 'daily',
  updates: 'ask',
  newest: { codex: ready ? { version: '0.165.0', state: 'ready', checked: 1 } : { version: '0.164.0', state: 'current', checked: 1 } },
  update: {},
  install: {},
  platform: 'linux',
  read_only: false,
  forge: true,
})

describe('the Library sidebar', () => {
  it('groups the Library, and lists the updates that are ready with a count', () => {
    sidebar(report(true))
    const side = screen.getByRole('complementary', { name: 'Library sidebar' })
    expect(within(side).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Models', 'Skills', 'Agents', 'Harnesses', 'Updates'])
    const updates = within(side).getByRole('region', { name: 'Updates' })
    expect(within(updates).getByRole('link', { name: /codex 0\.165\.0/ })).toBeInTheDocument()
    expect(within(side).getByRole('region', { name: 'Harnesses' })).toHaveTextContent('1')
  })

  it('has no Updates group when none is ready', () => {
    sidebar(report(false))
    expect(screen.queryByRole('region', { name: 'Updates' })).not.toBeInTheDocument()
  })
})
