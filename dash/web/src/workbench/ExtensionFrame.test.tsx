// An extension's frame (#361, #362): sandboxed, framed from its key's address, told its hello over a
// port of its own when its kit asks, and deaf to every other window message; then its calls on that
// port, the broker asked for what needs a permission.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ExtensionPrompts } from '@/components/extension-prompts'
import { deskAt } from '@/lib/chat-desk'
import { chatPlace } from '@/lib/extension-chats'
import { piecesOf } from '@/lib/extension-pieces'
import { panelsOf, syncPanels, type Extension } from '@/lib/extensions'
import { statusItems } from '@/lib/extension-status'
import * as frameFocus from '@/lib/frame-focus'
import { pressIn } from '@/test/frames'
import { inFull } from '@/test/in-full'
import { noDock, renderPanel, type PanelHarness } from '@/test/panel'
import { mountWorkbench } from '@/test/workbench'
import { BackgroundFrames } from './BackgroundFrames'
import { contextOf, openedWith } from './extension-frames'
import { ExtensionPanel } from './ExtensionPanel'
import { frameChords, type Chord } from './keys'
import { askerOf } from './panel-find'
import { focusPanel } from './panel-focus'
import { PANELS } from './panels'
import { PieceFrame } from './PieceFrame'
import { registry } from './registry'
import { Renewed } from './Renewed'

afterEach(() => {
  cleanup()
  syncPanels([])
  registry.clear()
  vi.unstubAllGlobals()
})

function extension(over: Partial<Extension> = {}): Extension {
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
      panels: [
        { id: 'prs', title: 'Pull requests', page: 'prs.html', icon: 'branch', home: 'right', rail: true },
        { id: 'issues', title: 'Issues', page: 'pages/issues.html', icon: 'not-an-icon' },
      ],
      permissions: { notify: true },
    },
    settings: { state: 'open' },
    ...over,
  }
}

function fakeApi(id: string) {
  let renderer = 'onlyWhenVisible'
  let params: Record<string, unknown> = {}
  return {
    id,
    isVisible: true,
    getParameters: () => params,
    updateParameters: vi.fn((next: Record<string, unknown>) => {
      params = next
    }),
    onDidVisibilityChange: () => ({ dispose() {} }),
    onDidActiveChange: () => ({ dispose() {} }),
    setActive: vi.fn(),
    location: { type: 'grid' },
    get renderer() {
      return renderer
    },
    setRenderer: vi.fn((next: string) => {
      renderer = next
    }),
    onDidLocationChange: () => ({ dispose() {} }),
  } as unknown as IDockviewPanelProps['api']
}

// dockOf is a dock with that one panel in it.
const dockOf = (api: IDockviewPanelProps['api']) => ({ ...noDock, getPanel: () => ({ params: api.getParameters() }) }) as unknown as IDockviewPanelProps['containerApi']

describe('the extensions’ panels', () => {
  it('are in the registry only while their extension is on', () => {
    expect(panelsOf(extension({ state: 'consent', frame: undefined }))).toEqual([])
    expect(panelsOf(extension({ state: 'changed' }))).toEqual([])
    syncPanels([extension()])
    expect(registry.get('ext.github.prs')).toMatchObject({ src: '/ext/github/KEY/prs.html', role: 'detail', rail: true, icon: 'branch', extensionName: 'GitHub' })
    expect(registry.get('ext.github.issues')).toMatchObject({ src: '/ext/github/KEY/pages/issues.html', role: 'main', icon: 'blocks' })
    syncPanels([extension({ state: 'off', frame: undefined })])
    expect(registry.get('ext.github.prs')).toBeUndefined()
    expect(registry.panels()).toEqual(PANELS.filter((p) => !p.instances))
  })
})

async function renderFrame(api = fakeApi('ext.github.prs'), routes: Record<string, unknown> = {}, dock = dockOf(api)): Promise<PanelHarness> {
  syncPanels([extension()])
  const h = await renderPanel(<ExtensionPanel api={api} containerApi={dock} params={{}} />, { routes })
  h.event('extensions', { dir: '/x', extensions: [extension()] })
  return h
}

