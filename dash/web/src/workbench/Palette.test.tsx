// The command palette and the keys sheet in the whole page (board 19, by destination since Z27): Ctrl K
// opens it on a short list, a search finds places, commands and items, and its foot says where the one marked
// leads; Enter goes there or runs the command, Ctrl Enter opens an area's panel beside or picks a run, and no key
// acts while the user types.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { toast } from '@/components/ui/toast'
import type { ManifestPiece } from '@/lib/extensions'
import { PrefsStore } from '@/lib/prefs'
import type { TerminalInfo } from '@/lib/terminals'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { appWindow } from '@/test/app-window'
import { report, withForge } from '@/test/harnesses'
import { harbor } from '@/test/pieces'
import { runDetail, runSummary, task, whole } from '@/test/runs'
import { fakeWindows } from '@/test/workbench'
import { BAR_VIEWS_KEY, MAX_BAR_VIEWS } from './bar-views'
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

const session = (id: string, over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id, title: 'zsh', command: ['zsh'], dir: '/src/payments-api', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0, ...over,
})

async function renderApp(prefs: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
  const asked = stubFetch({
    '/app/prefs': { 'setup.done': true, ...prefs },
    '/app/layouts': { layouts: [], read_only: false },
    '/api/projects': { projects: [{ id: 'p1', name: 'payments-api', root: '/src/payments-api', exists: true, runs: 3, live: 1 }] },
    ...routes,
  })
  window.history.replaceState(null, '', '/')
  render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs: RUNS }) }))
  return { asked, event: (topic: string, data: unknown) => act(() => ws.deliver({ type: 'event', topic, data })) }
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

// The address of the result marked, at the palette's foot.
const foot = () => document.querySelector('[data-slot=palette-address]')?.textContent
const names = (options: HTMLElement[]) => options.map((option) => option.textContent!.replace(/\s+/g, ' ').trim())

