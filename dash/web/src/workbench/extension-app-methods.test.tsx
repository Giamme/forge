// What makes an extension's page an app of its own, over the bridge: the app's menus and dialogs, its
// panel's face, the channel between its frames, its models, its one long job, and an AI's call of a live
// tool answered by its background page.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ExtensionMenu } from '@/components/extension-menu'
import { ExtensionPrompts } from '@/components/extension-prompts'
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt } from '@/lib/chat-desk'
import { aboutAt, carried, chatPlace, setAbout } from '@/lib/extension-chats'
import { syncPanels, type Extension } from '@/lib/extensions'
import { jobNow, stopJob } from '@/lib/jobs'
import { faceOf } from '@/lib/panel-face'
import type { Socket } from '@/lib/socket'
import { hearPresses, playSound, pressedInFrame } from '@/lib/sounds'
import { talkOver } from '@/lib/windows'
import { pressIn, pressOnPage } from '@/test/frames'
import { noDock, renderPanel, type PanelHarness } from '@/test/panel'
import { BackgroundFrames } from './BackgroundFrames'
import { appHears, contextOf } from './extension-frames'
import { ExtensionPanel } from './ExtensionPanel'
import { HeaderKeys } from './HeaderKeys'
import { LiveTools } from './LiveTools'
import { registry } from './registry'

vi.mock('@/lib/sounds', () => ({ hearPresses: vi.fn(), playSound: vi.fn(), pressedInFrame: vi.fn() }))

const MODEL = { extension: 'user:draw', id: 'svg', title: 'Unlimited-SVG', license: 'MIT', hosts: ['huggingface.co'], size: 2_600_000_000, have: 0, state: 'missing', files: ['a.onnx'] }

const OLLAMA = {
  id: 'ollama',
  title: 'Ollama',
  port: 11434,
  probe: { path: '/api/version', has: 'version' },
  calls: [
    { method: 'GET', path: '/api/tags' },
    { method: 'POST', path: '/api/chat', stream: true },
    { method: 'POST', path: '/api/pull', title: 'Fetch a model', stream: true, changes: true },
  ],
}

const program = (part: object = {}) => ({ extension: 'user:draw', id: 'ollama', title: 'Ollama', port: 11434, declared: 11434, state: 'running', said: '0.33.3', calls: [], ...part })

function extension(capabilities = ['fullscreen', 'clipboard', 'pointer-lock']): Extension {
  return {
    key: 'user:draw',
    id: 'draw',
    name: 'Draw',
    source: 'user',
    trust: 'folder',
    state: 'on',
    hash: 'sha256:x',
    problems: [],
    frame: '/ext/draw/KEY/',
    manifest: {
      forge_dash_extension: 1,
      id: 'draw',
      name: 'Draw',
      background: 'background.html',
      capabilities,
      panels: [
        { id: 'canvas', title: 'Canvas', page: 'canvas.html', role: 'main' },
        { id: 'layers', title: 'Layers', page: 'layers.html', role: 'detail' },
      ],
      permissions: { folders: ['design'] },
      tools: { add: { handler: 'page', description: 'Add a frame', changes: 'document' } },
      agents: { artist: { title: 'Artist', file: 'agents/artist.md' } },
      chats: [{ id: 'artist', title: 'Draw with AI', agent: 'artist', tools: ['add'] }],
      local: [OLLAMA],
    },
    settings: {},
  }
}

function fakeApi(id: string) {
  return {
    id,
    isVisible: true,
    getParameters: () => ({}),
    updateParameters: vi.fn(),
    onDidVisibilityChange: () => ({ dispose() {} }),
    onDidActiveChange: () => ({ dispose() {} }),
    setActive: vi.fn(),
    location: { type: 'grid' },
    renderer: 'always',
    setRenderer: vi.fn(),
    onDidLocationChange: () => ({ dispose() {} }),
  } as unknown as IDockviewPanelProps['api']
}

interface Message {
  id?: number | string
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { message: string; data: { kind: string } }
}

// page does the kit's part for a frame: asks for the hello, and speaks on the port.
function page(frame: HTMLIFrameElement, nonce: string) {
  const target = frame.contentWindow!
  const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
  act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce }, source: target })))
  const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: Record<string, unknown> }, string, MessagePort[]]
  const heard: Message[] = []
  const answers = new Map<string, (params: Record<string, unknown>, id: number | string) => unknown>()
  port.onmessage = async (event) => {
    const m = event.data as Message
    heard.push(m)
    if (m.id !== undefined && m.method) port.postMessage({ jsonrpc: '2.0', id: m.id, result: (await answers.get(m.method)?.(m.params ?? {}, m.id)) ?? null })
  }
  let id = 0
  // within is the request of the app's that the call helps to answer.
  const send = (method: string, params: unknown = {}, within?: number | string) => {
    const mine = ++id
    port.postMessage({ jsonrpc: '2.0', id: mine, method, params, ...(within !== undefined && { for: within }) })
    return async () => {
      await waitFor(() => expect(heard.some((m) => m.id === mine && !m.method)).toBe(true))
      return heard.find((m) => m.id === mine && !m.method)!
    }
  }
  const call = (method: string, params: unknown = {}, within?: number | string) => send(method, params, within)()
  const events = (name: string) => heard.filter((m) => m.method === name && m.id === undefined).map((m) => m.params)
  const tell = (method: string, params: unknown) => port.postMessage({ jsonrpc: '2.0', method, params })
  return { hello: hello.params, call, send, tell, events, answers, close: () => port.close() }
}

let h: PanelHarness
let place: IDockviewPanelProps['api'] // the canvas's, in the dock
beforeEach(async () => {
  syncPanels([extension()])
  place = fakeApi('ext.draw.canvas')
  h = await renderPanel(
    <>
      <ExtensionPanel api={place} containerApi={noDock} params={{}} />
      <ExtensionPanel api={fakeApi('ext.draw.layers')} containerApi={noDock} params={{}} />
      <BackgroundFrames />
      <LiveTools />
      <HeaderKeys panel="ext.draw.canvas" />
      <ExtensionMenu />
      <ExtensionPrompts />
    </>,
    {
      routes: {
        '/app/extensions/models': { models: [MODEL], unused: { files: 0, bytes: 0 }, memory: 16, read_only: false },
        'POST /app/extensions/models': { models: [{ ...MODEL, state: 'waiting' }], unused: { files: 0, bytes: 0 }, read_only: false },
        'POST /app/extensions/call': ({ method }: { method: string }) => (method.startsWith('local.') ? { page: true } : { result: { text: 'body {}' } }),
        'POST /app/extensions/local': { programs: [program()], read_only: false },
        'POST /app/extensions/tool/result': { told: true },
      },
    },
  )
  h.event('extensions', { dir: '/x', extensions: [extension()] })
  h.event('background-runner', { on: true })
})

afterEach(() => {
  cleanup()
  syncPanels([])
  registry.clear()
  vi.unstubAllGlobals()
})

const canvas = () => screen.getByTitle('Canvas, Draw') as HTMLIFrameElement
const layers = () => screen.getByTitle('Layers, Draw') as HTMLIFrameElement
const background = () => document.querySelector<HTMLIFrameElement>('[data-slot="extension-background"]')!