describe('an extension’s frame', () => {
  it('is sandboxed, from its key’s address, and kept in one place', async () => {
    const api = fakeApi('ext.github.prs')
    await renderFrame(api)
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.getAttribute('allow')).toBe('')
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('src')).toBe('/ext/github/KEY/prs.html')
    expect(api.setRenderer).toHaveBeenCalledWith('always')
    expect(frame.closest('[data-dock]')).toBe(null)
  })

  it('says in which pane it lies, for a narrow window to lay it over that (dock.css)', async () => {
    await renderFrame(Object.assign(fakeApi('ext.github.prs'), { location: { type: 'edge', position: 'right' } }))
    expect(screen.getByTitle('Pull requests, GitHub').closest('[data-dock="right"]')).not.toBe(null)
  })

  it('has the keys at once in a window of its own, where its page loads anew', async () => {
    await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const given = vi.spyOn(frameFocus, 'intoFrame').mockReturnValue(true)
    fireEvent.load(frame)
    expect(given).not.toHaveBeenCalled() // in the app's window it waits until one goes to it
    const own = document.body.appendChild(document.createElement('iframe'))
    onTestFinished(() => own.remove())
    own.contentDocument!.body.append(frame.closest('body > *')!) // as dockview moves it
    fireEvent.load(frame)
    expect(given).toHaveBeenCalledExactlyOnceWith(frame)
  })

  it('has them once it is drawn where a browser gives it none before, as in a tab that was behind', async () => {
    await renderFrame()
    fireEvent.load(screen.getByTitle('Pull requests, GitHub'))
    const given = vi.spyOn(frameFocus, 'intoFrame').mockReturnValueOnce(false).mockReturnValue(true)
    focusPanel('ext.github.prs')
    expect(given).toHaveBeenCalledOnce()
    await waitFor(() => expect(given).toHaveBeenCalledTimes(2))
  })

  it('has them again when they come to its window with nothing chosen there', async () => {
    const api = Object.assign(fakeApi('ext.github.prs'), { isActive: true })
    await renderFrame(api)
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const given = vi.spyOn(frameFocus, 'intoFrame').mockReturnValue(true)
    const own = document.body.appendChild(document.createElement('iframe'))
    onTestFinished(() => own.remove())
    const { document: there, setTimeout: after } = own.contentWindow! as Window & typeof globalThis
    const toWindow = async () => {
      given.mockClear()
      own.contentWindow!.dispatchEvent(new Event('focus'))
      expect(given).not.toHaveBeenCalled() // not while the window tells of it
      await new Promise((done) => after(done, 5))
    }
    const place = frame.closest('body > *')!
    there.body.append(place)
    fireEvent.load(frame)
    await toWindow()
    expect(given).toHaveBeenCalledExactlyOnceWith(frame)

    // Something in the window was chosen: a tab, a key of its head.
    const key = there.body.appendChild(there.createElement('button'))
    key.focus()
    await toWindow()
    expect(given).not.toHaveBeenCalled()
    key.remove()

    // Another panel is in front of it there.
    Object.assign(api, { isActive: false })
    await toWindow()
    expect(given).not.toHaveBeenCalled()

    // The panel came back to the app's window.
    Object.assign(api, { isActive: true })
    document.body.append(place)
    fireEvent.load(frame)
    await toWindow()
    expect(given).not.toHaveBeenCalled()
  })

  it('is the one in use as soon as something is pressed in it, and only in sight', async () => {
    const setActive = vi.fn()
    const api = Object.assign(fakeApi('ext.github.prs'), { isActive: false, setActive })
    await renderFrame(api)
    const frame = screen.getByTitle('Pull requests, GitHub')
    connect()
    pressIn(frame)
    expect(setActive).toHaveBeenCalledOnce()
    Object.assign(api, { isActive: true })
    pressIn(frame)
    expect(setActive).toHaveBeenCalledOnce()

    // It says so from behind another tab, or while the keys are elsewhere.
    Object.assign(api, { isActive: false })
    const says = () => {
      const told = new MessageEvent('message', { data: { forge: 'pressed', key: true }, source: (frame as HTMLIFrameElement).contentWindow })
      Object.defineProperty(told, 'userActivation', { value: { isActive: true, hasBeenActive: true } })
      act(() => void window.dispatchEvent(told))
    }
    Object.assign(frame, { checkVisibility: () => false })
    says()
    expect(setActive).toHaveBeenCalledOnce()
    Object.assign(frame, { checkVisibility: () => true })
    const field = document.body.appendChild(document.createElement('input'))
    onTestFinished(() => field.remove())
    field.focus()
    says()
    expect(setActive).toHaveBeenCalledOnce()
    act(() => frame.focus())
    says()
    expect(setActive).toHaveBeenCalledTimes(2)
  })

  it('loads its page again when the extension’s files change', async () => {
    const h = await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const load = vi.spyOn(frame, 'src', 'set')
    h.event('extensions', { dir: '/x', extensions: [extension({ settings: { state: 'closed' } })] })
    expect(load).not.toHaveBeenCalled()
    h.event('extensions', { dir: '/x', extensions: [extension({ hash: 'sha256:saved' })] })
    expect(load).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledWith('/ext/github/KEY/prs.html')
  })

  it('is another one once its extension was off, however short: nothing of the page before goes on', async () => {
    const h = await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'broken', message: 'main.js is not there', stopped: true }, source: frame.contentWindow })))
    expect(await screen.findByText('Pull requests did not start')).toBeInTheDocument()
    const again = extension({ frame: '/ext/github/NEXT/' })
    act(() => syncPanels([again])) // the list of the time between never came
    h.event('extensions', { dir: '/x', extensions: [again] })
    const next = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    expect([frame.isConnected, next.getAttribute('src')]).toEqual([false, '/ext/github/NEXT/prs.html'])
    expect(screen.queryByText('Pull requests did not start')).toBeNull()
  })

  it('says what its page asks for and the app does not have, and tries again', async () => {
    const h = await renderFrame(undefined, { 'HEAD /ext/github/KEY/view/list.js': new Response(null, { status: 404 }) })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'here' }, source: frame.contentWindow })))
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'lost', file: `${window.location.origin}/ext/github/KEY/view/list.js` }, source: frame.contentWindow })))
    expect(await screen.findByText('Pull requests did not load')).toBeInTheDocument()
    expect(screen.getByText('view/list.js')).toBeInTheDocument()
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { key: 'user:github', method: 'script', kind: 'script', problem: 'view/list.js is not in its folder, and a page of it asks for it' },
    ])
    const load = vi.spyOn(frame, 'src', 'set')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(load).toHaveBeenCalledWith('/ext/github/KEY/prs.html')
    expect(screen.queryByText('Pull requests did not load')).toBeNull()
  })

  it('gets its hello and a port when its kit asks, and nothing for anyone else', async () => {
    await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const target = frame.contentWindow!
    const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
    // Another window's request, or another message from the frame: nothing.
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'abc' }, source: window })))
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'token', nonce: 'abc' }, source: target })))
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'Not One!' }, source: target })))
    expect(posted).not.toHaveBeenCalled()
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'abc' }, source: target })))
    // The same request again (the kit asks until answered): answered once.
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'abc' }, source: target })))
    expect(posted).toHaveBeenCalledTimes(1)
    const [hello, origin, transfer] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    expect(hello).toMatchObject({
      jsonrpc: '2.0',
      method: 'hello',
      params: { version: 1, extension: { id: 'github', name: 'GitHub' }, panel: 'prs', nonce: 'abc', permissions: { notify: true }, settings: { state: 'open' } },
    })
    // Without runs, neither the project nor the picked run.
    expect(hello).not.toHaveProperty('params.project')
    expect(hello).not.toHaveProperty('params.selection')
    expect(JSON.stringify(hello)).not.toMatch(/KEY|\/ext\/|user:github/)
    expect(origin).toBe('*')
    expect(transfer).toHaveLength(1)
    // A new page (a reload, a move to another window) asks with a new name and gets a new port.
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'def' }, source: target })))
    expect(posted).toHaveBeenCalledTimes(2)
    ;(posted.mock.calls[1] as unknown as [unknown, string, MessagePort[]])[2][0].close()
    transfer[0].close()
  })
})

describe('an extension’s pages under a name of its own', () => {
  const HOST = 'x-github-0123456789abcdef'
  const NAMED = `http://${HOST}.localhost:3000/ext/github/KEY/`
  const TRIAL = 'http://forge.localhost:3000/ext/~names'

  // named shows a panel, a piece and the page in the background, once the app says that they may have names.
  async function named(word: string, answer: unknown, browser = true) {
    if (!browser) {
      const said = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'userActivation')!
      onTestFinished(() => void Object.defineProperty(MessageEvent.prototype, 'userActivation', said))
      Reflect.deleteProperty(MessageEvent.prototype, 'userActivation')
    }
    const { manifest } = extension()
    const one = extension({ host: HOST, manifest: { ...manifest!, background: 'back.html', pieces: [{ id: 'state', slot: 'run.overview', kind: 'section', title: 'Pull request', page: 'piece.html' }] } })
    syncPanels([one])
    const api = fakeApi('ext.github.prs')
    const ui = (
      <>
        <ExtensionPanel api={api} containerApi={dockOf(api)} params={{}} />
        <Renewed>
          <PieceFrame piece={piecesOf(one)[0]} context={{ project: '' }} face="a piece" />
        </Renewed>
        <BackgroundFrames />
      </>
    )
    const h = await renderPanel(ui, { routes: { [`GET ${TRIAL}`]: answer } })
    h.event('background-runner', { on: true })
    const list = (names: string) => h.event('extensions', { dir: '/x', extensions: [one], names })
    list(word)
    return { list, asked: () => h.fetch.mock.calls.filter(([path]) => path === TRIAL).length }
  }
  const addresses = () => [...document.querySelectorAll('iframe')].map((frame) => frame.getAttribute('src'))

  it('come from there once this window knows that it leads to the app, and wait until then', async () => {
    let say = (_word: string) => {}
    const answer = () => new Promise((resolve) => (say = (word) => resolve(new Response(word))))
    const { list, asked } = await named('one', answer)
    expect(addresses()).toEqual([])
    say('one')
    await waitFor(() => expect(addresses()).toEqual([`${NAMED}prs.html`, `${NAMED}piece.html`, `${NAMED}back.html`]))
    list('one')
    expect([asked(), addresses().length]).toEqual([1, 3])
    // The app started again: another program may have the port by now.
    list('two')
    expect(addresses()).toEqual([])
    say('one')
    await waitFor(() => expect(addresses()).toHaveLength(3))
    expect(addresses()[0]).toBe('/ext/github/KEY/prs.html')
    expect(asked()).toBe(2)
  })

  it('come from the app’s own address where such a name leads nowhere, and are not kept waiting', async () => {
    const lost = () => {
      throw new TypeError('Failed to fetch')
    }
    await named('three', lost)
    await waitFor(() => expect(addresses()).toEqual(['prs', 'piece', 'back'].map((page) => `/ext/github/KEY/${page}.html`)))
  })

  it('are not looked for in a browser that is not known to hold them apart', async () => {
    const { asked } = await named('four', new Response('four'), false)
    expect(addresses()).toHaveLength(3)
    expect([asked(), addresses()[0]]).toEqual([0, '/ext/github/KEY/prs.html'])
  })
})

describe('a page that loads', () => {
  const dressed = () => screen.getByTitle('Pull requests, GitHub').hasAttribute('data-dressed')

  it('has the app’s theme as the name of its frame, to wear it from its first picture on, and hears of another', async () => {
    const root = document.documentElement
    root.dataset.palette = 'ember'
    onTestFinished(() => void delete root.dataset.palette)
    await renderFrame()
    const named = () => (JSON.parse((screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement).name) as { palette: string }).palette
    expect(named()).toBe('ember')
    const { heard, port } = connect()
    act(() => void (root.dataset.palette = 'quiet'))
    await vi.waitFor(() => expect(heard).toMatchObject([{ method: 'theme.changed', params: { palette: 'quiet' } }]))
    expect(named()).toBe('quiet')
    port.close()
  })

  it('is not seen while it may be bare: only once it said a word after its hello', async () => {
    await renderFrame()
    expect(dressed()).toBe(false)
    const { call, port } = connect()
    expect(dressed()).toBe(false)
    await call('state.get')
    await waitFor(() => expect(dressed()).toBe(true), { timeout: 200 })
    port.close()
  })

  it('is seen all the same when it says nothing, or has no kit', async () => {
    await renderFrame()
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    fireEvent.load(frame) // the browser's own page, when this one got lost: never seen
    act(() => void vi.advanceTimersByTime(1000))
    expect(dressed()).toBe(false)
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'here' }, source: frame.contentWindow })))
    fireEvent.load(frame)
    act(() => void vi.advanceTimersByTime(500))
    expect(dressed()).toBe(false)
    act(() => void vi.advanceTimersByTime(200))
    expect(dressed()).toBe(true)
  })
})

