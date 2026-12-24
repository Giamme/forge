// What stands in the place of an extension's page that needs a project (panels[].needs), while there is none to work in.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { panelsOf, syncPanels, type Extension } from '@/lib/extensions'
import { lookAgain } from '@/lib/fresh'
import * as frameFocus from '@/lib/frame-focus'
import { clearFace, setFace } from '@/lib/panel-face'
import { renderPanel } from '@/test/panel'
import { mountWorkbench } from '@/test/workbench'
import { ExtensionPanel } from './ExtensionPanel'
import { HeaderKeys } from './HeaderKeys'
import { askerOf } from './panel-find'
import { registry } from './registry'

afterEach(() => {
  cleanup()
  syncPanels([])
  registry.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const STUDIO: Extension = {
  key: 'user:studio',
  id: 'studio',
  name: 'Studio',
  source: 'user',
  trust: 'folder',
  state: 'on',
  hash: 'sha256:x',
  problems: [],
  frame: '/ext/studio/KEY/',
  manifest: {
    forge_dash_extension: 1,
    id: 'studio',
    name: 'Studio',
    panels: [
      { id: 'wall', title: 'Wall', page: 'index.html', role: 'main', needs: 'project' },
      { id: 'parts', title: 'Parts', page: 'parts.html', role: 'detail', needs: 'project' },
      { id: 'sounds', title: 'Sounds', page: 'sounds.html', role: 'main' },
    ],
    permissions: { files: { write: ['**'] } },
  },
}

interface Row {
  id: string
  name: string
  root: string
  exists: boolean
  runs: number
  live: number
  opened?: number
}
const row = (id: string, name: string, over: Partial<Row> = {}): Row => ({ id, name, root: `/w/${name}`, exists: true, runs: 1, live: 0, ...over })
const SHOP = 'aaaaaaaa'
const SITE = 'bbbbbbbb'

// opened shows one of the panels, or the tab of a document of its, while forge's list of projects is what list says at the time.
async function opened(panel: string, list: () => Row[] | Promise<Row[]>, { values = {}, routes = {}, params }: { values?: Record<string, unknown>; routes?: Record<string, unknown>; params?: Record<string, unknown> } = {}) {
  const { api: dock, unmount } = mountWorkbench()
  onTestFinished(unmount)
  syncPanels([STUDIO])
  const { api } = dock.addPanel({ id: `ext.studio.${panel}`, component: 'extension', renderer: 'always', params })
  const shown = (
    <>
      <HeaderKeys panel={api.id} />
      <ExtensionPanel api={api} containerApi={dock} params={{}} />
    </>
  )
  const h = await renderPanel(shown, {
    values,
    routes: { 'GET /api/projects': async () => ({ projects: await list() }), 'POST /app/extensions/call': { result: {} }, ...routes },
  })
  h.event('extensions', { dir: '/x', extensions: [STUDIO] })
  h.send('runs', { runs: [] })
  return { h, keys: vi.spyOn(frameFocus, 'intoFrame').mockImplementation(() => {}), frame: document.querySelector('iframe')! }
}

const said = () => document.querySelector('[data-slot=without-project]')
const words = () => said()?.textContent
const key = (name: string) => within(said() as HTMLElement).getByRole('button', { name })

describe('a page that needs a project', () => {
  it('says that there is none to work in, with the key that opens a folder, and goes on once there is one', async () => {
    const list: Row[] = []
    const { h, keys, frame } = await opened('wall', () => list)
    await waitFor(() => expect(words()).toBe('Open a folder to work inStudio works in a project: a folder of yours, such as a repository.Open a folder'))
    expect(frame).toHaveClass('invisible')
    expect(frame.getAttribute('src')).toBe('/ext/studio/KEY/index.html') // it is loaded, and hears of a project as ever
    await userEvent.click(key('Open a folder'))
    expect(h.store.openingFolder).toBe(true)

    list.push(row(SHOP, 'shop', { runs: 0, opened: 1 }))
    h.event('projects', { at: 1 })
    await waitFor(() => expect(said()).toBeNull())
    expect(frame).not.toHaveClass('invisible')
    await waitFor(() => expect(keys).toHaveBeenCalledExactlyOnceWith(frame)) // the key pressed is gone: its page has the keyboard
  })

  it('says nothing until the projects are read, and takes nobody the keyboard who was elsewhere', async () => {
    let read = (_: Row[]) => {}
    const { keys } = await opened('wall', () => new Promise((done) => (read = done)))
    expect(said()).toBeNull()
    await act(async () => read([row(SHOP, 'shop')]))
    expect(said()).toBeNull()
    expect(keys).not.toHaveBeenCalled()
  })

  it('is one whose manifest says so, and no other', async () => {
    expect(panelsOf(STUDIO).map((panel) => panel.needs)).toEqual(['project', 'project', undefined])
    const { h } = await opened('sounds', () => [])
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {})
    expect(said()).toBeNull()
  })

  it('says it in one line in a panel beside the extension’s page', async () => {
    let list: Row[] = []
    const { h } = await opened('parts', () => list)
    await waitFor(() => expect(words()).toBe('No project is open'))
    list = [row(SHOP, 'shop', { exists: false })]
    h.event('projects', { at: 1 })
    await waitFor(() => expect(words()).toBe('The folder of shop is gone'))
    expect(within(said() as HTMLElement).queryAllByRole('button')).toEqual([])
  })
})

describe('a project whose folder is gone', () => {
  it('is said with its path, and looked for again at a press, and when somebody comes back to the window', async () => {
    let there = false
    await opened('wall', () => [row(SHOP, 'shop', { exists: there })])
    await waitFor(() => expect(words()).toContain('The folder of shop is goneIt was moved, renamed or deleted. Put it back, or work in another project./w/shop'))
    await userEvent.click(key('Look again'))
    await waitFor(() => expect(words()).toContain('It is still not there.'))
    there = true
    act(() => lookAgain())
    await waitFor(() => expect(said()).toBeNull())
  })

  it('has none of the page’s keys in the header, where they could do nothing, and is no page to search, until it is back', async () => {
    let there = true
    const { h } = await opened('wall', () => [row(SHOP, 'shop', { exists: there })])
    act(() => setFace('ext.studio.wall', { keys: [{ id: 'new', title: 'New wall' }], commands: [], extension: 'Studio', press: vi.fn(), run: vi.fn(), focus: vi.fn() }))
    onTestFinished(() => act(() => clearFace('ext.studio.wall')))
    const its = () => screen.queryByRole('button', { name: 'New wall' })
    expect(its()).toBeInTheDocument()
    expect(askerOf('ext.studio.wall')).not.toBeNull()
    there = false
    h.event('projects', { at: 2 })
    await waitFor(() => expect(words()).toContain('The folder of shop is gone'))
    expect(its()).toBeNull()
    expect(askerOf('ext.studio.wall')).toBeNull() // what the app says there is of the app's own page
    there = true
    await userEvent.click(key('Look again'))
    await waitFor(() => expect(said()).toBeNull())
    expect(its()).toBeInTheDocument()
    expect(askerOf('ext.studio.wall')).not.toBeNull()
  })

  it('leaves the choice of another one', async () => {
    const { h } = await opened('wall', () => [row(SHOP, 'shop', { exists: false }), row(SITE, 'site')], { values: { 'projects.picked': SHOP } })
    await waitFor(() => expect(words()).toContain('The folder of shop is gone'))
    await userEvent.click(key('Another project'))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'site' }))
    await waitFor(() => expect(said()).toBeNull())
    expect(h.saved.get('projects.picked')).toBe(SITE)
  })

  it('is found out by a call of the page too, which then says no more of it than the app does', async () => {
    let there = true
    const { frame } = await opened('wall', () => [row(SHOP, 'shop', { exists: there })], {
      routes: { 'POST /app/extensions/call': () => ({ error: { kind: 'unavailable', message: 'the project’s folder is gone', gone: true } }) },
    })
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'n1' }, source: frame.contentWindow })))
    const [, , [port]] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    onTestFinished(() => port.close())
    const heard: unknown[] = []
    port.onmessage = ({ data }) => data.id && heard.push([data.id, words()?.split('It was')[0]])
    const notices = vi.spyOn(toast, 'add').mockReturnValue('')
    const says = (id: number, params: object) => port.postMessage({ jsonrpc: '2.0', id, method: 'ui.toast', params })
    says(1, { title: 'Not saved', lamp: 'red' })
    await waitFor(() => expect(notices).toHaveBeenCalledOnce())
    expect(said()).toBeNull()
    there = false
    port.postMessage({ jsonrpc: '2.0', id: 2, method: 'files.list', params: {} })
    // The page has its answer once the app stands in its place, so what it says of it is old by then.
    await waitFor(() => expect(heard).toContainEqual([2, 'The folder of shop is gone']))
    says(3, { title: 'the project’s folder is gone', lamp: 'red' })
    says(4, { title: 'Three pictures are drawn', lamp: 'green' })
    await waitFor(() => expect(notices).toHaveBeenCalledTimes(2))
    expect(notices).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Three pictures are drawn' }))
  })
})