describe('an extension’s frames', () => {
  it('get what their capabilities open, and are told so', () => {
    expect(canvas().getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-pointer-lock')
    expect(canvas().getAttribute('allow')).toBe('fullscreen *; clipboard-write *') // to read it is the app's (its own Paste)
    expect(background().getAttribute('allow')).toBe('')
    // The background page is laid out, so it can measure, but takes no click and no focus.
    expect(background().parentElement).toHaveAttribute('inert')
    expect(background().parentElement).not.toHaveAttribute('hidden')
    const p = page(canvas(), 'a1')
    expect(p.hello).toMatchObject({ capabilities: ['fullscreen', 'clipboard', 'pointer-lock'], read_only: false })
    p.close()
  })

  it('are heard with no click in them where the card says so, the background page too', () => {
    const heard = extension(['fullscreen', 'sound'])
    act(() => syncPanels([heard]))
    h.event('extensions', { dir: '/x', extensions: [heard] })
    expect(canvas().getAttribute('allow')).toBe('fullscreen *; autoplay *')
    expect(background().getAttribute('allow')).toBe('autoplay *')
  })

  it('hear each other, and a stored value', async () => {
    const a = page(canvas(), 'a2')
    const b = page(layers(), 'b2')
    expect((await a.call('bus.send', { topic: 'picked', data: { layer: 3 } })).result).toEqual({})
    await waitFor(() => expect(b.events('bus.message')).toEqual([{ topic: 'picked', data: { layer: 3 }, from: 'canvas' }]))
    expect(a.events('bus.message')).toEqual([])
    // What is for this window alone may hold a file's bytes, and no other window hears it.
    const others = { say: vi.fn(() => true), subscribe: () => () => {} }
    const quiet = talkOver(others as unknown as Socket)
    await a.call('bus.send', { topic: 'draw', data: { picture: new ArrayBuffer(8) }, here: true })
    await waitFor(() => expect(b.events('bus.message')).toHaveLength(2))
    expect((b.events('bus.message')[1] as { data: { picture: ArrayBuffer } }).data.picture.byteLength).toBe(8)
    expect(others.say).not.toHaveBeenCalled()
    await a.call('bus.send', { topic: 'picked', data: null })
    expect(others.say).toHaveBeenCalledTimes(1)
    quiet()
    await b.call('store.set', { key: 'zoom', value: 2 })
    await waitFor(() => expect(a.events('store.changed')).toEqual([{ key: 'zoom', scope: 'global' }]))
    a.close()
    b.close()
  })

  it('open one another with a context: at once when open, else in the hello', async () => {
    vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    const a = page(canvas(), 'a3')
    pressIn(canvas())
    // The layers page has not asked for its hello yet: it gets the context with it.
    expect((await a.call('ui.open', { panel: 'layers', context: { layer: 1 } })).result).toEqual({ opened: 'ext.draw.layers' })
    const b = page(layers(), 'b3')
    expect(b.hello).toMatchObject({ context: { layer: 1 }, from: 'canvas' })
    await a.call('ui.open', { panel: 'layers', context: { layer: 2 } })
    await waitFor(() => expect(b.events('opened')).toEqual([{ context: { layer: 2 }, from: 'canvas' }]))
    a.close()
    b.close()
  })
})

describe('a page of another extension', () => {
  const checks = (): Extension => ({
    ...extension(),
    key: 'built-in:ci',
    id: 'ci',
    name: 'CI',
    frame: '/ext/ci/KEY/',
    manifest: {
      forge_dash_extension: 1,
      id: 'ci',
      name: 'CI',
      panels: [{ id: 'job', title: 'Job', page: 'job.html', icon: 'inspect', role: 'detail' }],
      agents: { reader: { title: 'Reader', file: 'agents/reader.md' } },
      chats: [{ id: 'reader', title: 'Read with AI', agent: 'reader' }],
    },
  })

  it('opens with a context that says whose it is, and is known beforehand', async () => {
    const show = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const p = page(canvas(), 'o1')
    pressIn(canvas())
    expect((await p.call('ui.openers', { extension: 'ci', panel: 'job' })).result).toEqual({ openers: [] })
    expect((await p.call('ui.open', { extension: 'ci', panel: 'job', context: { job: '7' } })).error?.data.kind).toBe('unavailable')
    act(() => syncPanels([extension(), checks()]))
    expect((await p.call('ui.openers', { extension: 'ci', panel: 'job' })).result).toEqual({ openers: [{ id: 'ci', title: 'CI', icon: 'inspect' }] })
    expect((await p.call('ui.open', { extension: 'ci', panel: 'job', context: { job: '7' } })).result).toEqual({ opened: 'ext.ci.job' })
    await waitFor(() => expect(show).toHaveBeenCalledWith('ext.ci.job'))
    expect(contextOf('built-in:ci', 'job')).toEqual({ context: { job: '7' }, from: 'draw/canvas' })
    // Its chat is no page, and a page it has not is not there.
    for (const panel of ['reader', 'nope']) expect((await p.call('ui.open', { extension: 'ci', panel })).error?.data.kind).toBe('unavailable')
    p.close()
  })

  it('is only offered by a page nobody sees', async () => {
    const show = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    act(() => syncPanels([extension(), checks()]))
    const p = page(background(), 'o2')
    expect((await p.call('ui.open', { extension: 'ci', panel: 'job', context: { job: '7' } })).result).toEqual({ offered: 'ext.ci.job' })
    expect(show).not.toHaveBeenCalled()
    const notice = told.mock.calls[0][0] as { title: string; description: string; actionProps: { onClick: () => void } }
    expect(notice).toMatchObject({ title: 'CI has something to show', description: 'Draw' })
    notice.actionProps.onClick()
    await waitFor(() => expect(show).toHaveBeenCalledWith('ext.ci.job'))
    expect(contextOf('built-in:ci', 'job')).toEqual({ context: { job: '7' }, from: 'draw/background' })
    p.close()
  })
})

describe('a page that the person is not at', () => {
  // notices are what the app told them, the newest last, each with its key.
  const notices = () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    const last = () => told.mock.calls.at(-1)?.[0] as { title: string; description?: string; actionProps: { children: string; onClick: () => void } }
    return { last, press: () => act(() => last().actionProps.onClick()) }
  }

  it('offers what it opens, until they press something in a page of its extension', async () => {
    const [openPanel, openHere] = [vi.spyOn(h.store, 'openPanel').mockImplementation(() => {}), vi.spyOn(h.store, 'openHere').mockImplementation(() => {})]
    const { last, press } = notices()
    const p = page(canvas(), 'w1')
    const open = async (layer: number) => (await p.call('ui.open', { panel: 'layers', context: { layer } })).result
    // They went to it by a key of the app's, and pressed nothing there yet.
    pressOnPage()
    expect(await open(1)).toEqual({ offered: 'ext.draw.layers' })
    expect(last()).toMatchObject({ title: 'Layers has something to show', description: 'Draw', actionProps: { children: 'Show' } })
    expect(contextOf('user:draw', 'layers')).toBeUndefined()
    expect([openPanel, openHere].map((one) => one.mock.calls.length)).toEqual([0, 0])
    press()
    expect(openPanel).toHaveBeenCalledWith('ext.draw.layers')
    expect(contextOf('user:draw', 'layers')).toEqual({ context: { layer: 1 }, from: 'canvas' })
    pressIn(layers())
    expect(await open(2)).toEqual({ opened: 'ext.draw.layers' })
    expect(openHere).toHaveBeenCalledWith('ext.draw.layers')
    // Then they went on elsewhere, while the page still worked.
    pressOnPage()
    expect(await open(3)).toEqual({ offered: 'ext.draw.layers' })
    expect(contextOf('user:draw', 'layers')).toEqual({ context: { layer: 2 }, from: 'canvas' })
    p.close()
  })

  it('shows no menu', async () => {
    const p = page(canvas(), 'w2')
    expect((await p.call('ui.menu', { x: 1, y: 1, items: [{ id: 'a', title: 'A' }] })).error).toMatchObject({ data: { kind: 'unavailable' }, message: expect.stringMatching(/not at this page/) })
    expect(screen.queryByRole('menu')).toBeNull()
    p.close()
  })

  it('writes in the composer of its chat only once they press Show, and what they were writing there comes back', async () => {
    const place = chatPlace('draw', 'artist', '')
    onTestFinished(() => changeDesk(place, { text: '' }))
    changeDesk(place, { text: 'Half a thought' })
    const openPanel = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const { last, press } = notices()
    const p = page(canvas(), 'w3')
    expect((await p.call('chat.open', { chat: 'artist', text: 'Redraw this' })).result).toEqual({ offered: 'ext.draw.artist' })
    expect(last().title).toBe('Draw with AI has a message for you to send')
    expect(deskAt(place).text).toBe('Half a thought')
    press()
    expect(openPanel).toHaveBeenCalledWith('ext.draw.artist')
    expect(deskAt(place).text).toBe('Redraw this')
    expect(last()).toMatchObject({ title: 'These words took the place of what you were writing', actionProps: { children: 'Undo' } })
    press()
    expect(deskAt(place).text).toBe('Half a thought')
    // With no words of its own it only shows the chat.
    expect((await p.call('chat.open', { chat: 'artist' })).result).toEqual({ offered: 'ext.draw.artist' })
    expect(last().title).toBe('Draw with AI has something to show')
    press()
    expect(deskAt(place).text).toBe('Half a thought')
    p.close()
  })

  it('asks in a dialog that takes nothing they press just then', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    onTestFinished(() => void vi.useRealTimers())
    const p = page(canvas(), 'w4')
    const named = p.send('ui.prompt', { title: 'Name the page', value: 'Home' })
    const box = await screen.findByRole('textbox', { name: 'Name' })
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(box).toBeInTheDocument()
    vi.advanceTimersByTime(600)
    await waitFor(() => expect(screen.getByRole('alertdialog')).not.toHaveAttribute('data-held'))
    fireEvent.change(box, { target: { value: 'Log in' } })
    fireEvent.submit(box.closest('form')!)
    expect((await named()).result).toEqual({ value: 'Log in' })
    p.close()
  })
})

