// The Terminals panel of the drawer (F2, Z23): a tab per terminal the app has, one on screen, New, the menu of a
// terminal, ending it, starting it again, and which terminal the window shows kept for a reload. The terminal itself
// (xterm.js) is a stand-in here: terminal-view.test.tsx and the browser check cover it.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, useImperativeHandle } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { Use } from '@/lib/harnesses'
import { showTerminal, wantedTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { FakeWebSocket } from '@/test/fakes'
import { report, harnessUse } from '@/test/harnesses'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { closeInside } from '@/workbench/panel-close'
import { focusPanel } from '@/workbench/panel-focus'
import type { PanelDef } from '@/workbench/panels'
import { TerminalAsks } from './terminal-asks'
import { SHOWN_KEY } from './terminal-parts'
import TerminalsPanel from './terminals'
import type { TerminalViewProps } from './terminal-view'

const views = vi.hoisted(() => ({ props: new Map<string, TerminalViewProps>(), focused: [] as string[] }))

vi.mock('./terminal-view', () => ({
  TerminalView(props: TerminalViewProps) {
    views.props.set(props.session.id, props)
    useImperativeHandle(props.ref, () => ({
      focus: () => views.focused.push(props.session.id) > 0,
      size: () => ({ cols: 120, rows: 32 }),
      element: () => null,
      find: () => props.onSearch(),
    }))
    return createElement('div', { 'data-testid': `view ${props.session.id}`, 'data-searching': props.searching ? '' : undefined })
  },
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
  views.props.clear()
  views.focused = []
  sessionStorage.clear()
  vi.restoreAllMocks()
})

const DEF = { id: 'terminals' } as PanelDef

function info(id: string, more: Partial<TerminalInfo> = {}): TerminalInfo {
  return {
    id,
    title: `shell ${id}`,
    command: ['/bin/bash'],
    dir: '/home/me',
    opener: 'you',
    cols: 80,
    rows: 24,
    pid: 100,
    started: '2026-12-16T22:00:00Z',
    running: true,
    attached: 1,
    ...more,
  }
}

function list(sessions: TerminalInfo[], more: Partial<TerminalList> = {}): TerminalList {
  return { sessions, max: 16, read_only: false, ...more }
}

// The app: POST /app/terminals opens t<n> (or answers with failure), POST /app/harnesses/<id>/sessions
// opens t<n> running that harness, DELETE closes, the usage list answers uses; every request kept.
function app(m: PanelHarness, { failure, uses = [] }: { failure?: { status: number; detail: string }; uses?: Use[] } = {}) {
  let next = 1
  const requests: { method: string; path: string; body?: unknown }[] = []
  m.fetch.mockImplementation(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ method, path, body })
    if (method === 'POST' && path === '/app/terminals') {
      if (failure) return new Response(JSON.stringify({ error: 'refused', detail: failure.detail }), { status: failure.status })
      const id = `t${next++}`
      return new Response(JSON.stringify(info(id, { title: body?.title ?? `shell ${id}` })), { status: 201 })
    }
    const harness = /^\/app\/harnesses\/([^/]+)\/sessions$/.exec(path)
    if (method === 'POST' && harness) {
      const id = `t${next++}`
      const title = `${harness[1]} · ${body?.dir ? body.dir.split('/').pop() : 'home'} · ${body?.model ?? 'its default'}`
      return new Response(JSON.stringify(info(id, { harness: harness[1], title, dir: body?.dir ?? '/home/me' })), { status: 201 })
    }
    if (path === '/app/harnesses/usage') return new Response(JSON.stringify({ uses }), { status: 200 })
    return new Response('{}', { status: 200 })
  })
  return requests
}

// Each terminal's key: the first button of its item (the second ends it).
const tabs = () =>
  within(screen.getByRole('list', { name: 'Terminals' }))
    .queryAllByRole('listitem')
    .map((item) => within(item).getAllByRole('button')[0])
const tab = (name: RegExp) => {
  const found = tabs().find((key) => name.test(key.textContent ?? ''))
  if (!found) throw new Error(`no terminal key matches ${name}`)
  return found
}
const panes = () => [...document.querySelectorAll<HTMLElement>('[data-slot="terminal-pane"]:not([hidden])')].map((pane) => pane.getAttribute('aria-label'))
const drawn = () => document.querySelectorAll('[data-slot="terminal-pane"]').length
const more = async (entry: RegExp | string) => {
  await userEvent.click(screen.getByRole('button', { name: 'More for terminals' }))
  await userEvent.click(await screen.findByRole(/List/.test(String(entry)) ? 'menuitemcheckbox' : 'menuitem', { name: entry }))
}
const deleted = (requests: { method: string; path: string }[]) => requests.filter((r) => r.method === 'DELETE').map((r) => r.path)