describe('a document’s tab', () => {
  const TAB = 'wall:00000000000000aa'
  const params = { document: 'boards/tea', project: '/w/shop' }

  it('stays with its project: it waits for the folder, and offers no other one', async () => {
    let there = false
    await opened(TAB, () => [row(SHOP, 'shop', { exists: there }), row(SITE, 'site')], { params, values: { 'projects.picked': SITE } })
    await waitFor(() => expect(words()).toContain('Once it is back, this goes on.'))
    expect(within(said() as HTMLElement).getAllByRole('button').map((one) => one.textContent)).toEqual(['Look again'])
    there = true
    await userEvent.click(key('Look again'))
    await waitFor(() => expect(said()).toBeNull())
  })

  it('opens its folder again when it was taken off the list', async () => {
    const list = [row(SITE, 'site')]
    const { h } = await opened(TAB, () => list, {
      params,
      routes: {
        'POST /app/projects/open': () => {
          list.push(row(SHOP, 'shop', { runs: 0, opened: 2 }))
          return { id: SHOP, root: '/w/shop', name: 'shop' }
        },
      },
    })
    await waitFor(() => expect(words()).toBe('shop is off the list of projectsOpen its folder again, and this goes on./w/shopOpen it again'))
    await userEvent.click(key('Open it again'))
    await waitFor(() => expect(said()).toBeNull())
    const [, sent] = h.fetch.mock.calls.find(([path]) => path === '/app/projects/open')!
    expect(JSON.parse(String(sent?.body))).toEqual({ path: '/w/shop' })
  })
})
