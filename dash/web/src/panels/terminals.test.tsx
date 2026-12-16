// The Terminals panel (F2): a tab per terminal the app has, up to four on screen, New, Split, Find,
// closing and hiding, starting again, and which terminals the window shows kept for a reload. The
// terminal itself (xterm.js) is a stand-in here: terminal-parts.test.ts and the browser check cover it.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, useImperativeHandle } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo, TerminalList } from '@/lib/terminals'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel, type PanelHarness } from '@/test/panel'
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

// The app: POST /app/terminals opens t<n> (or answers with failure), DELETE closes; every request kept.
function app(m: PanelHarness, failure?: { status: number; detail: string }) {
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
    return new Response('{}', { status: 200 })
  })
  return requests
}

const tabs = () => within(screen.getByRole('tablist', { name: 'Terminals' })).queryAllByRole('tab')
const panes = () => [...document.querySelectorAll<HTMLElement>('[data-slot="terminal-pane"]:not([hidden])')].map((pane) => pane.getAttribute('aria-label'))
const focusedPane = () => document.querySelector('[data-slot="terminal-pane"][data-focused]')?.getAttribute('aria-label')

describe('Terminals', () => {
  it('waits for the list, then offers a first terminal', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    expect(document.querySelector('[data-slot="terminals"]')).toHaveAttribute('aria-busy', 'true')
    m.event('terminals', list([]))
    expect(screen.getByText('No terminal open')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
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
    expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true'])
  })

  it('splits up to four, side by side, and hides one without ending it', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    app(m)
    m.event('terminals', list([info('t0')]))
    expect(panes()).toEqual(['shell t0'])
    expect(screen.queryByRole('button', { name: /^Hide/ })).not.toBeInTheDocument() // one pane: no pane header
    for (const count of [2, 3, 4]) {
      await userEvent.click(screen.getByRole('button', { name: 'Split' }))
      await waitFor(() => expect(panes()).toHaveLength(count))
    }
    expect(panes()).toEqual(['shell t0', 'shell t1', 'shell t2', 'shell t3'])
    expect(focusedPane()).toBe('shell t3')
    expect(screen.getByRole('button', { name: 'Split' })).toBeDisabled()
    const grid = document.querySelector<HTMLElement>('[data-slot="terminal-panes"]')!
    expect(grid.style.gridTemplateAreas).toBe('"a b" "c d"')
    await userEvent.click(screen.getByRole('button', { name: 'Hide shell t1' }))
    expect(panes()).toEqual(['shell t0', 'shell t2', 'shell t3'])
    expect(tabs()).toHaveLength(4) // still running, still a tab
    expect(focusedPane()).toBe('shell t3')
    expect(screen.getByRole('button', { name: 'Split' })).toBeEnabled()
  })

  it('shows a tab in the pane with the focus, or moves the focus to where it is shown', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t3']) // the newest, at first
    await userEvent.click(screen.getByRole('tab', { name: /shell t1/ }))
    expect(panes()).toEqual(['shell t1'])
    expect(screen.getByRole('tab', { name: /shell t1/ })).toHaveAttribute('aria-selected', 'true')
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
    expect(screen.getByRole('tab', { name: /tests/ })).toHaveTextContent('exit 2')
    expect(screen.getByRole('tab', { name: /tests/ })).toContainHTML('ended with exit 2')
    act(() => views.props.get('t9')!.onRestart())
    await waitFor(() => expect(panes()).toEqual(['tests']))
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ cols: 120, rows: 32, command: ['make', 'test'], dir: '/src', title: 'tests' })
    await waitFor(() => expect(requests).toContainEqual({ method: 'DELETE', path: '/app/terminals/t9', body: undefined }))
    expect(views.props.has('t1')).toBe(true)
  })

  it('says why a terminal did not open', async () => {
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    app(m, { status: 429, detail: '16 terminals are open: close one first' })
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

  it("keeps the window's panes and focus for a reload, and forgets terminals that are gone", async () => {
    sessionStorage.setItem(VIEW_KEY, JSON.stringify({ panes: ['t2', 'gone', 't1'], focus: 2 }))
    const m = await renderPanel(<TerminalsPanel def={DEF} />)
    m.event('terminals', list([info('t1'), info('t2'), info('t3')]))
    expect(panes()).toEqual(['shell t2', 'shell t1'])
    expect(focusedPane()).toBe('shell t1')
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(VIEW_KEY)!)).toEqual({ panes: ['t2', 't1'], focus: 1 }))
  })
})
