// The Settings sidebar (Z16): the app's sections and forge's tabs, and a filter that finds a setting by
// its name across all of them, naming the setting it found beside its section.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

function sidebar(address: string) {
  stubFetch({ '/app/prefs': {} })
  mounted = mountWorkbench({}, [], address)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Sidebar />
      </WorkbenchProvider>
    </Providers>,
  )
  act(() => FakeWebSocket.last().open())
  return screen.getByRole('complementary', { name: 'Settings sidebar' })
}

const rows = (side: HTMLElement) => within(side).getAllByRole('link').map((a) => a.getAttribute('title'))

describe('the Settings sidebar', () => {
  it('lists the app’s sections, About last, then forge’s and storage', () => {
    const side = sidebar('#/settings')
    expect(rows(side)).toEqual([
      'Appearance',
      'Themes',
      'Permissions',
      'Harness updates',
      'Terminals',
      'Notifications',
      'Layouts',
      'Keyboard',
      'About',
      'forge configuration',
      'Harness defaults',
      'Storage',
    ])
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Appearance')
  })

  it('finds a setting by its name, says which, and goes to its section', async () => {
    const side = sidebar('#/settings')
    await userEvent.type(within(side).getByRole('searchbox', { name: 'Filter settings' }), 'interface')
    expect(rows(side)).toEqual(['Appearance'])
    expect(within(side).getByRole('link', { name: /Appearance/ })).toHaveTextContent('Interface size')
    await userEvent.clear(within(side).getByRole('searchbox', { name: 'Filter settings' }))
    await userEvent.type(within(side).getByRole('searchbox', { name: 'Filter settings' }), 'worktrees')
    expect(rows(side)).toEqual(['Storage'])
    await userEvent.click(within(side).getByRole('link', { name: /Storage/ }))
    expect(window.location.hash).toBe('#/settings/storage')
  })

  it('marks the tab in front when the address names none', () => {
    const side = sidebar('#/settings/storage')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Storage')
    act(() => mounted!.store.go('#/settings'))
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Storage')
  })

  it('says so when no setting has the words', async () => {
    const side = sidebar('#/settings')
    await userEvent.type(within(side).getByRole('searchbox', { name: 'Filter settings' }), 'zebra')
    expect(within(side).queryAllByRole('link')).toHaveLength(0)
    expect(side).toHaveTextContent('No setting is named so.')
  })
})
