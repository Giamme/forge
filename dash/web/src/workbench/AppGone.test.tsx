// The notice when the app behind the page is gone: stopped (no answer) or started again (the old
// sign-in refused), and gone again when the socket is back.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchDesktop } from '@/lib/desktop'
import type { SocketState } from '@/lib/socket'
import { ASK_EVERY_MS, GRACE_MS, useAppGone, whyGone } from '@/lib/app-gone'
import { inFull } from '@/test/in-full'
import { AppGone } from './AppGone'

function Page({ connection }: { connection: SocketState }) {
  return <AppGone gone={useAppGone(connection)} />
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the app gone', () => {
  it('tells a stopped app from one that started again', async () => {
    expect(await whyGone(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))).toBe('stopped')
    expect(await whyGone(vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))).toBe('restarted')
    const json = { 'Content-Type': 'application/json' }
    expect(await whyGone(vi.fn().mockResolvedValue(new Response('{}', { status: 200, headers: json })))).toBeNull()
    expect(await whyGone(vi.fn().mockResolvedValue(new Response('{}', { status: 503, headers: json })))).toBeNull()
  })

  it('takes a program that got the port after the app for what it is', async () => {
    for (const status of [200, 404, 501]) {
      const page = new Response('<!DOCTYPE html>', { status, headers: { 'Content-Type': 'text/html' } })
      expect(await whyGone(vi.fn().mockResolvedValue(page)), `${status}`).toBe('stopped')
    }
  })

  it('covers the page a few seconds after the socket goes, and goes when it is back', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetcher)
    const page = (state: SocketState) => <Page connection={state} />
    const { rerender } = render(page('open'))
    rerender(page('closed'))
    await act(async () => vi.advanceTimersByTimeAsync(GRACE_MS - 100))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await act(async () => vi.advanceTimersByTimeAsync(200))
    expect(screen.getByRole('alertdialog', { name: 'The app stopped' })).toBeInTheDocument()
    expect(screen.getByText(inFull('forge dash open'))).toBeInTheDocument()
    expect(screen.getByText('This notice goes by itself when the app answers again.')).toBeInTheDocument()
    fetcher.mockResolvedValue(new Response('{}', { status: 401 }))
    await act(async () => vi.advanceTimersByTimeAsync(ASK_EVERY_MS + 10))
    expect(screen.getByRole('alertdialog', { name: 'The app started again' })).toBeInTheDocument()
    expect(screen.queryByText(/goes by itself/)).toBeNull() // since that sign-in is not taken again
    rerender(page('open'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('stays while the socket tries again, and does not wait longer for its tries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    const page = (state: SocketState) => <Page connection={state} />
    const { rerender } = render(page('open'))
    const tryFor = async (ms: number) => {
      for (let spent = 0; spent < ms; spent += 500) {
        rerender(page(spent % 1000 ? 'connecting' : 'closed'))
        await act(async () => vi.advanceTimersByTimeAsync(500))
        if (spent >= GRACE_MS) expect(screen.getByRole('alertdialog')).toBeInTheDocument()
      }
    }
    await tryFor(GRACE_MS * 5)
    rerender(page('open'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    rerender(page('closed')) // a second time: it waits again first
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await tryFor(GRACE_MS * 2)
  })

  it('says nothing for a page that never reached the app', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')))
    render(<Page connection="connecting" />)
    await act(async () => vi.advanceTimersByTimeAsync(GRACE_MS * 3))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('the app gone behind its own window', () => {
  let sent: string[] = []
  let leave: (() => void) | undefined
  const tell = (state: object) => act(() => window.__forgeWindowState!(state))
  beforeEach(() => {
    sent = []
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: 'darwin' } }
    leave = watchDesktop()
  })
  afterEach(() => {
    cleanup()
    leave?.()
    delete window._wails
  })

  it('starts again by a key, and says why it did not', () => {
    render(<AppGone gone="stopped" />)
    expect(screen.getByText(inFull('forge dash open'))).toBeInTheDocument() // a window that does not know how
    tell({ canStart: true })
    expect(screen.queryByText(inFull('forge dash open'))).toBeNull()
    expect(screen.getByRole('alertdialog')).toHaveFocus() // not the key: an Enter that was meant for a field starts nothing
    fireEvent.click(screen.getByRole('button', { name: 'Start it again' }))
    expect(sent.at(-1)).toBe('forge:start')
    expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled()

    for (const round of [1, 2]) {
      tell({ canStart: true, notStarted: 'forge was not found' })
      expect(screen.getByRole('alert'), `${round}`).toHaveTextContent('It did not start: forge was not found.')
      expect(screen.getByText(inFull('forge dash open'))).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled()
      expect(screen.queryByRole('alert')).toBeNull()
      tell({ canStart: true }) // it tries
      expect(screen.getByRole('button', { name: 'Starting…' })).toBeDisabled()
    }
    expect(sent.filter((message) => message === 'forge:start')).toHaveLength(3)
  })

  it('says which Forge starts now, with nothing to press, and how to go on when it does not', () => {
    const { rerender } = render(<AppGone gone={null} coming="a newer build of Forge" />) // the app ends, and the socket has not said so
    tell({ canStart: true })
    const notice = screen.getByRole('alertdialog', { name: 'A newer build of Forge starts' })
    expect(notice).toHaveTextContent('It is here in a moment.')
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<AppGone gone="stopped" coming="Forge 0.25" />)
    expect(screen.getByRole('alertdialog', { name: 'Forge 0.25 starts' })).toBe(notice)

    tell({ canStart: true, notStarted: 'forge was not found' })
    expect(screen.getByRole('alertdialog', { name: 'The app stopped' })).toBe(notice)
    expect(screen.getByRole('alert')).toHaveTextContent('It did not start: forge was not found.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(sent.at(-1)).toBe('forge:start')
  })

  it('opens an app again that somebody else has started', () => {
    render(<AppGone gone="restarted" />)
    tell({ canStart: true })
    fireEvent.click(screen.getByRole('button', { name: 'Open it again' }))
    expect(screen.getByRole('button', { name: 'Opening…' })).toBeDisabled()
  })
})
