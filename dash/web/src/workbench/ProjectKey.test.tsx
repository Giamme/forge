// The project an extension's page is about, in the page header.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { syncPanels, worksInProject, type Extension, type Manifest } from '@/lib/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncPanels([])
  registry.clear()
  vi.unstubAllGlobals()
})

const extension = (id: string, over: Partial<Manifest> = {}): Extension => ({
  key: `built-in:${id}`,
  id,
  name: id,
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: `/ext/${id}/k/`,
  manifest: { forge_dash_extension: 1, id, name: id, app: { icon: 'clock', open: 'main' }, panels: [{ id: 'main', title: 'Main', page: 'index.html', role: 'main' }], ...over },
})
const DESIGN = extension('design', { permissions: { files: { write: ['**'] } } })

const SHOP = 'aaaaaaaa'
const SITE = 'bbbbbbbb'
const row = (id: string, name: string, over = {}) => ({ id, name, root: `/w/${name}`, exists: true, runs: 1, live: 0, last: 5, ...over })

async function header(hash: string, projects: object[]) {
  stubFetch({ '/api/projects': { projects } })
  const extensions = [DESIGN, extension('clock')]
  syncPanels(extensions)
  const m = (mounted = mountWorkbench({}, [], hash))
  const socket = fakeSocket()
  render(
    <Providers socket={socket} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <PageHeader />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => {
    ws.open()
    ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions } })
    ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: [] }, 1) })
  })
  return m
}
const trail = () => screen.getByRole('navigation', { name: 'Where you are' })

describe('the project in the header of an extension', () => {
  it('stands after the extension’s name, with a menu that picks another', async () => {
    const m = await header('#/extensions/design/main', [row(SITE, 'site', { last: 1 }), row(SHOP, 'shop'), row('cccccccc', 'moved', { exists: false })])
    const key = await within(trail()).findByRole('button', { name: 'Project: shop' })
    expect(trail()).toHaveTextContent(/^designshop$/)
    await userEvent.click(key)
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitemradio').map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([['shop', 'true'], ['site', 'false']])
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: 'site' }))
    expect(await within(trail()).findByRole('button', { name: 'Project: site' })).toBeInTheDocument()
    expect(m.saved.get('projects.picked')).toBe(SITE)
    expect(window.location.hash).toBe('#/extensions/design/main')
  })

  it('leads to a folder that is no project yet, and to all of them', async () => {
    const m = await header('#/extensions/design/main', [row(SHOP, 'shop')])
    await userEvent.click(await within(trail()).findByRole('button', { name: 'Project: shop' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Open a folder…' }))
    expect(m.store.openingFolder).toBe(true)
    await userEvent.click(within(trail()).getByRole('button', { name: 'Project: shop' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'All projects' }))
    expect(window.location.hash).toBe('#/projects/all')
    expect(within(trail()).queryByRole('button', { name: /^Project/ })).toBeNull() // the app's own pages have it in their trail
  })

  it('is not there without one, nor in an extension that has nothing to do with projects', async () => {
    const m = await header('#/extensions/design/main', [])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {})
    expect(trail()).toHaveTextContent(/^design$/)
    m.unmount()
    mounted = undefined
    document.body.replaceChildren()
    await header('#/extensions/clock/main', [row(SHOP, 'shop')])
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {})
    expect(trail()).toHaveTextContent(/^clock$/)
  })
})

it('an extension works in a project when it may read or change something there', () => {
  const works = (over: Partial<Manifest>) => worksInProject(extension('x', over))
  expect(works({})).toBe(false)
  expect(works({ permissions: { notify: true, folders: [] } })).toBe(false)
  expect(works({ permissions: { runs: 'read' } })).toBe(true)
  expect(works({ permissions: { folders: ['notes'] } })).toBe(true)
  expect(works({ permissions: { files: { read: ['**'] } } })).toBe(true)
  expect(works({ actions: { log: { title: 'Log', run: ['git', 'log'], cwd: 'project' } } as Manifest['actions'] })).toBe(true)
  expect(works({ actions: { log: { title: 'Log', run: ['git', 'log'] } } as Manifest['actions'] })).toBe(false)
})
