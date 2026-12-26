// Quit: the question names what would end with the app, and ends it; from the menu bar of a Mac there is a question only
// when something would. The first close of the window says the app keeps running, once.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watchDesktop } from '@/lib/desktop'
import { endJob, startJob } from '@/lib/jobs'
import { clearFace, setFace, type PanelFace } from '@/lib/panel-face'
import { askQuit, askStartAgain, CLOSE_NOTICED_KEY, setAsked, terminalWords } from '@/lib/quit'
import { forgetStart } from '@/lib/start-again'
import type { TerminalInfo } from '@/lib/terminals'
import { appWindow } from '@/test/app-window'
import { withForge } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { QuitDialog } from './Quit'

let leave: (() => void) | undefined

afterEach(() => {
  act(() => setAsked(null))
  cleanup()
  leave?.()
  leave = undefined
  delete window._wails
  vi.unstubAllGlobals()
})

const term = (title: string, more: Partial<TerminalInfo> = {}) => ({ id: title, title, command: [title], dir: '/src/shop', running: true, ...more }) as TerminalInfo
const claude = term('claude', { harness: 'claude', turn: 'work', said: 'Fix the login tests' })
const face = (more: Partial<PanelFace>) => ({ keys: [], commands: [], extension: 'Design', press() {}, run() {}, focus() {}, ...more }) as PanelFace

const routes = (commands: string[] = []) => ({ '/app/health': { app: 'forge-dash', commands }, 'POST /app/shutdown': { stopping: true } })
const rows = () => within(screen.getByRole('alertdialog')).getAllByRole('listitem').map((row) => row.textContent)
const ended = (m: Awaited<ReturnType<typeof renderPanel>>) => m.fetch.mock.calls.filter(([path, init]) => path === '/app/shutdown' && init?.method === 'POST').length

describe('quit', () => {
  it('names what would end with the app, and ends it', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: routes(['npm install -g @openai/codex@latest']) })
    m.event('terminals', { sessions: [claude, term('zsh', { runs: 'npm run dev' }), term('bash'), term('old', { running: false, exit_code: 0 })] })
    act(() => {
      setFace('ext:design:app', face({ title: 'Checkout', dirty: true }))
      startJob({ extension: 'imagine', name: 'Imagine', title: 'Making a picture' }, () => {})
    })
    act(() => void askQuit())
    const dialog = await screen.findByRole('alertdialog', { name: 'Quit the app?' })
    expect(rows()).toEqual([
      'CheckoutDesignNot saved',
      'claudeFix the login testsAt work',
      'npm run devshopOpen',
      'npm install -g @openai/codex@latestAt work',
      'Making a pictureImagineAt work',
    ])
    expect(dialog).toHaveTextContent('Runs go on without the app. forge dash open starts it again.')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()) // one Enter too many ends nothing
    act(() => {
      clearFace('ext:design:app')
      endJob('job-1')
    })
    expect(rows()).toHaveLength(3) // what is over is off the list
    fireEvent.click(screen.getByRole('button', { name: 'Quit and end them' }))
    await waitFor(() => expect(ended(m)).toBe(1))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('speaks of one thing as of one, and of none, where Enter quits', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: routes() })
    m.event('terminals', { sessions: [claude] })
    act(() => void askQuit())
    expect(await screen.findByRole('button', { name: 'Quit and end it' })).toBeInTheDocument()
    act(() => setAsked(null))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

    m.event('terminals', { sessions: [term('zsh'), term('bash')] }) // at their prompts
    act(() => void askQuit())
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('Nothing is at work in it, and its 2 terminals close. Runs go on without the app.')
    expect(within(dialog).queryByRole('list')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quit' })).toHaveFocus())
    m.event('terminals', { sessions: [term('zsh')] })
    expect(dialog).toHaveTextContent('and its terminal closes.')
    m.event('terminals', { sessions: [] })
    expect(dialog).toHaveTextContent('Nothing is at work in it. Runs go on')
  })

  it('counts every terminal where nobody can tell what its shell runs', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: routes() })
    m.event('terminals', { sessions: [term('pwsh')], blind: true })
    act(() => void askQuit())
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('What is open in it ends with it:')
    expect(rows()).toEqual(['pwshshopOpen'])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
    m.event('terminals', { sessions: [], blind: true })
    expect(dialog).toHaveTextContent('Nothing is at work in it. Runs go on')
  })

  it('keeps a long list short', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: routes() })
    m.event('terminals', { sessions: Array.from({ length: 9 }, (_, i) => term(`t${i}`, { runs: `make part-${i}` })) })
    act(() => void askQuit())
    await screen.findByRole('alertdialog')
    expect(rows()).toHaveLength(6)
    expect(rows()[5]).toBe('And 4 more')
  })

  it('says why the app did not quit', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: { 'POST /app/shutdown': () => new Response('{"error":"busy","detail":"the app is busy"}', { status: 409 }) } })
    m.event('terminals', { sessions: [] })
    act(() => void askQuit())
    fireEvent.click(await screen.findByRole('button', { name: 'Quit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('It did not quit: the app is busy.')
    expect(screen.getByRole('button', { name: 'Quit' })).toBeEnabled()
  })

  it('says the app keeps running on the first close, and remembers it said so', async () => {
    const m = await renderPanel(<QuitDialog />)
    act(() => setAsked('close'))
    expect(await screen.findByRole('alertdialog', { name: 'The app keeps running' })).toBeInTheDocument()
    await waitFor(() => expect(m.saved.get(CLOSE_NOTICED_KEY)).toBe(true))
  })

  it('names Forge’s icon as the way back where this computer has it', async () => {
    const m = await renderPanel(<QuitDialog />, { routes: { ...routes(), '/app/icon': { at: 'C:\\Forge.lnk', os: 'windows' } } })
    m.event('terminals', { sessions: [] })
    act(() => void askQuit())
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(dialog).toHaveTextContent('Runs go on without the app. Its icon in the Start menu starts it again.'))
    act(() => setAsked('close'))
    await waitFor(() => expect(dialog).toHaveTextContent('Closing the window leaves the app running. Its icon in the Start menu brings the window back. Quit stops the app.'))
  })

  it('shortens a long list of terminals', () => {
    expect(terminalWords(['a', 'b', 'c', 'd', 'e', 'f'].map((t) => term(t)))).toBe('6 terminals (a, b, c, d, 2 more)')
    expect(terminalWords([term('zsh')])).toBe('1 terminal (zsh)')
  })
})

