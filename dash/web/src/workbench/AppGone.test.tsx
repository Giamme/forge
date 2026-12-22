// The notice when the app behind the page is gone: stopped (no answer) or started again (the old
// sign-in refused), and gone again when the socket is back.
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SocketState } from '@/lib/socket'
import { ASK_EVERY_MS, GRACE_MS, whyGone } from '@/lib/app-gone'
import { AppGone } from './AppGone'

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
    expect(await whyGone(vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))).toBeNull()
  })

  it('covers the page a few seconds after the socket goes, and goes when it is back', async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetcher)
    const page = (state: SocketState) => <AppGone connection={state} />
    const { rerender } = render(page('open'))
    rerender(page('closed'))
    await act(async () => vi.advanceTimersByTimeAsync(GRACE_MS - 100))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await act(async () => vi.advanceTimersByTimeAsync(200))
    expect(screen.getByRole('alertdialog', { name: 'The app stopped' })).toBeInTheDocument()
    expect(screen.getByText('forge dash open')).toBeInTheDocument()
    fetcher.mockResolvedValue(new Response('{}', { status: 401 }))
    await act(async () => vi.advanceTimersByTimeAsync(ASK_EVERY_MS + 10))
    expect(screen.getByRole('alertdialog', { name: 'The app started again' })).toBeInTheDocument()
    rerender(page('open'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('says nothing for a page that never reached the app', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')))
    render(<AppGone connection="connecting" />)
    await act(async () => vi.advanceTimersByTimeAsync(GRACE_MS * 3))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})