describe('a page that does not start', () => {
  const frame = () => screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
  const tell = (data: Record<string, unknown>, source: Window | null = frame().contentWindow) =>
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge: 'broken', ...data }, source })))
  const reports = (h: PanelHarness) => h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => JSON.parse(String(init?.body)) as unknown)
  const mistake = { message: "SyntaxError: Unexpected token '='", where: 'main.js:11', stopped: true }

  it('says why in its place, and loads it again when asked to', async () => {
    const h = await renderFrame()
    tell(mistake, window) // not from the frame
    expect(screen.queryByRole('status')).toBeNull()
    tell(mistake)
    const said = screen.getByRole('status')
    expect(said).toHaveTextContent("Pull requests did not startmain.js:11: SyntaxError: Unexpected token '='")
    expect(frame()).toHaveClass('invisible')
    expect(screen.getByRole('link', { name: 'See its problems' })).toHaveAttribute('href', '#/extensions/manage/github')
    expect(reports(h)).toEqual([{ key: 'user:github', method: 'prs.html', kind: 'stopped', problem: "main.js:11: SyntaxError: Unexpected token '='" }])
    const load = vi.spyOn(frame(), 'src', 'set')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(load).toHaveBeenCalledExactlyOnceWith('/ext/github/KEY/prs.html')
    expect(screen.queryByRole('status')).toBeNull()
    expect(frame()).not.toHaveClass('invisible')
  })

  it('shows again once its files are mended', async () => {
    const h = await renderFrame()
    tell(mistake)
    h.event('extensions', { dir: '/x', extensions: [extension({ hash: 'sha256:saved' })] })
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    tell(mistake)
    connect().port.close()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('is one that shows nothing after an error, until it shows something', async () => {
    const h = await renderFrame()
    connect().port.close()
    tell({ message: 'TypeError: x is null', where: 'main.js:3', empty: true })
    expect(screen.getByRole('status')).toHaveTextContent('main.js:3: TypeError: x is null')
    tell({ empty: false })
    expect(screen.queryByRole('status')).toBeNull()
    expect(reports(h)).toEqual([]) // the kit told the error itself
  })

  it('may tell a script error that did not stop it, and no more than ten in a while', async () => {
    const h = await renderFrame()
    for (let n = 0; n < 14; n++) tell({ message: `Error: ${n}`, where: 'main.js:3', stopped: false })
    expect(screen.queryByRole('status')).toBeNull()
    expect(reports(h)).toHaveLength(10)
    expect(reports(h)[0]).toEqual({ key: 'user:github', method: 'script', kind: 'script', problem: 'main.js:3: Error: 0' })
  })
})

describe('a page that does not answer any more', () => {
  const frame = () => screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
  const say = (forge: string) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: { forge }, source: frame().contentWindow })))
  // The browser gives the pointer to the page in a frame. Here it comes to the frame itself, as when there is no page in it.
  const crashed = () => {
    fireEvent.mouseMove(frame())
    act(() => void vi.advanceTimersByTime(3000))
    fireEvent.mouseMove(frame())
  }
  const rendered = async () => {
    const h = await renderFrame()
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    say('here')
    return h
  }

  it('says so in its place, and a key there puts in a new frame', async () => {
    const h = await rendered()
    crashed()
    expect(screen.getByRole('status')).toHaveTextContent('Pull requests stoppedIts page does not answer any more.')
    expect(frame()).toHaveClass('invisible')
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => JSON.parse(String(init?.body)) as unknown)).toEqual([
      { key: 'user:github', method: 'script', kind: 'script', problem: expect.stringMatching(/^prs\.html: it does not answer: /) },
    ])
    const was = frame()
    fireEvent.click(screen.getByRole('button', { name: 'Load it again' }))
    expect(screen.queryByTitle('Pull requests, GitHub')).toBeNull()
    act(() => void vi.advanceTimersByTime(1000))
    expect(frame()).not.toBe(was)
    expect(frame().getAttribute('src')).toBe('/ext/github/KEY/prs.html')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows again when it answers after all', async () => {
    await rendered()
    crashed()
    expect(screen.getByRole('status')).toBeInTheDocument()
    say('there')
    expect(screen.queryByRole('status')).toBeNull()
    expect(frame()).not.toHaveClass('invisible')
  })

  it('is found when its files change and it does not come again', async () => {
    const h = await rendered()
    h.event('extensions', { dir: '/x', extensions: [extension({ hash: 'sha256:saved' })] })
    act(() => void vi.advanceTimersByTime(9000))
    expect(screen.queryByRole('status')).toBeNull()
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('status')).toHaveTextContent('Pull requests stopped')
  })
})

describe('a page behind another tab', () => {
  it('that does not stop taking the keys is ended, and says so', async () => {
    let seen: (now: boolean) => void = () => {}
    const api = Object.assign(fakeApi('ext.github.prs'), {
      onDidVisibilityChange: (tell: (now: { isVisible: boolean }) => void) => {
        seen = (isVisible) => act(() => tell({ isVisible }))
        return { dispose() {} }
      },
    })
    const h = await renderFrame(api)
    const { port, heard } = connect()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const field = document.body.appendChild(document.createElement('input'))
    vi.useFakeTimers()
    onTestFinished(() => (field.remove(), void vi.useRealTimers()))
    const takes = () => {
      frame.focus()
      act(() => void vi.advanceTimersByTime(100))
      return document.activeElement
    }
    field.focus()
    seen(false)
    for (let i = 0; i < 3; i++) expect(takes()).toBe(field)
    seen(true) // the person is there: it may have them
    expect(takes()).toBe(frame)
    expect(screen.queryByRole('status')).toBeNull()

    field.focus()
    seen(false)
    act(() => void vi.advanceTimersByTime(100))
    for (let i = 0; i < 4; i++) expect(takes()).toBe(field)
    expect(frame.getAttribute('src')).toBe('about:blank')
    fireEvent.load(frame)
    seen(true)
    expect(screen.getByRole('status')).toHaveTextContent('Pull requests stoppedIts page took the keys again and again while you typed elsewhere. So the app ended it.')
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/report').map(([, init]) => JSON.parse(String(init?.body)) as unknown)).toEqual([
      { key: 'user:github', method: 'script', kind: 'script', problem: 'prs.html: it went on taking the keys while its panel was behind another one' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Load it again' }))
    expect(frame.getAttribute('src')).toBe('/ext/github/KEY/prs.html')
    expect(screen.queryByRole('status')).toBeNull()
    vi.useRealTimers()
    await vi.waitFor(() => expect(heard.map((m) => m.method)).toEqual(expect.arrayContaining(['visible.changed'])))
    port.close()
  })
})

// connect does the kit's part: asks for the hello and answers the port, with call() over it.
function connect(title = 'Pull requests, GitHub') {
  const frame = screen.getByTitle(title) as HTMLIFrameElement
  const target = frame.contentWindow!
  const posted = vi.spyOn(target, 'postMessage').mockImplementation(() => {})
  act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'n1' }, source: target })))
  const [{ params: hello }, , [port]] = posted.mock.calls[0] as unknown as [{ params: object }, string, MessagePort[]]
  const replies: { id?: number; method?: string; result?: unknown; error?: { data: { kind: string } } }[] = []
  port.onmessage = (event) => replies.push(event.data as never)
  let id = 0
  const call = async (method: string, params: unknown = {}) => {
    const mine = ++id
    port.postMessage({ jsonrpc: '2.0', id: mine, method, params })
    await vi.waitFor(() => expect(replies.some((r) => r.id === mine)).toBe(true))
    return replies.find((r) => r.id === mine)!
  }
  return { call, port, hello, heard: replies }
}