describe('Terminals', () => {
  it('waits for the list, then offers a first terminal', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    expect(document.querySelector('[data-slot="terminals"]')).toHaveAttribute('aria-busy', 'true')
    m.event('terminals', list([]))
    expect(screen.getByText('No terminal open')).toBeInTheDocument()
    // The drawer opens to type in it: the key that opens a terminal has the keys while there is none.
    act(() => void focusPanel('terminals'))
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: 'New terminal' }).at(-1))
    await userEvent.click(screen.getByRole('button', { name: 'More for terminals' }))
    expect(screen.queryByRole('menuitem', { name: /Find/ })).not.toBeInTheDocument()
  })

  it('opens no terminal in read-only mode', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([], { read_only: true }))
    expect(screen.getByText('The app is read-only: it opens no terminal.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^New terminal$/ })).toBeDisabled() // the toolbar's
    expect(screen.getAllByRole('button', { name: 'New terminal' })).toHaveLength(1)
  })

  it('opens a terminal at the size of the one in front, and shows it before the list has it', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    m.event('terminals', list([]))
    await userEvent.click(screen.getAllByRole('button', { name: 'New terminal' }).at(-1)!)
    await waitFor(() => expect(tabs()).toHaveLength(1))
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({})
    expect(panes()).toEqual(['shell t1'])
    await waitFor(() => expect(views.focused).toEqual(['t1']))
    m.event('terminals', list([info('t1', { folder: '/src/shop' })]))
    expect(tabs()).toHaveLength(1)
    // A second one, from the toolbar: in the folder that t1 is in now, and at its size.
    await userEvent.click(screen.getAllByRole('button', { name: 'New terminal' })[0])
    await waitFor(() => expect(tabs()).toHaveLength(2))
    expect(requests.filter((r) => r.method === 'POST').at(-1)?.body).toEqual({ cols: 120, rows: 32, dir: '/src/shop' })
    expect(panes()).toEqual(['shell t2'])
    expect(tabs().map((key) => key.getAttribute('aria-current'))).toEqual([null, 'true'])
  })

  it('opens it in the folder of the project that the page is about', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    vi.spyOn(m.store, 'launchHere').mockReturnValue({ dir: '/src/forge' })
    m.event('terminals', list([info('t9', { folder: '/src/shop' })]))
    await userEvent.click(screen.getByRole('button', { name: 'New terminal' }))
    await waitFor(() => expect(requests.find((r) => r.method === 'POST')?.body).toMatchObject({ dir: '/src/forge' }))
  })

  it('shows one terminal, drawn once it was shown, and gives it the keys', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t3']) // the newest, at first
    expect(drawn()).toBe(1) // the others stream nothing to this window
    await userEvent.click(tab(/shell t1/))
    expect(panes()).toEqual(['shell t1'])
    expect(drawn()).toBe(2)
    expect(tab(/shell t1/)).toHaveAttribute('aria-current', 'true')
    await waitFor(() => expect(views.focused.at(-1)).toBe('t1'))
    act(() => void focusPanel('terminals')) // the drawer's key gives them to the one on screen
    expect(views.focused).toEqual(['t1', 't1'])
  })

  it('says of each terminal whether it works or waits for the person', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1', { harness: 'claude', title: 'claude · forge', said: 'Fix the login tests', turn: 'work' }), info('t2', { harness: 'claude', title: 'claude · forge', nth: 2, turn: 'asks' })]))
    expect(within(tab(/Fix the login/)).getByRole('img', { name: 'at work' })).toBeInTheDocument()
    expect(within(tab(/claude 2/)).getByRole('img', { name: 'asks you something' })).toBeInTheDocument()
  })

  it('ends a shell at its prompt at once, and shows the one beside it', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    m.event('terminals', list([info('t1'), info('t2')]))
    await userEvent.click(screen.getByRole('button', { name: 'End shell t2' }))
    expect(deleted(requests)).toEqual(['/app/terminals/t2'])
    expect(panes()).toEqual(['shell t1'])
    await waitFor(() => expect(views.focused.at(-1)).toBe('t1'))
    m.event('terminals', list([info('t1')]))
    expect(tabs()).toHaveLength(1)
  })

  it('asks before it ends what a terminal runs, by the key and by a middle click', async () => {
    const m = await renderPanel(
      <>
        <TerminalsPanel def={DEF} />
        <TerminalAsks />
      </>,
    )
    const requests = app(m)
    m.event('terminals', list([info('t1', { runs: 'npm run dev' }), info('t2', { running: false, exit_code: 0 })]))
    await userEvent.click(screen.getByRole('button', { name: 'End npm run dev, and what runs in it' }))
    expect(await screen.findByRole('alertdialog', { name: 'End npm run dev?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(deleted(requests)).toEqual([])
    await userEvent.pointer({ keys: '[MouseMiddle]', target: tab(/npm run dev/) })
    await userEvent.click(await screen.findByRole('button', { name: 'End it' }))
    expect(deleted(requests)).toEqual(['/app/terminals/t1'])
    // One that has ended goes at once.
    await userEvent.click(screen.getByRole('button', { name: 'Take shell t2 off the list' }))
    expect(deleted(requests)).toEqual(['/app/terminals/t1', '/app/terminals/t2'])
  })

  it('ends the one in front by Cmd W, asking as its × does, and puts the drawer away with the last one', async () => {
    const m = await renderPanel(
      <>
        <TerminalsPanel def={DEF} />
        <TerminalAsks />
      </>,
    )
    const requests = app(m)
    const drawer = vi.spyOn(m.store, 'toggleRegion').mockImplementation(() => undefined)
    vi.spyOn(m.store, 'inDrawer').mockReturnValue(true)
    vi.spyOn(m.store, 'regionShown').mockReturnValue(true)
    m.event('terminals', list([info('t1', { runs: 'npm run dev' }), info('t2')]))
    act(() => expect(closeInside('terminals')).toBe(true))
    expect(deleted(requests)).toEqual(['/app/terminals/t2'])
    expect(panes()).toEqual(['npm run dev'])
    m.event('terminals', list([info('t1', { runs: 'npm run dev' })]))
    expect(drawer).not.toHaveBeenCalled()

    act(() => expect(closeInside('terminals')).toBe(true))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(drawer).not.toHaveBeenCalled()
    act(() => expect(closeInside('terminals')).toBe(true))
    await userEvent.click(await screen.findByRole('button', { name: 'End it' }))
    expect(deleted(requests)).toEqual(['/app/terminals/t2', '/app/terminals/t1'])
    expect(drawer.mock.calls).toEqual([['drawer']])
    m.event('terminals', list([]))
    expect(closeInside('terminals')).toBe(false) // nothing is left to end: the drawer goes by itself
  })

  it('has a menu for each terminal, at a right click and behind More', async () => {
    const m = await renderPanel(
      <>
        <TerminalsPanel def={DEF} />
        <TerminalAsks />
      </>,
    )
    const requests = app(m)
    const moved = vi.spyOn(m.store, 'openInTerminals').mockImplementation(() => {})
    m.event('terminals', list([info('t0'), info('t1')]))
    fireEvent.contextMenu(tab(/shell t0/))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Open in Terminals' }))
    expect(moved).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't0' }))
    await more('Open in Terminals')
    expect(moved).toHaveBeenLastCalledWith(expect.objectContaining({ id: 't1' }))
    await more('Rename…')
    const field = await screen.findByRole('textbox', { name: 'Name' })
    await waitFor(() => expect(field).toHaveFocus())
    await userEvent.keyboard('the server{Enter}') // what it was called is selected: typing takes its place
    expect(requests).toContainEqual({ method: 'POST', path: '/app/terminals/t1/name', body: { name: 'the server' } })
  })

  it('marks an ended terminal, and starts it again in the same place', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    m.event('terminals', list([info('t9', { running: false, exit_code: 2, title: 'tests', command: ['make', 'test'], dir: '/src' })]))
    expect(tab(/tests/)).toHaveTextContent('exit 2')
    expect(tab(/tests/)).toContainHTML('ended with exit 2')
    act(() => views.props.get('t9')!.onRestart())
    await waitFor(() => expect(panes()).toEqual(['tests']))
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ cols: 120, rows: 32, command: ['make', 'test'], dir: '/src', title: 'tests' })
    await waitFor(() => expect(requests).toContainEqual({ method: 'DELETE', path: '/app/terminals/t9', body: undefined }))
    expect(views.props.has('t1')).toBe(true)
  })

  it('says why a terminal did not open', async () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('')
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    app(m, { failure: { status: 429, detail: '16 terminals are open: close one first' } })
    m.event('terminals', list([info('t1')]))
    await userEvent.click(screen.getByRole('button', { name: 'New terminal' }))
    await waitFor(() => expect(told).toHaveBeenCalledWith(expect.objectContaining({ title: 'The terminal did not start', description: '16 terminals are open: close one first.' })))
    expect(tabs()).toHaveLength(1)
  })

  it('finds in the terminal in front', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1')]))
    await more(/Find/)
    expect(screen.getByTestId('view t1')).toHaveAttribute('data-searching')
    act(() => views.props.get('t1')!.onSearchClose())
    expect(screen.getByTestId('view t1')).not.toHaveAttribute('data-searching')
    act(() => views.props.get('t1')!.onSearch()) // the find keys in the terminal
    expect(screen.getByTestId('view t1')).toHaveAttribute('data-searching')
  })

  it("keeps the window's terminal for a reload, and shows the newest once that one is gone", async () => {
    sessionStorage.setItem(SHOWN_KEY, 't2')
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t2'])
    m.event('terminals', list([info('t1'), info('t3')]))
    expect(panes()).toEqual(['shell t3'])
    await waitFor(() => expect(sessionStorage.getItem(SHOWN_KEY)).toBe('t3'))
  })
})

