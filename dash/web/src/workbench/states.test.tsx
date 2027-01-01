// What the page says when forge cannot serve it: the page in the workbench's place, the data server's
// banner, and the commands they hand over to copy.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Banner } from '@/components/banner'
import { CommandLine } from '@/components/command-line'
import type { AppStatus } from '@/lib/api'
import { forgetStart } from '@/lib/start-again'
import { appWindow } from '@/test/app-window'
import { stubFetch } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { blockerOf } from './blockers'
import { BlockedPage, DataBanner } from './ForgeStates'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function status(change: { forge?: Partial<AppStatus['forge']>; data_server?: Partial<AppStatus['data_server']> } = {}): AppStatus {
  return {
    app: 'forge-dash',
    version: '0.1.0',
    read_only: false,
    forge: { state: 'found', root: '/opt/forge', version: '0.24', min_version: '0.24', source: 'path', ...change.forge },
    python: { command: ['/usr/bin/python3'], version: '3.12.3' },
    min_python: '3.9',
    data_server: { state: 'up', port: 40000, restarts: 0, since: '2026-12-16T20:00:00Z', ...change.data_server },
  }
}

const missing = status({
  forge: { state: 'missing', root: undefined, version: undefined, source: undefined, searched: ['/opt/forge', '/home/me/.local/share/forge'] },
  data_server: { state: 'no-forge', error: 'forge was not found' },
})

describe('blockerOf', () => {
  it('names what keeps the app from reading runs, or nothing', () => {
    expect(blockerOf(undefined)).toBeNull()
    expect(blockerOf(status())).toBeNull()
    expect(blockerOf(status({ data_server: { state: 'down' } }))).toBeNull()
    expect(blockerOf(missing)).toBe('forge-missing')
    expect(blockerOf(status({ forge: { state: 'too-old', version: '0.20' }, data_server: { state: 'no-forge' } }))).toBe('forge-too-old')
    expect(blockerOf(status({ data_server: { state: 'no-python' } }))).toBe('no-python')
    expect(blockerOf(status({ data_server: { state: 'no-forge', error: 'cannot find forge run registry' } }))).toBe('no-data')
  })
})

describe('the page in the workbench place', () => {
  const commands = (page: HTMLElement) => within(page).getAllByRole('group', { name: 'Command' }).map((line) => line.textContent)

  it('says forge was not found, where the app looked, and how to install it', () => {
    render(<BlockedPage status={missing} blocker="forge-missing" />)
    const page = screen.getByRole('region', { name: 'forge was not found' })
    expect(within(page).getByRole('list', { name: 'It looked in' })).toHaveTextContent('/opt/forge/home/me/.local/share/forge')
    expect(within(page).getByRole('heading', { name: 'Install forge' })).toBeInTheDocument()
    // By the second step there is a forge. The app's own program would stop it too, but it is on nobody's PATH.
    expect(commands(page)).toEqual(['npm install -g @giamme/forge && forge install', 'forge dash stop && forge dash open'])
    expect(within(within(page).getByRole('list', { name: 'What to do' })).getAllByRole('listitem')).toHaveLength(2)
  })

  it('names both versions and the forge it found when forge is too old', () => {
    const old = status({ forge: { state: 'too-old', version: '0.20' }, data_server: { state: 'no-forge' } })
    render(<BlockedPage status={old} blocker="forge-too-old" />)
    const page = screen.getByRole('region', { name: 'forge 0.20 is too old' })
    expect(page).toHaveTextContent('This app needs forge 0.24 or later.')
    expect(page).toHaveTextContent('It uses the forge at /opt/forge, found on PATH.')
    expect(commands(page)).toEqual(['npm install -g @giamme/forge@latest && forge install', 'forge update', 'forge dash stop && forge dash open'])
  })

  it.each([
    ['linux', ['sudo apt install python3', 'sudo dnf install python3', 'forge dash stop && forge dash open']],
    ['darwin', ['xcode-select --install', 'brew install python', 'forge dash stop && forge dash open']],
    ['windows', ['winget install 9NQ7512CXL7T -e', 'py install default', 'forge.cmd dash stop\nforge.cmd dash open']],
  ])('says which Python forge needs when there is none, and what installs one on %s', async (os, says) => {
    const h = await renderPanel(<BlockedPage status={{ ...status({ data_server: { state: 'no-python' } }), os }} blocker="no-python" />)
    h.event('status', { os })
    const page = screen.getByRole('region', { name: 'Python was not found' })
    expect(page).toHaveTextContent('forge reads its runs with Python 3.9 or later, and the app found none on this computer.')
    expect(within(page).getByRole('heading', { name: 'Install Python' })).toBeInTheDocument()
    expect(within(page).getByRole('heading', { name: 'Then open the app again' })).toBeInTheDocument()
    expect(within(page).queryByRole('button', { name: 'Start Forge again' })).toBeNull() // a browser cannot
    expect(commands(page)).toEqual(says)
  })

  it('starts again by a key in the own window, with the command below for what only a new terminal finds', async () => {
    const own = appWindow('darwin', { canStart: true })
    let answer = new Response('{"error":"busy","detail":"the app is busy"}', { status: 409 })
    stubFetch({ 'POST /app/shutdown': () => answer, 'GET /app/health': () => Promise.reject(new TypeError('Failed to fetch')) })
    render(<BlockedPage status={status({ data_server: { state: 'no-python' } })} blocker="no-python" />)
    const page = screen.getByRole('region', { name: 'Python was not found' })
    expect(within(page).getByRole('heading', { name: 'Then start Forge again' })).toBeInTheDocument()
    expect(commands(page)).toContain('forge dash stop && forge dash open')

    fireEvent.click(within(page).getByRole('button', { name: 'Start Forge again' }))
    expect(await within(page).findByRole('alert')).toHaveTextContent('The app did not end: the app is busy.')
    expect(own.said('forge:start')).toEqual([])

    answer = new Response('{"stopping":true}', { headers: { 'Content-Type': 'application/json' } })
    fireEvent.click(within(page).getByRole('button', { name: 'Start Forge again' }))
    await waitFor(() => expect(own.said('forge:start')).toEqual(['forge:start']))
    expect(within(page).queryByRole('alert')).toBeNull()
    act(forgetStart)
  })
})

