// "Open a folder": a folder becomes a project, and one that no run was in comes off the list again.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { syncPanels, type Extension } from '@/lib/extensions'
import { ForgeData } from '@/lib/forgedata'
import type { ProjectRow } from '@/lib/projects'
import { appWindow } from '@/test/app-window'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { takeOff } from './open-folder'
import { OpenFolder } from './OpenFolder'
import { registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncPanels([])
  registry.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const DESIGN: Extension = {
  key: 'built-in:design',
  id: 'design',
  name: 'Design',
  source: 'built-in',
  trust: 'built-in',
  state: 'on',
  hash: 'h',
  problems: [],
  frame: '/ext/design/k/',
  manifest: { forge_dash_extension: 1, id: 'design', name: 'Design', app: { icon: 'palette', open: 'main' }, panels: [{ id: 'main', title: 'Main', page: 'index.html', role: 'main' }] },
}

const HOME = { path: '/home/me', parent: '/home', home: '/home/me', repo: false, top: '', more: false, roots: ['/'], folders: [{ name: 'shop', path: '/home/me/shop', repo: true }, { name: 'notes', path: '/home/me/notes', repo: false }] }
const SHOP: ProjectRow = { id: 'aaaaaaaa', name: 'shop', root: '/home/me/shop', exists: true, runs: 0, live: 0, last: null, opened: 5 }

// open shows the dialog on the page at hash. projects are what forge lists, open and close what the app answers.
async function open(hash: string, { projects = [], opens = () => SHOP }: { projects?: ProjectRow[]; opens?: () => unknown } = {}) {
  const fetch = stubFetch({
    'GET /api/projects': () => ({ projects }),
    '/app/folders': HOME,
    'POST /app/projects/open': () => {
      const answer = opens()
      if (!(answer instanceof Response)) projects.push(SHOP)
      return answer
    },
    'POST /app/projects/close': () => {
      projects.length = 0
      return {}
    },
  })
  syncPanels([DESIGN])
  const m = (mounted = mountWorkbench({}, [], hash))
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <OpenFolder />
      </WorkbenchProvider>
    </Providers>,
  )
  const said = vi.spyOn(toast, 'add').mockReturnValue('')
  const sent = (path: string) => fetch.mock.calls.filter(([to]) => to === path).map(([, init]) => JSON.parse(String(init?.body)) as unknown)
  return { ...m, said, sent }
}
const pick = async (name: string) => {
  const dialog = await screen.findByRole('dialog', { name: 'Open a folder' })
  await userEvent.click(await within(dialog).findByRole('option', { name: new RegExp(name) }))
  await userEvent.click(within(dialog).getByRole('button', { name: 'Use this folder' }))
}

describe('a folder that is opened', () => {
  it('is a project from then on, and its page comes', async () => {
    const { store, sent } = await open('#/home')
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => store.run({ kind: 'open-folder' })) // its key, or the menu bar of a Mac
    const dialog = await screen.findByRole('dialog', { name: 'Open a folder' })
    // The home folder holds everything: it is none, and what is in it is, with a repository or not.
    await within(dialog).findByRole('option', { name: /notes/ })
    expect(within(dialog).getByRole('button', { name: 'Use this folder' })).toBeDisabled()
    expect(dialog).toHaveTextContent('Pick a folder inside this one.')
    await pick('shop')
    await waitFor(() => expect(window.location.hash).toBe('#/projects/aaaaaaaa'))
    expect(sent('/app/projects/open')).toEqual([{ path: '/home/me/shop' }])
    expect(store.openingFolder).toBe(false)
  })

  it('is what the extension in front works in, whose page stays', async () => {
    const { store, saved } = await open('#/extensions/design/main')
    act(() => store.setOpeningFolder(true))
    await pick('shop')
    await waitFor(() => expect(saved.get('projects.picked')).toBe(SHOP.id))
    expect(window.location.hash).toBe('#/extensions/design/main')
  })

  it('takes nobody away who went on meanwhile: a notice leads there', async () => {
    let answer = (_: ProjectRow) => {}
    const { store, said } = await open('#/home', { opens: () => new Promise((done) => (answer = done)) })
    act(() => store.setOpeningFolder(true))
    await pick('shop')
    act(() => store.go('#/runs'))
    await act(async () => answer(SHOP))
    await waitFor(() => expect(said).toHaveBeenCalledWith(expect.objectContaining({ title: 'shop is a project now' })))
    expect(window.location.hash).toMatch(/^#\/runs/)
    act(() => (said.mock.calls[0][0].actionProps!.onClick as () => void)())
    expect(window.location.hash).toBe('#/projects/aaaaaaaa')
  })

  it('may be refused, and the app says why', async () => {
    const { store, said } = await open('#/home', { opens: () => new Response('{"error":"this folder holds your home folder"}', { status: 400 }) })
    act(() => store.setOpeningFolder(true))
    await pick('notes')
    await waitFor(() => expect(said).toHaveBeenCalledWith(expect.objectContaining({ title: 'The folder was not opened', description: 'This folder holds your home folder.' })))
    expect(window.location.hash).toBe('#/home')
  })
})

describe('a project that is taken off the list', () => {
  const undo = (said: { mock: { calls: unknown[][] } }) => act(async () => ((said.mock.calls[0][0] as { actionProps: { onClick: () => void } }).actionProps.onClick()))

  it('leaves its own page, and Undo brings both back', async () => {
    const own = appWindow('darwin')
    const { store, said, sent } = await open('#/projects/aaaaaaaa', { projects: [SHOP] })
    await act(() => takeOff(store, new ForgeData(fakeSocket()), SHOP))
    expect(own.said('forge:projects')).toHaveLength(1) // a Mac's menu bar and its Dock list them too
    expect(sent('/app/projects/close')).toEqual([{ root: '/home/me/shop' }])
    expect(window.location.hash).toBe('#/projects/all')
    expect(said).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'shop is off the list', description: 'Its folder stays as it is.' }))
    await undo(said)
    await waitFor(() => expect(window.location.hash).toBe('#/projects/aaaaaaaa'))
    expect(sent('/app/projects/open')).toEqual([{ path: '/home/me/shop' }])
    expect(own.said('forge:projects')).toHaveLength(1)
  })

  it('in the list stays there, with Undo too', async () => {
    const { store, said, sent } = await open('#/projects/all', { projects: [SHOP] })
    await act(() => takeOff(store, new ForgeData(fakeSocket()), SHOP))
    await undo(said)
    await waitFor(() => expect(sent('/app/projects/open')).toHaveLength(1))
    expect(window.location.hash).toBe('#/projects/all')
  })
})
