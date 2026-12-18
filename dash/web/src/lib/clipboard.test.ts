// copyText: the browser's clipboard, then the copy command, then the app's own (the system's tool);
// in the desktop window, whose webview can refuse the page's clipboard, the app first.
import { afterEach, describe, expect, it, vi } from 'vitest'

const desktop = vi.hoisted(() => ({ on: false }))
vi.mock('./desktop', () => ({ inDesktop: () => desktop.on }))

import { copyText } from './clipboard'

function stub(writeText: (text: string) => Promise<void>, copies: boolean) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(writeText) }, configurable: true })
  Object.defineProperty(document, 'execCommand', { value: vi.fn(() => copies), configurable: true })
  const fetch = vi.fn(async () => new Response('{"copied":true}', { status: 200 }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  desktop.on = false
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(document, 'execCommand')
})

describe('copyText', () => {
  it("uses the browser's clipboard when it takes the text", async () => {
    const fetch = stub(async () => {}, false)
    await copyText('hello')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('hello')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('falls back on the copy command, then on the app', async () => {
    let fetch = stub(() => Promise.reject(new Error('denied')), true)
    await copyText('one')
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(fetch).not.toHaveBeenCalled()
    fetch = stub(() => Promise.reject(new Error('denied')), false)
    await copyText('two')
    expect(fetch).toHaveBeenCalledWith('/app/clipboard', expect.objectContaining({ method: 'POST', body: JSON.stringify({ text: 'two' }) }))
  })

  it('asks the app first in the desktop window', async () => {
    desktop.on = true
    const fetch = stub(async () => {}, true)
    await copyText('prompt')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
  })

  it('rejects when nothing takes it', async () => {
    const fetch = stub(() => Promise.reject(new Error('denied')), false)
    fetch.mockResolvedValue(new Response('{"error":"not copied","detail":"no clipboard tool found"}', { status: 500 }))
    await expect(copyText('x')).rejects.toThrow('no clipboard tool found')
  })
})
