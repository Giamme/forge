// Quit: the question names the terminals it ends, and Quit asks the app to stop; the first close of
// the window says the app keeps running, once.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askQuit, CLOSE_NOTICED_KEY, setAsked, terminalWords } from '@/lib/quit'
import type { TerminalInfo } from '@/lib/terminals'
import { renderPanel } from '@/test/panel'
import { QuitDialog } from './Quit'

afterEach(() => {
  act(() => setAsked(null))
  cleanup()
  vi.unstubAllGlobals()
})

const term = (title: string, running = true) => ({ id: title, title, command: [title], running }) as unknown as TerminalInfo

describe('quit', () => {
  it('names the terminals it ends, and stops the app', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: { 'POST /app/shutdown': { stopping: true } } })
    m.event('terminals', { sessions: [term('claude'), term('bash'), term('old', false)] })
    act(() => askQuit())
    const dialog = await screen.findByRole('alertdialog', { name: 'Quit the app?' })
    expect(dialog).toHaveTextContent('It ends 2 terminals (claude, bash) and whatever runs in them.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()) // one Enter too many ends no terminal
    fireEvent.click(screen.getByRole('button', { name: 'Quit and end them' }))
    await waitFor(() => expect(m.fetch.mock.calls.some(([p, init]) => p === '/app/shutdown' && init?.method === 'POST')).toBe(true))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('speaks of one terminal as of one, and of none, where Enter quits', async () => {
    const m = await renderPanel(<QuitDialog />)
    m.event('terminals', { sessions: [term('zsh')] })
    act(() => askQuit())
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('It ends 1 terminal (zsh) and whatever runs in it.')
    expect(screen.getByRole('button', { name: 'Quit and end it' })).toBeInTheDocument()
    act(() => setAsked(null))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    m.event('terminals', { sessions: [] })
    act(() => askQuit())
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('No terminal runs in it now.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quit' })).toHaveFocus())
  })

  it('says the app keeps running on the first close, and remembers it said so', async () => {
    const m = await renderPanel(<QuitDialog />)
    act(() => setAsked('close'))
    expect(await screen.findByRole('alertdialog', { name: 'The app keeps running' })).toBeInTheDocument()
    await waitFor(() => expect(m.saved.get(CLOSE_NOTICED_KEY)).toBe(true))
  })

  it('shortens a long list of terminals', () => {
    expect(terminalWords(['a', 'b', 'c', 'd', 'e', 'f'].map((t) => term(t)))).toBe('6 terminals (a, b, c, d, 2 more)')
    expect(terminalWords([term('zsh')])).toBe('1 terminal (zsh)')
  })
})