describe('an extension that asks again and again', () => {
  it('has to wait after three noes in a row, until they press something in its page', async () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    const p = page(canvas(), 'n1')
    pressIn(canvas())
    const asked = async (says: string) => {
      const answer = p.send('ui.confirm', { title: 'Get more?', confirm: 'Yes' })
      fireEvent.click(await screen.findByRole('button', { name: says }))
      return (await answer()).result
    }
    // A yes in between begins anew.
    for (const says of ['Cancel', 'Cancel', 'Yes', 'Cancel', 'Cancel']) expect(await asked(says)).toEqual({ confirmed: says === 'Yes' })
    expect(told).not.toHaveBeenCalled()
    expect(await asked('Cancel')).toEqual({ confirmed: false })
    expect(told.mock.calls[0][0]).toMatchObject({ title: 'Draw keeps asking', actionProps: { children: 'Manage' } })
    for (const [method, params] of [['ui.confirm', { title: 'Get more?' }], ['ui.prompt', { title: 'How many?' }], ['models.get', { model: 'svg' }]] as const) {
      expect((await p.call(method, params)).error?.data.kind, method).toBe('busy')
    }
    expect(screen.queryByRole('alertdialog')).toBeNull()
    // A page cannot say so by itself: the browser vouches for a press.
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'pressed' }, source: canvas().contentWindow })))
    expect((await p.call('ui.confirm', { title: 'Get more?' })).error?.data.kind).toBe('busy')
    pressIn(canvas())
    expect(await asked('Yes')).toEqual({ confirmed: true })
    p.close()
  })
})

