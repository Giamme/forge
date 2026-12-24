// The Settings sidebar (Z16): the app's sections and forge's tabs, and a filter that finds a setting by its name, or by
// another word for it, across all of them, and leads to it.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sectionRead, settingShown, wantedSetting } from '@/lib/settings'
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
      'Terminals',
      'Notifications',
      'Pages',
      'Keyboard',
      'About',
      'forge configuration',
      'Harness defaults',
      'Storage',
    ])
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Appearance')
  })

  it('finds a setting by its name or another word for it, says where it is, and leads to it', async () => {
    const side = sidebar('#/settings')
    const filter = within(side).getByRole('searchbox', { name: 'Filter settings' })
    await userEvent.type(filter, 'size')
    expect(rows(side)).toEqual(['Interface size\nAppearance', 'Text size\nTerminals', ...['What takes the space', 'By project', 'Largest runs', 'Models of extensions'].map((name) => `${name}\nStorage`)])
    await userEvent.clear(filter)
    await userEvent.type(filter, 'accent')
    expect(rows(side)).toEqual(['Customise a theme\nThemes'])
    await userEvent.clear(filter)
    await userEvent.type(filter, 'scrollback')
    await userEvent.click(within(side).getByRole('link', { name: /Lines kept/ }))
    expect(window.location.hash).toBe('#/settings/terminals?setting=lines-kept')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Lines kept')
    await waitFor(() => expect(wantedSetting()).toBe('lines-kept'))
    settingShown()
  })

  it('finds a section and the settings of another in one go, and forge’s settings by their keys', async () => {
    const side = sidebar('#/settings')
    const filter = within(side).getByRole('searchbox', { name: 'Filter settings' })
    await userEvent.type(filter, 'terminals')
    expect(rows(side)).toEqual(['Terminals', 'Read terminals to a screen reader\nTerminals'])
    await userEvent.clear(filter)
    await userEvent.type(filter, 'brief.model')
    expect(rows(side)).toEqual(['Model of the brief\nforge configuration'])
    await userEvent.click(within(side).getByRole('link'))
    expect(window.location.hash).toBe('#/settings/forge?setting=model-of-the-brief')
    settingShown()
  })

  it('comes back to the page, not to the setting one was led to', async () => {
    sidebar('#/settings/terminals?setting=shell')
    await waitFor(() => expect(mounted!.prefs.get('nav.last')).toMatchObject({ address: '#/settings/terminals' }))
    settingShown()
  })

  it('marks the tab in front when the address names none', () => {
    const side = sidebar('#/settings/storage')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Storage')
    act(() => mounted!.store.go('#/settings'))
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Storage')
  })

  it('marks the section one reads as the app’s page scrolls, and the tab in front of the others', () => {
    const side = sidebar('#/settings/themes')
    const marked = () => within(side).getByRole('link', { current: 'page' })
    expect(marked()).toHaveTextContent('Themes')
    act(() => sectionRead('keyboard'))
    expect(marked()).toHaveTextContent('Keyboard')
    act(() => mounted!.store.go('#/settings/forge'))
    expect(marked()).toHaveTextContent('forge configuration')
    act(() => sectionRead(null))
  })

  it('marks the section of a setting one was led to once the filter is empty', async () => {
    const side = sidebar('#/settings/terminals?setting=shell')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Terminals')
    const filter = within(side).getByRole('searchbox', { name: 'Filter settings' })
    await userEvent.type(filter, 'term')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent(/^Terminals$/)
    await userEvent.clear(filter)
    await userEvent.type(filter, 'shell')
    expect(within(side).getByRole('link', { current: 'page' })).toHaveTextContent('Shell')
    settingShown()
  })

  it('says so when no setting has the words', async () => {
    const side = sidebar('#/settings')
    await userEvent.type(within(side).getByRole('searchbox', { name: 'Filter settings' }), 'zebra')
    expect(within(side).queryAllByRole('link')).toHaveLength(0)
    expect(side).toHaveTextContent('No setting is named so.')
  })
})
