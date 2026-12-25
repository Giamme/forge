import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Toaster } from '@/components/ui/toast'
import { CLOSE_NOTICED_KEY, setAsked, useAsked } from './quit'
import { WindowControls as Controls } from '@/workbench/WindowControls'
import { desktop, droppedPaths, edgeAt, hearWindow, inDesktop, saysPaths, showPlace, tellWindow, titleBar, watchDesktop, windowCommand } from './desktop'
import { inAppWindow, watchOutsideLinks } from './outside'
import { applyTheme } from '@/theme/theme'
import tokens from '@/theme/tokens.json'
import { FakeWebSocket, fakeSocket, Providers } from '@/test/fakes'
import { systemMode } from '@/test/system-mode'
import { PrefsStore } from './prefs'
import { saveDownload, saveText } from './save'

// The close key reads a setting (the first close says the app keeps running), so the buttons need one.
function WindowControls({ children }: { children?: ReactNode }) {
  const [around] = useState(() => ({ socket: fakeSocket(), prefs: new PrefsStore(() => Promise.resolve()) }))
  return (
    <Providers {...around}>
      {children}
      <Controls />
    </Providers>
  )
}

const post = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ name: 'layout.json', path: '~/Downloads/layout.json' })))
const get = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({}))) // the settings
vi.mock('./api', () => ({ api: { post, get } }))

let sent: string[] = []
let stop: (() => void) | null = null

// open puts the page in the desktop window of os: the bridge Wails puts in each page, then the page's
// own watch.
function open(os: string) {
  window._wails = { invoke: (message: string) => sent.push(message), environment: { OS: os } }
  stop = watchDesktop()
}

beforeEach(() => {
  sent = []
  post.mockClear()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  document.body.innerHTML = `<header data-window-drag><span id="bar">Forge</span><button id="tab">Run</button></header><main id="main"><input id="field"></main>`
})

afterEach(() => {
  cleanup() // before the body is emptied, where the window's buttons stand
  stop?.()
  stop = null
  delete window._wails
  document.body.innerHTML = ''
})

const at = (id: string) => document.getElementById(id)!
function mouse(type: string, target: Element, init: MouseEventInit & { detail?: number } = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init })
  target.dispatchEvent(event)
  return event
}

