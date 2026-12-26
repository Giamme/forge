// A window in which the app itself stopped, and one that was started without extensions.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { syncAll } from '@/lib/extensions'
import { start, startAddress } from '@/lib/extensions-off'
import { PrefsStore } from '@/lib/prefs'
import { extension } from '@/test/extensions'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { registry } from './registry'

vi.mock('@/lib/extensions-off', async (original) => ({ ...(await original<typeof import('@/lib/extensions-off')>()), start: vi.fn() }))

const copied = vi.fn<(text: string) => Promise<void>>(async () => undefined)
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined) // React tells of every error a boundary takes
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: copied }, configurable: true })
  // The page fails while it takes in what the extension Bad adds: it stands for any fault around the panels.
  const take = registry.setExtension.bind(registry)
  vi.spyOn(registry, 'setExtension').mockImplementation((id, panels, app) => {
    if (id === 'bad' && panels.length) throw new Error('bad is not a name for a place')
    take(id, panels, app)
  })
})
afterEach(() => {
  syncAll([], false)
  registry.setExtension('good', []) // taken in just before the fault
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.mocked(start).mockClear()
  copied.mockClear()
  FakeWebSocket.all = []
  window.history.replaceState(null, '', '/')
})

const PANEL = { id: 'prs', title: 'Pull requests', page: 'prs.html' }
const GOOD = extension({ key: 'user:good', id: 'good', name: 'Good', state: 'on', frame: '/ext/good/K/', manifest: { forge_dash_extension: 1, id: 'good', name: 'Good', panels: [PANEL], background: 'watch.html' } })
const BAD = extension({ key: 'user:bad', id: 'bad', name: 'Bad', version: '2.0', state: 'on', frame: '/ext/bad/K/', manifest: { forge_dash_extension: 1, id: 'bad', name: 'Bad', panels: [PANEL] } })

async function open(address: string, extensions = [GOOD, BAD]) {
  window.history.replaceState(null, '', address)
  stubFetch({ '/app/prefs': { 'setup.done': true }, '/app/layouts': { layouts: [], read_only: false }, '/api/projects': { projects: [] } })
  render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'status', data: { app: 'forge-dash', version: '0.31', read_only: false, forge: { state: 'found', version: '0.31.2', min_version: '0.24' }, python: null, min_python: '3.9', data_server: { state: 'up', restarts: 0 } } }))
  await act(async () => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions } }))
  return ws
}

const asked = (ws: FakeWebSocket) => (ws.sent as { type: string; topics?: string[] }[]).filter((m) => m.type === 'subscribe').flatMap((m) => m.topics ?? [])

