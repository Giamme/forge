import { fireEvent } from '@testing-library/react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { heedMenuKey } from './menu-key'
import { heedPresses } from './pressed'

let asked: string[] = []

// drawnBy is what draws the page: WebKit on a Mac or on Linux, or another browser.
function drawnBy(vendor: 'WebKit' | 'Google Inc.', platform: 'MacIntel' | 'Linux x86_64' | 'Win32') {
  vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor === 'WebKit' ? 'Apple Computer, Inc.' : vendor)
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
  document.body.innerHTML =
    '<div id="list" tabindex="0"><p id="row">A row</p></div><p id="below">Below it</p><input id="field"><div class="xterm"><textarea id="terminal"></textarea></div>'
  const stops = [heedPresses(window), heedMenuKey(window)]
  onTestFinished(() => stops.forEach((stop) => stop()))
}

beforeEach(() => {
  asked = []
  const hear = (event: MouseEvent) => asked.push((event.target as Element).id)
  document.addEventListener('contextmenu', hear)
  onTestFinished(() => {
    document.removeEventListener('contextmenu', hear)
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })
})

const at = (id: string) => document.getElementById(id)!
const RETURN = { key: 'Enter', ctrlKey: true }

describe('the menu key in the app’s own window on Linux, where the web view says nothing of it', () => {
  beforeEach(() => drawnBy('WebKit', 'Linux x86_64'))

  it('opens the menu of what has the keyboard', () => {
    at('list').focus()
    fireEvent.keyDown(at('list'), { key: 'F10', shiftKey: true })
    fireEvent.keyDown(at('list'), { key: 'ContextMenu' })
    fireEvent.keyDown(at('list'), { key: 'ContextMenu', repeat: true }) // it is held
    fireEvent.keyDown(at('list'), { key: 'F10' })
    expect(asked).toEqual(['list', 'list'])
  })

  it('is left to who takes it, as a terminal does', () => {
    at('list').focus()
    at('list').addEventListener('keydown', (event) => event.preventDefault())
    fireEvent.keyDown(at('list'), { key: 'F10', shiftKey: true })
    expect(asked).toEqual([])
  })

  it('is not Control Return, which is Return there', () => {
    at('list').focus()
    expect(fireEvent.keyDown(at('list'), RETURN)).toBe(true)
    expect(asked).toEqual([])
  })
})

it.each(['MacIntel', 'Linux x86_64', 'Win32'] as const)('asks nobody a second time where the browser does (%s)', (platform) => {
  drawnBy('Google Inc.', platform)
  at('list').focus()
  fireEvent.keyDown(at('list'), { key: 'ContextMenu' })
  expect(asked).toEqual([])
})

describe('the same on a Mac', () => {
  beforeEach(() => {
    drawnBy('WebKit', 'MacIntel')
    at('list').focus()
  })

  it('is told to what has the keyboard, where WebKit tells what lies at its corner', () => {
    fireEvent.keyDown(at('list'), { key: 'Control' })
    expect(fireEvent.contextMenu(at('row'), { button: 2 })).toBe(false)
    expect(fireEvent.contextMenu(at('below'), { button: 2 })).toBe(false)
    expect(asked).toEqual(['list', 'list'])
  })

  it('leaves a right press, and a field, where they are', () => {
    fireEvent.pointerDown(at('row'))
    expect(fireEvent.contextMenu(at('row'), { button: 2 })).toBe(true)
    at('field').focus()
    fireEvent.keyDown(at('field'), { key: 'Control' })
    expect(fireEvent.contextMenu(at('field'), { button: 2 })).toBe(true)
    expect(asked).toEqual(['row', 'field'])
  })

  it('is Control Return, which nobody hears as Return', () => {
    const opened = vi.fn()
    at('list').addEventListener('keydown', ({ key }) => key === 'Enter' && opened())
    expect(fireEvent.keyDown(at('list'), RETURN)).toBe(false)
    expect(fireEvent.keyDown(at('list'), { ...RETURN, repeat: true })).toBe(false)
    expect(asked).toEqual(['list'])
    expect(opened).not.toHaveBeenCalled()
    // Return with nothing or with something else is as it was.
    fireEvent.keyDown(at('list'), { key: 'Enter' })
    fireEvent.keyDown(at('list'), { ...RETURN, shiftKey: true })
    expect(opened).toHaveBeenCalledTimes(2)
  })

  it('leaves Control Return in a text to the system, and in a terminal to its program', () => {
    const sent = vi.fn()
    for (const id of ['field', 'terminal']) {
      at(id).addEventListener('keydown', () => sent(id))
      at(id).focus()
      expect(fireEvent.keyDown(at(id), RETURN)).toBe(true)
    }
    expect(sent.mock.calls).toEqual([['terminal']])
    expect(asked).toEqual([])
  })

  it('comes as the menu key to a list that hears the key itself, as those of the extensions do', () => {
    const heard: string[] = []
    at('list').addEventListener('keydown', (event) => {
      heard.push(event.key)
      event.preventDefault()
    })
    fireEvent.keyDown(at('list'), RETURN)
    fireEvent.contextMenu(at('row'), { button: 2 })
    expect(heard).toEqual(['ContextMenu', 'ContextMenu'])
    expect(asked).toEqual([])
  })

  it('finds what has the keyboard in a shadow root', () => {
    const inner = at('below').attachShadow({ mode: 'open' })
    inner.innerHTML = '<button id="key">A key</button>'
    const key = inner.querySelector('button')!
    key.addEventListener('contextmenu', () => asked.push('in the shadow'))
    key.focus()
    fireEvent.keyDown(key, RETURN)
    expect(asked).toEqual(['in the shadow', 'below'])
  })
})
