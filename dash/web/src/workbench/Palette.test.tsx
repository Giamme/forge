// The command palette and the keys sheet in the whole page (board 19, by destination since Z27): Ctrl K
// opens it, a search finds places, commands and items, each place with its address; Enter goes there or
// runs the command, Ctrl Enter opens an area's panel beside or picks a run, and no key acts while the
// user types.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import type { ManifestPiece } from '@/lib/extensions'
import { PrefsStore } from '@/lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { report } from '@/test/harnesses'
import { harbor } from '@/test/pieces'
import { runSummary, whole } from '@/test/runs'
import { KEYMAP, shortcut, words } from './keys'
import { BAR_AREAS } from './pages'

afterEach(() => {
  cleanup() // before the fetch goes: the page saves its layout as it closes
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const RUNS = [
  runSummary(),
  runSummary({
    key: 'k2',
    run_id: '20261217-080000-aa11',
    repo: 'asset-sync',
    repo_root: '/src/asset-sync',
    goal: 'Webhook retries with backoff',
    counts: { MERGED: 4, NEEDS_DECISION: 1 },
    task_count: 5,
    task_statuses: [{ id: 'retry-backoff', status: 'NEEDS_DECISION', difficulty: 'hard', title: 'Parallel uploads in the asset sync', accepted: false }],
  }),
]

async function renderApp(prefs: Record<string, unknown> = {}) {
  stubFetch({
    '/app/prefs': { 'setup.done': true, ...prefs },
    '/app/layouts': { layouts: [], read_only: false },
    '/api/projects': { projects: [{ id: 'p1', name: 'payments-api', root: '/src/payments-api', exists: true, runs: 3, live: 1 }] },
  })
  window.history.replaceState(null, '', '/')
  render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: RUNS }) }))
  return { event: (topic: string, data: unknown) => act(() => ws.deliver({ type: 'event', topic, data })) }
}

async function openPalette() {
  fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', ctrlKey: true })
  const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
  return { dialog, input: within(dialog).getByRole('combobox', { name: 'Search or run a command' }) }
}

// The area bar's tile: read by its label, since a dialog hides the page from the accessibility tree.
function areaOn(name: string) {
  return document.querySelector(`[data-slot=area-bar] a[aria-label="${name}"]`)
}

function type(input: HTMLElement, text: string) {
  fireEvent.change(input, { target: { value: text } })
}

