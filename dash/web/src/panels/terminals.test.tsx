// The Terminals panel of the drawer (F2, Z23): a tab per terminal the app has, one on screen, New, Find,
// Open in Terminals, closing, starting again, and which terminal the window shows kept for a reload. The
// terminal itself (xterm.js) is a stand-in here: terminal-parts.test.ts and the browser check cover it.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, useImperativeHandle } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Use } from '@/lib/harnesses'
import { showTerminal, wantedTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { FakeWebSocket } from '@/test/fakes'
import { report, harnessUse } from '@/test/harnesses'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runSummary } from '@/test/runs'
import type { PanelDef } from '@/workbench/panels'
import { VIEW_KEY } from './terminal-parts'
import TerminalsPanel from './terminals'
import type { TerminalViewProps } from './terminal-view'

const views = vi.hoisted(() => ({ props: new Map<string, TerminalViewProps>(), focused: [] as string[] }))

vi.mock('./terminal-view', () => ({
  TerminalView(props: TerminalViewProps) {
    views.props.set(props.session.id, props)
    useImperativeHandle(props.ref, () => ({
      focus: () => views.focused.push(props.session.id),
      size: () => ({ cols: 120, rows: 32 }),
      copy() {},
      paste() {},
      selectAll() {},
      clear() {},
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

// Each terminal's key: the first button of its item (the second closes it).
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
const focusedPane = () => document.querySelector('[data-slot="terminal-pane"][data-focused]')?.getAttribute('aria-label')

describe('Terminals', () => {
  it('waits for the list, then offers a first terminal', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    expect(document.querySelector('[data-slot="terminals"]')).toHaveAttribute('aria-busy', 'true')
    m.event('terminals', list([]))
    expect(screen.getByText('No terminal open')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open in Terminals' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Split' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Find' })).toBeDisabled()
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
    await userEvent.click(within(screen.getByText('No terminal open').closest('[data-slot="empty"]') ?? document.body).getAllByRole('button', { name: 'New terminal' }).at(-1)!)
    await waitFor(() => expect(tabs()).toHaveLength(1))
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({})
    expect(panes()).toEqual(['shell t1'])
    await waitFor(() => expect(views.focused).toEqual(['t1']))
    m.event('terminals', list([info('t1')]))
    expect(tabs()).toHaveLength(1)
    // A second one, from the toolbar: the size of t1's terminal goes with it, and it takes t1's place.
    await userEvent.click(screen.getAllByRole('button', { name: 'New terminal' })[0])
    await waitFor(() => expect(tabs()).toHaveLength(2))
    expect(requests.filter((r) => r.method === 'POST').at(-1)?.body).toEqual({ cols: 120, rows: 32 })
    expect(panes()).toEqual(['shell t2'])
    expect(tabs().map((key) => key.getAttribute('aria-current'))).toEqual([null, 'true'])
  })

  it('shows one terminal, and moves it to the Terminals page on request', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    app(m)
    m.event('terminals', list([info('t0'), info('t1')]))
    expect(panes()).toEqual(['shell t1'])
    expect(screen.queryByRole('button', { name: /^Hide/ })).not.toBeInTheDocument()
    const moved = vi.spyOn(m.store, 'openInTerminals').mockImplementation(() => {})
    await userEvent.click(screen.getByRole('button', { name: 'Open in Terminals' }))
    expect(moved).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }))
  })

  it('shows a tab in the pane with the focus, or moves the focus to where it is shown', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t3']) // the newest, at first
    await userEvent.click(tab(/shell t1/))
    expect(panes()).toEqual(['shell t1'])
    expect(tab(/shell t1/)).toHaveAttribute('aria-current', 'true')
    await waitFor(() => expect(views.focused.at(-1)).toBe('t1'))
  })

  it('ends a terminal from its tab', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const requests = app(m)
    m.event('terminals', list([info('t1'), info('t2')]))
    await userEvent.click(screen.getByRole('button', { name: 'Close shell t2' }))
    expect(requests).toContainEqual({ method: 'DELETE', path: '/app/terminals/t2', body: undefined })
    m.event('terminals', list([info('t1')]))
    expect(tabs()).toHaveLength(1)
    expect(panes()).toEqual(['shell t1'])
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
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    app(m, { failure: { status: 429, detail: '16 terminals are open: close one first' } })
    m.event('terminals', list([info('t1')]))
    await userEvent.click(screen.getByRole('button', { name: 'New terminal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('16 terminals are open: close one first')
  })

  it('finds in the terminal in front', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1')]))
    const find = screen.getByRole('button', { name: 'Find' })
    await userEvent.click(find)
    expect(find).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('view t1')).toHaveAttribute('data-searching')
    act(() => views.props.get('t1')!.onSearchClose())
    expect(screen.getByTestId('view t1')).not.toHaveAttribute('data-searching')
    act(() => views.props.get('t1')!.onSearch()) // the find keys in the terminal
    expect(find).toHaveAttribute('aria-pressed', 'true')
  })

  it("keeps the window's terminal for a reload, and forgets terminals that are gone", async () => {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify({ panes: ['gone', 't2', 't1'], focus: 2 }))
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t2'])
    expect(focusedPane()).toBe('shell t2')
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(VIEW_KEY)!)).toEqual({ panes: ['t2'], focus: 0 }))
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
    m.event('harnesses', report())
    m.send('runs', RUNS)
    // The installed harnesses (antigravity is not), then a plain shell, which needs no model.
    expect(options(select(/^Open/))).toEqual(['codex', 'claude', 'openclaude', 'opencode', 'grok', 'plain shell'])
    expect(select(/^Open/)).toHaveValue('shell')
    expect(within(form()).queryByRole('combobox', { name: /^Model/ })).not.toBeInTheDocument()
    // The folders forge's runs worked in, the most recent first.
    expect(options(select(/^In/))).toEqual(['home folder', 'forge', 'catalog'])
    await userEvent.selectOptions(select(/^Open/), 'codex')
    await userEvent.selectOptions(select(/^In/), '/src/forge')
    expect(options(select(/^Model/))).toEqual(['its default', 'sol', 'luna'])
    await userEvent.selectOptions(select(/^Model/), 'sol')
    await userEvent.click(within(form()).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(panes()).toEqual(['codex · forge · sol']))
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
    expect(options(select(/^In/))).toEqual(['home folder', 'catalog']) // before any run lists it
    m.send('runs', RUNS)
    expect(options(select(/^In/))).toEqual(['home folder', 'forge', 'catalog'])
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
    expect(options(select(/^In/))).toEqual(['home folder', 'notes', 'forge', 'catalog'])
    expect(m.saved.get('terminal.launch.dir')).toBe('/home/me/notes')
  })

  it("groups forge's agents at work, the terminals opened here and those ended, and shows one on a click", async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    const agent = harnessUse({ kind: 'agent', harness: 'codex', model: 'sol', title: 'token-model', detail: 'dwarf · payments-api', run: 'k1', task: 'token-model', session: undefined })
    app(m, { uses: [agent] })
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('terminals', list([info('t1', { harness: 'claude', title: 'claude · forge · opus', dir: '/src/forge' }), info('t2'), info('t3', { running: false, exit_code: 1, title: 'tests' })]))
    const sessions = screen.getByRole('list', { name: 'Sessions' })
    await within(sessions).findByText('token-model')
    const groups = within(sessions).getAllByRole('listitem').filter((item) => item.parentElement === sessions)
    expect(groups.map((group) => group.firstElementChild?.textContent)).toEqual(['At work', 'Opened by you', 'Ended'])
    expect(within(groups[1]).getAllByRole('button').map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^claudeopusforge · /),
      expect.stringMatching(/^shell t2me · /),
    ])
    expect(within(groups[2]).getByRole('button')).toHaveTextContent('testsme · exit 1')
    expect(panes()).toEqual(['tests']) // the newest at first
    await userEvent.click(within(groups[1]).getByRole('button', { name: /claude/ }))
    expect(panes()).toEqual(['claude · forge · opus'])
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

  it('hides the session list on request, and the launcher when the app is read-only', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1')]))
    const toggle = screen.getByRole('button', { name: 'Session list' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(toggle)
    expect(screen.queryByRole('list', { name: 'Sessions' })).not.toBeInTheDocument()
    expect(m.saved.get('terminal.sessionList')).toBe(false)
    const launcher = { name: 'Open a harness or a shell in a folder' }
    expect(screen.getByRole('button', launcher)).toBeInTheDocument()
    m.event('terminals', list([info('t1')], { read_only: true }))
    expect(screen.queryByRole('button', launcher)).not.toBeInTheDocument()
  })
})