describe('an extension’s bridge', () => {
  it('keeps the panel’s state, sets its status item, and asks the broker only what needs it', async () => {
    const api = fakeApi('ext.github.prs')
    const h = await renderFrame(api, {
      'POST /app/extensions/call': (body: { method: string }) =>
        body.method === 'runs.list' ? { error: { kind: 'permission', message: 'runs.list needs the permission runs' } } : { result: { found: false } },
    })
    const { call, port } = connect()
    expect((await call('state.set', { state: { tab: 2 } })).result).toEqual({})
    expect(api.updateParameters).toHaveBeenCalledWith({ state: { tab: 2 } })
    expect((await call('state.get')).result).toEqual({ state: { tab: 2 } })
    expect((await call('ui.status', { text: '3 open', lamp: 'green' })).result).toEqual({})
    expect(statusItems()).toEqual([{ extension: 'user:github', name: 'GitHub', text: '3 open', lamp: 'green' }])
    expect((await call('ui.status', { text: 'x', lamp: 'purple' })).error?.data.kind).toBe('invalid')
    expect((await call('runs.list')).error?.data.kind).toBe('permission')
    expect((await call('store.get', { key: 'a' })).result).toEqual({ found: false })
    const asked = h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/call').map(([, init]) => JSON.parse(String(init?.body)))
    expect(asked).toEqual([
      { key: 'user:github', project: '', method: 'runs.list', params: {} },
      { key: 'user:github', project: '', method: 'store.get', params: { key: 'a' } },
    ])
    // A key only while the frame has the focus.
    expect((await call('ui.key', { key: 'k', ctrl: true })).error?.data.kind).toBe('permission')
    const frame = document.querySelector('iframe')!
    const keys: string[] = []
    frame.addEventListener('keydown', (event) => keys.push(`${event.ctrlKey ? 'Ctrl ' : ''}${event.key}${event.repeat ? ', held' : ''}`))
    const at = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    await call('ui.key', { key: 'k', ctrl: true })
    await call('ui.key', { key: 'k', ctrl: true, repeat: true })
    at.mockRestore()
    expect(keys).toEqual(['Ctrl k', 'Ctrl k, held'])
    port.close()
  })

  it('finds the panel’s state again when its layout comes back', async () => {
    // As at a start of the app: the dock is made from what was kept, and nothing has changed the panel since.
    const { api: dock, unmount } = mountWorkbench()
    onTestFinished(unmount)
    dock.addPanel({ id: 'ext.github.prs', component: 'extension', params: { state: { tab: 2 } } })
    dock.fromJSON(dock.toJSON())
    await renderFrame(dock.getPanel('ext.github.prs')!.api, {}, dock)
    const { call, port } = connect()
    expect((await call('state.get')).result).toEqual({ state: { tab: 2 } })
    await call('state.set', { state: { tab: 3 } })
    expect((await call('state.get')).result).toEqual({ state: { tab: 3 } })
    expect(dock.toJSON().panels['ext.github.prs'].params).toEqual({ state: { tab: 3 } })
    port.close()
    cleanup()
    // The status item goes with the extension's last frame.
    expect(statusItems()).toEqual([])
  })

  // onDock is a dock with its panel. jsdom has no moveBefore, and moves a frame with a new page: the port is what the tests
  // of a page that is left are about.
  const onDock = () => {
    const { api: dock, unmount } = mountWorkbench()
    onTestFinished(unmount)
    const proto = Element.prototype as unknown as Record<string, unknown>
    proto.moveBefore = Element.prototype.insertBefore
    onTestFinished(() => void delete proto.moveBefore)
    return { dock, api: dock.addPanel({ id: 'ext.github.prs', component: 'extension', renderer: 'always' }).api }
  }

  it('writes what it has begun after its panel is closed, out of sight, and goes when it is done', async () => {
    const { dock, api } = onDock()
    let written: (answer: unknown) => void = () => {}
    const h = await renderFrame(api, { 'POST /app/extensions/call': () => new Promise((done) => (written = done)) }, dock)
    const { port, heard } = connect()
    const frame = screen.getByTitle('Pull requests, GitHub')
    port.postMessage({ jsonrpc: '2.0', id: 1, method: 'files.write', params: { folder: 'notes', path: 'a.md', text: 'tea' } })
    await vi.waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/extensions/call')).toBe(true))

    act(() => api.close())
    cleanup() // the app's page lets go of the panel
    await vi.waitFor(() => expect(heard.some((m) => m.method === 'page.left')).toBe(true))
    port.postMessage({ jsonrpc: '2.0', method: 'left', params: { more: true } })
    written({ result: { version: 'v2' } })
    await vi.waitFor(() => expect(heard.find((m) => m.id === 1)?.result).toEqual({ version: 'v2' }))
    // What it wants kept with its panel goes to the page that the panel was on, and is looked at as ever.
    const keep = vi.spyOn(h.store, 'keepState')
    port.postMessage({ jsonrpc: '2.0', id: 2, method: 'state.set', params: { state: { draft: 'tea' } } })
    port.postMessage({ jsonrpc: '2.0', id: 3, method: 'state.set', params: {} })
    await vi.waitFor(() => expect(heard.find((m) => m.id === 3)?.error?.data?.kind).toBe('invalid'))
    expect(heard.find((m) => m.id === 2)?.result).toEqual({})
    expect(keep.mock.calls).toEqual([[h.store.key, 'ext.github.prs', { draft: 'tea' }]])
    expect([frame.isConnected, screen.queryByTitle('Pull requests, GitHub')]).toEqual([true, null])
    port.postMessage({ jsonrpc: '2.0', method: 'left', params: { more: false } })
    await vi.waitFor(() => expect(frame.isConnected).toBe(false))
    port.close()
  })

  it('ends with its panel when its extension is turned off, whatever it has to write', async () => {
    const { dock, api } = onDock()
    await renderFrame(api, {}, dock)
    const { call, port, heard } = connect()
    await call('panel.set', { dirty: true })
    const frame = screen.getByTitle('Pull requests, GitHub')
    act(() => {
      syncPanels([extension({ state: 'off' })])
      api.close()
    })
    expect(frame.isConnected).toBe(false)
    expect(heard.some((m) => m.method === 'page.left')).toBe(false)
    port.close()
  })

  it('opens its own panels on the same page, the app’s where they belong, and no one else’s', async () => {
    const h = await renderFrame()
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const here = vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    const begin = vi.spyOn(h.store, 'begin').mockImplementation(() => {})
    const { call } = connect()
    pressIn(screen.getByTitle('Pull requests, GitHub'))
    expect((await call('ui.open', { panel: 'issues' })).result).toEqual({ opened: 'ext.github.issues' })
    expect((await call('ui.open', { panel: 'needs-you' })).result).toEqual({ opened: 'needs-you' })
    expect((await call('ui.open', { panel: 'ext.other.main' })).error?.data.kind).toBe('invalid')
    // Z32: no address, and no way to another extension's page through a panel's name.
    for (const panel of ['#/settings', '#/extensions/other/main', 'issues/../../other', '../ext.other.main', 'issues?x=1']) {
      expect((await call('ui.open', { panel })).error?.data.kind, panel).toBe('invalid')
    }
    expect(here.mock.calls).toEqual([['ext.github.issues']])
    expect(open.mock.calls).toEqual([['needs-you']])
    expect((await call('ui.start_run', { goal: 'Fix the login page' })).result).toEqual({ opened: 'start-run' })
    expect(begin).toHaveBeenCalledOnce()
  })

  it('opens one of its documents in a tab of its own, and says what is in the way of it', async () => {
    const h = await renderFrame()
    const open = vi.spyOn(h.store, 'openDocument').mockImplementation(() => 'ext.github.issues:00000000000000aa')
    const { call } = connect()
    pressIn(screen.getByTitle('Pull requests, GitHub'))
    const kindOf = async (params: unknown) => (await call('ui.open', params)).error?.data.kind
    const seven = { panel: 'issues', document: 'issues/7' }
    expect((await call('ui.open', { ...seven, title: 'The login page fails', context: { at: 'comments' } })).result).toEqual({ opened: 'ext.github.issues' })
    expect(open).toHaveBeenLastCalledWith('ext.github.issues', { document: 'issues/7', project: '' }, { title: 'The login page fails', beside: 'ext.github.prs', only: false })
    // The context waits for the page in the new tab, and no other page of the extension gets it.
    expect(contextOf('user:github', 'issues')).toBeUndefined()
    expect(contextOf('user:github', 'issues:00000000000000aa')).toEqual({ context: { at: 'comments' }, from: 'prs' })
    // With no name given, the last part of what it is.
    await call('ui.open', seven)
    expect(open.mock.lastCall![2]).toMatchObject({ title: '7' })
    expect(await kindOf({ panel: 'gone', document: 'issues/7' })).toBe('invalid')
    expect(await kindOf({ panel: 'needs-you', document: 'issues/7' })).toBe('invalid')
    expect(await kindOf({ ...seven, document: '' })).toBe('invalid')
    expect(await kindOf({ ...seven, document: 'x'.repeat(1025) })).toBe('invalid')
    expect(await kindOf({ ...seven, context: 'x'.repeat(65 << 10) })).toBe('too_large')
    vi.spyOn(h.store, 'mayOpen').mockReturnValue(false)
    expect(await kindOf(seven)).toBe('busy')
    expect(open).toHaveBeenCalledTimes(2)
    // In the tab that it has or on the page itself there is room, and that hears the context which shows it.
    const there = { ...seven, tab: false, context: { at: 'top' } }
    await call('ui.open', there)
    expect(open.mock.lastCall![2]).toMatchObject({ only: true })
    expect(contextOf('user:github', 'issues:00000000000000aa')?.context).toEqual({ at: 'top' })
    open.mockReturnValue(undefined)
    await call('ui.open', there)
    expect(contextOf('user:github', 'issues')?.context).toEqual({ at: 'top' })
  })

  it('opens a file on the page of the extension that is for its kind', async () => {
    const h = await renderFrame()
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const { call } = connect()
    pressIn(screen.getByTitle('Pull requests, GitHub'))
    expect((await call('ui.openers', { file: 'icons/logo.svg' })).result).toEqual({ openers: [] })
    expect((await call('ui.open', { file: 'icons/logo.svg' })).error?.data.kind).toBe('unavailable')
    const panels = [{ id: 'main', title: 'Drawings', page: 'index.html', role: 'main' as const }]
    // An icon goes by the name that a page has for it; the extension's own file is not for another one's page.
    for (const [icon, known] of [['icon.svg', 'blocks'], ['shapes', 'shapes'], ['eye', 'eye']]) {
      const app = { title: 'SVG Studio', icon, open: 'main', opens: ['svg'] }
      act(() => syncPanels([extension(), extension({ key: 'user:svg', id: 'svg', name: 'SVG', frame: '/ext/svg/KEY/', manifest: { forge_dash_extension: 1, id: 'svg', name: 'SVG', panels, app } })]))
      expect((await call('ui.openers', { file: 'icons/logo.svg' })).result).toEqual({ openers: [{ id: 'svg', title: 'SVG Studio', icon: known }] })
    }
    expect((await call('ui.open', { file: 'icons/logo.svg', with: 'other' })).error?.data.kind).toBe('unavailable')
    expect((await call('ui.open', { file: 'icons/logo.svg', with: 'svg' })).result).toEqual({ opened: 'ext.svg.main' })
    await waitFor(() => expect(open.mock.calls).toEqual([['ext.svg.main']]))
    expect(contextOf('user:svg', 'main')).toEqual({ context: { file: 'icons/logo.svg' }, from: 'file' })
  })
})