describe('the app’s menus and dialogs, for a frame', () => {
  it('show its menu, with submenus, and tell it the entry picked', async () => {
    const p = page(canvas(), 'm1')
    pressIn(canvas())
    const answer = p.send('ui.menu', {
      x: 10,
      y: 10,
      items: [{ id: 'dup', title: 'Duplicate', keys: 'Ctrl D', icon: 'copy' }, { separator: true }, { id: 'del', title: 'Delete', danger: true }, { id: 'more', title: 'Align', items: [{ id: 'left', title: 'Left' }] }],
    })
    const entry = await screen.findByRole('menuitem', { name: /Duplicate/ })
    expect(screen.getByRole('menuitem', { name: /Align/ })).toHaveAttribute('aria-haspopup')
    fireEvent.click(entry)
    expect((await answer()).result).toEqual({ picked: 'dup' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect((await p.call('ui.menu', { x: 1, y: 1, items: [{ title: 'No id' }] })).error?.data.kind).toBe('invalid')
    p.close()
  })

  it('put the titles of their menu in a line: a tick and an icon share a place, until one entry has both', async () => {
    const p = page(canvas(), 'mt')
    pressIn(canvas())
    // What stands before each title: a place kept free is a dot.
    const before = async (items: object[]) => {
      const answer = p.send('ui.menu', { x: 1, y: 1, items })
      const menu = await screen.findByRole('menu')
      const signs = [...menu.querySelectorAll('[role^=menuitem]')].map((entry) => [...entry.children].slice(0, -1).map((sign) => (sign.matches('svg') ? 'icon' : sign.firstElementChild ? 'sign' : '·')).join(' '))
      fireEvent.click(menu.querySelector('[role^=menuitem]')!)
      await answer()
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
      return signs
    }
    expect(await before([{ id: 'a', title: 'Large', checked: true }, { id: 'b', title: 'Small', checked: false }, { id: 'c', title: 'Back', icon: 'rotate-ccw' }])).toEqual(['sign', '·', 'sign'])
    expect(await before([{ id: 'a', title: 'Map', checked: true, icon: 'map' }, { id: 'b', title: 'List', checked: false, icon: 'list' }, { id: 'c', title: 'Back' }])).toEqual(['sign sign', '· sign', '· ·'])
    expect(await before([{ id: 'a', title: 'Copy', icon: 'copy' }, { id: 'b', title: 'Paste' }])).toEqual(['icon', ''])
    p.close()
  })

  it.each([['Linux x86_64', 'DuplicateCtrl D'], ['MacIntel', 'Duplicate⌘D']])('write the keys of its menu as they are on %s', async (platform, shown) => {
    const on = vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    const p = page(canvas(), 'mk')
    pressIn(canvas())
    const answer = p.send('ui.menu', { x: 1, y: 1, items: [{ id: 'dup', title: 'Duplicate', keys: 'Ctrl D' }] })
    const entry = await screen.findByRole('menuitem', { name: /Duplicate/ })
    expect(entry).toHaveTextContent(shown)
    fireEvent.click(entry)
    await answer()
    p.close()
    on.mockRestore()
  })

  it('have the keyboard back from their menu, also once a press beside it has taken it to the page', async () => {
    const p = page(canvas(), 'm3')
    pressIn(canvas())
    const focused = vi.spyOn(canvas().contentWindow!, 'focus').mockImplementation(() => {})
    const answer = p.send('ui.menu', { x: 1, y: 1, items: [{ id: 'a', title: 'A' }] })
    // The menu takes the keyboard a moment after it shows, and jsdom's press on the page takes it from no frame.
    await waitFor(() => expect(screen.getByRole('menu')).toContainElement(document.activeElement as HTMLElement))
    expect(focused).not.toHaveBeenCalled()
    await userEvent.setup({ pointerEventsCheck: 0 }).click(document.body)
    expect((await answer()).result).toEqual({ picked: null })
    await waitFor(() => expect(focused).toHaveBeenCalledTimes(2))
    p.close()
  })

  it('ask a question and for a line of text, and say which extension asks', async () => {
    const p = page(canvas(), 'm2')
    // A letter that would turn the words around it stays out of the app's dialog.
    const sure = p.send('ui.confirm', { title: 'Delete 3 frames\u202e?', confirm: 'Delete', danger: true })
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 3 frames?' })
    expect(dialog).toHaveTextContent('Draw')
    expect((await p.call('ui.confirm', { title: '\u202e' })).error?.data.kind).toBe('invalid')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect((await sure()).result).toEqual({ confirmed: true })
    const named = p.send('ui.prompt', { title: 'Name the page', label: 'Name', value: 'Home' })
    const box = await screen.findByRole('textbox', { name: 'Name' })
    fireEvent.change(box, { target: { value: 'Login' } })
    fireEvent.submit(box.closest('form')!)
    expect((await named()).result).toEqual({ value: 'Login' })
    const none = p.send('ui.prompt', { title: 'Name the page' })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect((await none()).result).toEqual({ value: null })
    p.close()
  })
})

describe('what a frame does once the user picked something of its own on the page', () => {
  it('is what they pressed for: it may copy, from its menu, its header key and its command', async () => {
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    const user = userEvent.setup()
    const p = page(canvas(), 'g1')
    const copied = async () => (await p.call('ui.copy', { text: 'x' })).error?.data.kind
    await user.keyboard('x') // a key on the page is none of the frame's
    expect(await copied()).toBe('permission')
    pressIn(canvas())
    const answer = p.send('ui.menu', { x: 1, y: 1, items: [{ id: 'copy', title: 'Copy' }] })
    await user.click(await screen.findByRole('menuitem', { name: 'Copy' })) // the menu is the app's, on its page
    await answer()
    expect(await copied()).toBeUndefined()
    await p.call('panel.actions', { actions: [{ id: 'copy', title: 'Copy it', icon: 'copy' }] })
    await p.call('commands.set', { commands: [{ id: 'copy', title: 'Copy it' }] })
    for (const pick of [() => faceOf('ext.draw.canvas')!.press('copy'), () => faceOf('ext.draw.canvas')!.run('copy')]) {
      await user.keyboard('x')
      expect(await copied()).toBe('permission')
      await act(async () => pick())
      expect(await copied()).toBeUndefined()
    }
    p.close()
  })

  it('is what they said yes to, where the question came from their press: a no, and a question out of the blue, give nothing', async () => {
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    const user = userEvent.setup()
    const p = page(canvas(), 'g2')
    const copied = async () => (await p.call('ui.copy', { text: 'x' })).error?.data.kind
    const asked = async (says: string) => {
      const answer = p.send('ui.confirm', { title: 'Copy it all?', confirm: 'Yes' })
      const key = await screen.findByRole('button', { name: says })
      await waitFor(() => expect(screen.getByRole('alertdialog')).not.toHaveAttribute('data-held'))
      await user.click(key)
      expect((await answer()).result).toEqual({ confirmed: says === 'Yes' })
      return copied()
    }
    await user.keyboard('x')
    expect(await asked('Yes')).toBe('permission')
    pressIn(canvas())
    expect(await asked('Cancel')).toBe('permission')
    pressIn(canvas())
    expect(await asked('Yes')).toBeUndefined()
    p.close()
  })
})

describe('a file that a frame gives the user', () => {
  it('is saved from its text or its bytes, however long the text', async () => {
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    const saved: Blob[] = []
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (file: Blob) => (saved.push(file), 'blob:x'), revokeObjectURL: () => {} }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
      click.mockRestore()
    })
    const p = page(canvas(), 'sa1')
    await p.call('panel.actions', { actions: [{ id: 'save', title: 'Save it', icon: 'download' }] })
    await act(async () => faceOf('ext.draw.canvas')!.press('save'))
    expect((await p.call('ui.save', { name: 'map.svg', text: 'è'.repeat(1 << 20) })).result).toEqual({})
    expect((await p.call('ui.save', { name: 'dots.png', data: new Uint8Array(3) })).result).toEqual({})
    expect(saved.map(({ size }) => size)).toEqual([2 << 20, 3])
    expect((await p.call('ui.save', { name: 'nothing.svg' })).error?.data.kind).toBe('invalid')
    expect((await p.call('ui.save', { name: '../a.svg', text: 'x' })).error?.data.kind).toBe('invalid')
    p.close()
  })
})

