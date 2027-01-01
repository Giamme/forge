// What an extension adds besides its panels (#366): palette commands with keys it may take, layouts in
// the layout bank, and one hidden background page, all only while it is on.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { App } from '@/App'
import { toast } from '@/components/ui/toast'
import { commandsOf, parseChord, problemsOf, syncContributions } from '@/lib/extension-contributions'
import { syncPanels, type Extension } from '@/lib/extensions'
import { faceOf } from '@/lib/panel-face'
import { PrefsStore } from '@/lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { BackgroundFrames, ProbeFrames } from './BackgroundFrames'
import { runExtensionCommand, worksIn } from './extension-commands'
import { BACKGROUND, contextOf, frameOf } from './extension-frames'
import { registry } from './registry'
import { PANELS_VERSION } from './saved-layouts'
import type { WorkbenchStore } from './store'

afterEach(() => {
  cleanup()
  syncPanels([])
  syncContributions([])
  registry.clear()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function extension(over: Partial<Extension> = {}, manifest: Partial<NonNullable<Extension['manifest']>> = {}): Extension {
  return {
    key: 'user:github',
    id: 'github',
    name: 'GitHub',
    source: 'user',
    trust: 'folder',
    state: 'on',
    hash: 'sha256:x',
    problems: [],
    frame: '/ext/github/KEY/',
    manifest: {
      forge_dash_extension: 1,
      id: 'github',
      name: 'GitHub',
      panels: [{ id: 'prs', title: 'Pull requests', page: 'prs.html', rail: true }],
      commands: [
        { id: 'show-prs', title: 'Show pull requests', open: 'prs', keys: 'Alt+Shift+G' },
        { id: 'refresh', title: 'Fetch pull requests', act: 'fetch', fields: { state: 'open' } },
      ],
      actions: { fetch: { title: 'Fetch', run: ['gh', 'pr', 'list', '--state', '{state}'], fields: { state: { pattern: '^(open|closed)$' } } } },
      layouts: ['layouts/review.json'],
      permissions: { notify: true, programs: ['gh'] },
      ...manifest,
    } as Extension['manifest'],
    settings: {},
    ...over,
  }
}

const LAYOUT = {
  forge_dash_layout: 1,
  name: 'GitHub review',
  panels: PANELS_VERSION,
  arrangement: {
    grid: {
      root: { type: 'leaf', data: { id: '1', views: ['runs', 'ext.github.prs'], activeView: 'ext.github.prs' } },
      width: 800,
      height: 600,
      orientation: 'HORIZONTAL',
    },
    panels: {
      runs: { id: 'runs', contentComponent: 'runs', title: 'Runs' },
      'ext.github.prs': { id: 'ext.github.prs', contentComponent: 'ext.github.prs', title: 'Pull requests' },
    },
  },
}

describe('an extension’s keys', () => {
  it('take Alt with Shift or Ctrl and a letter or digit, never one of the app’s', () => {
    expect(parseChord('Alt+Shift+G')).toEqual({ code: 'KeyG', alt: true, shift: true })
    expect(parseChord('ctrl alt shift 7')).toEqual({ code: 'Digit7', ctrl: true, alt: true, shift: true })
    expect(parseChord('Option+Cmd+p')).toEqual({ code: 'KeyP', alt: true, ctrl: true })
    expect(parseChord('Ctrl+G')).toBe('a key of an extension takes Alt, with Shift or Ctrl')
    expect(parseChord('Alt+G')).toBe('a key of an extension takes Alt, with Shift or Ctrl')
    expect(parseChord('Alt+Shift+F5')).toMatch(/is not a key an extension may take/)
    expect(parseChord('Hyper+Alt+G')).toMatch(/is not a modifier/)
    expect(parseChord('Alt+Shift+N')).toBe('Alt Shift N is the app’s own')
    expect(parseChord('Alt+Shift+3')).toBe('Alt Shift 3 is the app’s own') // an area of the bar
    expect(parseChord('Ctrl+Alt+7')).toEqual({ code: 'Digit7', ctrl: true, alt: true })
  })
})

describe('an extension’s palette commands', () => {
  it('open its panels or act its actions with fixed fields, and give a key to the first that asks', () => {
    const taken = new Map<string, string>()
    const first = commandsOf(extension(), taken)
    expect(first.commands).toEqual([
      expect.objectContaining({ id: 'ext:github:show-prs', title: 'Show pull requests', extension: 'GitHub', open: 'ext.github.prs', keys: 'Alt Shift G' }),
      expect.objectContaining({ id: 'ext:github:refresh', title: 'Fetch pull requests', act: { action: 'fetch', fields: { state: 'open' } } }),
    ])
    expect(first.problems).toEqual([])
    const other = extension({ key: 'user:ci', id: 'ci', name: 'CI' }, { id: 'ci', name: 'CI', commands: [{ id: 'jobs', title: 'Jobs', open: 'prs', keys: 'Shift+Alt+G' }, { id: 'nowhere', title: 'Nowhere', open: 'missing' }] })
    const second = commandsOf(other, taken)
    expect(second.commands.map((c) => [c.id, c.keys])).toEqual([['ext:ci:jobs', undefined]])
    expect(second.problems).toEqual([{ command: 'Jobs', keys: 'Shift+Alt+G', problem: 'Alt Shift G is GitHub’s already' }])
    expect(commandsOf(extension({ state: 'off', frame: undefined }), new Map()).commands).toEqual([])
  })

  it('tell the page what to begin, and wait for a project where they need one', () => {
    const manifest = { commands: [{ id: 'new', title: 'New board', open: 'prs', context: { new: true }, needs: 'project' as const }] }
    const [command] = commandsOf(extension({}, manifest), new Map()).commands
    const store = { openPanel: vi.fn() } as unknown as WorkbenchStore
    const add = vi.spyOn(toast, 'add')
    expect([worksIn(command, ''), worksIn(command, '/work/shop')]).toEqual([false, true])
    runExtensionCommand(store, command, { ask: vi.fn(), project: '' }) // its key, with no project
    expect(store.openPanel).not.toHaveBeenCalled()
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'New board: open a folder first' }))
    runExtensionCommand(store, command, { ask: vi.fn(), project: '/work/shop' })
    expect(store.openPanel).toHaveBeenCalledWith('ext.github.prs')
    expect(contextOf('user:github', 'prs')).toEqual({ context: { new: true }, from: 'command' })
  })

  it('have the icon of the panel they open, or else the extension’s', () => {
    const e = extension()
    const icons = (app: string | undefined, panel: string | undefined) => {
      const panels = e.manifest!.panels!.map((p) => ({ ...p, icon: panel }))
      return commandsOf({ ...e, manifest: { ...e.manifest!, panels, app: app ? { title: 'GitHub', icon: app, open: 'prs' } : undefined } }, new Map()).commands.map((c) => c.icon)
    }
    expect(icons('chat', 'map')).toEqual(['map', 'chat']) // it opens a panel; it acts
    expect(icons('chat', undefined)).toEqual(['chat', 'chat'])
    expect(icons(undefined, undefined)).toEqual(['blocks', 'blocks'])
  })

  it('show in Ctrl K and run on their key while the extension is on; its layout is a workspace', async () => {
    const fetch = stubFetch({
      '/app/prefs': { 'setup.done': true },
      '/app/layouts': { layouts: [], read_only: false },
      '/api/projects': { projects: [] },
      '/ext/github/KEY/layouts/review.json': LAYOUT,
      'POST /app/extensions/call': { result: { stdout: '', stderr: '', code: 0 } },
    })
    window.history.replaceState(null, '', '/')
    render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
    await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions: [extension()] } }))
    await waitFor(() => expect(registry.commands()).toHaveLength(2))
    await waitFor(() => expect(registry.layouts()).toHaveLength(1))
    expect(fetch.mock.calls.some(([path]) => path === '/ext/github/KEY/layouts/review.json')).toBe(true)

    // Its key, but not while the user types in a field.
    const field = document.createElement('input')
    document.body.append(field)
    fireEvent.keyDown(field, { code: 'KeyG', key: 'G', altKey: true, shiftKey: true })
    field.remove()
    expect(screen.queryByTitle('Pull requests, GitHub')).toBeNull()
    fireEvent.keyDown(document.body, { code: 'KeyG', key: 'G', altKey: true, shiftKey: true })
    expect(await screen.findByTitle('Pull requests, GitHub')).toBeInTheDocument()

    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', ctrlKey: true })
    const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Search or run a command' }), { target: { value: 'pull requests' } })
    const option = await within(dialog).findByRole('option', { name: /Show pull requests/ })
    expect(option).toHaveTextContent('GitHub')
    expect(option).toHaveTextContent('Alt Shift G')
    fireEvent.click(option)

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', { name: 'Workspaces' }))
    const side = await screen.findByRole('complementary', { name: 'Workspaces sidebar' })
    const group = within(side).getByRole('group', { name: 'From extensions' })
    expect(within(group).getByRole('link', { name: /GitHub review/ })).toBeInTheDocument()

    // An action's command: the broker runs a read at once, with the picked project (none here).
    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', ctrlKey: true })
    const again = await screen.findByRole('dialog', { name: 'Search or run a command' })
    fireEvent.change(within(again).getByRole('combobox', { name: 'Search or run a command' }), { target: { value: 'fetch pull requests' } })
    fireEvent.click(await within(again).findByRole('option', { name: /Fetch pull requests/ }))
    await waitFor(() =>
      expect(fetch.mock.calls.filter(([path]) => path === '/app/extensions/call').map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
        { key: 'user:github', project: '', method: 'act', params: { name: 'fetch', fields: { state: 'open' } } },
      ]),
    )

    // Off: its commands and layouts go.
    act(() => ws.deliver({ type: 'event', topic: 'extensions', data: { dir: '/x', extensions: [extension({ state: 'off', frame: undefined })] } }))
    await waitFor(() => expect(registry.commands()).toEqual([]))
    await waitFor(() => expect(registry.layouts()).toEqual([]))
  })

  it('say why a layout file was not taken', async () => {
    stubFetch({ '/ext/github/KEY/layouts/review.json': { forge_dash_layout: 1 } })
    syncContributions([extension({ hash: 'sha256:broken' })]) // files read once per hash
    await waitFor(() => expect(problemsOf('user:github').layouts).toEqual(['layouts/review.json: This file holds no arrangement of panels.']))
    expect(registry.layouts()).toEqual([])
  })
})