describe('the desktop window', () => {
  it('is not there in a browser', () => {
    stop = watchDesktop()
    expect(inDesktop()).toBe(false)
    expect(document.documentElement.dataset.desktop).toBeUndefined()
  })

  it('is found when the bridge is there, and told the page is ready', () => {
    open('linux')
    expect(desktop()).toEqual({ os: 'linux', maximised: false, fullscreen: false })
    expect(document.documentElement.dataset.desktop).toBe('linux')
    expect(sent).toEqual(['wails:event:emit:forge:window:ready'])
    expect(inAppWindow()).toBe(true)
  })

  it('is found when the bridge comes after the page', () => {
    stop = watchDesktop()
    window._wails = { invoke: (message: string) => sent.push(message), environment: { OS: 'windows' } }
    window.dispatchEvent(new Event('wails:runtime-config-ready'))
    expect(desktop()?.os).toBe('windows')
  })

  it('is told the colour of the page, and once more when the theme has changed', async () => {
    vi.useFakeTimers()
    const root = document.documentElement
    const [desk, sheet, key] = ['desk', 'module', 'key'].map((name) => tokens.color.tokens.find((token) => token.name === name)!.value)
    // change is one of the theme: the page's colour, and the attribute that says so.
    const change = async (colour: string, rev: string) => {
      document.body.style.backgroundColor = colour
      root.dataset.paletteRev = rev
      await act(async () => {})
    }
    try {
      document.body.style.backgroundColor = desk.dark
      open('linux')
      expect(sent).toEqual([`forge:ground:${desk.dark}:system`, 'wails:event:emit:forge:window:ready'])
      sent = []
      applyTheme('light')
      await change(sheet.light, '1')
      await change(desk.light, '2') // slid on: only the last colour is told
      expect(sent).toEqual([])
      vi.advanceTimersByTime(200)
      expect(sent).toEqual([`forge:ground:${desk.light}`])
      await change(desk.light, '3') // another change of the theme, and the same ground
      vi.advanceTimersByTime(200)
      expect(sent).toHaveLength(1)
      await change(key.dark, '4')
      stop?.()
      vi.advanceTimersByTime(200)
      expect(sent).toHaveLength(1)
    } finally {
      vi.useRealTimers()
      applyTheme('system')
      delete root.dataset.paletteRev
      document.body.removeAttribute('style')
    }
  })

  // Until the window hears it, the page finds the system as light or as dark as the theme was.
  it('is told at once that the page goes with the system', async () => {
    vi.useFakeTimers()
    const desk = tokens.color.tokens.find((token) => token.name === 'desk')!.value
    const turn = systemMode('dark')
    try {
      document.body.style.backgroundColor = desk.dark
      applyTheme('dark')
      open('darwin')
      expect(sent[0]).toBe(`forge:ground:${desk.dark}`)
      sent = []
      await act(async () => applyTheme('system'))
      expect(sent).toEqual([`forge:ground:${desk.dark}:system`])
      document.body.style.backgroundColor = desk.light
      turn('light') // as the window lets go of the theme's side
      expect(sent).toHaveLength(1)
      vi.advanceTimersByTime(200)
      expect(sent[1]).toBe(`forge:ground:${desk.light}:system`)
      document.documentElement.dataset.theme = 'dark' // the theme's editor shows the other side
      document.body.style.backgroundColor = desk.dark
      await act(async () => {})
      vi.advanceTimersByTime(200)
      expect(sent[2]).toBe(`forge:ground:${desk.dark}:system`)
    } finally {
      vi.useRealTimers()
      applyTheme('system')
      document.body.removeAttribute('style')
    }
  })

  it('hears whether the window can start the app, and why it did not', () => {
    open('darwin')
    window.__forgeWindowState!({ fullscreen: true, canStart: true })
    expect(desktop()).toMatchObject({ os: 'darwin', fullscreen: true, maximised: false, canStart: true })
    expect(desktop()!.notStarted).toBeUndefined()
    window.__forgeWindowState!({ canStart: true, notStarted: 'forge was not found' })
    expect(desktop()).toMatchObject({ fullscreen: false, notStarted: 'forge was not found' })
  })

  it('says on the page that another window is in front, for its title bar', () => {
    open('linux')
    const { dataset } = document.documentElement
    window.__forgeWindowState!({ behind: true })
    expect(dataset.windowBehind).toBe('')
    window.__forgeWindowState!({})
    expect(dataset.windowBehind).toBeUndefined()
    window.__forgeWindowState!({ behind: true })
    stop?.()
    expect(dataset.windowBehind).toBeUndefined()
  })

  it('passes on what the window asks, and says what becomes of the program', () => {
    open('darwin')
    const heard = vi.fn()
    const quiet = hearWindow(heard)
    window.__forgeCommand!({ kind: 'quit' })
    expect(heard).toHaveBeenCalledExactlyOnceWith({ kind: 'quit' })
    quiet()
    window.__forgeCommand!({ kind: 'quit' })
    expect(heard).toHaveBeenCalledTimes(1)
    sent = []
    tellWindow('took')
    expect(sent).toEqual(['forge:took'])
    stop?.()
    stop = null
    expect(window.__forgeCommand).toBeUndefined()
    tellWindow('quit') // a browser
    expect(sent).toHaveLength(1)
  })

  it('hands two fingers that pinch, where the web view says nothing of them, to what lies under the pointer', () => {
    open('linux')
    const heard = vi.fn()
    const quiet = hearWindow(heard)
    const canvas = document.body.appendChild(document.createElement('canvas'))
    const turned = vi.fn()
    canvas.addEventListener('wheel', ({ ctrlKey, deltaY }) => turned(ctrlKey, Math.exp(-deltaY / 100)))
    document.elementFromPoint = (x, y) => (x === innerWidth / 4 && y === innerHeight / 2 ? canvas : null)
    window.__forgeCommand!({ kind: 'pinch', times: 1.5, x: 0.25, y: 0.5 })
    expect(turned).toHaveBeenCalledExactlyOnceWith(true, expect.closeTo(1.5))
    window.__forgeCommand!({ kind: 'pinch' }) // a window that says no more
    expect(turned).toHaveBeenCalledTimes(1)
    expect(heard).not.toHaveBeenCalled()
    quiet()
    canvas.remove()
    Reflect.deleteProperty(document, 'elementFromPoint')
  })

  it('says where dropped files are, which the page asks with the key that no extension has', async () => {
    expect(saysPaths()).toBe(false) // a browser
    open('darwin')
    expect(saysPaths()).toBe(false)
    window.__forgeWindowState!({ key: 'KEY7' })
    expect(saysPaths()).toBe(true)
    const heard = vi.fn()
    const quiet = hearWindow(heard)
    sent = []
    const paths = droppedPaths([])
    const [, number] = /^forge:files:KEY7:(\d+)$/.exec(sent[0])!
    window.__forgeCommand!({ kind: 'files', id: '1', paths: ['/not/asked'] })
    window.__forgeCommand!({ kind: 'files', id: number, paths: ['/home/me/a b.txt'] })
    expect(await paths).toEqual(['/home/me/a b.txt'])
    expect(heard).not.toHaveBeenCalled()
    quiet()
  })

  it('has them asked on Windows by giving the files away, and gives up on a window that says nothing', async () => {
    const given: [message: string, files: File[]][] = []
    vi.stubGlobal('chrome', { webview: { postMessageWithAdditionalObjects: (...what: (typeof given)[number]) => given.push(what) } })
    vi.useFakeTimers()
    try {
      open('windows')
      expect(saysPaths()).toBe(true)
      const file = new File(['x'], 'a.txt')
      const paths = droppedPaths([file])
      const [[message, files]] = given
      expect(files).toEqual([file])
      window._wails!.handlePlatformFileDrop!([String.raw`C:\a.txt`], Number(/^file:drop:(\d+):0$/.exec(message)![1]))
      expect(await paths).toEqual([String.raw`C:\a.txt`])
      const none = expect(droppedPaths([file])).rejects.toThrow('did not answer')
      vi.advanceTimersByTime(3000)
      await none
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  // On Linux the window takes the press itself, and has words of its own for what becomes of it.
  it.each([['linux', 'wails:event:emit:forge:window:move'], ['windows', 'wails:drag'], ['darwin', 'wails:drag']])('moves the window from the title bar on the first move with the button held, not on a click: %s', (os, word) => {
    open(os)
    sent = []
    mouse('mousedown', at('bar'))
    mouse('mouseup', at('bar'))
    mouse('click', at('bar'))
    expect(sent).toEqual([])
    mouse('mousedown', at('bar'), { clientX: 300, clientY: 20 })
    mouse('mousemove', at('bar'), { clientX: 310, clientY: 22, buttons: 1 })
    expect(sent).toEqual([word])
    // the click that ends the move is not a click on what is under it
    expect(mouse('click', at('bar')).defaultPrevented).toBe(true)
  })

  it('moves it from there while a question lies over the page, which stays as it is, with the keyboard in it', () => {
    open('linux')
    document.body.insertAdjacentHTML('beforeend', '<div id="scrim" data-scrim><div id="box"><input id="answer"></div></div>')
    document.querySelector('header')!.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 40)
    const pressed = vi.fn()
    document.addEventListener('click', pressed)
    const drag = (id: string, y: number) => {
      sent = []
      at('answer').focus()
      mouse('mousedown', at(id), { clientX: 300, clientY: y })
      at('answer').blur() // as a browser has it after a press beside the field
      mouse('mousemove', at(id), { clientX: 310, clientY: y + 2, buttons: 1 })
      mouse('mouseup', at(id))
      return sent
    }
    expect(drag('scrim', 20)).toEqual(['wails:event:emit:forge:window:move'])
    expect(at('answer')).toHaveFocus()
    // Below the title bar, and on the question where it reaches over it.
    expect(drag('scrim', 300)).toEqual([])
    expect(at('answer')).not.toHaveFocus()
    expect(drag('box', 20)).toEqual([])
    // A press without a move is one on what lies there; the click that ends a move is not.
    mouse('click', at('scrim'), { clientX: 300, clientY: 20 })
    expect(pressed).toHaveBeenCalledTimes(1)
    mouse('mousedown', at('scrim'), { clientX: 300, clientY: 20 })
    mouse('mousemove', at('scrim'), { clientX: 310, clientY: 22, buttons: 1 })
    mouse('click', at('scrim'))
    expect(pressed).toHaveBeenCalledTimes(1)
    document.removeEventListener('click', pressed)
  })

  it('leaves what takes a click in the title bar alone, and the rest of the page', () => {
    open('linux')
    sent = []
    const on = (id: string) => titleBar({ target: at(id), clientX: 300, clientY: 20 })
    expect(on('bar')).toBe(true)
    expect(on('tab')).toBe(false)
    expect(on('main')).toBe(false)
    mouse('mousedown', at('tab'), { clientX: 300, clientY: 20 })
    mouse('mousemove', at('tab'), { clientX: 320, clientY: 20, buttons: 1 })
    mouse('mousedown', at('main'), { clientX: 300, clientY: 300 })
    mouse('mousemove', at('main'), { clientX: 320, clientY: 300, buttons: 1 })
    expect(sent).toEqual([])
  })

  it.each([['windows', 'wails:resize:se-resize'], ['linux', 'wails:event:emit:forge:window:resize:se']])('resizes from its edges and corners: %s', (os, word) => {
    expect(edgeAt(600, 2, 1200, 800)).toBe('n')
    expect(edgeAt(1198, 400, 1200, 800)).toBe('e')
    expect(edgeAt(1199, 799, 1200, 800)).toBe('se')
    expect(edgeAt(10, 2, 1200, 800)).toBe('nw')
    expect(edgeAt(600, 400, 1200, 800)).toBeNull()
    open(os)
    sent = []
    mouse('mousemove', at('main'), { clientX: 1199, clientY: 799 })
    expect(document.documentElement.dataset.windowEdge).toBe('se')
    mouse('mousedown', at('main'), { clientX: 1199, clientY: 799 })
    mouse('mousemove', at('main'), { clientX: 1210, clientY: 810, buttons: 1 })
    expect(sent).toEqual([word])
  })

  it('has no edges when maximised, nor where the desktop draws one beside the window, nor on macOS', () => {
    open('linux')
    for (const state of [{ maximised: true }, { framed: true }]) {
      act(() => window.__forgeWindowState?.(state))
      expect(desktop()).toMatchObject(state)
      mouse('mousemove', at('main'), { clientX: 1199, clientY: 799 })
      expect(document.documentElement.dataset.windowEdge).toBeUndefined()
    }
    stop?.()
    open('darwin')
    mouse('mousemove', at('main'), { clientX: 1199, clientY: 799 })
    expect(document.documentElement.dataset.windowEdge).toBeUndefined()
  })

  it('maximises on a double click of the title bar; macOS does what its setting says', () => {
    open('linux')
    sent = []
    mouse('dblclick', at('bar'))
    mouse('dblclick', at('tab'))
    expect(sent).toEqual(['wails:event:emit:forge:window:maximise'])
    stop?.()
    open('darwin')
    sent = []
    mouse('dblclick', at('bar'))
    expect(sent).toEqual(['wails:drag:doubleclick'])
  })

  it("keeps the webview's own menu to text", () => {
    open('linux')
    expect(mouse('contextmenu', at('main')).defaultPrevented).toBe(true)
    expect(mouse('contextmenu', at('field')).defaultPrevented).toBe(false)
  })

  it.each([['windows', ['wails:event:emit:forge:window:menu']], ['linux', ['wails:event:emit:forge:window:menu']], ['darwin', []]])('asks for the menu of the window with a right click on the title bar: %s', (os, asked) => {
    open(os)
    sent = []
    for (const id of ['bar', 'tab', 'main']) mouse('contextmenu', at(id), { button: 2 })
    expect(sent).toEqual(asked)
  })

  it('sends its buttons to the window', () => {
    open('windows')
    sent = []
    windowCommand('close')
    expect(sent).toEqual(['wails:event:emit:forge:window:close'])
  })
})

describe("the window's buttons", () => {
  it('are drawn on Linux and Windows, with Restore on a maximised window', async () => {
    open('windows')
    render(<WindowControls />)
    expect(screen.getByRole('group', { name: 'Window' })).toBeTruthy()
    sent = []
    await userEvent.click(screen.getByRole('button', { name: 'Minimise' }))
    expect(sent).toContain('wails:event:emit:forge:window:minimise')
    act(() => window.__forgeWindowState?.({ maximised: true, fullscreen: false }))
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy()
  })

  it('are left to macOS, and to a browser', () => {
    render(<WindowControls />)
    expect(screen.queryByRole('group', { name: 'Window' })).toBeNull()
    act(() => open('darwin'))
    expect(screen.queryByRole('group', { name: 'Window' })).toBeNull()
  })

  it('stay in reach over a dialog, which a press on them neither closes nor takes the keyboard from', async () => {
    open('linux')
    const changed = vi.fn()
    render(
      <WindowControls>
        <Dialog open onOpenChange={changed}>
          <DialogContent>
            <DialogTitle>Find</DialogTitle>
            <input aria-label="What" />
          </DialogContent>
        </Dialog>
      </WindowControls>,
    )
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'What' })).toHaveFocus())
    sent = []
    // Behind a dialog nothing has a role; these are not behind it, for the eye and the hand.
    await userEvent.click(screen.getByRole('button', { name: 'Maximise', hidden: true }))
    expect(sent).toEqual(['wails:event:emit:forge:window:maximise'])
    expect(changed).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'What' })).toHaveFocus()
  })

  it('say with the first close that the app keeps running, unless nobody knows', async () => {
    open('linux')
    function Said() {
      return <output>{useAsked() ?? 'nothing'}</output>
    }
    // close presses Close, and says what came of it.
    const close = async (settings: Promise<unknown>, connected: boolean) => {
      get.mockReturnValueOnce(settings)
      render(
        <WindowControls>
          <Said />
        </WindowControls>,
      )
      await act(async () => connected && FakeWebSocket.last().open())
      sent = []
      await userEvent.click(screen.getByRole('button', { name: 'Close' }))
      const came = [screen.getByRole('status').textContent, ...sent]
      act(() => setAsked(null))
      cleanup()
      return came
    }
    const closed = 'wails:event:emit:forge:window:close'
    expect(await close(Promise.resolve({}), true)).toEqual(['close'])
    expect(await close(Promise.resolve({ [CLOSE_NOTICED_KEY]: true }), true)).toEqual(['nothing', closed])
    expect(await close(new Promise(() => {}), true)).toEqual(['nothing', closed]) // its settings are still on their way
    expect(await close(Promise.resolve({}), false)).toEqual(['nothing', closed]) // the app does not answer
  })
})