describe('the data server banner', () => {
  it('is an empty live region while the data server is up', () => {
    render(<DataBanner status={status()} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('says the data server stopped, why, and counts down to the next start', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T20:00:00Z'))
    const down = status({ data_server: { state: 'down', restarts: 3, error: 'the data server exited (exit status 1)', retry_in: 8, since: '2026-12-16T20:00:00Z' } })
    render(<DataBanner status={down} />)
    const banner = screen.getByRole('status')
    act(() => vi.advanceTimersByTime(4000))
    expect(banner).toHaveTextContent("forge's data server stopped. The data server exited (exit status 1). Trying again in 4 s.")
    act(() => vi.advanceTimersByTime(2000))
    expect(banner).toHaveTextContent('Trying again in 2 s.')
    act(() => vi.advanceTimersByTime(3000))
    expect(banner).toHaveTextContent('Trying again now.')
  })

  // The banner moves every page down, under the pointer of whoever draws there.
  it('says nothing of a server that is back within seconds, and tells of one that goes on failing', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T20:00:00Z'))
    const at = (state: 'down' | 'starting' | 'up', restarts: number) =>
      status({ data_server: { state, restarts, retry_in: state === 'down' ? 1 : undefined, since: new Date().toISOString() } })
    const { rerender } = render(<DataBanner status={status()} />)
    const banner = screen.getByRole('status')
    const goesOn = (state: 'down' | 'starting' | 'up', restarts: number, ms: number) => {
      rerender(<DataBanner status={at(state, restarts)} />)
      act(() => vi.advanceTimersByTime(ms))
    }
    goesOn('down', 1, 1000)
    goesOn('starting', 1, 2900)
    expect(banner).toBeEmptyDOMElement()
    goesOn('up', 1, 5000)
    expect(banner).toBeEmptyDOMElement()

    goesOn('down', 2, 1000)
    goesOn('starting', 2, 1000)
    goesOn('down', 3, 1000)
    expect(banner).toBeEmptyDOMElement()
    goesOn('starting', 3, 1000)
    expect(banner).toHaveTextContent("Starting forge's data server again.")
    goesOn('down', 4, 0)
    expect(banner).toHaveTextContent("forge's data server stopped. Trying again in 1 s.")
    goesOn('up', 4, 0)
    expect(banner).toBeEmptyDOMElement()
  })

  it('says it is starting again, and goes once the data server is up', () => {
    const { rerender } = render(<DataBanner status={status({ data_server: { state: 'starting', restarts: 1 } })} />)
    expect(screen.getByRole('status')).toHaveTextContent("Starting forge's data server again.")
    rerender(<DataBanner status={status()} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('stays away on the first start', () => {
    render(<DataBanner status={status({ data_server: { state: 'starting', restarts: 0 } })} />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})

describe('the parts', () => {
  it('copies a command and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    try {
      render(<CommandLine command="forge dash open" />)
      await userEvent.click(screen.getByRole('button', { name: 'Copy: forge dash open' }))
      expect(writeText).toHaveBeenCalledWith('forge dash open')
      await waitFor(() => expect(screen.getByRole('button', { name: 'Copied: forge dash open' })).toHaveTextContent('Copied'))
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('keeps the words of a command whole at the end of a line, and the command as it is to select', () => {
    const command = `forge config set repo.verify 'pytest  -q' --dry-run`
    render(<CommandLine command={command} />)
    const line = screen.getByRole('group', { name: 'Command' })
    expect(line.textContent).toBe(command)
    expect([...line.children].map((word) => word.textContent)).toEqual(['forge', 'config', 'set', 'repo.verify', "'pytest", "-q'", '--dry-run'])
  })

  it('leaves the command to select when there is no clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true })
    try {
      render(<CommandLine command="forge dash open" />)
      await userEvent.click(screen.getByRole('button', { name: 'Copy: forge dash open' }))
      expect(screen.getByRole('button', { name: 'Copy: forge dash open' })).toHaveTextContent('Copy')
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('tints a warning banner and keeps other news on the plain ground', () => {
    render(
      <>
        <Banner lamp={null} title="In use by 2 sessions." tone="warn">
          The codex update waits for them.
        </Banner>
        <Banner lamp={null} title="Read only." />
      </>,
    )
    const [warn, plain] = document.querySelectorAll('[data-slot=banner]')
    expect(warn).toHaveClass('bg-warn-wash')
    expect(warn).toHaveTextContent('In use by 2 sessions. The codex update waits for them.')
    expect(plain).toHaveClass('bg-module-2')
    expect(plain).toHaveTextContent(/^Read only\.$/)
  })
})
