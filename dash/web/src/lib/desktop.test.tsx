import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WindowControls as Controls } from '@/workbench/WindowControls'
import { desktop, edgeAt, inDesktop, titleBar, watchDesktop, windowCommand } from './desktop'
import { inAppWindow, watchOutsideLinks } from './outside'
import { fakeSocket, Providers } from '@/test/fakes'
import { PrefsStore } from './prefs'
import { saveDownload, saveText } from './save'

// The close key reads a setting (the first close says the app keeps running), so the buttons need one.
function WindowControls() {
  return (
    <Providers socket={fakeSocket()} prefs={new PrefsStore(() => Promise.resolve())}>
      <Controls />
    </Providers>
  )
}

const post = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ name: 'layout.json', path: '~/Downloads/layout.json' })))
vi.mock('./api', () => ({ api: { post, get: async () => ({}) } }))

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
    // change is one of the theme: the page's colour, and the attribute that says so.
    const change = async (colour: string, rev: string) => {
      document.body.style.backgroundColor = colour
      root.dataset.paletteRev = rev
      await act(async () => {})
    }
    try {
      document.body.style.backgroundColor = '#090c0b'
      open('linux')
      expect(sent).toEqual(['forge:ground:#090c0b:system', 'wails:event:emit:forge:window:ready'])
      sent = []
      root.dataset.theme = 'light'
      await change('#eeeeee', '1')
      await change('hsl(120, 10%, 93%)', '2') // slid on: only the last colour is told
      expect(sent).toEqual([])
      vi.advanceTimersByTime(200)
      expect(sent).toEqual(['forge:ground:#ebefeb'])
      await change('hsl(120, 10%, 93%)', '3') // another change of the theme, and the same ground
      vi.advanceTimersByTime(200)
      expect(sent).toHaveLength(1)
      await change('#112233', '4')
      stop?.()
      vi.advanceTimersByTime(200)
      expect(sent).toHaveLength(1)
    } finally {
      vi.useRealTimers()
      delete root.dataset.theme
      delete root.dataset.paletteRev
      document.body.removeAttribute('style')
    }
  })

  it('moves the window from the title bar on the first move with the button held, not on a click', () => {
    open('linux')
    sent = []
    mouse('mousedown', at('bar'))
    mouse('mouseup', at('bar'))
    mouse('click', at('bar'))
    expect(sent).toEqual([])
    mouse('mousedown', at('bar'), { clientX: 300, clientY: 20 })
    mouse('mousemove', at('bar'), { clientX: 310, clientY: 22, buttons: 1 })
    expect(sent).toEqual(['wails:drag'])
    // the click that ends the move is not a click on what is under it
    expect(mouse('click', at('bar')).defaultPrevented).toBe(true)
  })

  it('leaves what takes a click in the title bar alone, and the rest of the page', () => {
    open('linux')
    sent = []
    expect(titleBar(at('bar'))).toBe(true)
    expect(titleBar(at('tab'))).toBe(false)
    expect(titleBar(at('main'))).toBe(false)
    mouse('mousedown', at('tab'), { clientX: 300, clientY: 20 })
    mouse('mousemove', at('tab'), { clientX: 320, clientY: 20, buttons: 1 })
    mouse('mousedown', at('main'), { clientX: 300, clientY: 300 })
    mouse('mousemove', at('main'), { clientX: 320, clientY: 300, buttons: 1 })
    expect(sent).toEqual([])
  })

  it('resizes from its edges and corners on Linux and Windows', () => {
    expect(edgeAt(600, 2, 1200, 800)).toBe('n')
    expect(edgeAt(1198, 400, 1200, 800)).toBe('e')
    expect(edgeAt(1199, 799, 1200, 800)).toBe('se')
    expect(edgeAt(10, 2, 1200, 800)).toBe('nw')
    expect(edgeAt(600, 400, 1200, 800)).toBeNull()
    open('windows')
    sent = []
    mouse('mousemove', at('main'), { clientX: 1199, clientY: 799 })
    expect(document.documentElement.dataset.windowEdge).toBe('se')
    mouse('mousedown', at('main'), { clientX: 1199, clientY: 799 })
    mouse('mousemove', at('main'), { clientX: 1210, clientY: 810, buttons: 1 })
    expect(sent).toEqual(['wails:resize:se-resize'])
  })

  it('has no edges when maximised, nor on macOS', () => {
    open('linux')
    act(() => window.__forgeWindowState?.({ maximised: true, fullscreen: false }))
    expect(desktop()?.maximised).toBe(true)
    mouse('mousemove', at('main'), { clientX: 1199, clientY: 799 })
    expect(document.documentElement.dataset.windowEdge).toBeUndefined()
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
    const { container } = render(<WindowControls />)
    expect(container.innerHTML).toBe('')
    open('darwin')
    const mac = render(<WindowControls />)
    expect(mac.container.innerHTML).toBe('')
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

  it('files are saved by the app, in Downloads', () => {
    open('linux')
    saveText('layout.json', '{}')
    expect(post).toHaveBeenCalledWith('/app/save-file', { name: 'layout.json', text: '{}' })
    expect(saveDownload('/api/runs/0123456789ab/export')).toBe(true)
    expect(post).toHaveBeenCalledWith('/app/save-file', { from: '/api/runs/0123456789ab/export' })
  })

  it('a browser downloads them itself', () => {
    expect(saveDownload('/api/runs/0123456789ab/export')).toBe(false)
  })
})