describe('Terminals: the launcher and the session list', () => {
  const RUNS = {
    runs: [
      runSummary({ key: 'k1', repo: '/src/forge', repo_root: '/src/forge', updated: 1_765_900_900 }),
      runSummary({ key: 'k2', repo: '/src/catalog', repo_root: '/src/catalog', updated: 1_765_900_100 }),
    ],
  }
  const form = () => screen.getByRole('form', { name: 'Open a terminal' })
  const launcher = () => userEvent.click(screen.getByRole('button', { name: 'Open a harness or a shell in a folder' }))
  const select = (name: RegExp) => within(form()).getByRole('combobox', { name })
  const options = (box: HTMLElement) => within(box).getAllByRole('option').map((option) => option.textContent)

  it('opens a harness in a project folder with a model, at the size of the terminal in front', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    m.event('terminals', list([info('t0')]))
    await launcher()
    expect(screen.getByRole('dialog', { name: 'Open a harness or a shell in a folder' })).toContainElement(form())
    m.event('harnesses', report())
    m.send('runs', RUNS)
    // The installed harnesses (antigravity is not), then a plain shell, which needs no model.
    expect(options(select(/^Open/))).toEqual(['codex', 'claude', 'openclaude', 'opencode', 'grok', 'Plain shell'])
    expect(select(/^Open/)).toHaveValue('shell')
    expect(within(form()).queryByRole('combobox', { name: /^Model/ })).not.toBeInTheDocument()
    // The folders forge's runs worked in, the most recent first.
    expect(options(select(/^In/))).toEqual(['Home folder', 'forge', 'catalog'])
    await userEvent.selectOptions(select(/^Open/), 'codex')
    await userEvent.selectOptions(select(/^In/), '/src/forge')
    expect(options(select(/^Model/))).toEqual(['Its default', 'sol', 'luna'])
    await userEvent.selectOptions(select(/^Model/), 'sol')
    await userEvent.click(within(form()).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(panes()).toEqual(['codex · sol']))
    expect(requests.filter((r) => r.method === 'POST')).toEqual([
      { method: 'POST', path: '/app/harnesses/codex/sessions', body: { dir: '/src/forge', model: 'sol', cols: 120, rows: 32 } },
    ])
    // What to open and where is kept for next time; the model is the one Settings has, or the harness's own.
    expect(m.saved.get('terminal.launch.harness')).toBe('codex')
    expect(m.saved.get('terminal.launch.dir')).toBe('/src/forge')
    expect(m.saved.get('terminal.launch.models')).toBeUndefined()
  })

  it('starts a harness with the model Settings has for it, when the harness has that model', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />, { values: { 'terminal.launch.harness': 'codex', 'terminal.launch.models': { codex: 'luna', claude: 'gone' } } })
    const requests = app(m)
    m.event('terminals', list([]))
    await launcher()
    m.event('harnesses', report())
    expect(select(/^Model/)).toHaveValue('luna')
    await userEvent.selectOptions(select(/^Open/), 'claude')
    expect(select(/^Model/)).toHaveValue('') // no model of claude has that name any more
    await userEvent.selectOptions(select(/^Open/), 'codex')
    await userEvent.click(within(form()).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(requests.some((r) => r.path === '/app/harnesses/codex/sessions')).toBe(true))
    expect(requests.find((r) => r.path === '/app/harnesses/codex/sessions')?.body).toMatchObject({ model: 'luna' })
  })

  it('opens a plain shell in the folder chosen last time', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />, { values: { 'terminal.launch.dir': '/src/catalog' } })
    const requests = app(m)
    m.event('terminals', list([]))
    await launcher()
    expect(options(select(/^In/))).toEqual(['Home folder', 'catalog']) // before any run lists it
    m.send('runs', RUNS)
    expect(options(select(/^In/))).toEqual(['Home folder', 'forge', 'catalog'])
    expect(select(/^In/)).toHaveValue('/src/catalog')
    await userEvent.click(within(form()).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(panes()).toEqual(['shell t1']))
    expect(requests.filter((r) => r.method === 'POST')).toEqual([{ method: 'POST', path: '/app/terminals', body: { dir: '/src/catalog' } }])
  })

  it('opens in any folder of this machine, picked by browsing to it', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />, {
      routes: {
        '/app/folders': { path: '/home/me', parent: '/home', home: '/home/me', repo: false, folders: [{ name: 'notes', path: '/home/me/notes', repo: false }], more: false, roots: ['/'] },
      },
    })
    m.event('terminals', list([]))
    await launcher()
    m.send('runs', RUNS)
    await userEvent.click(within(form()).getByRole('button', { name: 'Another folder' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pick a folder' })
    await userEvent.click(await within(dialog).findByRole('option', { name: 'notes' }))
    expect(within(dialog).getByText('/home/me/notes')).toBeInTheDocument() // no word about .git: any folder will do
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use this folder' }))
    await waitFor(() => expect(select(/^In/)).toHaveValue('/home/me/notes'))
    expect(options(select(/^In/))).toEqual(['Home folder', 'notes', 'forge', 'catalog'])
    expect(m.saved.get('terminal.launch.dir')).toBe('/home/me/notes')
  })

  it("groups forge's agents at work, the terminals opened here and those ended, and shows one on a click", async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />, { values: { 'terminal.session-list': true } })
    const agent = harnessUse({ kind: 'agent', harness: 'codex', model: 'sol', title: 'token-model', detail: 'dwarf · payments-api', run: 'k1', task: 'token-model', session: undefined })
    app(m, { uses: [agent] })
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('terminals', list([info('t1', { harness: 'claude', title: 'claude · forge · opus', dir: '/src/forge' }), info('t2'), info('t3', { running: false, exit_code: 1, title: 'tests' })]))
    const sessions = screen.getByRole('region', { name: 'Sessions' })
    await within(sessions).findByText('token-model')
    const groups = within(sessions).getAllByRole('listitem').filter((item) => item.parentElement === sessions.querySelector('ul'))
    expect(groups.map((group) => group.firstElementChild?.textContent)).toEqual(['At work', 'Opened by you', 'Ended'])
    expect(within(groups[1]).getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^claude · opusforge$/),
      expect.stringMatching(/^shell t2~$/),
    ])
    expect(within(groups[2]).getByRole('button')).toHaveTextContent('tests~ · exit 1')
    expect(panes()).toEqual(['tests']) // the newest at first
    await userEvent.click(within(groups[1]).getByRole('button', { name: /claude/ }))
    expect(panes()).toEqual(['claude · opus'])
    expect(within(groups[1]).getByRole('button', { name: /claude/ })).toHaveAttribute('aria-current', 'true')
    // An agent at work opens in Session.
    await userEvent.click(within(groups[0]).getByRole('button', { name: /token-model/ }))
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'token-model' })
    expect(open).toHaveBeenCalledWith('session')
  })

  it('shows the terminal another panel asks for, once its list has it', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2')]))
    expect(panes()).toEqual(['shell t2'])
    act(() => showTerminal('t1'))
    expect(panes()).toEqual(['shell t1'])
    act(() => showTerminal('t3')) // not on the list yet
    expect(panes()).toEqual(['shell t1'])
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t3'])
    expect(wantedTerminal()).toBeNull()
  })

  it('shows a terminal asked for before the panel was open', async () => {
    showTerminal('t2')
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    expect(wantedTerminal()).toBeNull() // the panel took it
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t2'])
  })

  it('lists what runs beside the terminal on request, and has no launcher when the app is read-only', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1')]))
    expect(screen.queryByRole('region', { name: 'Sessions' })).not.toBeInTheDocument()
    await more('List what runs beside it')
    expect(screen.getByRole('region', { name: 'Sessions' })).toBeInTheDocument()
    expect(m.saved.get('terminal.session-list')).toBe(true)
    await userEvent.keyboard('{Escape}')
    const launcher = { name: 'Open a harness or a shell in a folder' }
    expect(screen.getByRole('button', launcher)).toBeInTheDocument()
    m.event('terminals', list([info('t1')], { read_only: true }))
    expect(screen.queryByRole('button', launcher)).not.toBeInTheDocument()
  })
})