describe('an extension’s background page', () => {
  it('is a hidden sandboxed frame while the extension is on, with a hello and no panel state', async () => {
    const h = await renderPanel(<BackgroundFrames />)
    h.event('extensions', { dir: '/x', extensions: [extension({}, { background: 'watch.html' })] })
    // Only the page the app names the runner runs it.
    h.event('background-runner', { on: false })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(document.querySelector('[data-slot="extension-background"]')).toBeNull()
    h.event('background-runner', { on: true })
    const frame = (await screen.findByTitle('GitHub, background')) as HTMLIFrameElement
    // Laid out, so that it can measure and draw, and out of the user's way: no sight, focus or click.
    expect(frame.closest('[hidden]')).toBeNull()
    expect(frame.closest('[inert]')).toHaveClass('opacity-0', 'pointer-events-none')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.getAttribute('src')).toBe('/ext/github/KEY/watch.html')
    expect(frame.tabIndex).toBe(-1)

    const target = frame.contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'bg1' }, source: target })))
    expect(posted).toHaveBeenCalledTimes(1)
    const [hello, , transfer] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    expect(hello).toMatchObject({ method: 'hello', params: { panel: 'background', extension: { id: 'github' } } })
    const port = transfer[0]
    const replies: { id?: number; error?: { data: { kind: string } } }[] = []
    port.onmessage = (event) => replies.push(event.data as never)
    port.postMessage({ jsonrpc: '2.0', id: 1, method: 'state.get', params: {} })
    await vi.waitFor(() => expect(replies.some((r) => r.id === 1)).toBe(true))
    expect(replies.find((r) => r.id === 1)?.error?.data.kind).toBe('unavailable')
    port.close()

    h.event('extensions', { dir: '/x', extensions: [extension({ state: 'off', frame: undefined }, { background: 'watch.html' })] })
    await waitFor(() => expect(document.querySelector('[data-slot="extension-background"]')).toBeNull())
  })

  it('is loaded anew by a check of the extension, with its other pages, which have panels of their own', async () => {
    const entry = extension({}, { background: 'watch.html', pieces: [{ id: 'due', slot: 'run.section', kind: 'section', title: 'Due', page: 'due.html' }] })
    const h = await renderPanel(
      <>
        <BackgroundFrames />
        <ProbeFrames />
      </>,
      { routes: { 'POST /app/extensions/report': {} } },
    )
    h.event('extensions-probe', { last: 4 })
    h.event('background-runner', { on: true })
    h.event('extensions', { dir: '/x', extensions: [entry] })
    const before = await screen.findByTitle('GitHub, background')
    h.event('extensions-probe', { last: 5, key: 'user:github', seconds: 6 })
    const checked = await waitFor(() => {
      const found = [...document.querySelectorAll<HTMLIFrameElement>('[data-slot="extension-probe"]')]
      expect(found.map((f) => f.getAttribute('src'))).toEqual([...(entry.manifest?.panels ?? []).map((p) => `/ext/github/KEY/${p.page}`), '/ext/github/KEY/due.html'])
      return found
    })
    expect(screen.getByTitle('GitHub, background')).not.toBe(before)

    // A panel's page has a panel nobody sees: what it says of it is taken, and shows nowhere.
    const target = checked[0].contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'p1' }, source: target })))
    const port = (posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]])[2][0]
    const replies: Record<string, unknown>[] = []
    port.onmessage = (event) => replies.push(event.data as never)
    const say = (id: number, method: string, params: unknown = {}) => port.postMessage({ jsonrpc: '2.0', id, method, params })
    say(1, 'panel.set', { title: 'Two' })
    say(2, 'state.set', { state: { open: 3 } })
    say(3, 'state.get')
    await vi.waitFor(() => expect(replies).toHaveLength(3))
    expect(replies).toMatchObject([{ result: {} }, { result: {} }, { result: { state: { open: 3 } } }])
    expect(faceOf('ext.github.prs')).toBeUndefined()
    port.close()

    // A piece's page gets no hello, and says why when it does not start.
    const piece = checked.at(-1)!.contentWindow!
    const silent = vi.spyOn(piece, 'postMessage')
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'p2' }, source: piece })))
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'broken', message: 'a mistake', where: 'due.js:1', stopped: true }, source: piece })))
    expect(silent).not.toHaveBeenCalled()
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => JSON.parse(String(init?.body)) as unknown)).toEqual([
      { key: 'user:github', method: 'due.html', kind: 'stopped', problem: 'due.js:1: a mistake' },
    ])
  })

  it('comes back by itself when it does not answer, three times in an hour, and never while it is being written', async () => {
    const h = await renderPanel(<BackgroundFrames />, { routes: { 'POST /app/extensions/report': {} } })
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const told = () => h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => (JSON.parse(String(init?.body)) as { problem: string }).problem)
    const passes = (seconds: number) => act(() => void vi.advanceTimersByTime(seconds * 1000))
    const frame = () => screen.queryByTitle('GitHub, background')
    h.event('background-runner', { on: true })
    h.event('extensions', { dir: '/x', extensions: [extension({}, { background: 'watch.html' })] })
    for (let n = 1; n <= 3; n++) {
      const was = frame()
      passes(129)
      expect(frame()).toBe(was)
      passes(1)
      expect(frame()).toBeNull()
      passes(1)
      expect(frame()).toBeInstanceOf(HTMLIFrameElement)
      expect(told()).toHaveLength(n)
      expect(told()[n - 1]).toMatch(/^watch\.html: it does not answer: .*It was loaded again$/)
    }
    const last = frame()
    passes(600)
    expect(frame()).toBe(last)
    expect(told()).toHaveLength(4)
    expect(told()[3]).not.toMatch(/loaded again/)
    // An hour after the first time it may again.
    h.event('extensions', { dir: '/x', extensions: [] })
    passes(3600)
    h.event('extensions', { dir: '/x', extensions: [extension({ source: 'dev' }, { background: 'watch.html' })] })
    const written = frame()
    passes(600)
    expect(frame()).toBe(written)
    h.event('extensions', { dir: '/x', extensions: [extension({}, { background: 'watch.html' })] })
    h.event('background-runner', { on: false })
    h.event('background-runner', { on: true })
    passes(130)
    expect(frame()).toBeNull()
  })

  it('comes back each time that somebody waits for its answer, and tells them what happened', async () => {
    const h = await renderPanel(<BackgroundFrames />, { routes: { 'POST /app/extensions/report': {} } })
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const passes = (seconds: number) => act(() => void vi.advanceTimersByTime(seconds * 1000))
    const frame = () => screen.queryByTitle<HTMLIFrameElement>('GitHub, background')
    h.event('background-runner', { on: true })
    h.event('extensions', { dir: '/x', extensions: [extension({}, { background: 'watch.html' })] })
    for (let n = 1; n <= 5; n++) {
      const target = frame()!.contentWindow!
      vi.spyOn(target, 'postMessage').mockImplementation(() => {})
      act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: `w${n}` }, source: target })))
      const found = await frameOf('user:github', BACKGROUND)
      const heard = vi.fn()
      void found!.host.ask('tool.call', { tool: 'heavy' }, { timeout: 600_000 }).catch((error: Error) => heard(error.message))
      for (let t = 0; t < 200 && frame(); t++) passes(1)
      expect(frame()).toBeNull()
      passes(1)
      expect(frame()).toBeInstanceOf(HTMLIFrameElement)
      await Promise.resolve()
      expect(heard.mock.calls).toEqual([[expect.stringMatching(/^the page stopped while it was at this: the memory ran out, or it was stuck.*less at a time.*look before you ask again$/)]])
    }
  })

  it('stops in a page that is no longer the runner', async () => {
    const h = await renderPanel(<BackgroundFrames />)
    h.event('background-runner', { on: true })
    h.event('extensions', { dir: '/x', extensions: [extension({}, { background: 'watch.html' })] })
    await screen.findByTitle('GitHub, background')
    h.event('background-runner', { on: false })
    await waitFor(() => expect(document.querySelector('[data-slot="extension-background"]')).toBeNull())
  })
})