describe('Quit from the menu bar of a Mac', () => {
  const sent: string[] = []
  const words = () => sent.filter((message) => /^forge:(took|front|quit)$/.test(message))
  const inWindow = async (commands?: string[]) => {
    sent.length = 0
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: 'darwin' } }
    leave = watchDesktop()
    return renderPanel(<QuitDialog />, { routes: routes(commands) })
  }

  it('ends the app at once when nothing is at work, and its window goes with it', async () => {
    const m = await inWindow()
    m.event('terminals', { sessions: [term('zsh')] })
    act(() => window.__forgeCommand!({ kind: 'quit' }))
    expect(words()).toEqual(['forge:took']) // at once: the window waits for it
    await waitFor(() => expect(words()).toEqual(['forge:took', 'forge:quit']))
    expect(ended(m)).toBe(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('asks when something is, in a window that comes back for it', async () => {
    const m = await inWindow()
    m.event('terminals', { sessions: [claude] })
    act(() => window.__forgeCommand!({ kind: 'quit' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Quit the app?' })
    expect(dialog).toHaveTextContent(/Runs go on without the app\.$|Runs go on without the app\.Quit/) // it is in the Dock, so no word on how it comes back
    expect(words()).toEqual(['forge:took', 'forge:front'])
    act(() => window.__forgeCommand!({ kind: 'quit' })) // an impatient hand is not an answer
    await waitFor(() => expect(words()).toEqual(['forge:took', 'forge:front', 'forge:took', 'forge:front']))
    expect(ended(m)).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Quit and end it' }))
    await waitFor(() => expect(words().at(-1)).toBe('forge:quit'))
  })

  it('closes the window of an app that was stopped in a shell a moment ago', async () => {
    const m = await inWindow()
    m.fetch.mockRejectedValue(new TypeError('Load failed'))
    act(() => window.__forgeCommand!({ kind: 'quit' }))
    await waitFor(() => expect(words()).toEqual(['forge:took', 'forge:quit']), { timeout: 3000 }) // a second for what is at work
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('keeps the window of an app that is there, when its word alone got lost', async () => {
    const m = await inWindow()
    m.fetch.mockImplementation((path) => (path === '/app/shutdown' ? Promise.reject(new TypeError('Load failed')) : Promise.resolve(Response.json({ commands: [] }))))
    act(() => window.__forgeCommand!({ kind: 'quit' }))
    expect(await screen.findByRole('alertdialog', { name: 'Quit the app?' })).toHaveTextContent('It did not quit: the app did not answer')
    expect(words()).toEqual(['forge:took', 'forge:front'])
  })

  it('counts a command that the app runs, which only the app knows of', async () => {
    const m = await inWindow(['npm install -g @openai/codex@latest'])
    act(() => window.__forgeCommand!({ kind: 'quit' }))
    await screen.findByRole('alertdialog', { name: 'Quit the app?' })
    expect(rows()).toEqual(['npm install -g @openai/codex@latestAt work'])
    expect(ended(m)).toBe(0)
  })
})

describe('the start of the app again, for the Forge that came while it ran', () => {
  afterEach(() => act(forgetStart))
  const came = withForge({ version: '0.25', next: '0.25' })
  const asks = async (more: Record<string, unknown> = {}) => {
    const m = await renderPanel(<QuitDialog />, { routes: { ...routes(), ...more } })
    m.event('harnesses', came)
    return m
  }

  it('is a key of its own window, which starts the new one once this one has ended', async () => {
    const own = appWindow('darwin', { canStart: true })
    const m = await asks()
    m.event('terminals', { sessions: [term('zsh')] })
    act(() => void askStartAgain())
    const dialog = await screen.findByRole('alertdialog', { name: 'Forge 0.25 is here' })
    expect(dialog).toHaveTextContent('It comes once Forge starts again. Nothing is at work in the app, and its terminal closes. Runs go on without the app.Start againLater')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start again' })).toHaveFocus())
    own.said()
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }))
    await waitFor(() => expect(own.said('forge:')).toEqual(['forge:start'])) // and the window stays
    expect(ended(m)).toBe(1)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('has its name at once after an update, which the app says a moment later', async () => {
    const m = await asks()
    m.event('harnesses', withForge())
    act(() => void askStartAgain('0.25'))
    expect(await screen.findByRole('alertdialog', { name: 'Forge 0.25 is here' })).toBeInTheDocument()
    m.event('harnesses', came)
    expect(screen.getByRole('alertdialog', { name: 'Forge 0.25 is here' })).toBeInTheDocument()
  })

  it('names what would end with it, and leaves it for later', async () => {
    const own = appWindow('linux', { canStart: true })
    const m = await asks()
    m.event('terminals', { sessions: [claude, term('zsh', { runs: 'npm run dev' })] })
    act(() => void askStartAgain())
    const dialog = await screen.findByRole('alertdialog', { name: 'Forge 0.25 is here' })
    expect(dialog).toHaveTextContent('It comes once Forge starts again. What is at work in the app ends with that:')
    expect(rows()).toEqual(['claudeFix the login testsAt work', 'npm run devshopOpen'])
    expect(screen.getByRole('button', { name: 'Start again and end them' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Later' })).toHaveFocus()) // one Enter too many ends nothing
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(ended(m)).toBe(0)
    expect(own.said('forge:start')).toEqual([])
  })

  it('is Quit in a browser, which starts nothing, with the way back', async () => {
    const m = await asks({ '/app/icon': { at: '/Applications/Forge.app', os: 'darwin' } })
    m.event('terminals', { sessions: [] })
    act(() => void askStartAgain())
    const dialog = await screen.findByRole('alertdialog', { name: 'Forge 0.25 is here' })
    await waitFor(() => expect(dialog).toHaveTextContent('It comes once you quit this one and open it again. Nothing is at work in the app. Runs go on without the app. Its icon in Applications opens it.'))
    fireEvent.click(screen.getByRole('button', { name: 'Quit' }))
    await waitFor(() => expect(ended(m)).toBe(1))
  })

  it('says why the app did not end, and can be asked once more', async () => {
    const own = appWindow('darwin', { canStart: true })
    const m = await asks({ 'POST /app/shutdown': () => new Response('{"error":"busy","detail":"the app is busy"}', { status: 409 }) })
    m.event('terminals', { sessions: [] })
    act(() => void askStartAgain())
    fireEvent.click(await screen.findByRole('button', { name: 'Start again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The app did not end: the app is busy.')
    expect(screen.getByRole('button', { name: 'Start again' })).toBeEnabled()
    expect(own.said('forge:start')).toEqual([])
  })
})