describe('in the desktop window', () => {
  it('a link to another site opens in the user’s browser', () => {
    open('linux')
    const unwatch = watchOutsideLinks()
    document.body.insertAdjacentHTML('beforeend', '<a id="out" href="https://example.com/docs">docs</a><a id="file" href="https://example.com/x.zip" download>x</a>')
    const followed = mouse('click', at('out'))
    expect(followed.defaultPrevented).toBe(true)
    expect(post).toHaveBeenCalledWith('/app/open-url', { url: 'https://example.com/docs' })
    post.mockClear()
    // (jsdom follows no link: the test stops the one the app leaves to the webview)
    const stay = (event: Event) => event.preventDefault()
    window.addEventListener('click', stay)
    mouse('click', at('file'))
    window.removeEventListener('click', stay)
    expect(post).not.toHaveBeenCalled()
    unwatch()
  })

  it('a link of the app’s own that is pressed as for a new tab goes there in the one window', () => {
    open('windows')
    const unwatch = watchOutsideLinks()
    document.body.insertAdjacentHTML('beforeend', '<a id="own" href="#/runs">Runs</a>')
    for (const [type, init] of [['auxclick', { button: 1 }], ['click', { ctrlKey: true }], ['click', { shiftKey: true }]] as const) {
      window.location.hash = '#/home'
      expect(mouse(type, at('own'), init).defaultPrevented).toBe(true)
      expect(window.location.hash).toBe('#/runs')
    }
    window.location.hash = ''
    unwatch()
  })

  it('files are saved by the app, in Downloads', async () => {
    open('linux')
    post.mockResolvedValue({ name: 'layout.json', path: '~/Downloads/layout.json' })
    expect(await saveText('layout.json', '{}')).toBe('~/Downloads/layout.json')
    expect(post).toHaveBeenCalledWith('/app/save-file', { name: 'layout.json', text: '{}' })
    expect(await saveDownload('/api/runs/0123456789ab/export')).toBe(true)
    expect(post).toHaveBeenCalledWith('/app/save-file', { from: '/api/runs/0123456789ab/export' })
    post.mockRejectedValue(new Error('the disk is full'))
    expect(await saveDownload('/api/runs/0123456789ab/export')).toBe(false)
  })

  it('one that is saved can be shown where it lies, and what does not show is said', async () => {
    render(<Toaster />)
    open('darwin')
    act(() => window.__forgeWindowState?.({ folders: true, key: 'KEY7' }))
    post.mockResolvedValue({ name: 'layout.json', path: '~/Downloads/layout.json' })
    await act(async () => void (await saveText('layout.json', '{}')))
    sent = []
    await userEvent.click(await screen.findByRole('button', { name: 'Show in Finder' }))
    const [word] = sent.filter((message) => message.startsWith('forge:show:'))
    const id = /^forge:show:KEY7:(\d+):~\/Downloads\/layout\.json$/.exec(word ?? '')?.[1]
    expect(id).toBeTruthy()
    await act(async () => window.__forgeCommand?.({ kind: 'shown', id, why: 'gone' }))
    expect(await screen.findByText('Nothing is there')).toBeVisible()
  })

  it('the window says when a file shows, and when nobody shows it', async () => {
    open('linux')
    act(() => window.__forgeWindowState?.({ folders: true, key: 'KEY7' }))
    const answers = async (why?: string) => {
      const shown = showPlace('~/code/shop')
      window.__forgeCommand?.({ kind: 'shown', id: sent.at(-1)!.split(':')[3], why })
      return shown
    }
    expect(await answers()).toBeNull()
    expect(await answers('gone')).toBe('gone')
    expect(await answers('none')).toBe('none')
  })
})
