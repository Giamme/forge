// Links to other sites: in a browser tab they open in a new tab; in the app's own window (a browser's
// --app window, on the app's own profile) they open in the user's browser, through the app.
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { Source } from '@/panels/harness-parts'
import { appWindow } from '@/test/app-window'
import { inAppWindow, openOutside, outsideAddress } from './outside'

function displayMode(standalone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: standalone && query === '(display-mode: standalone)', media: query, addEventListener() {}, removeEventListener() {} }))
}

function fakeFetch() {
  const calls: { path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push({ path, body: JSON.parse(String(init.body)) })
    return new Response('{"opened": true}', { status: 200 })
  })
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('links to other sites', () => {
  it('knows the app window by its display mode', () => {
    displayMode(true)
    expect(inAppWindow()).toBe(true)
    displayMode(false)
    expect(inAppWindow()).toBe(false)
  })

  it('takes only http and https addresses of another site', () => {
    expect(outsideAddress('https://github.com/Giamme/forge')?.href).toBe('https://github.com/Giamme/forge')
    expect(outsideAddress('/app/status')).toBeNull() // this site
    expect(outsideAddress(`${window.location.origin}/#/runs`)).toBeNull()
    expect(outsideAddress('javascript:alert(1)')).toBeNull()
    expect(outsideAddress('file:///etc/passwd')).toBeNull()
  })

  it('opens in the user’s browser from the app window, and in a new tab from a tab', async () => {
    const calls = fakeFetch()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    displayMode(true)
    openOutside('https://github.com/Giamme/forge')
    await vi.waitFor(() => expect(calls).toEqual([{ path: '/app/open-url', body: { url: 'https://github.com/Giamme/forge' } }]))
    expect(open).not.toHaveBeenCalled()
    openOutside(`${window.location.origin}/popout.html`) // the app's own page: a tab, as before
    expect(open).toHaveBeenCalledWith(`${window.location.origin}/popout.html`, '_blank', 'noopener,noreferrer')
    displayMode(false)
    openOutside('https://github.com/Giamme/forge')
    expect(open).toHaveBeenLastCalledWith('https://github.com/Giamme/forge', '_blank', 'noopener,noreferrer')
    expect(calls).toHaveLength(1)
  })

  it('opens a new tab when the app cannot open the user’s browser', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error": "not opened"}', { status: 500 }))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    displayMode(true)
    openOutside('https://github.com/Giamme/forge')
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('https://github.com/Giamme/forge', '_blank', 'noopener,noreferrer'))
  })

  it('hands the address over in the desktop window, which has no tabs', async () => {
    const copied: unknown[] = []
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (path === '/app/open-url') return new Response('{"error": "not opened", "detail": "xdg-open: exit status 3"}', { status: 500 })
      copied.push(JSON.parse(String(init.body)))
      return new Response('{}', { status: 200 })
    })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    appWindow('linux')
    render(<Toaster />)
    openOutside('https://github.com/Giamme/forge')
    expect(await screen.findByText('No browser opened', {}, { timeout: 2000 })).toBeVisible()
    expect(screen.getByText('https://github.com/Giamme/forge')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Copy the address' }))
    await vi.waitFor(() => expect(copied).toEqual([{ text: 'https://github.com/Giamme/forge' }]))
    expect(open).not.toHaveBeenCalled()
  })

  it("follows a source link in the app window to the user's browser, and leaves it to the browser in a tab", async () => {
    const calls = fakeFetch()
    displayMode(true)
    render(<Source href="https://docs.example.com/install">the docs</Source>)
    const link = screen.getByRole('link', { name: 'the docs' })
    expect(fireEvent.click(link)).toBe(false) // the window's browser does not follow it
    expect(fireEvent(link, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))).toBe(false)
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    displayMode(false)
    expect(fireEvent.click(link)).toBe(true) // a tab: the browser follows it, to a new tab
    expect(calls).toHaveLength(2)
  })
})