describe('the page of a document', () => {
  const SHOP = { id: 'p1', name: 'shop', root: '/w/shop', exists: true, runs: 0, live: 0 }
  const TAB = 'ext.github.issues:00000000000000aa'
  const about = { document: 'issues/7', project: '/w/shop' }
  const projects = [SHOP, { ...SHOP, id: 'p2', name: 'site', root: '/w/site' }]

  // opened shows the page of a document in a dock where its tab is in front, or behind another one.
  async function opened(front = true) {
    const { api: dock, unmount } = mountWorkbench()
    onTestFinished(unmount)
    const panel = dock.addPanel({ id: TAB, component: 'extension', title: 'Issue 7', params: about })
    if (!front) dock.addPanel({ id: 'runs', component: 'runs', position: { referencePanel: TAB } })
    const h = await renderFrame(panel.api, { '/api/projects': { projects }, 'POST /app/extensions/call': { result: { found: false } } }, dock)
    return { dock, panel, h }
  }

  it('hears which one in its hello, and what it was opened with, and stays in its project', async () => {
    openedWith('user:github', 'issues:00000000000000aa', { at: 'comments' }, 'prs')
    const { h } = await opened()
    const { call, hello } = connect('Issue 7, Issues, GitHub')
    expect(hello).toMatchObject({ panel: 'issues', document: 'issues/7', context: { at: 'comments' }, from: 'prs', visible: true })
    const asksIn = async () => {
      await call('store.get', { key: 'a' })
      const [, init] = h.fetch.mock.calls.findLast(([path]) => path === '/app/extensions/call')!
      return (JSON.parse(String(init?.body)) as { project: string }).project
    }
    await vi.waitFor(async () => expect(await asksIn()).toBe('/w/shop'))
    act(() => void h.prefs.set('projects.picked', 'p2'))
    expect(await asksIn()).toBe('/w/shop')
  })

  it('gives its tab the document’s name, and says when it shows another one', async () => {
    const { panel } = await opened()
    const { call } = connect('Issue 7, Issues, GitHub')
    await call('state.set', { state: { tab: 2 } })
    expect((await call('panel.set', { title: 'The login page fails', dirty: true })).result).toEqual({})
    expect(panel.title).toBe('The login page fails')
    expect(screen.getByTitle('The login page fails, Issues, GitHub')).toBeTruthy() // to who goes from page to page
    await call('panel.set', { title: null, document: 'issues/8' })
    expect(panel.title).toBe('The login page fails')
    expect(panel.params).toEqual({ ...about, document: 'issues/8', state: { tab: 2 } })
    expect((await call('panel.set', { document: 'x'.repeat(1025) })).error?.data.kind).toBe('invalid')
  })

  it('is about no document where its extension has its own place', async () => {
    await renderFrame()
    const { call, hello } = connect()
    expect(hello).not.toHaveProperty('document')
    expect((await call('panel.set', { document: 'issues/8' })).error?.data.kind).toBe('unavailable')
  })

  it('loads only once its tab was in front', async () => {
    const { panel } = await opened(false)
    expect(document.querySelector('iframe')).toBeNull()
    act(() => panel.api.setActive())
    expect(screen.getByTitle('Issue 7, Issues, GitHub').getAttribute('src')).toBe('/ext/github/KEY/pages/issues.html')
  })

  it('may be in front of the extension’s own page, which loads when its turn comes, and hears that nobody sees it', async () => {
    const { api: dock, unmount } = mountWorkbench()
    onTestFinished(unmount)
    const { api } = dock.addPanel({ id: 'ext.github.issues', component: 'extension', renderer: 'always' })
    dock.addPanel({ id: TAB, component: 'extension', title: 'Issue 7', params: about, position: { referencePanel: 'ext.github.issues' } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    onTestFinished(() => void vi.useRealTimers())
    await renderFrame(api, {}, dock)
    expect(screen.queryByTitle('Issues, GitHub')).toBeNull()
    act(() => void vi.advanceTimersByTime(2000))
    expect(connect('Issues, GitHub').hello).toMatchObject({ panel: 'issues', visible: false })
  })

  it('leaves the extension’s own page behind it out until that is in front, if this is sooner', async () => {
    const { api: dock, unmount } = mountWorkbench()
    onTestFinished(unmount)
    const { api } = dock.addPanel({ id: 'ext.github.issues', component: 'extension', renderer: 'always' })
    dock.addPanel({ id: TAB, component: 'extension', title: 'Issue 7', params: about, position: { referencePanel: 'ext.github.issues' } })
    await renderFrame(api, {}, dock)
    expect(screen.queryByTitle('Issues, GitHub')).toBeNull()
    act(() => api.setActive())
    expect(connect('Issues, GitHub').hello).toMatchObject({ panel: 'issues', visible: true })
  })
})

describe('the page of a tab on a run’s page', () => {
  const row = (id: string, name: string) => ({ id, name, root: `/w/${name}`, exists: true, runs: 1, live: 0 })
  const [SHOP, SITE] = [row('aaaaaaaa', 'shop'), row('bbbbbbbb', 'site')]
  const checks = extension({
    manifest: {
      ...extension().manifest!,
      panels: [
        { id: 'checks', title: 'Checks', page: 'checks.html', role: 'main', scope: 'run', needs: 'project' },
        { id: 'issues', title: 'Issues', page: 'pages/issues.html' },
      ],
      agents: { mechanic: { title: 'Mechanic', file: 'agents/mechanic.md' } },
      chats: [{ id: 'mechanic', title: 'Mechanic', agent: 'mechanic' }],
      permissions: { runs: 'read' },
    },
  })

  // opened shows that tab for a run in the folder root, while shop is the project picked last.
  async function opened(root = SITE.root) {
    syncPanels([checks])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.checks')} containerApi={noDock} params={{}} />, {
      values: { 'projects.picked': SHOP.id, selection: { run: 'k2', task: null } },
      routes: {
        '/api/projects': { projects: [SHOP, SITE] },
        'POST /app/extensions/call': ({ method }: { method: string }) => (method === 'store.get' ? { result: { found: false } } : { page: true }),
      },
    })
    h.event('extensions', { dir: '/x', extensions: [checks] })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    return { h, listed: (mine = root) => act(() => h.store.setRuns([{ key: 'k2', repo: mine }])) }
  }

  it('is about the project of that run, whichever is picked', async () => {
    const { h, listed } = await opened()
    const { call, hello, heard } = connect('Checks, GitHub')
    expect(hello).toMatchObject({ project: null }) // until forge's list says whose run it is
    expect((await call('project.get')).result).toBeNull()
    expect(document.querySelector('[data-slot=without-project]')).toBeNull()
    const told = () => heard.flatMap((m) => (m.method === 'project.changed' ? [(m as { params?: { name: string } }).params?.name] : []))
    listed()
    await waitFor(() => expect(told()).toEqual(['site']))
    act(() => void h.prefs.set('projects.picked', SHOP.id))
    await call('store.get', { key: 'a', scope: 'project' })
    const [, init] = h.fetch.mock.calls.findLast(([path]) => path === '/app/extensions/call')!
    expect(JSON.parse(String(init?.body))).toMatchObject({ method: 'store.get', project: SITE.root })
    listed(SHOP.root)
    await waitFor(() => expect(told()).toEqual(['site', 'shop']))
  })

  it('has it picked for what it opens, and for its chat', async () => {
    const { h, listed } = await opened()
    listed()
    vi.spyOn(h.store, 'openHere').mockImplementation(() => {})
    const { call } = connect('Checks, GitHub')
    pressIn(screen.getByTitle('Checks, GitHub'))
    expect((await call('ui.open', { panel: 'issues' })).result).toEqual({ opened: 'ext.github.issues' })
    expect(h.prefs.get('projects.picked')).toBe(SITE.id)
    act(() => void h.prefs.set('projects.picked', SHOP.id))
    expect(await call('chat.open', { chat: 'mechanic', text: 'Why did it fail?' })).toMatchObject({ result: { opened: 'ext.github.mechanic' } })
    expect(h.prefs.get('projects.picked')).toBe(SITE.id)
    expect(deskAt(chatPlace('github', 'mechanic', SITE.root)).text).toBe('Why did it fail?')
  })

  it('says so where the project of that run is off the list', async () => {
    const { listed } = await opened('/w/old')
    listed()
    expect(await screen.findByText('old is off the list of projects')).toBeTruthy()
  })
})