describe('the command palette', () => {
  it('opens on Ctrl K and on the header field, finds a run by its words, and Enter opens it on its page', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    expect(input).toHaveFocus()
    type(input, 'webhook')
    const result = await within(dialog).findByRole('option', { name: /Webhook retries with backoff/ })
    expect(result).toHaveTextContent('asset-sync · 4 merged')
    expect(result).toHaveTextContent('Needs decision')
    expect(within(dialog).getByText('2 results')).toBeInTheDocument() // the run, and its task by the run's words
    expect(result).toHaveTextContent('#/runs/k2') // its address
    expect(within(dialog).getAllByRole('group')[0]).toHaveAccessibleName('Runs')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/runs\/k2\b/))
    expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page')

    // the header's field opens it too, and Ctrl K closes it again
    fireEvent.click(screen.getByRole('button', { name: /^Search or go to/ }))
    const again = await screen.findByRole('dialog', { name: 'Search or run a command' })
    fireEvent.keyDown(within(again).getByRole('combobox'), { code: 'KeyK', key: 'k', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
  })

  it('finds a task by its run and opens it, and lists the projects', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'retr')
    const sections = await within(dialog).findAllByRole('group')
    expect(sections[0]).toHaveAccessibleName('Tasks') // the best match first
    expect(within(sections[0]).getByRole('option', { name: /retry-backoff/ })).toHaveTextContent('Parallel uploads in the asset sync')
    type(input, 'payments-api')
    expect(await within(dialog).findByRole('option', { name: /payments-api \/src\/payments-api/ })).toBeInTheDocument()
  })

  it('runs a command from the keyboard map, with its keys beside it', async () => {
    await renderApp()
    const drawer = screen.getByRole('button', { name: 'Show the drawer' })
    const was = drawer.getAttribute('aria-pressed')
    const { dialog, input } = await openPalette()
    type(input, 'hide the drawer')
    const option = await within(dialog).findByRole('option', { name: /Show or hide the drawer/ })
    expect(option).toHaveTextContent('Alt Shift J')
    fireEvent.click(option)
    await waitFor(() => expect(drawer).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true'))
  })

  it('holds every command of the keyboard map, with its keys', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    for (const [, command] of KEYMAP) {
      if (command.kind === 'palette') continue // the palette itself
      if (command.kind === 'view') continue // no view of the user's on the bar yet
      const name = command.kind === 'area' ? BAR_AREAS[command.index].title : words(command)
      const keys = shortcut(command)!
      type(input, name)
      const options = await within(dialog).findAllByRole('option')
      expect(
        options.some((o) => o.textContent?.includes(name) && o.textContent?.includes(keys)),
        `${name} (${keys})`,
      ).toBe(true)
    }
  })

  it('opens a panel no page holds here, or beside the active one on Ctrl Enter', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'chats')
    expect(await within(dialog).findByRole('option', { name: /Open the Chats panel here/ })).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
    expect([...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((t) => t.textContent)).toContain('Chats')
  })

  it('gives one result a place: the Projects area, with its address, which opens its panel beside on Ctrl Enter', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'projects')
    const goTo = (await within(dialog).findAllByRole('group')).find((g) => g.getAttribute('aria-labelledby') && within(g).queryByText('Go to'))!
    const projects = within(goTo)
      .getAllByRole('option')
      .filter((o) => /^Projects\b/.test(o.textContent ?? ''))
    expect(projects).toHaveLength(1)
    expect(within(dialog).queryByRole('option', { name: /Open the Projects panel/ })).toBeNull() // no pair of a screen and a panel
    expect(projects[0]).toHaveTextContent('#/projects')
    fireEvent.click(projects[0], { ctrlKey: true })
    await waitFor(() => expect([...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((t) => t.textContent)).toContain('Projects'))
  })

  it('goes to a library list at its address, and offers the address visited last first', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'skills')
    const option = await within(dialog).findByRole('option', { name: /^Skills\b.*#\/library\/skills$/ })
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/library\/skills/))
    act(() => {
      window.location.hash = '#/runs/all'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const again = (await openPalette()).dialog
    const first = within(within(again).getAllByRole('group')[0]).getAllByRole('option')[0]
    expect(first).toHaveTextContent(/^Skills.*#\/library\/skills/)
  })

  it('goes to a tab of the run picked, by its name', async () => {
    await renderApp()
    act(() => {
      window.location.hash = '#/runs/k2/tasks'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const { dialog, input } = await openPalette()
    type(input, 'verification')
    const option = await within(dialog).findByRole('option', { name: /^Verification Webhook retries with backoff #\/runs\/k2\/verification$/ })
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toBe('#/runs/k2/verification'))
  })

  it('offers what the extensions add to the run and the task picked, and presses it', async () => {
    const piece = (id: string, slot: string, title: string, more: Partial<ManifestPiece> = {}) => ({ id, slot, kind: 'key', title, open: 'deploys', ...more }) as ManifestPiece
    const { event } = await renderApp()
    event('extensions', { dir: '/x', extensions: [harbor([piece('deploy', 'run.header', 'Deploy this run'), piece('ask', 'task.actions', 'Ask Harbor'), piece('row', 'runs.row', 'Watch it')])] })
    act(() => {
      window.location.hash = '#/runs/k2/tasks?task=retry-backoff'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const { dialog, input } = await openPalette()
    type(input, 'harbor')
    const names = (await within(dialog).findAllByRole('option')).map((o) => o.textContent!.replace(/\s+/g, ' ').trim())
    expect(names).toContain('Ask Harbor Harbor · retry-backoff')
    expect(names).toContain('Deploy this run Harbor · Webhook retries with backoff')
    expect(names.filter((n) => n.startsWith('Watch it'))).toEqual([]) // a row's own entry stays with the row
    fireEvent.click(within(dialog).getByRole('option', { name: /^Deploy this run/ }))
    await waitFor(() => expect([...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((t) => t.textContent)).toContain('Deploys'))
  })

  it('finds a harness, and opens it in the Library', async () => {
    const { event } = await renderApp()
    const { dialog, input } = await openPalette()
    event('harnesses', report())
    type(input, 'opencode')
    const option = await within(dialog).findByRole('option', { name: /^opencode 1\.19\.6 · found #\/library\/harnesses\/installed\?harness=opencode$/ })
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/library\/harnesses/))
    await waitFor(() => expect(document.querySelector('[data-harness=opencode]')).toHaveAttribute('aria-selected', 'true'))
  })

  it('starts a run from a sentence: New run holds it as the goal', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'login redirect')
    expect(await within(dialog).findByText(/Nothing matches “login redirect”/)).toBeInTheDocument()
    type(input, 'fix the login redirect')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/new\/describe/))
    expect(await screen.findByRole('textbox', { name: 'What should this run do?' })).toHaveValue('fix the login redirect')
  })

  it('goes to an address pasted whole, by the name of what it shows', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'http://127.0.0.1:8790/#/runs/k2/changes?task=retry-backoff')
    const option = await within(dialog).findByRole('option')
    expect(option).toHaveTextContent('Webhook retries with backoff · Changes · retry-backoff')
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toBe('#/runs/k2/changes?task=retry-backoff'))
  })

  it('keeps every key to itself while it is open, and shows the keyboard map on ?', async () => {
    await renderApp()
    const { input } = await openPalette()
    fireEvent.keyDown(input, { key: '?', code: 'Slash', shiftKey: true })
    fireEvent.keyDown(input, { code: 'Digit2', key: '2', altKey: true, shiftKey: true })
    expect(screen.queryByRole('dialog', { name: 'Keyboard keys' })).toBeNull()
    expect(areaOn('Home')).toHaveAttribute('aria-current', 'page')
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())

    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true })
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard keys' })
    const app = within(sheet).getByRole('region', { name: 'The app' })
    expect(app).toHaveTextContent('Search or run a commandCtrl K')
    expect(app).toHaveTextContent('Show the keyboard keys?')
    expect(within(sheet).getByRole('region', { name: 'Areas and views' })).toHaveTextContent(/Runs\s*Alt Shift 2 or Ctrl 2/)
    // a key pressed in the sheet does not move the workbench behind it
    fireEvent.keyDown(sheet, { code: 'Digit2', key: '2', altKey: true, shiftKey: true })
    expect(areaOn('Home')).toHaveAttribute('aria-current', 'page')
  })
})
