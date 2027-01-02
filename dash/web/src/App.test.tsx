// The whole page in jsdom: it waits for the settings, lays out the desk, shows what the app's socket
// says, and answers the workbench keys.
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { watchDesktop } from './lib/desktop'
import { PrefsStore } from './lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from './test/fakes'
import { report } from './test/harnesses'
import { runSummary, whole } from './test/runs'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
  document.documentElement.style.removeProperty('--fd-zoom')
  delete document.documentElement.dataset.motion
})

const STATUS = {
  app: 'forge-dash',
  version: '0.1.0',
  read_only: false,
  forge: { state: 'found', version: '0.24', min_version: '0.24' },
  python: null,
  min_python: '3.9',
  data_server: { state: 'up', port: 40000, restarts: 0 },
}

// The area the bar marks as open.
function areaOn(name: string) {
  return within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', { name })
}

async function renderApp(prefs: Record<string, unknown> = {}, hash = '', routes: Record<string, unknown> = {}) {
  window.history.replaceState(null, '', `/${hash}`)
  const fetch = stubFetch({ '/app/prefs': { 'setup.done': true, ...prefs }, ...routes })
  const socket = fakeSocket()
  const store = new PrefsStore()
  render(<App socket={socket} prefs={store} />)
  await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  return { fetch, socket }
}