describe('the run events', () => {
  it('reach a frame whose extension may read the runs, each once, and only the stream’s own', async () => {
    const withRuns = extension({ manifest: { ...extension().manifest!, permissions: { runs: 'read' } } })
    syncPanels([withRuns])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />)
    h.event('extensions', { dir: '/x', extensions: [withRuns] })
    const ended = { seq: 4, event: 'run.ended', at: 1, data: { run: 'r1', outcome: 'finished', goal: 'Ship it' } }
    // Before the frame connects: a snapshot, then an event it does not get later.
    h.event('run-events', { last: 3, events: [] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'ev1' }, source: frame.contentWindow })))
    const port = (posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]])[2][0]
    const heard: { method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    h.event('run-events', { last: 4, events: [ended] })
    h.event('run-events', { last: 4, events: [ended] }) // the same again: once
    h.event('run-events', { last: 5, events: [{ seq: 5, event: 'not.an.event', at: 1, data: {} }] })
    await vi.waitFor(() => expect(heard.filter((m) => m.method === 'run.ended')).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(heard.filter((m) => m.method && m.method !== 'run.ended')).toEqual([])
    expect(heard.find((m) => m.method === 'run.ended')?.params).toEqual(ended)
    port.close()
  })

  it('do not reach a frame without runs', async () => {
    const h = await renderFrame()
    h.event('run-events', { last: 0, events: [] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'ev2' }, source: frame.contentWindow })))
    const port = (posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]])[2][0]
    const heard: unknown[] = []
    port.onmessage = (event) => heard.push(event.data)
    h.event('run-events', { last: 1, events: [{ seq: 1, event: 'run.ended', at: 1, data: { run: 'r1' } }] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(heard).toEqual([])
    port.close()
  })
})

describe('the files events', () => {
  it('reach a frame only for its own folders, in the project it shows', async () => {
    const filing = extension({ manifest: { ...extension().manifest!, permissions: { folders: ['design'] } } })
    syncPanels([filing])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />, {
      routes: { '/api/projects': { projects: [{ id: 'p1', name: 'shop', root: '/src/shop', exists: true, runs: 0, live: 0 }] } },
    })
    h.event('extensions', { dir: '/x', extensions: [filing] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'fi1' }, source: frame.contentWindow })))
    const port = (posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]])[2][0]
    const heard: { method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    // The picked project is read before the events come.
    await vi.waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    h.event('extension-files', { key: 'user:other', project: '/src/shop', folder: 'design', paths: ['a.html'] }) // another extension
    h.event('extension-files', { key: 'user:github', project: '/src/other', folder: 'design', paths: ['b.html'] }) // another project
    h.event('extension-files', { key: 'user:github', project: '/src/shop', folder: 'src', paths: ['c.go'] }) // not its folder
    h.event('extension-files', { key: 'user:other', project: '', folder: '~own', paths: ['a.png'] }) // another's own files
    h.event('extension-files', { key: 'user:github', project: '', folder: 'design', paths: ['d.html'] }) // of no project
    h.event('extension-files', { key: 'user:github', project: '/src/shop', folder: 'design', paths: ['board.json'] })
    h.event('extension-files', { key: 'user:github', project: '', folder: '~own', paths: ['made/a.png'] }) // its own, whatever the project
    await vi.waitFor(() => expect(heard.filter((m) => m.method === 'files.changed')).toHaveLength(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(heard.filter((m) => m.method === 'files.changed').map((m) => m.params)).toEqual([
      { folder: 'design', paths: ['board.json'] },
      { folder: '~own', paths: ['made/a.png'] },
    ])
    port.close()
  })
})

