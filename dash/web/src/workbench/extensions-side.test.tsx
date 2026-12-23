// The Extensions sidebar (Z17): Views, a block per extension that is on with links to its panels and
// what the app's own code adds for it; Manage, the extensions by state, their workspaces under them,
// and Get more. Manage shows under Manage, Views elsewhere, until the user picks the other.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Extension, ExtensionList } from '@/lib/extensions'
import ExtensionOverviewPanel from '@/panels/extension-overview'
import ExtensionsPanel from '@/panels/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { registry } from './registry'
import { registerSideBlock } from './side-blocks'
import { Sidebar } from './Sidebar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.unstubAllGlobals()
})

const PANEL = { icon: 'pull-request' as const, role: 'main' as const, rail: true, closable: false, needsRun: false, summary: '' }

function ext(over: Partial<Extension>): Extension {
  return { key: `user:${over.id}`, id: 'x', name: 'X', source: 'user', trust: 'folder', state: 'on', hash: 'h', problems: [], ...over }
}

function sidebar(address: string, extensions: Extension[], projects: { id: string; name: string; root: string; exists: boolean; runs: number; live: number }[] = []) {
  stubFetch({ '/app/prefs': {}, '/api/projects': { projects } })
  mounted = mountWorkbench({}, [], address)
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
  act(() => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions } satisfies ExtensionList }))
  return { m, side: screen.getByRole('complementary', { name: 'Extensions sidebar' }) }
}

const EXTENSIONS = [
  ext({ key: 'built-in:github', id: 'github', name: 'GitHub', source: 'built-in', trust: 'built-in' }),
  ext({ id: 'tagger', name: 'Tagger', state: 'consent' }),
  ext({ key: 'dev:/w/board', id: 'board', name: 'Build board', source: 'dev', draft: true, state: 'problems' }),
]