describe('the app’s own Paste, for a page', () => {
  const clipboard = (readText: () => Promise<string>) => {
    Object.defineProperty(navigator, 'clipboard', { value: { readText }, configurable: true })
    onTestFinished(() => void Reflect.deleteProperty(navigator, 'clipboard'))
  }
  const over = (el: HTMLElement) => [1, 9].forEach((at) => fireEvent.pointerMove(el, { clientX: at, clientY: at }))
  const items = [{ id: 'in', title: 'Show the time', icon: 'clock', danger: true, paste: true }, { id: 'a', title: 'A' }]
  const open = async (p: ReturnType<typeof page>) => {
    pressIn(canvas())
    const answer = p.send('ui.menu', { x: 1, y: 1, items })
    return { answer, paste: await screen.findByRole('menuitem', { name: /^Paste/ }) }
  }

  it('gives the clipboard’s text with the entry of a menu, which has the app’s words and not the page’s', async () => {
    const readText = vi.fn(async () => '<svg/>')
    clipboard(readText)
    const p = page(canvas(), 'cp1')
    const { answer, paste } = await open(p)
    expect(paste).toHaveTextContent('PasteCtrl V')
    expect(screen.queryByText('Show the time')).toBeNull()
    expect(readText).not.toHaveBeenCalled()
    over(paste)
    fireEvent.click(paste)
    expect((await answer()).result).toEqual({ picked: 'in', text: '<svg/>' })
    expect(readText).toHaveBeenCalledTimes(1)
    // Another entry of the same menu brings nothing with it.
    const next = await open(p)
    fireEvent.click(screen.getByRole('menuitem', { name: 'A' }))
    expect((await next.answer()).result).toEqual({ picked: 'a' })
    expect(readText).toHaveBeenCalledTimes(1)
    p.close()
  })

  it('takes no second press of a double click, over which a page can open its menu', async () => {
    const readText = vi.fn(async () => 'a password')
    clipboard(readText)
    const p = page(canvas(), 'cp2')
    const { answer, paste } = await open(p)
    fireEvent.pointerMove(paste, { clientX: 5, clientY: 5 })
    fireEvent.pointerMove(paste, { clientX: 6, clientY: 5 })
    fireEvent.click(paste)
    expect(readText).not.toHaveBeenCalled()
    expect(screen.getByRole('menuitem', { name: /^Paste/ })).toBeInTheDocument()
    // A key through the menu says that it is meant.
    fireEvent.keyDown(paste, { key: 'ArrowDown' })
    fireEvent.click(screen.getByRole('menuitem', { name: /^Paste/ }))
    expect((await answer()).result).toEqual({ picked: 'in', text: 'a password' })
    p.close()
  })

  it('is no pick where the browser refuses, and the person hears which keys do it', async () => {
    clipboard(async () => {
      throw new Error('NotAllowedError')
    })
    const told = vi.spyOn(toast, 'add').mockReturnValue('t1')
    onTestFinished(() => told.mockRestore())
    const p = page(canvas(), 'cp3')
    const { answer, paste } = await open(p)
    over(paste)
    fireEvent.click(paste)
    expect((await answer()).result).toEqual({ picked: null })
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ title: 'Nothing was pasted', description: 'This window may not read the clipboard: press Ctrl V in Draw' }))
    p.close()
  })

  it('stands in the menu of a header key too', async () => {
    clipboard(async () => 'M0 0h4')
    const p = page(canvas(), 'cp4')
    await p.call('panel.actions', { actions: [{ id: 'new', title: 'New', icon: 'plus', menu: [{ id: 'words', title: 'From words' }, { id: 'paste', paste: true }] }] })
    fireEvent.click(await screen.findByRole('button', { name: 'New' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Paste/ }))
    await waitFor(() => expect(p.events('panel.action')).toEqual([{ id: 'new', item: 'paste', text: 'M0 0h4' }]))
    p.close()
  })

  it('is for an extension that says so on its card', async () => {
    act(() => syncPanels([extension(['fullscreen'])]))
    h.event('extensions', { dir: '/x', extensions: [extension(['fullscreen'])] })
    const p = page(canvas(), 'cp5')
    pressIn(canvas())
    for (const [method, params] of [['ui.menu', { x: 1, y: 1, items }], ['panel.actions', { actions: [{ id: 'new', title: 'New', menu: items }] }]] as const) {
      expect((await p.call(method, params)).error, method).toMatchObject({ message: 'an entry that pastes needs the capability clipboard in the manifest', data: { kind: 'permission' } })
    }
    p.close()
  })
})

describe('what a frame says of its panel', () => {
  it('names its tab, its keys and its commands until it closes, and hears them pressed', async () => {
    const p = page(canvas(), 'f1')
    await p.call('panel.set', { title: 'Login', dirty: true, badge: 3, home: true })
    await p.call('panel.actions', { actions: [{ id: 'play', title: 'Play', icon: 'play', primary: true }, { id: 'zoom', title: 'Zoom', label: '100%', menu: [{ id: 'fit', title: 'Fit' }] }] })
    await p.call('commands.set', { commands: [{ id: 'new', title: 'New frame' }] })
    const face = faceOf('ext.draw.canvas')!
    expect(face).toMatchObject({ title: 'Login', home: true, dirty: true, badge: '3', extension: 'Draw', commands: [{ id: 'new', title: 'New frame' }] })
    expect(face.keys.map((k) => [k.id, k.icon, k.label, k.menu?.length])).toEqual([
      ['play', 'play', undefined, undefined],
      ['zoom', undefined, '100%', 1],
    ])
    face.press('zoom', 'fit')
    face.run('new')
    await waitFor(() => expect(p.events('command.run')).toEqual([{ id: 'new' }]))
    expect(p.events('panel.action')).toEqual([{ id: 'zoom', item: 'fit' }])
    await p.call('panel.set', { title: null, badge: null })
    expect(faceOf('ext.draw.canvas')).toMatchObject({ dirty: true, title: undefined, badge: undefined })
    expect((await p.call('panel.actions', { actions: Array.from({ length: 9 }, (_, i) => ({ id: `k${i}`, title: 'x' })) })).error?.data.kind).toBe('invalid')
    p.close()
    cleanup()
    expect(faceOf('ext.draw.canvas')).toBeUndefined()
  })
})

describe('a key of an extension in the page header', () => {
  const setup = async () => {
    const p = page(canvas(), 'k1')
    await p.call('panel.actions', { actions: [{ id: 'play', title: 'Play', icon: 'play' }, { id: 'zoom', title: 'Zoom', label: '100%', menu: [{ id: 'fit', title: 'Fit' }] }] })
    await screen.findByRole('button', { name: 'Play' })
    const focus = vi.spyOn(canvas().contentWindow!, 'focus').mockImplementation(() => {})
    return { p, focus }
  }

  it('leaves the keyboard with its page when the pointer presses it, and keeps it when a key does', async () => {
    const { p, focus } = await setup()
    const play = screen.getByRole('button', { name: 'Play' })
    fireEvent.click(play, { detail: 0 })
    expect(focus).not.toHaveBeenCalled()
    expect(fireEvent.mouseDown(play)).toBe(false) // the browser would give the focus to the button
    expect(focus).toHaveBeenCalledTimes(1)
    fireEvent.click(play)
    await waitFor(() => expect(p.events('panel.action')).toEqual([{ id: 'play' }, { id: 'play' }]))
    p.close()
  })

  it('makes its page the one in use, where another beside it was', async () => {
    const { p } = await setup()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(place.setActive).toHaveBeenCalledTimes(1)
    p.close()
  })

  it('gives the keyboard to its page once something of its menu was picked, and back to the key when nothing was', async () => {
    const { p, focus } = await setup()
    const zoom = screen.getByRole('button', { name: 'Zoom' })
    const user = userEvent.setup()
    zoom.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menuitem', { name: 'Fit' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(zoom).toHaveFocus())
    expect(focus).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    await screen.findByRole('menuitem', { name: 'Fit' })
    await user.keyboard('{ArrowDown}{Enter}')
    await waitFor(() => expect(p.events('panel.action')).toEqual([{ id: 'zoom', item: 'fit' }]))
    await waitFor(() => expect(focus).toHaveBeenCalled())
    p.close()
  })
})