describe('a folder that a frame watches', () => {
  it('is listened to for as long as the frame is there', async () => {
    const filing = extension({ manifest: { ...extension().manifest!, permissions: { folders: ['design'] } } })
    syncPanels([filing])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />, {
      routes: {
        '/api/projects': { projects: [{ id: 'p1', name: 'shop', root: '/src/shop', exists: true, runs: 0, live: 0 }] },
        'POST /app/extensions/call': (body: { project: string; params: { folder: string } }) =>
          body.params.folder === 'design' ? { result: { watching: true, topic: `extension-files/${body.project}` } } : { error: { kind: 'permission', message: 'not its folder' } },
      },
    })
    h.event('extensions', { dir: '/x', extensions: [filing] })
    const { call } = connect()
    // The picked project is read before the frame asks.
    await vi.waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const said = (type: string) => (h.ws.sent as { type: string; topics?: string[] }[]).filter((m) => m.type === type).flatMap((m) => m.topics ?? [])
    expect((await call('files.watch', { folder: 'src' })).error?.data.kind).toBe('permission')
    expect(said('subscribe')).not.toContain('extension-files//src/shop')
    expect((await call('files.watch', { folder: 'design' })).result).toEqual({ watching: true })
    expect(said('subscribe')).toContain('extension-files//src/shop')
    h.comeBack() // another page and back: a new frame, which has not asked yet
    await vi.waitFor(() => expect(said('unsubscribe')).toContain('extension-files//src/shop'))
  })
})

describe('the end of an action', () => {
  it('reaches the frames of the extension whose action it was', async () => {
    syncPanels([extension()])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />)
    h.event('extensions', { dir: '/x', extensions: [extension()] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'ac1' }, source: frame.contentWindow })))
    const port = (posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]])[2][0]
    const heard: { method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    const end = { project: '/src/shop', action: 'merge', fields: { number: 12 }, code: 0, tool: 'github__merge' }
    h.event('extension-acts', {}) // what a page that subscribes gets first
    h.event('extension-acts', { key: 'user:other', ...end })
    h.event('extension-acts', { key: 'user:github', ...end })
    await vi.waitFor(() => expect(heard.filter((m) => m.method === 'action.ended')).toHaveLength(1))
    expect(heard.find((m) => m.method === 'action.ended')?.params).toEqual(end)
    port.close()
  })
})

describe('the project a frame is given', () => {
  it('stays that of a call that names it when another one is picked, here or in another window', async () => {
    const filing = extension({ manifest: { ...extension().manifest!, permissions: { folders: ['notes'], runs: 'read' } } })
    syncPanels([filing])
    const [shop, garden] = ['aaaaaaaa', 'bbbbbbbb']
    const row = (id: string, name: string) => ({ id, name, root: `/src/${name}`, exists: true, runs: 1, live: 0 })
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />, {
      values: { 'projects.picked': shop },
      routes: {
        '/api/projects': { projects: [row(garden, 'garden'), row(shop, 'shop')] },
        'POST /app/extensions/call': (body: { method: string }) => (body.method === 'project.get' ? { page: true } : { result: { version: 'v2' } }),
      },
    })
    h.event('extensions', { dir: '/x', extensions: [filing] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    await vi.waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'pr2' }, source: frame.contentWindow })))
    const [, , [port]] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    const heard: { id?: number; error?: { data: { kind: string } }; method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    port.postMessage({ jsonrpc: '2.0', id: 0, method: 'project.get', params: {} }) // whoever asks hears of the next one
    const params = { folder: 'notes', path: 'today.md', text: 'tea' }
    const write = async (id: number, project?: string) => {
      port.postMessage({ jsonrpc: '2.0', id, method: 'files.write', params, project })
      await vi.waitFor(() => expect(heard.some((m) => m.id === id)).toBe(true))
    }
    await write(1, shop)
    act(() => h.prefs.replace({ 'projects.picked': garden })) // as another window's pick comes in
    await vi.waitFor(() => expect(heard.find((m) => m.method === 'project.changed')?.params).toMatchObject({ id: garden }))
    await write(2, shop)
    await write(3, garden)
    await write(4)
    await write(5, 'cccccccc')
    const went = h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/call').map(([, init]) => JSON.parse((init as RequestInit).body as string) as { method: string; project: string })
    expect(went.filter(({ method }) => method === 'files.write').map(({ project }) => project)).toEqual(['/src/shop', '/src/shop', '/src/garden', '/src/garden'])
    expect(heard.find((m) => m.id === 5)?.error?.data.kind).toBe('cancelled')
    port.close()
  })

  it('says when its folder is not there, and when it is back', async () => {
    let there = false
    const reading = extension({ manifest: { ...extension().manifest!, permissions: { runs: 'read' } } })
    syncPanels([reading])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />, {
      routes: {
        '/api/projects': { projects: [{ id: 'aaaaaaaa', name: 'shop', root: '/src/shop', get exists() { return there }, runs: 1, live: 0 }] },
        'POST /app/extensions/call': { page: true },
      },
    })
    h.event('extensions', { dir: '/x', extensions: [reading] })
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    await vi.waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/api/projects')).toBe(true))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'pr1' }, source: frame.contentWindow })))
    const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: unknown }, string, MessagePort[]]
    expect(hello.params).toMatchObject({ project: { id: 'aaaaaaaa', name: 'shop', root: '/src/shop', missing: true } })
    const heard: { id?: number; result?: unknown; method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    port.postMessage({ jsonrpc: '2.0', id: 1, method: 'project.get', params: {} })
    await vi.waitFor(() => expect(heard.find((m) => m.id === 1)?.result).toMatchObject({ missing: true }))
    // A page that asks has the app look again, and hears when the folder is back.
    there = true
    port.postMessage({ jsonrpc: '2.0', id: 2, method: 'project.get', params: {} })
    await vi.waitFor(() => expect(heard.find((m) => m.method === 'project.changed')?.params).toEqual({ id: 'aaaaaaaa', name: 'shop', root: '/src/shop' }))
    port.close()
  })
})

describe('the app’s keys', () => {
  it('are in the hello, with those of the extensions that are on, and told again when one with keys of its own comes', async () => {
    await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'ke1' }, source: frame.contentWindow })))
    const [hello, , [port]] = posted.mock.calls[0] as unknown as [{ params: { keys: Chord[] } }, string, MessagePort[]]
    expect(hello.params.keys).toEqual(frameChords())
    const heard: { method?: string; params?: unknown }[] = []
    port.onmessage = (event) => heard.push(event.data as never)
    const chord = { code: 'KeyH', alt: true, shift: true }
    const command = { id: 'ext:notes:new', title: 'New note', extension: 'Notes', extensionKey: 'user:notes', icon: 'blocks' } as const
    act(() => registry.setCommands([command]))
    act(() => registry.setCommands([{ ...command, chord }]))
    await vi.waitFor(() => expect(heard).toEqual([expect.objectContaining({ method: 'keys.changed', params: { keys: [...frameChords(), chord] } })]))
    port.close()
  })
})

describe('the other extensions', () => {
  it('are told of when one comes, goes or is called something else, and only then', async () => {
    await renderFrame()
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'op1' }, source: frame.contentWindow })))
    const [, , [port]] = posted.mock.calls[0] as unknown as [unknown, string, MessagePort[]]
    const heard: string[] = []
    port.onmessage = ({ data }: MessageEvent<{ method?: string }>) => data.method === 'openers.changed' && heard.push(data.method)
    const panel = (title: string) => ({ panel: 'studio', title, summary: '', icon: 'blocks', role: 'main', closable: false, needsRun: false, extensionKey: 'built-in:svg' }) as const
    act(() => registry.setExtension('svg', [panel('SVG Studio')]))
    act(() => registry.setExtension('svg', [panel('SVG Studio')]))
    act(() => registry.setPieces([]))
    act(() => registry.setExtension('svg', [panel('Drawings')]))
    act(() => registry.setExtension('svg', []))
    await vi.waitFor(() => expect(heard).toHaveLength(3))
    port.close()
  })
})

