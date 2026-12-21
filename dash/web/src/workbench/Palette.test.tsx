// The command palette and the keys sheet in the whole page (board 19): Ctrl K opens it, a search finds
// runs, tasks, panels and commands, Enter opens a run in the Run layout or runs a command, Ctrl Enter
// opens a panel beside, and no key acts while the user types.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { PrefsStore } from '@/lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { KEYMAP, shortcut, words } from './keys'
import { RAIL_PANELS } from './store'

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
  render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('.dv-dockview, [class*=dockview]')).not.toBeNull())
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: RUNS }) }))
}

async function openPalette() {
  fireEvent.keyDown(document.body, { code: 'KeyK', key: 'k', ctrlKey: true })
  const dialog = await screen.findByRole('dialog', { name: 'Search or run a command' })
  return { dialog, input: within(dialog).getByRole('combobox', { name: 'Search or run a command' }) }
}

function type(input: HTMLElement, text: string) {
  fireEvent.change(input, { target: { value: text } })
}

describe('the command palette', () => {
  it('opens on Ctrl K and on the header field, finds a run by its words, and Enter opens it in the Run layout', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    expect(input).toHaveFocus()
    type(input, 'webhook')
    const result = await within(dialog).findByRole('option', { name: /Webhook retries with backoff/ })
    expect(result).toHaveTextContent('asset-sync · 4 merged')
    expect(result).toHaveTextContent('Needs decision')
    expect(within(dialog).getByText('2 results')).toBeInTheDocument() // the run, and its task by the run's words
    expect(within(dialog).getAllByRole('group')[0]).toHaveAccessibleName('Runs')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Run layout' })).toHaveAttribute('aria-pressed', 'true')

    // the header's field opens it too, and Ctrl K closes it again
    fireEvent.click(screen.getByRole('button', { name: /^Search or run a command/ }))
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
    const left = screen.getByRole('button', { name: 'Show the left dock' })
    expect(left).toHaveAttribute('aria-pressed', 'true')
    const { dialog, input } = await openPalette()
    type(input, 'left dock')
    const option = await within(dialog).findByRole('option', { name: /Show or hide the left dock/ })
    expect(option).toHaveTextContent('Alt Shift L')
    fireEvent.click(option)
    await waitFor(() => expect(left).toHaveAttribute('aria-pressed', 'false'))
  })

  it('holds every command of the keyboard map, with its keys', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    for (const [, command] of KEYMAP) {
      if (command.kind === 'palette') continue // the palette itself
      const [name, keys] =
        command.kind === 'layout'
          ? [['Home', 'Run', 'Terminals', 'Harnesses'][command.index], shortcut(command)]
          : command.kind === 'panel'
            ? [RAIL_PANELS[command.index]?.title, shortcut(command)]
            : [words(command), shortcut(command)]
      if (!name) continue // a layout key with no layout of the user's on it yet
      type(input, name)
      const options = await within(dialog).findAllByRole('option')
      // A panel with a layout or screen of its name (Skills, Harnesses...) is that one result: Enter goes
      // to the place, so the result carries the place's key, not the panel's.
      const place = command.kind === 'panel' && options.some((o) => new RegExp(`(Switch to|Open) the ${name} (layout|screen)`).test(o.textContent ?? ''))
      expect(
        options.some((o) => o.textContent?.includes(name) && (place || o.textContent?.includes(keys!))),
        `${name} (${keys})`,
      ).toBe(true)
    }
  })

  it('opens a panel beside the active one on Ctrl Enter', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'worktrees panel')
    expect(await within(dialog).findByRole('option', { name: /Open the Worktrees panel/ })).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
    expect(document.querySelector('[data-slot=panel-tab]')).not.toBeNull()
    expect([...document.querySelectorAll('[data-slot=panel-tab]')].map((t) => t.textContent)).toContain('Worktrees')
  })

  it('gives one result per name: the Skills screen, which opens its panel beside on Ctrl Enter', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'skills')
    const options = await within(dialog).findAllByRole('option')
    const skills = options.filter((o) => /\bSkills (screen|panel)\b/.test(o.textContent ?? ''))
    expect(skills.map((o) => o.textContent)).toEqual([expect.stringContaining('Open the Skills screen')])
  })

  it('lets no key act while the user types, and shows the keyboard map on ?', async () => {
    await renderApp()
    const { input } = await openPalette()
    fireEvent.keyDown(input, { key: '?', code: 'Slash', shiftKey: true })
    fireEvent.keyDown(input, { code: 'Digit2', key: '2', altKey: true, shiftKey: true })
    expect(screen.queryByRole('dialog', { name: 'Keyboard keys' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Home layout', hidden: true })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())

    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true })
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard keys' })
    const app = within(sheet).getByRole('region', { name: 'The app' })
    expect(app).toHaveTextContent('Search or run a commandCtrl K')
    expect(app).toHaveTextContent('Show the keyboard keys?')
    expect(within(sheet).getByRole('region', { name: 'Layouts and panels' })).toHaveTextContent('The Run layoutAlt Shift 2')
    // a key pressed in the sheet does not move the workbench behind it
    fireEvent.keyDown(sheet, { code: 'Digit2', key: '2', altKey: true, shiftKey: true })
    expect(screen.getByRole('button', { name: 'Home layout', hidden: true })).toHaveAttribute('aria-pressed', 'true')
  })
})