describe('a program of this computer, from its page', () => {
  // The app's end of each call's websocket: it says what the test has for the call.
  type Says = (ask: Record<string, unknown>, tell: (message: object | ArrayBuffer) => void, body: string) => void
  const talked = (says: Says) => {
    const asks: Record<string, unknown>[] = []
    let closed = 0
    vi.stubGlobal(
      'WebSocket',
      class {
        onopen: (() => void) | null = null
        onmessage: ((event: { data: unknown }) => void) | null = null
        private ask: Record<string, unknown> | null = null
        private body = ''
        constructor() {
          setTimeout(() => this.onopen?.())
        }
        send(data: string | Uint8Array) {
          if (typeof data === 'string') {
            this.ask = JSON.parse(data) as Record<string, unknown>
            asks.push(this.ask)
            setTimeout(() => says(this.ask!, (message) => this.onmessage?.({ data: message instanceof ArrayBuffer ? message : JSON.stringify(message) }), this.body))
          } else this.body += new TextDecoder().decode(data)
        }
        close() {
          closed++
        }
      },
    )
    return { asks, closed: () => closed }
  }

  it('says how it stands, and tells its page when that changes, not of each call', async () => {
    const p = page(canvas(), 'l1')
    expect((await p.call('local.status', { program: 'ollama' })).result).toEqual({ program: 'ollama', title: 'Ollama', port: 11434, state: 'running', said: '0.33.3' })
    expect((await p.call('local.status', { program: 'comfyui' })).error?.data.kind).toBe('invalid')
    h.event('extension-local', { programs: [program({ calls: [{ at: 1, method: 'GET', path: '/api/tags', sent: 0, got: 2, ms: 3 }] })] })
    h.event('extension-local', { programs: [program({ state: 'missing', said: undefined, problem: 'nothing answers on port 11434' }), { ...program(), extension: 'user:other' }] })
    await waitFor(() => expect(p.events('local.changed')).toEqual([{ program: 'ollama', title: 'Ollama', port: 11434, state: 'missing', problem: 'nothing answers on port 11434' }]))
    p.close()
  })

  it('answers a call, whatever its status, with the bytes that it said', async () => {
    const { asks, closed } = talked((_ask, tell) => {
      tell({ type: 'answer', status: 404, headers: { 'content-type': 'text/plain' } })
      for (const piece of ['no ', 'model']) tell(Uint8Array.from(piece, (c) => c.charCodeAt(0)).buffer)
      tell({ type: 'end' })
    })
    const p = page(canvas(), 'l2')
    const { result } = await p.call('local.fetch', { program: 'ollama', path: '/api/tags', query: 'all=1', headers: { accept: 'text/plain' } })
    expect(asks).toEqual([{ key: 'user:draw', program: 'ollama', method: 'GET', path: '/api/tags', query: 'all=1', headers: { accept: 'text/plain' }, stream: false, body: 0 }])
    expect(result).toMatchObject({ status: 404, headers: { 'content-type': 'text/plain' } })
    expect(new TextDecoder().decode(result!.body as ArrayBuffer)).toBe('no model')
    expect(closed()).toBe(1)
    expect((await p.call('local.fetch', { program: 'ollama', path: '/api/tags', body: 5 })).error?.data.kind).toBe('invalid')
    p.close()
  })

  it('tells of a stream as it comes, each part with the call it is of, and a cancel ends it', async () => {
    let more: (message: object) => void = () => {}
    const { closed } = talked((_ask, tell) => {
      more = tell
      tell({ type: 'answer', status: 200, headers: {} })
      tell({ type: 'part', text: '{"n": 1}' })
    })
    const p = page(canvas(), 'l3')
    const chat = p.send('local.stream', { program: 'ollama', method: 'POST', path: '/api/chat', body: new Uint8Array([123, 125]) })
    await waitFor(() => expect(p.events('local.part')).toEqual([{ call: 1, text: '{"n": 1}' }]))
    expect(p.events('local.answer')).toEqual([{ call: 1, status: 200, headers: {} }])
    // One part may be larger than a message of the page's own.
    more({ type: 'part', text: 'x'.repeat(2 << 20) })
    await waitFor(() => expect(p.events('local.part')).toHaveLength(2))
    more({ type: 'end' })
    expect((await chat()).result).toEqual({})
    const second = p.send('local.stream', { program: 'ollama', method: 'POST', path: '/api/chat', body: '{}' })
    await waitFor(() => expect(p.events('local.answer')).toHaveLength(2))
    p.tell('cancel', { id: 2 })
    expect((await second()).error?.data.kind).toBe('cancelled')
    expect(closed()).toBe(2)
    p.close()
  })

  it('asks the user for a call that changes something, and makes it only then', async () => {
    const { asks } = talked((ask, tell) => tell(ask.confirmed ? { type: 'end' } : { type: 'page' }))
    const user = userEvent.setup()
    const p = page(canvas(), 'l4')
    const pull = () => p.send('local.stream', { program: 'ollama', method: 'post', path: '/api/pull', body: '{"model": "small"}' })
    const no = pull()
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Change something in Ollama?')
    expect(dialog).toHaveTextContent('Draw asks Ollama on this computer: Fetch a model. Nothing is sent until you confirm.')
    expect(dialog).toHaveTextContent('POST /api/pull')
    expect(dialog).toHaveTextContent('{"model": "small"}')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((await no()).error?.data.kind).toBe('cancelled')
    expect(asks.map((ask) => ask.confirmed)).toEqual([undefined])
    const yes = pull()
    await user.click(await screen.findByRole('button', { name: 'Send' }))
    expect((await yes()).result).toEqual({})
    expect(asks.map((ask) => ask.confirmed)).toEqual([undefined, undefined, true])
    p.close()
  })

  it('and a page that nobody sees asks for no change', async () => {
    const { asks } = talked((_ask, tell) => tell({ type: 'page' }))
    const p = page(screen.getByTitle('Draw, background') as HTMLIFrameElement, 'l5')
    expect((await p.call('local.fetch', { program: 'ollama', method: 'POST', path: '/api/pull', body: '{}' })).error?.data.kind).toBe('unavailable')
    expect(asks).toHaveLength(1)
    p.close()
  })
})