describe('the command palette', () => {
  it('opens on a short list: the areas while few places were visited, a few commands, and the terminals', async () => {
    const { event } = await renderApp()
    const { dialog } = await openPalette()
    event('harnesses', report())
    event('terminals', {
      sessions: [session('p-a', { nth: 1 }), session('p-b', { title: 'claude · payments-api', harness: 'claude', said: 'Fix the login tests', turn: 'asks', unseen: true }), session('p-c', { running: false, exit_code: 0 })],
      read_only: false,
    })
    const groups = Object.fromEntries(
      within(dialog)
        .getAllByRole('group')
        .map((group) => [group.textContent!.match(/^(Go to|Do|Terminals)/)![1], names(within(group).getAllByRole('option'))]),
    )
    expect(Object.keys(groups)).toEqual(['Go to', 'Do', 'Terminals'])
    expect(groups['Go to']).toEqual(['Runs Alt Shift 2', 'Projects Alt Shift 3', 'Terminals Alt Shift 4', 'Library Alt Shift 5', 'Extensions Alt Shift 6']) // Home is shown
    // what waits comes first: a task's decision and the terminal that asks
    expect(groups.Do[0]).toBe('Go to what waits for you, one after the other 2 waiting Alt Shift A')
    expect(groups.Do.slice(1, 3)).toEqual(['Start a new run Alt Shift N', 'Open a new terminal Alt Shift T'])
    expect(groups.Do[3]).toMatch(/^Open \w+/) // a harness of this machine
    expect(groups.Terminals).toEqual(['claude Fix the login tests · payments-api asks you something', 'zsh 1 payments-api']) // not the one that ended
    expect(within(dialog).queryByText(/results?$/)).toBeNull()
  })

  it('opens on Ctrl K and on the header field, finds a run by its words, and Enter opens it on its page', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    expect(input).toHaveFocus()
    type(input, 'webhook')
    const result = await within(dialog).findByRole('option', { name: /Webhook retries with backoff/ })
    expect(result).toHaveTextContent('asset-sync · 4 merged')
    expect(result).toHaveTextContent('Needs decision')
    expect(within(dialog).getByText('2 results')).toBeInTheDocument() // the run, and its task by the run's words
    expect(result).not.toHaveTextContent('#/runs') // its address is at the foot, once
    await waitFor(() => expect(foot()).toBe('#/runs/k2'))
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
    await waitFor(() => expect(foot()).toBe('#/projects'))
    fireEvent.click(projects[0], { ctrlKey: true })
    await waitFor(() => expect([...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((t) => t.textContent)).toContain('Projects'))
  })

  it('goes to a library list at its address, and offers the address visited last first', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'skills')
    const option = await within(dialog).findByRole('option', { name: 'Skills' })
    await waitFor(() => expect(foot()).toBe('#/library/skills'))
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/library\/skills/))
    act(() => {
      window.location.hash = '#/runs/all'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const again = (await openPalette()).dialog
    const recent = within(again).getByRole('group', { name: 'Recent' })
    expect(within(again).getAllByRole('group')[0]).toBe(recent)
    expect(names(within(recent).getAllByRole('option'))[0]).toMatch(/^Skills\b/)
    await waitFor(() => expect(foot()).toMatch(/^#\/library\/skills/)) // marked: Enter goes back there
  })

  it('goes to a tab of the run picked, by its name', async () => {
    await renderApp()
    act(() => {
      window.location.hash = '#/runs/k2/tasks'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const { dialog, input } = await openPalette()
    type(input, 'verification')
    const option = await within(dialog).findByRole('option', { name: /^Verification Webhook retries with backoff$/ })
    await waitFor(() => expect(foot()).toBe('#/runs/k2/verification'))
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toBe('#/runs/k2/verification'))
  })

  it('offers an extension’s page about a run once: for the run picked, on its page', async () => {
    const { event } = await renderApp()
    const extension = harbor([])
    const manifest = { ...extension.manifest!, panels: [...extension.manifest!.panels!, { id: 'traffic', title: 'Traffic', page: 'traffic.html', role: 'main' as const, scope: 'run' as const }] }
    event('extensions', { dir: '/x', extensions: [{ ...extension, manifest }] })
    act(() => {
      window.location.hash = '#/runs/k2/tasks'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const { dialog, input } = await openPalette()
    type(input, 'traffic')
    const shown = names(await within(dialog).findAllByRole('option')).filter((n) => n.startsWith('Traffic'))
    expect(shown).toEqual(['Traffic Webhook retries with backoff'])
  })

  it('offers an extension that is off, once: its page has the key that turns it on', async () => {
    const { event } = await renderApp()
    const draft = harbor([], { key: 'dev:harbor', source: 'dev', state: 'consent' })
    event('extensions', { dir: '/x', extensions: [harbor([], { state: 'replaced' }), draft] })
    const { dialog, input } = await openPalette()
    type(input, 'harbor')
    const found = () => names(within(dialog).queryAllByRole('option')).filter((n) => n.startsWith('Harbor'))
    await waitFor(() => expect(found()).toEqual(['Harbor extension · waits for your OK']))
    event('extensions', { dir: '/x', extensions: [harbor([], { state: 'off' })] })
    await waitFor(() => expect(found()).toEqual(['Harbor extension · off']))
    fireEvent.click(within(dialog).getByRole('option', { name: /^Harbor/ }))
    await waitFor(() => expect(window.location.hash).toBe('#/extensions/manage/harbor'))
  })

  it('offers what comes next on the run it stands on, finds the rest by forge’s words too, and asks first', async () => {
    const asked: unknown[] = []
    const { event } = await renderApp({}, {
      '/api/runs/k2/landing': { run: 'k2', gone: false, branch: 'main', has: false, dirty: null, change: null },
      'POST /app/commands': (body: { kind: string }) => {
        asked.push(body)
        return { id: 'c1', kind: body.kind, run: 'k2', line: 'forge', copy: 'forge', state: 'prepared', output: [], prepared: 1, timeout: 120 }
      },
    })
    act(() => {
      window.location.hash = '#/runs/k2/tasks'
    })
    await waitFor(() => expect(areaOn('Runs')).toHaveAttribute('aria-current', 'page'))
    const done = { key: 'k2', goal: 'Webhook retries with backoff', tasks: [task({ status: 'MERGED' })], counts: { MERGED: 1 }, task_count: 1, verification_status: 'PASS', at_work: undefined, approval: undefined }
    event('run:k2', whole(runDetail(done)))
    const { dialog, input } = await openPalette()
    const commands = within(dialog).getByRole('group', { name: 'Do' })
    await waitFor(() => expect(names(within(commands).getAllByRole('option'))).toContain('Take this run into main Webhook retries with backoff'))
    for (const [query, name] of [
      ['take it into main', /^Take this run into main/], // as its key says
      ['integrate', /^Take this run into main/],
      ['final review', /^Have the whole run reviewed/],
      ['follow-up', /^Plan a follow-up/],
    ] as const) {
      type(input, query)
      expect(await within(dialog).findByRole('option', { name })).toBeInTheDocument()
    }
    type(input, 'merge')
    fireEvent.click(await within(dialog).findByRole('option', { name: /^Take this run into main/ }))
    expect(within(await screen.findByRole('alertdialog')).getByText('Take this run into main?')).toBeInTheDocument()
    await waitFor(() => expect(asked).toEqual([{ kind: 'run.integrate', plan: 'k2' }]))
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
    const shown = names(await within(dialog).findAllByRole('option'))
    expect(shown).toContain('Ask Harbor Harbor · retry-backoff')
    expect(shown).toContain('Deploy this run Harbor · Webhook retries with backoff')
    expect(shown.filter((n) => n.startsWith('Watch it'))).toEqual([]) // a row's own entry stays with the row
    fireEvent.click(within(dialog).getByRole('option', { name: /^Deploy this run/ }))
    await waitFor(() => expect([...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((t) => t.textContent)).toContain('Deploys'))
  })

  it('finds a harness, and opens it in the Library', async () => {
    const { event } = await renderApp()
    const { dialog, input } = await openPalette()
    event('harnesses', report())
    type(input, 'opencode')
    const option = await within(dialog).findByRole('option', { name: /^opencode 1\.19\.6 · found$/ })
    await waitFor(() => expect(foot()).toBe('#/library/harnesses/installed?harness=opencode'))
    fireEvent.click(option)
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/library\/harnesses/))
    await waitFor(() => expect(document.querySelector('[data-harness=opencode]')).toHaveAttribute('aria-selected', 'true'))
  })

  it('has what there is to do about a newer Forge: look for one, fetch it, start it', async () => {
    const prepared = { id: 'c1', kind: 'harness.update', line: 'npm install -g @giamme/forge@latest', state: 'prepared', output: [], prepared: 1, timeout: 900 }
    const { asked, event } = await renderApp({}, { 'POST /app/commands': prepared })
    const own = appWindow('darwin')
    // pick chooses what the palette has for the words: one command, by the name it has now.
    const pick = async (name: string) => {
      const { dialog, input } = await openPalette()
      type(input, 'update forge version')
      fireEvent.click(await within(dialog).findByRole('option', { name }))
    }
    event('harnesses', withForge({}, { version: '0.24', state: 'current' }))
    await pick('Look for a newer Forge')
    await waitFor(() => expect(asked.mock.calls.some(([path, init]) => path === '/app/harnesses/check' && init?.method === 'POST')).toBe(true))
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/settings\/about/))

    event('harnesses', withForge())
    await pick('Update Forge to 0.25')
    const update = await screen.findByRole('alertdialog', { name: 'Update Forge to 0.25?' })
    fireEvent.click(within(update).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

    event('harnesses', withForge({ version: '0.25', next: '0.25' }))
    own.tells({ canStart: true })
    await pick('Start Forge 0.25')
    const start = await screen.findByRole('alertdialog', { name: 'Forge 0.25 is here' })
    fireEvent.click(within(start).getByRole('button', { name: 'Later' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('asks for a name in a dialog of its own, whose field has the keys', async () => {
    await renderApp()
    for (const [query, title, role] of [
      ['new workspace', 'New workspace', 'alertdialog'],
      ['new view', 'New view', 'alertdialog'],
      ['save this page', 'Save as a workspace', 'alertdialog'],
      ['pin this page', 'Add a view to the bar', 'dialog'],
      ['open a folder', 'Open a folder', 'dialog'],
    ]) {
      const { input } = await openPalette()
      type(input, query)
      await waitFor(() => expect(foot()).toBe('')) // a command, which has no address
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
      const dialog = await screen.findByRole(role, { name: title })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
      await waitFor(() => expect(within(dialog).getByRole('textbox'), title).toHaveFocus())
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole(role)).toBeNull())
    }
  })

  it('finds a terminal by what it says and shows it, and names one or ends it', async () => {
    const { event, asked } = await renderApp()
    event('terminals', { sessions: [session('p-d', { nth: 1 }), session('p-e', { nth: 2, said: 'Fix the login tests' })], read_only: false })
    const first = await openPalette()
    type(first.input, 'login tests')
    fireEvent.click(await within(first.dialog).findByRole('option', { name: 'zsh 2 Fix the login tests · payments-api' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show the drawer' })).toHaveAttribute('aria-pressed', 'true')) // it has no tile: the drawer
    await waitFor(() => expect(document.querySelector('[data-slot=terminals] [data-chosen]')).toHaveTextContent(/^zsh 2/))

    const second = await openPalette()
    type(second.input, 'zsh 2') // by its name one finds it, not what can be done with it
    expect(names(await within(second.dialog).findAllByRole('option'))).toEqual(['zsh 2 Fix the login tests · payments-api'])
    type(second.input, 'rename zsh 2')
    fireEvent.click(await within(second.dialog).findByRole('option', { name: 'Rename the terminal… zsh 2 · Fix the login tests' }))
    const naming = await screen.findByRole('alertdialog', { name: /Rename zsh 2/ })
    await waitFor(() => expect(within(naming).getByRole('textbox')).toHaveFocus())
    fireEvent.click(within(naming).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

    const third = await openPalette()
    type(third.input, 'end zsh 1')
    fireEvent.click(await within(third.dialog).findByRole('option', { name: 'End the terminal zsh 1 · payments-api' })) // a shell at its prompt: nothing to ask
    await waitFor(() => expect(asked.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([path]) => path)).toEqual(['/app/terminals/p-d']))
  })

  it('says what a command would do now, and forgets no slip of the finger', async () => {
    await renderApp()
    const { dialog, input } = await openPalette()
    type(input, 'undo')
    expect(names(await within(dialog).findAllByRole('option'))).toContain('Undo the last change to the page nothing to undo Ctrl Z')
    type(input, 'maximse')
    expect(await within(dialog).findByRole('option', { name: /^Maximise the panel, or restore it/ })).toBeInTheDocument()
  })

  // Gone from the list, its name was a sentence that nothing matches: the goal of a new run.
  it('keeps a command that cannot be done now, and says why', async () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('')
    const views = Array.from({ length: MAX_BAR_VIEWS }, (_, n) => ({ id: `v-full${n}`, name: `View ${n}`, icon: 'star', address: '#/runs/all' }))
    await renderApp({ [BAR_VIEWS_KEY]: views })
    const { dialog, input } = await openPalette()
    fireEvent.change(input, { target: { value: 'pin this page to the bar' } })
    expect(await within(dialog).findByRole('option', { name: /^Pin this page to the bar… the bar is full/ })).toHaveAttribute('data-highlighted')
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(told).toHaveBeenCalledWith(expect.objectContaining({ title: 'The bar holds 12 views at most' })))
    expect(window.location.hash).toBe('#/home')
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

  it('opens from the window of a panel too, which has the app’s keys, and brings the app’s to the front', async () => {
    const windows = fakeWindows()
    await renderApp()
    act(() => void (window.location.hash = '#/runs/k1/tasks'))
    await waitFor(() => expect(document.querySelector('.dv-tab')).not.toBeNull())
    fireEvent.keyDown(document.body, { code: 'KeyO', key: 'O', altKey: true, shiftKey: true })
    await waitFor(() => expect(windows[0]?.document.title).toMatch(/ · Forge$/))
    const front = vi.fn(() => window)
    windows[0].open = front
    const press = (init: KeyboardEventInit) => act(() => void windows[0].document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, view: windows[0] })))
    press({ code: 'KeyK', key: 'k', ctrlKey: true })
    expect(await screen.findByRole('dialog', { name: 'Search or run a command' })).toBeInTheDocument()
    expect(front).toHaveBeenCalledExactlyOnceWith('', window.name)
    expect(window.name).toMatch(/^forge-/)
    press({ code: 'KeyK', key: 'k', ctrlKey: true })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Search or run a command' })).toBeNull())
    // What is about the panel is done where it is.
    front.mockClear()
    press({ code: 'KeyW', key: 'W', altKey: true, shiftKey: true })
    await waitFor(() => expect(windows[0].closed).toBe(true))
    expect(front).not.toHaveBeenCalled()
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
