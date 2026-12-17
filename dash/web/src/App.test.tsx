// The whole page in jsdom: it waits for the settings, lays out the desk, shows what the app's socket
// says, and answers the workbench keys.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { PrefsStore } from './lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from './test/fakes'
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

async function renderApp(prefs: Record<string, unknown> = {}) {
  const fetch = stubFetch({ '/app/prefs': { 'setup.done': true, ...prefs } })
  const socket = fakeSocket()
  const store = new PrefsStore()
  render(<App socket={socket} prefs={store} />)
  await waitFor(() => expect(document.querySelector('[data-slot=header]')).not.toBeNull())
  return { fetch, socket }
}

describe('App', () => {
  it('lays out the desk once the settings arrive, in the theme they name', async () => {
    await renderApp({ theme: 'light', 'layout.current': 'terminals' })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(screen.getByRole('button', { name: 'Terminals layout' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('navigation', { name: 'Panels' })).toBeInTheDocument()
    expect(screen.getByRole('main', { name: 'Workbench' })).toBeInTheDocument()
  })

  it('shows the app status from the socket, and the runs at work once forge data is up', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    expect(ws.sent).toContainEqual({ type: 'subscribe', topics: expect.arrayContaining(['status']) })
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent('live')
    expect(bar).toHaveTextContent('forge data')
    expect(bar).toHaveTextContent('forge 0.24')
    // The run list comes live on its own topic.
    expect(ws.sent).toContainEqual({ type: 'subscribe', topics: expect.arrayContaining(['runs']) })
    const runs = [runSummary(), runSummary({ key: 'k2', counts: { MERGED: 3, NEEDS_INPUT: 1 } })]
    act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs }) }))
    expect(bar).toHaveTextContent('1 run working')
    expect(bar).toHaveTextContent('updated now')
    expect(screen.getByRole('button', { name: 'Needs you panel, 1 waiting' })).toBeInTheDocument()
    expect(bar).not.toHaveTextContent('mismatch')
    // A field forge retyped is named in the status bar; the page goes on.
    act(() =>
      ws.deliver({ type: 'event', topic: 'runs', data: { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/runs/0/task_count', value: 'two' }] } }),
    )
    expect(bar).toHaveTextContent('forge API mismatch')
    expect(bar).toHaveTextContent('1 run working')
  })

  it('answers the workbench keys', async () => {
    await renderApp()
    fireEvent.keyDown(window, { code: 'Digit2', altKey: true, shiftKey: true })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Run layout' })).toHaveAttribute('aria-pressed', 'true'))
    expect(document.documentElement.dataset.keyboard).toBe('on')
    fireEvent.pointerDown(window)
    expect(document.documentElement.dataset.keyboard).toBeUndefined()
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
    expect(screen.queryByRole('navigation', { name: 'Panels' })).toBeNull()
    // No layout to switch to, and none to name.
    expect(screen.queryByRole('group', { name: 'Layout' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'New run' })).toBeNull()
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent(/^live\s*forge not found$/) // said once, on the right
    expect(bar).not.toHaveTextContent('layout:')
  })

  it('names the forge it uses in Settings', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() =>
      ws.deliver({ type: 'event', topic: 'status', data: { ...STATUS, forge: { ...STATUS.forge, root: '/opt/forge', source: 'path' } } }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const about = await waitFor(() => {
      const found = document.querySelector('[data-slot=forge-about]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(about).toHaveTextContent('forge 0.24/opt/forgefound on PATH')
  })

  it('shows a banner over the workbench while the data server is down', async () => {
    await renderApp()
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    const down = { ...STATUS, data_server: { state: 'down', restarts: 1, retry_in: 2, error: 'the data server exited', since: new Date().toISOString() } }
    act(() => ws.deliver({ type: 'event', topic: 'status', data: down }))
    const banner = within(screen.getByRole('main', { name: 'Workbench' })).getByText("forge's data server stopped.").closest('[role=status]')
    expect(banner).toHaveTextContent("forge's data server stopped. The data server exited. Trying again in 2 s.")
    act(() => ws.deliver({ type: 'event', topic: 'status', data: STATUS }))
    expect(banner).toBeEmptyDOMElement()
  })

  it('keeps a dock open when its open tab is clicked, and opens another tab of it', async () => {
    await renderApp()
    const tab = await screen.findByRole('tab', { name: 'Needs you' })
    const dock = tab.closest('.dv-groupview-edge')!
    expect(tab).toHaveClass('dv-active-tab')
    fireEvent.click(tab)
    expect(dock).not.toHaveClass('dv-edge-collapsed')
    const projects = screen.getByRole('tab', { name: 'Projects' })
    fireEvent.click(projects)
    expect(projects).toHaveClass('dv-active-tab')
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
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Show the setup again' }))
    expect(await screen.findByRole('main', { name: 'Setup' })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/app/prefs/setup.done', expect.objectContaining({ method: 'PUT', body: 'false' }))
  })

  it('applies the text size and the motion the settings name', async () => {
    await renderApp({ 'app.text-size': 'large', 'app.motion': 'less' })
    expect(document.documentElement.style.getPropertyValue('--fd-zoom')).toBe('1.125')
    expect(document.documentElement.dataset.motion).toBe('less')
  })

  it('opens the Settings screen from Settings', async () => {
    await renderApp()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'All settings' }))
    expect(await screen.findByRole('tab', { name: 'The app' })).toBeInTheDocument()
    expect(await screen.findByRole('navigation', { name: 'Settings' })).toBeInTheDocument()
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
    await waitFor(() => expect(screen.getByRole('button', { name: 'Home layout' })).toHaveAttribute('aria-pressed', 'true'))
    expect(warn).toHaveBeenCalledWith('The settings did not load:', expect.anything())
    warn.mockRestore()
  })
})
