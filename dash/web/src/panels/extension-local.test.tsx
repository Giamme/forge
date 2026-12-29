// The local programs of an extension under Manage: whether each runs, the switch and the port, which are the user's,
// and the last calls to it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LocalState } from '@/lib/extension-local'
import type { Extension } from '@/lib/extensions'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from '@/workbench/context'
import { ExtensionLocal } from './extension-local'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const E: Extension = { key: 'user:draw', id: 'draw', name: 'Draw', source: 'user', trust: 'folder', state: 'on', hash: 'h', problems: [], manifest: { forge_dash_extension: 1, id: 'draw', name: 'Draw' } }

const OLLAMA: LocalState = { extension: 'user:draw', id: 'ollama', title: 'Ollama', about: 'It writes the drawings.', port: 11434, declared: 11434, state: '', calls: [] }

function show(over: Partial<LocalState> = {}, routes: Record<string, unknown> = {}, off?: string) {
  const fetch = stubFetch({ '/app/prefs': {}, 'POST /app/extensions/local': { programs: [], read_only: false }, ...routes })
  mounted = mountWorkbench()
  render(
    <Providers socket={fakeSocket()} prefs={mounted.prefs}>
      <WorkbenchProvider store={mounted.store}>
        <ExtensionLocal extension={E} off={off} />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  const told = (part: Partial<LocalState>) =>
    act(() => ws.deliver({ type: 'event', topic: 'extension-local', data: { programs: [{ ...OLLAMA, ...over, ...part }, { ...OLLAMA, extension: 'user:other', title: 'Another’s' }] } }))
  told({})
  const asked = () => fetch.mock.calls.filter(([path]) => path === '/app/extensions/local').map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>)
  return { told, asked, changes: () => asked().filter((one) => one.do !== 'look') }
}

describe('the local programs of an extension', () => {
  it('say whether they run, looked for again while they show', async () => {
    vi.useFakeTimers()
    const h = show()
    const section = screen.getByRole('region', { name: 'Local programs' })
    expect(section).toHaveTextContent('Ollamanot looked for yet')
    expect(section).toHaveTextContent('It writes the drawings.')
    expect(section).not.toHaveTextContent('Another’s')
    expect(h.asked()).toEqual([{ key: 'user:draw', do: 'look' }])
    h.told({ state: 'missing', problem: 'nothing answers on port 11434: is Ollama running?' })
    expect(section).toHaveTextContent('Ollamadoes not run')
    expect(section).toHaveTextContent('Nothing answers on port 11434: is Ollama running?')
    h.told({ state: 'running', said: '0.33.3' })
    expect(section).toHaveTextContent('Ollamaruns, 0.33.3')
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(h.asked()).toHaveLength(2)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(h.asked()).toHaveLength(2)
    vi.restoreAllMocks()
  })

  it('are shut by a switch, and looked for on the port that the user gives', async () => {
    const h = show({ state: 'running' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('switch', { name: 'May talk to it' }))
    expect(h.changes()).toEqual([{ key: 'user:draw', program: 'ollama', do: 'off' }])
    h.told({ state: 'off' })
    await user.click(screen.getByRole('switch', { name: 'May talk to it' }))
    expect(h.changes()[1]).toMatchObject({ do: 'on' })
    const port = screen.getByRole('spinbutton', { name: 'Port' })
    expect(screen.queryByRole('button', { name: 'Look there' })).toBeNull()
    await user.clear(port)
    await user.type(port, '11500')
    await user.click(screen.getByRole('button', { name: 'Look there' }))
    expect(h.changes()[2]).toEqual({ key: 'user:draw', program: 'ollama', do: 'port', port: 11500 })
    h.told({ port: 11500 })
    expect(screen.getByRole('spinbutton', { name: 'Port' })).toHaveValue(11500)
    expect(screen.getByText('where you moved it')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to 11434' }))
    expect(h.changes()[3]).toMatchObject({ do: 'port', port: 0 })
  })

  it('say why a port was not taken', async () => {
    show({}, { 'POST /app/extensions/local': ({ do: what }: { do: string }) => (what === 'port' ? new Response('{"error": "the program was not changed", "detail": "port 5432 is a database’s"}', { status: 400 }) : { programs: [] }) })
    const port = screen.getByRole('spinbutton', { name: 'Port' })
    fireEvent.change(port, { target: { value: '5432' } })
    fireEvent.submit(port)
    expect(await screen.findByText('Port 5432 is a database’s.')).toBeInTheDocument()
  })

  it('list the last calls, newest first, with how much went and came', async () => {
    const at = Date.now()
    const h = show({
      state: 'running',
      calls: [
        { at, method: 'POST', path: '/api/chat', sent: 2048, got: 0, ms: 0, running: true },
        { at: at - 60_000, method: 'GET', path: '/api/tags', status: 404, sent: 0, got: 300, ms: 12 },
        { at: at - 120_000, method: 'POST', path: '/api/chat', status: 200, problem: 'it broke off', sent: 10, got: 1_200_000, ms: 2500 },
        { at: at - 180_000, method: 'POST', path: '/api/chat', status: 200, stopped: true, sent: 10, got: 90, ms: 800 },
      ],
    })
    await userEvent.click(screen.getByText('Last calls'))
    const rows = within(screen.getByRole('list', { name: 'The last calls to Ollama, newest first' })).getAllByRole('listitem')
    expect(rows).toHaveLength(4)
    expect(rows[0]).toHaveTextContent(/^POST \/api\/chatgoes on, \d+ ms · 2 KB sent/)
    expect(rows[1]).toHaveTextContent('GET /api/tagsanswered 404 · 12 ms · 300 bytes back')
    expect(rows[2]).toHaveTextContent('answered 200 · it broke off · 2.5 s')
    expect(rows[2]).toHaveTextContent('10 bytes sent · 1 MB back')
    expect(rows[3]).toHaveTextContent('answered 200 · stopped by its page · 800 ms')
    expect(rows.map((row) => row.querySelector('[data-state]')?.getAttribute('data-state'))).toEqual(['amber', 'red', 'red', 'off'])
    h.told({ calls: [] })
    await waitFor(() => expect(screen.queryByText('Last calls')).toBeNull())
  })

  it('change nothing in read-only mode, and take no room when there are none', () => {
    const h = show({ state: 'running' }, {}, 'The app is read only')
    expect(screen.getByRole('switch', { name: 'May talk to it' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('spinbutton', { name: 'Port' })).toBeDisabled()
    expect(h.changes()).toEqual([])
    cleanup()
    mounted?.unmount()
    show({ extension: 'user:else' })
    expect(screen.queryByRole('region', { name: 'Local programs' })).toBeNull()
  })
})
