// The Extensions sidebar (Z17): Views, a block per extension that is on with links to its panels and
// what the app's own code adds for it; Manage, the extensions by state, their workspaces under them,
// and Get more. Manage shows under Manage, Views elsewhere, until the user picks the other.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Extension, ExtensionList } from '@/lib/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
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

function sidebar(address: string, extensions: Extension[]) {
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
    expect(within(installed).getAllByRole('link').map((a) => a.textContent)).toEqual(['GitHubon', 'Taggerasks'])
    expect(within(installed).getByRole('link', { current: 'page' })).toHaveTextContent('GitHub')
    expect(within(side).getByRole('region', { name: 'Being built' })).toHaveTextContent('Build boarddraft')
    await userEvent.click(within(side).getByRole('link', { name: /^Tagger/ }))
    expect(window.location.hash).toBe('#/extensions/manage/tagger')
    await userEvent.click(within(side).getByRole('link', { name: 'From the index' }))
    expect(window.location.hash).toBe('#/extensions/manage?get=index')
    expect(m.store.resolved?.page.id).toBe('extensions')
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

  it('says so when no extension that is on shows a view, and how to get one', () => {
    const { side } = sidebar('#/extensions/github/prs', [])
    expect(side).toHaveTextContent('No extension shows a view yet')
    expect(within(side).getByRole('link', { name: 'Manage extensions' })).toHaveAttribute('href', '#/extensions/manage')
    expect(within(side).getByRole('link', { name: 'From the index' })).toHaveAttribute('href', '#/extensions/manage?get=index')
  })
})