describe('an extension’s actions', () => {
  const acting = () =>
    extension({
      manifest: {
        ...extension().manifest!,
        permissions: { programs: ['gh'] },
        actions: {
          list: { title: 'List pull requests', run: ['gh', 'pr', 'list'] },
          merge: { title: 'Merge the pull request', run: ['gh', 'pr', 'merge', '{number}'], fields: { number: { pattern: '^[0-9]+$' } }, changes: true, destructive: true },
        },
      },
    })

  async function renderActing(routes: Record<string, unknown>) {
    syncPanels([acting()])
    const h = await renderPanel(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />, { routes })
    h.event('extensions', { dir: '/x', extensions: [acting()] })
    return h
  }

  it('answer a read from the broker, and ask the user in the confirm dialog for a change', async () => {
    const prepared = {
      id: 'x1',
      kind: 'extension.act',
      extension: 'github',
      line: 'gh pr merge 12',
      copy: 'gh pr merge 12',
      state: 'prepared',
      output: [],
      prepared: 1,
      timeout: 30,
      destructive: true,
    }
    const h = await renderActing({
      'POST /app/extensions/call': (body: { method: string; params: { name: string } }) =>
        body.params.name === 'list' ? { result: { stdout: '#12 Login\n', stderr: '', code: 0 } } : { page: true },
      'POST /app/commands': prepared,
      'POST /app/commands/x1/run': { ...prepared, state: 'running', started: 2 },
    })
    const { call } = connect()
    expect((await call('act', { name: 'list' })).result).toEqual({ stdout: '#12 Login\n', stderr: '', code: 0 })
    expect(screen.queryByRole('alertdialog')).toBeNull()

    const merging = call('act', { name: 'merge', fields: { number: '12' } })
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Merge the pull request?')
    expect(dialog).toHaveTextContent('GitHub asks to run this')
    expect(await screen.findByText(inFull('gh pr merge 12'))).toBeInTheDocument()
    const asked = h.fetch.mock.calls.filter(([path, init]) => path === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
    expect(asked).toEqual([{ kind: 'extension.act', extension: 'user:github', project: '', action: 'merge', fields: { number: '12' } }])
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/x1/run')).toBe(true))
    h.event('command:x1', { ...prepared, state: 'done', exit: 0, started: 2, ended: 3, output: [{ stream: 'out', text: 'Merged #12' }] })
    expect((await merging).result).toEqual({ stdout: 'Merged #12', stderr: '', code: 0 })
  })

  it('end with cancelled when the user does not run the change', async () => {
    await renderActing({
      'POST /app/extensions/call': { page: true },
      'POST /app/commands': { id: 'x2', kind: 'extension.act', line: 'gh pr merge 3', copy: 'gh pr merge 3', state: 'prepared', output: [], prepared: 1, timeout: 30 },
    })
    const { call } = connect()
    const merging = call('act', { name: 'merge', fields: { number: '3' } })
    await screen.findByText(inFull('gh pr merge 3'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((await merging).error?.data.kind).toBe('cancelled')
  })
})

describe('the search within an extension’s page', () => {
  const FIND = { words: 'run', to: 'here' }

  it('is asked of its kit, which has the keys first when it is to open its own', async () => {
    await renderFrame()
    const { port, heard } = connect()
    const into = vi.spyOn(frameFocus, 'intoFrame').mockReturnValue(true)
    const ask = askerOf('ext.github.prs')!
    const answered = ask({ open: true })
    expect(into).toHaveBeenCalledExactlyOnceWith(screen.getByTitle('Pull requests, GitHub'))
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ method: 'page.find', params: { open: true } }))
    port.postMessage({ jsonrpc: '2.0', id: heard.at(-1)!.id, result: { own: false } })
    expect(await answered).toEqual({ own: false })
    const found = ask(FIND)
    await vi.waitFor(() => expect(heard.at(-1)).toMatchObject({ method: 'page.find', params: FIND }))
    port.postMessage({ jsonrpc: '2.0', id: heard.at(-1)!.id, result: { count: 2 } })
    expect(await found).toEqual({ count: 2 })
    expect(into).toHaveBeenCalledOnce() // one is typing in the app's own field now
    into.mockRestore()
    port.close()
  })

  it('is over in a second where nothing answers, and has nobody to ask once the panel is gone', async () => {
    await renderFrame()
    const { port } = connect()
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const late = vi.fn()
    askerOf('ext.github.prs')!(FIND).catch(late)
    await vi.advanceTimersByTimeAsync(900)
    expect(late).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(late).toHaveBeenCalledOnce()
    cleanup()
    expect(askerOf('ext.github.prs')).toBeNull()
    port.close()
  })
})

describe('an extension’s requests and secrets', () => {
  const networked = () =>
    extension({
      manifest: {
        ...extension().manifest!,
        permissions: { hosts: ['api.example.com'] },
        secrets: { token: { title: 'API token', header: 'Authorization', prefix: 'Bearer ', hosts: ['api.example.com'] } },
      },
    })

  async function renderNetworked(routes: Record<string, unknown>) {
    syncPanels([networked()])
    const h = await renderPanel(
      <>
        <ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={noDock} params={{}} />
        <ExtensionPrompts />
      </>,
      { routes },
    )
    h.event('extensions', { dir: '/x', extensions: [networked()] })
    return h
  }

  const calls = (h: PanelHarness) => h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/call').map(([, init]) => JSON.parse(String(init?.body)))

  it('send a change only once the user confirmed it in the app’s dialog', async () => {
    const h = await renderNetworked({
      'POST /app/extensions/call': (body: { confirmed?: boolean }) => (body.confirmed ? { result: { status: 201, url: 'https://api.example.com/x', headers: {}, body: '{}' } } : { page: true }),
    })
    const { call } = connect()
    // A frame's own "confirmed" stays inside its params: the page alone says the user confirmed.
    const params = { url: 'https://api.example.com/x\u200b', method: 'POST', body: '{"a":1}\u202e', secret: 'token', confirmed: true }
    const sending = call('net.fetch', params)
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Send this request?')
    expect(dialog).toHaveTextContent('GitHub asks to send it, with your secret API token')
    expect(dialog).toHaveTextContent('POST https://api.example.com/xU+200B') // a letter that does not show has its number
    expect(dialog).toHaveTextContent('{"a":1}<U+202E>')
    expect(calls(h)).toEqual([{ key: 'user:github', project: '', method: 'net.fetch', params }])
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await sending).result).toEqual({ status: 201, url: 'https://api.example.com/x', headers: {}, body: '{}' })
    expect(calls(h)[1]).toEqual({ key: 'user:github', project: '', method: 'net.fetch', params, confirmed: true })

    const again = call('net.fetch', { ...params, method: 'DELETE' })
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((await again).error?.data.kind).toBe('cancelled')
    expect(calls(h)).toHaveLength(3)
  })

  it('let the user type a secret in a box the app owns, and tell the frame only that it is kept', async () => {
    const h = await renderNetworked({
      'POST /app/extensions/call': { page: true },
      'POST /app/extensions/secret': { key: 'user:github', secrets_set: ['token'] },
    })
    const { call } = connect()
    expect((await call('secrets.ask', { name: 'token' })).error?.data.kind).toBe('permission') // no click
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    ;(screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement).focus()
    const asking = call('secrets.ask', { name: 'token' })
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Type in API token')
    expect(dialog).toHaveTextContent('only in the Authorization header to api.example.com. The extension never sees it.')
    fireEvent.change(screen.getByLabelText('API token'), { target: { value: 's3cr3t' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    expect((await asking).result).toEqual({ set: true })
    const kept = h.fetch.mock.calls.filter(([path]) => path === '/app/extensions/secret').map(([, init]) => JSON.parse(String(init?.body)))
    expect(kept).toEqual([{ key: 'user:github', project: '', name: 'token', value: 's3cr3t' }])
    expect(JSON.stringify(calls(h))).not.toContain('s3cr3t')
  })

  it('type no line in a terminal that has a letter which does not show there', async () => {
    const h = await renderNetworked({
      'POST /app/extensions/call': { page: true },
      'POST /app/terminals': { id: 't1', title: 'gh', state: 'running' },
    })
    const { call } = connect()
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: true, hasBeenActive: true }, configurable: true })
    onTestFinished(() => {
      delete (navigator as { userActivation?: unknown }).userActivation
    })
    ;(screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement).focus()
    const { error } = await call('terminal.open', { line: 'gh pr merge 12\u200b3' })
    expect(error).toMatchObject({ data: { kind: 'invalid' }, message: expect.stringContaining('U+200B') })
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/terminals')).toHaveLength(0)
    expect((await call('terminal.open', { line: 'gh pr merge 123' })).result).toEqual({ id: 't1' })
  })
})
