// An extension's frame (#361): sandboxed, framed from its key's address, told its hello over a port of
// its own when its kit asks, and deaf to every other window message.
import { act, render, screen } from '@testing-library/react'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { panelsOf, syncPanels, type Extension } from '@/lib/extensions'
import { ExtensionPanel } from './ExtensionPanel'
import { PANELS } from './panels'
import { registry } from './registry'

afterEach(() => {
  syncPanels([])
  registry.clear()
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
    },
    ...over,
  }
}

function fakeApi(id: string) {
  let renderer = 'onlyWhenVisible'
  return {
    id,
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

describe('the extensions’ panels', () => {
  it('are in the registry only while their extension is on', () => {
    expect(panelsOf(extension({ state: 'consent', frame: undefined }))).toEqual([])
    expect(panelsOf(extension({ state: 'changed' }))).toEqual([])
    syncPanels([extension()])
    expect(registry.get('ext.github.prs')).toMatchObject({ src: '/ext/github/KEY/prs.html', home: 'right', rail: true, icon: 'branch', extensionName: 'GitHub' })
    expect(registry.get('ext.github.issues')).toMatchObject({ src: '/ext/github/KEY/pages/issues.html', home: 'center', icon: 'blocks' })
    syncPanels([extension({ state: 'off', frame: undefined })])
    expect(registry.get('ext.github.prs')).toBeUndefined()
    expect(registry.panels()).toEqual(PANELS)
  })
})

describe('an extension’s frame', () => {
  it('is sandboxed, from its key’s address, and kept in one place', () => {
    syncPanels([extension()])
    const api = fakeApi('ext.github.prs')
    render(<ExtensionPanel api={api} containerApi={undefined as never} params={{}} />)
    const frame = screen.getByTitle('Pull requests, GitHub') as HTMLIFrameElement
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.getAttribute('allow')).toBe('')
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('src')).toBe('/ext/github/KEY/prs.html')
    expect(api.setRenderer).toHaveBeenCalledWith('always')
  })

  it('gets its hello and a port when its kit asks, and nothing for anyone else', () => {
    syncPanels([extension()])
    render(<ExtensionPanel api={fakeApi('ext.github.prs')} containerApi={undefined as never} params={{}} />)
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
    expect(hello).toEqual({ jsonrpc: '2.0', method: 'hello', params: { version: 1, extension: 'github', panel: 'prs', nonce: 'abc' } })
    expect(JSON.stringify(hello)).not.toMatch(/KEY|token/i)
    expect(origin).toBe('*')
    expect(transfer).toHaveLength(1)
    // A new page (a reload, a move to another window) asks with a new name and gets a new port.
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { forge: 'ready', nonce: 'def' }, source: target })))
    expect(posted).toHaveBeenCalledTimes(2)
    ;(posted.mock.calls[1] as unknown as [unknown, string, MessagePort[]])[2][0].close()
    transfer[0].close()
  })
})