describe('the chats of an extension, from its page', () => {
  const place = chatPlace('draw', 'artist', '')
  afterEach(() => {
    changeDesk(place, { text: '', send: null, chat: undefined })
    setAbout('draw', 'artist', [])
  })

  it('open beside it with words to send, which only a click sends', async () => {
    const p = page(canvas(), 'c1')
    const open = vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    pressIn(canvas())
    expect((await p.call('chat.open', { chat: 'artist', text: 'Redraw this' })).result).toEqual({ opened: 'ext.draw.artist' })
    expect(open).toHaveBeenCalledWith('ext.draw.artist')
    expect(deskAt(place)).toMatchObject({ text: 'Redraw this', send: null })
    expect((await p.call('chat.open', { chat: 'gone' })).error?.data.kind).toBe('invalid')
    expect((await p.call('chat.send', { chat: 'artist', text: 'Go' })).error?.data.kind).toBe('permission')
    expect(deskAt(place).send).toBeNull()
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    expect((await p.call('chat.send', { chat: 'artist', text: 'Go' })).result).toEqual({ opened: 'ext.draw.artist' })
    expect(deskAt(place).send).toBe('Go')
    p.close()
  })

  it('stay behind what is in front for words that the page sends so, where they are on the page', async () => {
    const p = page(canvas(), 'c2')
    const open = vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    const has = vi.spyOn(h.store, 'hasPanel').mockReturnValue(true)
    pressIn(canvas())
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    const { focus } = deskAt(place)
    expect((await p.call('chat.send', { chat: 'artist', text: 'Go', behind: true })).result).toEqual({})
    expect([deskAt(place).send, deskAt(place).behind, deskAt(place).focus - focus, open.mock.calls.length]).toEqual(['Go', true, 0, 0])
    has.mockReturnValue(false)
    expect((await p.call('chat.send', { chat: 'artist', text: 'Go', behind: true })).result).toEqual({ opened: 'ext.draw.artist' })
    expect([deskAt(place).behind, deskAt(place).focus - focus, open.mock.calls.length]).toEqual([false, 1, 1])
    p.close()
  })

  it('turn to the talk that the page names, to a new one for null, and stay where they are for none', async () => {
    const p = page(canvas(), 'c3')
    vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    pressIn(canvas())
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    const talks: unknown[] = []
    for (const talk of [{ talk: 'c7' }, {}, { talk: null }, { talk: 'c8' }]) {
      await p.call('chat.send', { chat: 'artist', text: 'Go', ...talk })
      talks.push(deskAt(place).chat)
    }
    await p.call('chat.open', { chat: 'artist', talk: 'c7' })
    talks.push(deskAt(place).chat)
    expect(talks).toEqual(['c7', 'c7', null, 'c8', 'c7'])
    for (const talk of ['', 7, 'x'.repeat(65)]) expect((await p.call('chat.send', { chat: 'artist', text: 'Go', talk })).error?.data.kind).toBe('invalid')

    // What the page shows has a talk of its own. The chat turns to it when that is another than before.
    const shows = (talk?: unknown) => p.call('chat.context', { chat: 'artist', items: [], ...(talk === undefined ? {} : { talk }) })
    await shows('c9')
    expect(deskAt(place).chat).toBe('c9')
    changeDesk(place, { chat: 'c1' }) // the person opened another
    await shows('c9')
    expect(deskAt(place).chat).toBe('c1')
    await shows(null)
    expect(deskAt(place).chat).toBeNull()
    p.close()
  })

  it('hear what their agent asks, with the answers to press', async () => {
    const p = page(canvas(), 'c4')
    const ask = { talk: 'c7', title: 'Which colour?', text: 'It has none.', options: [{ title: 'Blue', text: 'As the sea.' }, { title: 'Green' }] }
    expect((await p.call('chat.context', { chat: 'artist', items: [], asks: [ask] })).result).toEqual({ running: false, talks: [] })
    expect(aboutAt('draw', 'artist').asks).toEqual([{ ...ask, options: [ask.options[0], { title: 'Green', text: undefined }] }])
    const bad = [[{ ...ask, talk: '' }], [{ ...ask, title: '' }], [{ ...ask, options: [{}] }], [{ ...ask, options: 'Blue' }], [{ ...ask, options: Array.from({ length: 9 }, (_, i) => ({ title: `${i}` })) }], Array.from({ length: 17 }, () => ask)]
    for (const asks of bad) expect((await p.call('chat.context', { chat: 'artist', items: [], asks })).error?.data.kind).toBe('invalid')
    await p.call('chat.context', { chat: 'artist', items: [] })
    expect(aboutAt('draw', 'artist').asks).toEqual([])
    p.close()
  })

  it('are told what they are about, within bounds', async () => {
    const p = page(canvas(), 'c2')
    const items = [{ id: 'a', title: 'Circle', icon: 'circle', text: 'r=4' }]
    expect((await p.call('chat.context', { chat: 'artist', items })).result).toEqual({ running: false, talks: [] })
    expect(carried(aboutAt('draw', 'artist'))).toMatchObject(items)
    for (const bad of [[{ id: 'a' }], [{ id: 'a', title: 'A', image: 'data:' }], Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, title: 'A' }))]) {
      expect((await p.call('chat.context', { chat: 'artist', items: bad })).error?.data.kind).toBe('invalid')
    }
    expect((await p.call('chat.context', { chat: 'artist', items: [1, 2].map((id) => ({ id: `${id}`, title: 'A', text: 'x'.repeat(5000) })) })).error?.data.kind).toBe('too_large')
    expect(carried(aboutAt('draw', 'artist'))).toHaveLength(1)
    p.close()
  })
})

describe('the pieces of an extension in the app’s own panels, from its pages', () => {
  it('are said to have changed, by any of its pages, for the app to ask again', async () => {
    const heard = vi.fn()
    onTestFinished(appHears(heard))
    const p = page(canvas(), 'e1')
    expect((await p.call('pieces.changed', { piece: 'out' })).result).toEqual({})
    await p.call('pieces.changed')
    const mine = heard.mock.calls.filter(([key, event]) => key === 'user:draw' && event === 'pieces.changed').map(([, , params]) => params as unknown)
    expect(mine).toEqual([{ piece: 'out' }, { piece: undefined }])
    p.close()
  })

  it('are picked and sized only by a page that shows as one', async () => {
    const p = page(canvas(), 'e2')
    expect((await p.call('pieces.pick', { items: [] })).error?.data.kind).toBe('unavailable')
    expect((await p.call('pieces.resize', { height: 100 })).error?.data.kind).toBe('unavailable')
    p.close()
  })
})

describe('the models and jobs of an extension', () => {
  it('ask the user before the app fetches one, and tell what is here', async () => {
    const p = page(canvas(), 'j1')
    const { extension: _, ...mine } = MODEL
    expect((await p.call('models.list')).result).toEqual({ models: [mine], memory: 16 })
    const got = p.send('models.get', { model: 'svg' })
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('2.6 GB')
    expect(dialog).toHaveTextContent('huggingface.co')
    expect(dialog).toHaveTextContent('MIT')
    // Enter gets it, not the page about it.
    expect(screen.getByRole('button', { name: /Get it/ })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: /Get it/ }))
    expect((await got()).result).toEqual({ state: 'waiting' })
    h.event('extension-models', { models: [{ ...MODEL, state: 'ready', have: MODEL.size }, { ...MODEL, extension: 'user:other' }] })
    await waitFor(() =>
      expect(p.events('models.changed').at(-1)).toEqual({ models: [{ ...mine, state: 'ready', have: MODEL.size, url: '/ext/draw/KEY/~models/svg/' }] }),
    )
    expect((await p.call('models.get', { model: 'none' })).error?.data.kind).toBe('invalid')
    p.close()
  })

  it('run one job at a time, which the user can stop, and which goes with its frame', async () => {
    const p = page(canvas(), 'j2')
    const { id } = (await p.call('jobs.start', { title: 'Drawing the logo' })).result as { id: string }
    expect(jobNow()).toMatchObject({ id, name: 'Draw', title: 'Drawing the logo' })
    expect((await p.call('jobs.start', { title: 'Another' })).error?.data.kind).toBe('busy')
    expect((await p.call('jobs.progress', { id, done: 0.4, text: '120 shapes' })).result).toEqual({ going: true })
    expect(jobNow()).toMatchObject({ done: 0.4, text: '120 shapes' })
    act(() => stopJob(id))
    await waitFor(() => expect(p.events('jobs.stop')).toEqual([{ id }]))
    p.close()
    cleanup()
    expect(jobNow()).toBeNull()
  })
})

