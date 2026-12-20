// Layouts and panels (board 3) in the whole page: a layout saved as new survives a restart of the page
// and comes back on, and an imported layout that names a panel the app does not have loads the rest
// and says which was skipped.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { PrefsStore } from '@/lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import type { SavedLayout } from './saved-layouts'

afterEach(() => {
  cleanup() // before the fetch goes: the page saves its layout as it closes
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

async function renderApp(prefs: Record<string, unknown>, layouts: SavedLayout[] = []) {
  const fetch = stubFetch({ '/app/prefs': { 'setup.done': true, ...prefs }, '/app/layouts': { layouts, read_only: false } })
  const view = render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('.dv-dockview, [class*=dockview]')).not.toBeNull())
  return { fetch, view }
}

// sent is what the page sent with method to paths starting with prefix, in order: [path, body].
function sent(fetch: ReturnType<typeof stubFetch>, method: string, prefix: string): [string, unknown][] {
  return fetch.mock.calls
    .filter(([path, init]) => (init?.method ?? 'GET') === method && String(path).startsWith(prefix))
    .map(([path, init]) => [String(path), init?.body ? JSON.parse(String(init.body)) : undefined])
}

async function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Layouts and panels' }))
  return await screen.findByRole('dialog', { name: 'Layouts and panels' })
}

describe('Layouts and panels', () => {
  it('saves a layout as new, and a restart brings it back on', async () => {
    const first = await renderApp({ 'layout.current': 'run' })
    let menu = await openMenu()
    expect(within(within(menu).getByRole('group', { name: 'Built in' })).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'HomeAlt Shift 1',
      'RunAlt Shift 2',
      'TerminalsAlt Shift 3',
      'HarnessesAlt Shift 4',
    ])
    expect(within(menu).getByText(/None yet/)).toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('button', { name: 'Save as new' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Save as a new layout' })
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    fireEvent.change(name, { target: { value: 'run' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Another layout has that name.')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(name, { target: { value: 'Review desk' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Saved Review desk, one of yours')).toBeInTheDocument()
    const bank = screen.getByRole('button', { name: 'Review desk layout' })
    expect(bank).toHaveAttribute('aria-pressed', 'true')
    const [[path, body]] = sent(first.fetch, 'PUT', '/app/layouts/')
    const id = path.slice('/app/layouts/'.length)
    expect(id).toMatch(/^u-[a-z0-9]{10}$/)
    expect(body).toMatchObject({ name: 'Review desk', panels: 1, arrangement: { panels: { tasks: { id: 'tasks' } } } })

    // What the app kept: the settings as the page last put them, and the layout.
    const prefs = Object.fromEntries(sent(first.fetch, 'PUT', '/app/prefs/').map(([p, value]) => [p.slice('/app/prefs/'.length), value]))
    expect(prefs['layout.current']).toBe(id)
    first.view.unmount()

    const layout = { id, ...(body as Omit<SavedLayout, 'id' | 'saved'>), saved: 1797500000 }
    await renderApp(prefs, [layout])
    expect(screen.getByRole('button', { name: 'Review desk layout' })).toHaveAttribute('aria-pressed', 'true')
    menu = await openMenu()
    const yours = within(menu).getByRole('group', { name: 'Yours' })
    const row = within(yours).getByRole('button', { name: /Review desk/ })
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(row).toHaveTextContent('Alt Shift 5')
    expect(within(menu).getByRole('button', { name: 'Save' })).toBeDisabled() // nothing changed since
    expect(within(menu).getByRole('button', { name: 'Rename' })).toBeEnabled()
  })

  it('imports a layout file, loads the panels it knows, and says which one it skipped', async () => {
    const { fetch } = await renderApp({})
    const arrangement = {
      grid: { root: { type: 'branch', data: [{ type: 'leaf', data: { id: '1', views: ['tasks', 'warp-drive'], activeView: 'warp-drive' }, size: 900 }], size: 700 }, width: 900, height: 700, orientation: 'HORIZONTAL' },
      panels: { tasks: { id: 'tasks', contentComponent: 'tasks', title: 'Tasks' }, 'warp-drive': { id: 'warp-drive', contentComponent: 'warp-drive', title: 'Warp' } },
    }
    const text = JSON.stringify({ forge_dash_layout: 1, name: 'From a friend', panels: 1, arrangement })
    await openMenu()
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!
    const file = new File([text], 'friend.forge-layout.json', { type: 'application/json' })
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } })
    })
    expect(await screen.findByText('Imported From a friend')).toBeInTheDocument()
    expect(screen.getByText('Skipped the panel “warp-drive”: this version of the app has no such panel.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'From a friend layout' })).toHaveAttribute('aria-pressed', 'true')
    const [[, body]] = sent(fetch, 'PUT', '/app/layouts/')
    expect(Object.keys((body as { arrangement: { panels: object } }).arrangement.panels)).toEqual(['tasks'])
  })
})