describe('App', () => {
  it('lays out the desk once the settings arrive, in the theme they name', async () => {
    await renderApp({ theme: 'light' }, '#/terminals')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(areaOn('Terminals')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('main', { name: 'Workbench' })).toBeInTheDocument()
  })

  // index.css gives the parts of the frame their corner by it (--corner, on a Mac).
  it('says on its frame whether the sidebar stands beside the page, and how wide the bar is', async () => {
    await renderApp({ 'bar.labels': true }, '#/runs/all')
    const shell = document.querySelector('[data-slot=shell]')!
    expect(shell).toHaveAttribute('data-beside')
    expect(shell).toHaveAttribute('data-labels')
    fireEvent.click(screen.getByRole('button', { name: 'Hide the sidebar' }))
    expect(shell).not.toHaveAttribute('data-beside')
  })

  it('opens at the last address the user saw, else at Home', async () => {
    await renderApp({ 'nav.last': { address: '#/library/skills' } })
    await waitFor(() => expect(areaOn('Library')).toHaveAttribute('aria-current', 'page'))
    expect(window.location.hash).toBe('#/library/skills')
    cleanup()
    await renderApp()
    await waitFor(() => expect(areaOn('Home')).toHaveAttribute('aria-current', 'page'))
    expect(window.location.hash).toBe('#/home')
  })

  it('comes in whole, at the place where it was left', async () => {
    const states = new Set<string>()
    const look = new MutationObserver(() => {
      const bar = document.querySelector('[data-slot=area-bar]')
      if (!bar) return
      const parts = ['sidebar', 'page-header'].filter((slot) => document.querySelector(`[data-slot=${slot}]`))
      states.add([bar.querySelector('[aria-current=page]')?.getAttribute('aria-label'), ...parts].join(', '))
    })
    look.observe(document.body, { subtree: true, childList: true, attributes: true })
    await renderApp({ 'nav.last': { address: '#/library/skills' } })
    await waitFor(() => expect(document.title).toBe('Skills · Library · Forge'))
    look.disconnect()
    expect([...states]).toEqual(['Library, sidebar, page-header'])
  })

  it('has the buttons of its own window once, and before its settings are there', async () => {
    const sent: string[] = []
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: 'linux' } }
    const leave = watchDesktop()
    let answer: (settings: unknown) => void = () => {}
    stubFetch({ 'GET /app/prefs': () => new Promise((resolve) => (answer = resolve)) })
    try {
      render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
      expect(document.querySelector('[data-window-drag][aria-busy=true]')).not.toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(sent.at(-1)).toBe('wails:event:emit:forge:window:close')
      await act(async () => answer({ 'setup.done': true }))
      await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
      expect(screen.getAllByRole('group', { name: 'Window' })).toHaveLength(1)
    } finally {
      cleanup()
      leave()
      delete window._wails
    }
  })

  it('goes on without the layouts when their answer holds none', async () => {
    await renderApp({}, '#/runs', { '/app/layouts': { nothing: 'of use' } })
    expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page')
  })

  it('opens Projects at the newest one while none is picked', async () => {
    const project = (id: string, last: number) => ({ id, name: id, root: `/src/${id}`, exists: true, runs: 1, live: 0, last })
    await renderApp({}, '#/projects', { '/api/projects': { projects: [project('aaaaaaaa', 1797000000), project('bbbbbbbb', 1797500000)] } })
    await waitFor(() => expect(window.location.hash).toBe('#/projects/bbbbbbbb'))
  })

  it('opens again at a workspace of the picked project’s own extension, which comes last', async () => {
    let answer: (projects: unknown) => void = () => {}
    const arrangement = {
      grid: { root: { type: 'branch', data: [{ type: 'leaf', data: { id: 'g1', views: ['findings'], activeView: 'findings' }, size: 1000 }], size: 800 }, width: 1000, height: 800, orientation: 'HORIZONTAL' },
      panels: { findings: { id: 'findings', contentComponent: 'findings', title: 'Findings' } },
    }
    const triage = {
      key: 'project:own',
      id: 'own',
      name: 'Own',
      source: 'project',
      trust: 'folder',
      state: 'on',
      hash: 'app-test',
      problems: [],
      frame: '/ext/own/k/',
      manifest: { forge_dash_extension: 1, id: 'own', name: 'Own', layouts: ['triage.json'] },
    }
    await renderApp({ 'projects.picked': 'aaaaaaaa' }, '#/workspaces/x-own-1', {
      '/app/layouts': { layouts: [{ id: 'u-aaaaaaaaaa', name: 'Mine', panels: 1, arrangement, saved: 1797500000 }], read_only: false },
      'GET /api/projects': () => new Promise((resolve) => (answer = resolve)),
      'GET /app/extensions?project=%2Fsrc%2Fshop': { dir: '', project: '/src/shop', extensions: [triage] },
      '/ext/own/k/triage.json': { forge_dash_layout: 1, name: 'Triage', panels: 1, arrangement },
    })
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    // The topic's list has no project's own extensions, and no project is read yet.
    await act(async () => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '', extensions: [] } }))
    const trail = screen.getByRole('navigation', { name: 'Where you are' })
    expect(trail).toHaveTextContent("An extension's workspace")
    await act(async () => answer({ projects: [{ id: 'aaaaaaaa', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0, last: 1797000000 }] }))
    await waitFor(() => expect(trail).toHaveTextContent('Triage'))
    expect(window.location.hash).toBe('#/workspaces/x-own-1')
  })

  it('shows the app status from the socket, and the runs at work once forge data is up', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    expect(ws.sent).toContainEqual({ type: 'subscribe', topics: expect.arrayContaining(['status']) })
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent('Live')
    // One word while all is well: the data server is named only when something is the matter with it.
    expect(bar).not.toHaveTextContent('forge data')
    expect(bar).toHaveTextContent('forge 0.24')
    // The run list comes live on its own topic.
    expect(ws.sent).toContainEqual({ type: 'subscribe', topics: expect.arrayContaining(['runs']) })
    const runs = [runSummary(), runSummary({ key: 'k2', counts: { MERGED: 1, NEEDS_INPUT: 1 }, task_statuses: [{ id: 'tests', status: 'NEEDS_INPUT', difficulty: null, title: 'Tests', accepted: false }] })]
    act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs }) }))
    expect(bar).toHaveTextContent('1 run working')
    expect(bar).not.toHaveTextContent('ago')
    expect(areaOn('Home, 1 waiting')).toBeInTheDocument()
    expect(bar).not.toHaveTextContent('differ')
    // A field forge retyped is named in the status bar; the page goes on.
    act(() =>
      ws.deliver({ type: 'event', topic: 'runs', data: { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/runs/0/task_count', value: 'two' }] } }),
    )
    expect(bar).toHaveTextContent('forge and the app differ')
    expect(bar).toHaveTextContent('1 run working')
    // Once forge's data is a while old, the bar says so.
    act(() => ws.deliver({ type: 'event', topic: 'runs', data: { seq: 2, at: Date.now() - 125_000 } }))
    act(() => ws.deliver({ type: 'event', topic: 'status', data: { ...STATUS, data_server: { ...STATUS.data_server, state: 'starting' } } }))
    expect(bar).toHaveTextContent('forge data starting')
    expect(bar).toHaveTextContent('Read 2 min ago')
  })

  it('answers the workbench keys', async () => {
    await renderApp()
    fireEvent.keyDown(window, { code: 'Digit2', altKey: true, shiftKey: true })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    fireEvent.keyDown(window, { code: 'Digit5', ctrlKey: true })
    await waitFor(() => expect(areaOn('Library')).toHaveAttribute('aria-current', 'page'))
    expect(document.documentElement.dataset.keyboard).toBe('on')
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.documentElement.dataset.keyboard).toBe('on')
    fireEvent.pointerDown(window)
    expect(document.documentElement.dataset.keyboard).toBeUndefined()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.documentElement.dataset.keyboard).toBe('tab')
    fireEvent.keyDown(window, { code: 'Digit2', ctrlKey: true })
    expect(document.documentElement.dataset.keyboard).toBe('on')
  })

  it('puts no ring on a panel for a key that opens the palette or sizes the app', async () => {
    await renderApp()
    fireEvent.keyDown(window, { code: 'Equal', ctrlKey: true })
    fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true })
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(document.documentElement.dataset.keyboard).toBeUndefined()
  })

  it('opens once for a key that is held down', async () => {
    await renderApp()
    const bigger = { code: 'Equal', ctrlKey: true }
    const zoom = () => Number(document.documentElement.style.getPropertyValue('--fd-zoom'))
    fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true })
    const field = await screen.findByRole('combobox', { name: 'Search or run a command' })
    const held = createEvent.keyDown(field, { code: 'KeyK', ctrlKey: true, repeat: true })
    fireEvent(field, held)
    expect(held.defaultPrevented).toBe(true)
    expect(field).toBeVisible()
    fireEvent.keyDown(field, { code: 'KeyK', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Search or run a command' })).toBeNull())
    // What goes a step at a time goes on.
    const before = zoom()
    fireEvent.keyDown(window, bigger)
    await waitFor(() => expect(zoom()).toBeGreaterThan(before))
    const step = zoom()
    fireEvent.keyDown(window, { ...bigger, repeat: true })
    await waitFor(() => expect(zoom()).toBeGreaterThan(step))
  })

  it('puts a page that says what to do in place of the workbench when forge is missing', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() =>
      ws.deliver({
        type: 'event',
        topic: 'status',
        data: {
          ...STATUS,
          forge: { state: 'missing', min_version: '0.24', searched: ['/opt/forge'] },
          data_server: { state: 'no-forge', restarts: 0, error: 'forge was not found' },
        },
      }),
    )
    expect(screen.getByRole('main', { name: 'forge' })).toHaveTextContent('forge was not found')
    expect(screen.queryByRole('main', { name: 'Workbench' })).toBeNull()
    // No area to go to, and no page to name.
    expect(screen.queryByRole('navigation', { name: 'Areas' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Where you are' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'New chat' })).toBeNull()
    // The app menu keeps the settings that need no forge, and which forge was looked for.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByRole('menuitem', { name: 'Quit the app…' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot=forge-about]')).toHaveTextContent('Not found')
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent(/^Live\s*forge not found$/) // said once, on the right
    expect(bar).not.toHaveTextContent('layout:')
  })

  it('names the forge it uses in Settings', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() =>
      ws.deliver({ type: 'event', topic: 'status', data: { ...STATUS, forge: { ...STATUS.forge, root: '/opt/forge', source: 'path' } } }),
    )
    fireEvent.click(areaOn('Settings'))
    // The page's code is read when it is first opened, which takes a busy computer more than a second.
    const about = await screen.findByRole('region', { name: 'About' }, { timeout: 4000 })
    expect(about).toHaveTextContent('forge 0.24/opt/forgeFound on PATH')
  })

  it('shows a banner over the workbench while the data server is down', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    // For five seconds now: one that is back at once is told by the status bar alone.
    const since = new Date(Date.now() - 5000).toISOString()
    const down = { ...STATUS, data_server: { state: 'down', restarts: 1, retry_in: 7, error: 'the data server exited', since } }
    act(() => ws.deliver({ type: 'event', topic: 'status', data: down }))
    const banner = within(screen.getByRole('main', { name: 'Workbench' })).getByText("forge's data server stopped.").closest('[role=status]')
    expect(banner).toHaveTextContent("forge's data server stopped. The data server exited. Trying again in 2 s.")
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    expect(banner).toBeEmptyDOMElement()
  })

  it('goes to an area from the bar, and Back comes back', async () => {
    await renderApp()
    fireEvent.click(areaOn('Runs'))
    await waitFor(() => expect(window.location.hash).toBe('#/runs/all'))
    expect(screen.getByRole('navigation', { name: 'Where you are' })).toHaveTextContent(/^Runs.*All runs/)
    expect(screen.getByRole('tablist', { name: 'Tabs of this page' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => expect(areaOn('Home')).toHaveAttribute('aria-current', 'page'))
    expect(window.location.hash).toBe('#/home')
    // And by the keys that every browser has for it, which are the browser's where the app has no page to go to.
    expect(fireEvent.keyDown(window, { code: 'ArrowLeft', altKey: true })).toBe(true)
    expect(fireEvent.keyDown(window, { code: 'ArrowRight', altKey: true })).toBe(false)
    await waitFor(() => expect(window.location.hash).toBe('#/runs/all'))
    expect(fireEvent.keyDown(window, { code: 'ArrowRight', altKey: true })).toBe(true)
    expect(fireEvent.keyDown(window, { code: 'ArrowLeft', altKey: true })).toBe(false)
    await waitFor(() => expect(window.location.hash).toBe('#/home'))
  })

  it('keeps a goal half written on Home while Runs shows', async () => {
    await renderApp()
    const goal = () => screen.findByRole('textbox', { name: 'Your message' })
    const before = await goal()
    fireEvent.change(before, { target: { value: 'Add CSV' } })
    fireEvent.click(areaOn('Runs'))
    await waitFor(() => expect(before).not.toBeInTheDocument())
    fireEvent.click(areaOn('Home'))
    expect(await goal()).toHaveValue('Add CSV')
  })

  it('shows Home where it was scrolled to, after Runs', async () => {
    const height = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(100)
    const home = () => waitFor(() => document.querySelector<HTMLElement>('[data-slot=home]') ?? Promise.reject(new Error('no Home')))
    await renderApp()
    const before = await home()
    before.scrollTop = 80
    fireEvent.scroll(before)
    fireEvent.click(areaOn('Runs'))
    await waitFor(() => expect(before).not.toBeInTheDocument())
    fireEvent.click(areaOn('Home'))
    expect((await home()).scrollTop).toBe(80)
    height.mockRestore()
  })

  it('opens on the setup the first time, and again when Settings asks for it', async () => {
    const fetch = stubFetch({ '/app/prefs': {} })
    render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
    const setup = await screen.findByRole('main', { name: 'Setup' })
    expect(screen.queryByRole('main', { name: 'Workbench' })).not.toBeInTheDocument()
    expect(within(setup).getByRole('heading', { level: 1 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }))
    expect(await screen.findByRole('main', { name: 'Workbench' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/app/prefs/setup.done', expect.objectContaining({ method: 'PUT', body: 'true' }))
    // Settings shows it again.
    fireEvent.click(areaOn('Settings'))
    fireEvent.click(await screen.findByRole('button', { name: 'The first-launch setup' }))
    expect(await screen.findByRole('main', { name: 'Setup' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/app/prefs/setup.done', expect.objectContaining({ method: 'PUT', body: 'false' }))
  })

  it('shows a run that it was opened for before the first setup', async () => {
    const shows = (name: string) => screen.findByRole('main', { name })
    const open = (hash: string, prefs = {}) => {
      cleanup()
      window.history.replaceState(null, '', `/${hash}`)
      stubFetch({ '/app/prefs': prefs })
      render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
    }
    open('#/runs/r1')
    await shows('Workbench')
    fireEvent.click(areaOn('Projects')) // and the setup does not take the place of what one goes to from there
    await waitFor(() => expect(areaOn('Projects')).toHaveAttribute('aria-current', 'page'))
    expect(screen.queryByRole('main', { name: 'Setup' })).not.toBeInTheDocument()

    open('', { 'nav.last': { address: '#/runs/r1' } }) // the next time, opened for itself
    await shows('Setup')
    act(() => {
      window.location.hash = '#/runs/r2' // what the window is given that is open already
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    await shows('Workbench')

    open('#/runs/r1', { 'setup.done': false }) // asked for again in Settings
    await shows('Setup')
  })

  it('ends the setup on what one picked to do first, not on the last page', async () => {
    window.history.replaceState(null, '', '/')
    stubFetch({ '/app/prefs': { 'nav.last': { address: '#/runs/all' } } })
    render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
    await screen.findByRole('main', { name: 'Setup' })
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'harnesses', data: report() }))
    fireEvent.click(within(screen.getByRole('list', { name: 'Setup steps' })).getByRole('button', { name: 'Start' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Find more extensions/ }))
    expect(await screen.findByRole('main', { name: 'Workbench' })).toBeInTheDocument()
    await waitFor(() => expect(areaOn('Extensions')).toHaveAttribute('aria-current', 'page'))
    expect(window.location.hash).toBe('#/extensions/manage')
  })

  it('applies the interface size and the motion the settings name', async () => {
    await renderApp({ 'app.ui-scale': 110, 'app.motion': 'less' })
    expect(document.documentElement.style.getPropertyValue('--fd-zoom')).toBe('1.1')
    expect(document.documentElement.dataset.motion).toBe('less')
  })

  it('opens the Settings area from the bar', async () => {
    await renderApp()
    fireEvent.click(areaOn('Settings'))
    await waitFor(() => expect(window.location.hash).toBe('#/settings'))
    expect(await screen.findByRole('tab', { name: 'The app' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Settings: items' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Permissions' })).toBeInTheDocument()
  })

  it('says it is read only over the workbench, with a key to the setting', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'status', data: { ...STATUS, read_only: true } }))
    const banner = document.querySelector('[data-slot=read-only-banner]')!
    expect(banner).toHaveTextContent('Read only. The app shows each command to copy and runs nothing.')
    fireEvent.click(within(banner as HTMLElement).getByRole('button', { name: 'Settings' }))
    expect(await screen.findByRole('region', { name: 'Permissions' })).toBeInTheDocument()
    // Started read-only, the banner has no key: the setting cannot undo the flag.
    act(() => ws.deliver({ type: 'event', topic: 'status', data: { ...STATUS, read_only: true, read_only_flag: true } }))
    expect(document.querySelector('[data-slot=read-only-banner]')).toHaveTextContent('Started with --read-only')
    expect(within(document.querySelector('[data-slot=read-only-banner]') as HTMLElement).queryByRole('button')).toBeNull()
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    expect(document.querySelector('[data-slot=read-only-banner]')).toBeNull()
  })

  it('goes on with the defaults when the settings cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFetch({})
    render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
    window.history.replaceState(null, '', '/')
    await waitFor(() => expect(areaOn('Home')).toHaveAttribute('aria-current', 'page'))
    expect(warn).toHaveBeenCalledWith('The settings did not load:', expect.anything())
    warn.mockRestore()
  })
})