describe('the Extensions sidebar', () => {
  it('shows Manage under Manage: installed by state, being built, and Get more', async () => {
    const { m, side } = sidebar('#/extensions/manage/github', EXTENSIONS)
    expect(within(side).getByRole('button', { name: 'Manage' })).toHaveAttribute('aria-pressed', 'true')
    const installed = within(side).getByRole('region', { name: 'Installed' })
    expect(within(installed).getAllByRole('link').map((a) => a.textContent?.trim())).toEqual(['GitHub on', 'Tagger asks'])
    expect(within(installed).getByRole('link', { current: 'page' })).toHaveTextContent('GitHub')
    expect(within(side).getByRole('region', { name: 'Being built' })).toHaveTextContent('Build board draft')
    await userEvent.click(within(side).getByRole('link', { name: /^Tagger/ }))
    expect(window.location.hash).toBe('#/extensions/manage/tagger')
    await userEvent.click(within(side).getByRole('link', { name: 'From the index' }))
    expect(window.location.hash).toBe('#/extensions/manage?get=index')
    expect(m.store.resolved?.page.id).toBe('extensions')
  })

  it('gives two extensions with one id a page each: the second’s is named by its key', async () => {
    const mine = ext({ key: 'project:/src/shop/.forge/extensions/github', id: 'github', name: 'Our GitHub', source: 'project', state: 'problems', problems: [{ file: 'forge-extension.json', field: '/id', problem: 'another extension has the id "github"', fix: 'give this one another id' }] })
    const { m, side } = sidebar('#/extensions/manage/github', [...EXTENSIONS, mine])
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <PageHeader />
          <ExtensionOverviewPanel />
          <ExtensionsPanel />
        </WorkbenchProvider>
      </Providers>,
    )
    act(() => FakeWebSocket.last().open())
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions: [...EXTENSIONS, mine] } satisfies ExtensionList }))
    const installed = within(side).getByRole('region', { name: 'Installed' })
    expect(within(installed).getAllByRole('link', { current: 'page' }).map((a) => a.textContent?.trim())).toEqual(['GitHub on'])

    await userEvent.click(within(installed).getByRole('link', { name: /^Our GitHub/ }))
    expect(m.store.address().path).toEqual(['extensions', 'manage', mine.key])
    expect(within(installed).getAllByRole('link', { current: 'page' }).map((a) => a.textContent?.trim())).toEqual(['Our GitHub problems'])
    expect(within(screen.getByRole('navigation', { name: 'Where you are' })).getByText('Our GitHub')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Our GitHub' })).toBeInTheDocument()
    expect(screen.getByText(/another extension has the id "github"/)).toBeInTheDocument()

    // The list under Manage opens the same pages.
    act(() => m.store.go('#/extensions/manage'))
    const list = screen.getByRole('navigation', { name: 'Extensions' })
    await userEvent.click(within(list).getByRole('link', { name: 'Our GitHub' }))
    expect(m.store.address().path).toEqual(['extensions', 'manage', mine.key])
  })

  it('shows Views elsewhere: a block per extension with its panels, and what the app adds for it', async () => {
    registry.setExtension('github', [
      { ...PANEL, panel: 'prs', title: 'Pull requests' },
      { ...PANEL, panel: 'detail', title: 'GitHub detail', role: 'detail' },
    ])
    const remove = registerSideBlock({ id: 'test.github', extension: 'github', order: 1, Block: () => <p>Two pull requests wait for you.</p> })
    const { side } = sidebar('#/extensions/github/prs', EXTENSIONS)
    expect(within(side).getByRole('button', { name: 'Views' })).toHaveAttribute('aria-pressed', 'true')
    const github = within(side).getByRole('region', { name: 'GitHub' })
    expect(github).toHaveTextContent('Two pull requests wait for you.')
    expect(within(github).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/extensions/github/prs', '#/extensions/github/detail'])
    expect(within(github).getByRole('link', { current: 'page' })).toHaveTextContent('Pull requests')
    act(() => remove())
    expect(github).not.toHaveTextContent('Two pull requests wait for you.')

    // The user picks Manage here, and it stays while the page does.
    await userEvent.click(within(side).getByRole('button', { name: 'Manage' }))
    expect(within(side).getByRole('region', { name: 'Installed' })).toBeInTheDocument()
  })

  it('lists one about a run or a project as what it is, a tab of the picked one’s page', async () => {
    registry.setExtension('github', [
      { ...PANEL, panel: 'github', title: 'GitHub' },
      { ...PANEL, panel: 'prs', title: 'Pull requests', scope: 'project' },
      { ...PANEL, panel: 'checks', title: 'Its checks', scope: 'run' },
    ])
    const { m, side } = sidebar('#/extensions/github/github', EXTENSIONS, [{ id: 'shop', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0 }])
    const rows = () => within(within(side).getByRole('region', { name: 'GitHub' })).getAllByRole('link').map((a) => `${a.textContent?.trim()} ${a.getAttribute('href')}`)
    await waitFor(() => expect(rows()).toEqual(['GitHub #/extensions/github/github', 'Pull requests this project #/projects/shop/github.prs']))
    act(() => FakeWebSocket.last().deliver({ type: 'event', topic: 'runs', data: whole({ runs: [runSummary({ key: 'k1' })] }) }))
    act(() => m.store.selection.pickRun('k1'))
    expect(rows()[2]).toBe('Its checks this run #/runs/k1/github.checks')
    await userEvent.click(within(side).getByRole('link', { name: /^Its checks/ }))
    expect(window.location.hash).toBe('#/runs/k1/github.checks')
  })

  it('says so when no extension that is on shows a view, and how to get one', () => {
    const { side } = sidebar('#/extensions/github/prs', [])
    expect(side).toHaveTextContent('No extension shows a view yet')
    expect(within(side).getByRole('link', { name: 'Manage extensions' })).toHaveAttribute('href', '#/extensions/manage')
    expect(within(side).getByRole('link', { name: 'From the index' })).toHaveAttribute('href', '#/extensions/manage?get=index')
  })
})