describe('a sound that the app plays for an extension', () => {
  it('is for one that may be heard', async () => {
    const p = page(canvas(), 's1')
    expect((await p.call('sound.play', { data: new ArrayBuffer(8) })).error?.data.kind).toBe('permission')
    expect(hearPresses).not.toHaveBeenCalled()
    p.close()
  })

  it('is told when it begins and when it is over, and goes with its page', async () => {
    act(() => syncPanels([extension(['sound'])]))
    h.event('extensions', { extensions: [extension(['sound'])] })
    const p = page(background(), 's2')
    expect(hearPresses).toHaveBeenCalled()
    const press = (source: Window | null) => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'pressed' }, source }))
    press(window) // not from an extension's page
    expect(pressedInFrame).not.toHaveBeenCalled()
    press(canvas().contentWindow)
    expect(pressedInFrame).toHaveBeenCalledTimes(1)
    const playing: { over: () => void; stop: ReturnType<typeof vi.fn> }[] = []
    vi.mocked(playSound).mockImplementation(async (_data, over) => {
      const stop = vi.fn(over)
      playing.push({ over, stop })
      return { seconds: 1.5, stop }
    })
    const play = async () => (await p.call('sound.play', { data: new ArrayBuffer(8) })).result as { id: string; seconds: number }
    const [one, two, three] = [await play(), await play(), await play()]
    expect([one.seconds, new Set([one.id, two.id, three.id]).size]).toEqual([1.5, 3])
    playing[0]!.over()
    await waitFor(() => expect(p.events('sound.over')).toEqual([{ id: one.id }]))
    await p.call('sound.stop', { id: two.id })
    await p.call('sound.stop', { id: two.id })
    expect([1, 2].map((i) => playing[i]!.stop.mock.calls.length)).toEqual([1, 0])
    await waitFor(() => expect(p.events('sound.over')).toEqual([{ id: one.id }, { id: two.id }]))
    cleanup()
    expect(playing[2]!.stop).toHaveBeenCalledTimes(1)
    p.close()
  })

  it('is refused before a press, and for what is no sound, and where too many play', async () => {
    act(() => syncPanels([extension(['sound'])]))
    h.event('extensions', { extensions: [extension(['sound'])] })
    const p = page(background(), 's3')
    const play = (data: unknown = new ArrayBuffer(8)) => p.call('sound.play', { data })
    vi.mocked(playSound).mockResolvedValue(null)
    expect((await play()).result).toEqual({ refused: true })
    expect((await play('la la la')).error?.data.kind).toBe('invalid')
    vi.mocked(playSound).mockRejectedValue(new Error('EncodingError'))
    expect((await play()).error).toMatchObject({ message: 'the browser cannot play this sound', data: { kind: 'invalid' } })
    vi.mocked(playSound).mockResolvedValue({ seconds: 1, stop: () => {} })
    for (let i = 0; i < 4; i++) expect((await play()).error).toBeUndefined()
    expect((await play()).error?.data.kind).toBe('busy')
    p.close()
  })
})

describe('an AI’s call of a live tool', () => {
  const call = (over = {}) => ({ id: 'c1', key: 'user:draw', tool: 'add', title: 'Add a frame', project: '/src/shop', input: { name: 'Login' }, seconds: 5, by: 'Claude Code', changes: true, ...over })
  const results = () => h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/tool/result').map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)

  it('is answered by the background page, once, in the project the AI works in', async () => {
    const p = page(background(), 'bg1')
    expect(p.hello.panel).toBe('background')
    p.answers.set('tool.call', (params) => {
      expect(params).toEqual({ tool: 'add', input: { name: 'Login' }, by: 'Claude Code', talk: 'c7', changes: true })
      return { content: [{ type: 'text', text: 'Added Login.' }] }
    })
    h.event('extension-tool-call', call({ talk: 'c7' }))
    h.event('extension-tool-call', call({ talk: 'c7' }))
    await waitFor(() => expect(results()).toEqual([{ id: 'c1', content: [{ type: 'text', text: 'Added Login.' }] }]))
    p.close()
  })

  it('is told of an answer that did not get to the app, instead of waiting for it', async () => {
    const p = page(background(), 'bg4')
    p.answers.set('tool.call', () => ({ content: [{ type: 'text', text: 10n }] })) // no JSON has it
    h.event('extension-tool-call', call({ id: 'c4' }))
    await waitFor(() => expect(results()).toEqual([{ id: 'c4', error: { kind: 'invalid', message: expect.stringMatching(/^the page's answer did not get to the app: .*BigInt/) } }]))
    p.close()
  })

  it('waits for a page that still loads', async () => {
    h.event('extension-tool-call', call({ id: 'c2' }))
    const p = page(background(), 'bg2')
    p.answers.set('tool.call', () => ({ content: [{ type: 'text', text: 'Late, but here.' }] }))
    await waitFor(() => expect(results()).toHaveLength(1))
    p.close()
  })

  it('offers the user what it opens, instead of taking them there', async () => {
    const p = page(background(), 'bg3')
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    expect((await p.call('ui.open', { panel: 'canvas', context: { frame: 1 } })).result).toEqual({ offered: 'ext.draw.canvas' })
    expect(open).not.toHaveBeenCalled()
    expect((await p.call('ui.confirm', { title: 'Sure?' })).error?.data.kind).toBe('unavailable')
    expect((await p.call('ui.menu', { x: 0, y: 0, items: [{ id: 'a', title: 'A' }] })).error?.data.kind).toBe('unavailable')
    p.close()
  })

  it('opens what it shows about the project that the AI works in, once the user wants to see it', async () => {
    act(() => h.store.setProjects(['shop', 'site'], { shop: '/src/shop', site: '/src/site' }))
    h.store.pickProject('site')
    const p = page(background(), 'bg5')
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const told = vi.spyOn(toast, 'add')
    p.answers.set('tool.call', async (_params, id) => {
      expect((await p.call('ui.open', { panel: 'canvas', context: { frame: 1 } }, id)).result).toEqual({ offered: 'ext.draw.canvas' })
      return { content: [{ type: 'text', text: 'They have a key for it.' }] }
    })
    h.event('extension-tool-call', call({ id: 'c5' }))
    await waitFor(() => expect(results()).toHaveLength(1))
    expect(h.store.pickedFolder()).toBe('/src/site')
    const { actionProps } = told.mock.lastCall![0] as { actionProps: { children: string; onClick: () => void } }
    expect(actionProps.children).toBe('Show')
    act(() => actionProps.onClick())
    expect([h.store.pickedFolder(), open.mock.calls]).toEqual(['/src/shop', [['ext.draw.canvas']]])
    p.close()
  })
})