describe('a window in which the app stopped', () => {
  it('says so in place of an empty page, and has the ways on', async () => {
    const ws = await open('/#/home')
    const page = screen.getByRole('alert')
    expect(within(page).getByRole('heading', { name: 'This window stopped' })).toBeInTheDocument()
    expect(page).toHaveTextContent('Your runs and terminals go on without it.')
    expect(page).toHaveTextContent('bad is not a name for a place')
    expect(within(page).getByRole('button', { name: 'Load it again' })).toBeInTheDocument()
    fireEvent.click(within(page).getByRole('button', { name: 'Start without extensions' }))
    expect(start).toHaveBeenCalledWith({ extensions: false, page: '#/extensions/manage' })
    // It is no window of the app any more: the app asks another to run the extensions' background pages.
    await waitFor(() => expect(ws.readyState).toBe(3))
  })

  it('says that the browser translated the page, and blames no extension for it', async () => {
    document.documentElement.lang = 'it' // Chrome's translation writes its own language there
    try {
      await open('/#/home')
      const page = screen.getByRole('alert')
      expect(page).toHaveTextContent('Turn the translation off, then load it again.')
      expect(page).not.toHaveTextContent('extension may be the cause')
      expect(within(page).queryByRole('button', { name: 'Start without extensions' })).toBeNull()
      expect(within(page).getByRole('button', { name: 'Load it again' })).toBeInTheDocument()
    } finally {
      document.documentElement.removeAttribute('lang')
    }
  })

  it('copies what someone who looks for the cause needs', async () => {
    await open('/#/library/skills')
    fireEvent.click(screen.getByRole('button', { name: 'Copy the details' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    const text = copied.mock.calls[0][0]
    expect(text).toContain('App: 0.31, forge 0.31.2')
    expect(text).toContain('Page: #/library/skills')
    expect(text).toContain('Extensions: good 0.1.0, bad 2.0')
    expect(text).toContain('Error: bad is not a name for a place')
    expect(text).toMatch(/In:\n\s+at /)
  })
})

describe('a window whose page ended by itself', () => {
  const load = (ended: number) => {
    window.history.replaceState(null, '', '/#/library/skills')
    stubFetch({ '/app/prefs': { 'setup.done': true }, '/app/layouts': { layouts: [], read_only: false }, '/api/projects': { projects: [] } })
    render(<App socket={fakeSocket()} prefs={new PrefsStore()} ended={ended} />)
  }

  it('has the app again, and says why it is not as it was left', async () => {
    load(1)
    expect(await screen.findByText('This window was loaded again')).toBeInTheDocument()
    await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  })

  it('does not open the app for a third time, and has the ways on', async () => {
    load(2)
    const page = screen.getByRole('alert')
    expect(page).toHaveTextContent('Its page ended by itself, twice in a row.')
    expect(document.querySelector('[data-slot=page-header]')).toBeNull()
    fireEvent.click(within(page).getByRole('button', { name: 'Start without extensions' }))
    expect(start).toHaveBeenCalledWith({ extensions: false, page: '#/extensions/manage' })
    fireEvent.click(within(page).getByRole('button', { name: 'Copy the details' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(copied.mock.calls[0][0]).toContain('Page: #/library/skills')
    expect(copied.mock.calls[0][0]).toContain('Its page ended by itself')
  })
})

describe('a window started without extensions', () => {
  it('has an address of its own, which keeps the rest', () => {
    window.history.replaceState(null, '', '/?a=1#/home')
    expect(startAddress(true, '#/extensions/manage')).toBe('http://localhost:3000/?a=1&extensions=off#/extensions/manage')
    window.history.replaceState(null, '', '/?a=1&extensions=off#/home')
    expect(startAddress(false)).toBe('http://localhost:3000/?a=1#/home')
  })

  it('opens with one that breaks the app, and has Manage as it is', async () => {
    const ws = await open('/?extensions=off#/extensions/manage')
    expect(screen.queryByRole('heading', { name: 'This window stopped' })).toBeNull()
    expect(document.querySelector('[data-slot=no-extensions-banner]')).toHaveTextContent('This window runs without extensions.')
    // Nothing they add is here, and the app never names this window to run their background pages.
    expect(registry.panels().some((def) => def.id.startsWith('ext.'))).toBe(false)
    expect(asked(ws)).not.toContain('background-runner')
    expect(asked(ws)).not.toContain('extension-tool-call')
    // What is on is on: it can be turned off here.
    expect(await screen.findByRole('button', { name: 'Turn off Bad' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Turn off Good' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start with them' }))
    expect(start).toHaveBeenCalledWith({ extensions: true })
  })

  it('says why a panel of one that is on is not there', async () => {
    await open('/?extensions=off#/extensions/good/prs', [GOOD])
    const said = await waitFor(() => {
      const missing = document.querySelector('[data-slot=extension-missing]')
      expect(missing).not.toBeNull()
      return missing!
    })
    expect(said).toHaveTextContent('Good is not in this window')
    expect(said).toHaveTextContent('This window was started without extensions.')
  })

  it('is a command of the palette, there and back', async () => {
    await open('/#/home', [GOOD])
    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', ctrlKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Search or run a command' }), { target: { value: 'without extensions' } })
    fireEvent.click(await within(dialog).findByRole('option', { name: /Start this window without extensions/ }))
    expect(start).toHaveBeenCalledWith({ extensions: false })
  })
})
