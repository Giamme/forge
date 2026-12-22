// Terminal tiles (Z20): each terminal a panel of its own on the Terminals page, placed by the tiling
// rule, with its own keys in its header; closing a tile keeps the terminal, ending it asks first.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createElement, useImperativeHandle } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saidTitle } from '@/lib/terminal-names'
import { showTerminal, wantedTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import TerminalTile from '@/panels/terminal-tile'
import type { TerminalViewProps } from '@/panels/terminal-view'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { PanelActions, Tab, Watermark } from './chrome'
import { WorkbenchProvider } from './context'
import { PANEL_BY_ID } from './panels'
import { instanceOf } from './registry'
import { splitOf, TILE_MIN, tileId } from './tiles'

const views = vi.hoisted(() => ({ props: new Map<string, TerminalViewProps>(), focused: [] as string[] }))

vi.mock('@/panels/terminal-view', () => ({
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
    return createElement('div', { 'data-testid': `view ${props.session.id}` })
  },
}))

let mounted: Mounted | undefined
afterEach(() => {
  cleanup()
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
  views.props.clear()
  views.focused = []
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function info(id: string, more: Partial<TerminalInfo> = {}): TerminalInfo {
  return {
    id,
    title: `shell ${id}`,
    command: ['/bin/bash'],
    dir: '/home/me/code/payments-api',
    opener: 'you',
    cols: 80,
    rows: 24,
    pid: 100,
    started: '2026-12-21T10:00:00Z',
    running: true,
    attached: 1,
    ...more,
  }
}

const list = (sessions: TerminalInfo[]): TerminalList => ({ sessions, max: 16, read_only: false })

describe('the tiling rule', () => {
  it('halves the longer side while both halves keep the least size, else makes a tab', () => {
    expect(splitOf({ width: 1400, height: 800 })).toBe('right')
    expect(splitOf({ width: 700, height: 800 })).toBe('below')
    expect(splitOf({ width: 700, height: 400 })).toBe('right')
    // Too narrow to halve: the other side.
    expect(splitOf({ width: 600, height: 400 })).toBe('below')
    // Neither half would keep 320 by 160: a tab of the tile.
    expect(splitOf({ width: TILE_MIN.width * 2 - 2, height: TILE_MIN.height * 2 - 2 })).toBe('within')
    // Asked for: that way, or a tab when it does not fit.
    expect(splitOf({ width: 1400, height: 800 }, 'below')).toBe('below')
    expect(splitOf({ width: 1400, height: 300 }, 'below')).toBe('within')
    // Not laid out yet: as asked, else to the right.
    expect(splitOf({ width: 0, height: 0 })).toBe('right')
    expect(splitOf({ width: 0, height: 0 }, 'below')).toBe('below')
  })
})

describe('tiles on the Terminals page', () => {
  it('has no tabs group: each tile keeps its own header', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    m.store.openTile(info('t2'))
    expect(m.store.tabsGroup).toBeNull()
    expect(m.api.groups.every((g) => !g.header.hidden)).toBe(true)
    expect(m.store.tabPanels()).toEqual([])
    expect(PANEL_BY_ID.terminal.instances).toBe(true)
  })

  it('tiles new terminals beside the one in focus until a tile would be too small, then tabs them', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    for (let n = 1; n <= 7; n++) m.store.openTile(info(`t${n}`))
    const groupOf = (n: number) => m.api.getPanel(tileId(`t${n}`))!.group
    // 1396 by 830: right, then below, right, below; then the tile in focus is too small to halve.
    expect(new Set([1, 2, 3, 4, 5].map((n) => groupOf(n).id)).size).toBe(5)
    expect(groupOf(6).id).toBe(groupOf(5).id)
    expect(groupOf(7).id).toBe(groupOf(5).id)
    for (const n of [1, 2, 3, 4, 5]) {
      expect(groupOf(n).width).toBeGreaterThanOrEqual(TILE_MIN.width)
      expect(groupOf(n).height).toBeGreaterThanOrEqual(TILE_MIN.height)
    }
    expect(m.api.getPanel(tileId('t1'))?.title).toBe('shell t1')
    expect(m.api.getPanel(tileId('t1'))?.params).toEqual({ launch: { command: ['/bin/bash'], dir: '/home/me/code/payments-api', title: 'shell t1' } })
  })

  it('shows a terminal already tiled where it is, and brings a closed one back where it was', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    m.store.openTile(info('t2'), { prefer: 'below' })
    const groups = m.api.groups.length
    m.store.openTile(info('t1'))
    expect(m.api.groups.length).toBe(groups)
    expect(m.api.activePanel?.id).toBe(tileId('t1'))
    m.api.getPanel(tileId('t2'))!.api.close()
    m.store.openTile(info('t1')) // the focus back on the first tile
    m.store.openTile(info('t2'))
    const t1 = m.api.getPanel(tileId('t1'))!.group
    const t2 = m.api.getPanel(tileId('t2'))!.group
    expect(t2.id).not.toBe(t1.id)
    expect(t2.height).toBeLessThan(800) // below the first, as it was
  })

  it('remembers where the last closed tiles were, and no more', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.addFromHeader('chats')
    m.api.getPanel('chats')!.api.close()
    for (let i = 1; i <= 30; i++) {
      m.store.openTile(info(`t${i}`))
      m.api.getPanel(tileId(`t${i}`))!.api.close()
    }
    m.store.openTile(info('t11')) // closed again, it is the last
    m.api.getPanel(tileId('t11'))!.api.close()
    const places = Object.keys((m.saved.get('layouts.places') as Record<string, object>)['terminals/scratch'])
    const last = [...Array.from({ length: 19 }, (_, i) => i + 12), 11]
    expect(places).toEqual(['chats', ...last.map((i) => tileId(`t${i}`))])
  })

  it('keeps a view: another page and back brings its tiles', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    m.store.openTile(info('t2'))
    m.store.go('#/home')
    m.store.go('#/terminals')
    expect(m.api.panels.map((p) => p.id).sort()).toEqual([tileId('t1'), tileId('t2')])
    expect([...m.saved.keys()]).toContain('page.terminals.scratch')
  })

  it('puts a terminal started again in the place of the old one, with no Undo', async () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    m.store.openTile(info('t1'))
    m.store.openTile(info('t2'))
    m.store.openTile(info('t3'), { beside: tileId('t2'), prefer: 'right' })
    m.api.getPanel(tileId('t2'))!.api.setActive()
    const group = m.api.getPanel(tileId('t2'))!.group.id
    const before = m.api.groups.length
    await settled()
    const last = m.store.undoLabel()
    m.store.replaceTile(tileId('t2'), info('t9'))
    await settled()
    expect(m.api.getPanel(tileId('t2'))).toBeUndefined()
    expect(m.api.getPanel(tileId('t9'))?.group.id).toBe(group)
    expect(m.api.groups.length).toBe(before)
    expect(m.store.undoLabel()).toBe(last)
  })
})

describe('terminals asked for from elsewhere (Z23)', () => {
  it('takes a terminal another panel asks for as a tile, on the Terminals page', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    showTerminal('t5')
    m.store.openPanel('terminals')
    expect(m.api.getPanel(tileId('t5'))).toBeDefined()
    expect(m.api.getPanel('terminals')).toBeUndefined()
    expect(wantedTerminal()).toBeNull()
  })

  it('moves a terminal to the Terminals page from another page', () => {
    mounted = mountWorkbench({}, [], '#/home')
    const m = mounted
    m.store.openInTerminals(info('t1'))
    expect(window.location.hash).toBe('#/terminals/scratch')
    expect(m.api.getPanel(tileId('t1'))?.title).toBe('shell t1')
  })
})

// renderTile draws a tile's body, its tab and its header's keys around a real dock, with the app's
// terminals on the socket.
async function renderTile(sessions: TerminalInfo[], routes: Record<string, unknown> = {}) {
  const fetch = stubFetch({ '/app/prefs': {}, ...routes })
  mounted = mountWorkbench({}, [], '#/terminals')
  const m = mounted
  for (const s of sessions) m.store.openTile(s, { focus: false })
  const panel = m.api.getPanel(tileId(sessions[0].id))!
  const socket = fakeSocket()
  const ui = render(
    <Providers socket={socket} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        {/* As dockview draws it: a tab named after its panel's title. */}
        <div className="dv-tab" role="tab" aria-label={panel.title}>
          <Tab api={panel.api} containerApi={m.api} params={panel.params ?? {}} tabLocation="header" />
        </div>
        <PanelActions panel={panel} />
        <TerminalTile def={PANEL_BY_ID.terminal} instance={{ id: panel.id, key: instanceOf(panel.id)!.key, params: panel.params ?? {} }} api={panel.api} />
      </WorkbenchProvider>
    </Providers>,
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  const send = (value: TerminalList) => act(() => ws.deliver({ type: 'event', topic: 'terminals', data: value }))
  send(list(sessions))
  return { m, panel, fetch, send, ui }
}

describe('a tile', () => {
  it('draws its terminal, with its lamp, what it runs in and its own keys', async () => {
    const { panel } = await renderTile([info('t1', { title: 'zsh' })])
    expect(screen.getByTestId('view t1')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'running' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('payments-api')
    expect(document.querySelector('[data-slot="tile-meta"]')).toBeNull()
    for (const name of ['Split zsh right', 'Split zsh down', 'Take zsh off this view', 'Maximise zsh']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    expect(panel.title).toBe('zsh')
  })

  it('says what its program does, and then its folder beside its keys', async () => {
    await renderTile([info('t1', { title: 'claude · payments-api · opus', harness: 'claude' })])
    expect(screen.getByText('claude · opus')).toBeInTheDocument()
    act(() => saidTitle('t1', '✳ Fix the login tests'))
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('Fix the login tests')
    expect(screen.getByRole('tab', { name: 'claude · opus Fix the login tests' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tile-meta"]')).toHaveTextContent('payments-api')
    act(() => saidTitle('t1', ''))
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('payments-api')
  })

  it('splits a new shell beside it, in its folder', async () => {
    const { m, fetch } = await renderTile([info('t1', { title: 'zsh' })], { 'POST /app/terminals': info('t2', { title: 'bash' }) })
    await userEvent.click(screen.getByRole('button', { name: 'Split zsh down' }))
    await waitFor(() => expect(m.api.getPanel(tileId('t2'))).toBeDefined())
    const post = fetch.mock.calls.find(([path, init]) => path === '/app/terminals' && init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ dir: '/home/me/code/payments-api' })
    expect(m.api.getPanel(tileId('t2'))!.group.id).not.toBe(m.api.getPanel(tileId('t1'))!.group.id)
  })

  it('takes the tile off and leaves the terminal running; Undo brings it back', async () => {
    const { m, fetch } = await renderTile([info('t1', { title: 'zsh' })])
    await userEvent.click(screen.getByRole('button', { name: 'Take zsh off this view' }))
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    expect(m.store.undoLabel()).toBe('Closed zsh')
    act(() => m.store.undo())
    expect(m.api.getPanel(tileId('t1'))?.title).toBe('zsh')
  })

  it('asks before it ends a terminal that runs, then ends it and takes the tile off', async () => {
    const { m, fetch } = await renderTile([info('t1', { title: 'zsh' })])
    await userEvent.click(screen.getByRole('button', { name: 'More actions for zsh' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'End the terminal…' }))
    const ask = await screen.findByRole('alertdialog', { name: 'End zsh?' })
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    await userEvent.click(within(ask).getByRole('button', { name: 'End the terminal' }))
    await waitFor(() => expect(fetch.mock.calls.some(([path, init]) => path === '/app/terminals/t1' && init?.method === 'DELETE')).toBe(true))
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
    expect(m.store.undoLabel()).not.toBe('Closed zsh')
  })

  it('starts a terminal that ended again in its place, from its launch record', async () => {
    const { m, fetch, send } = await renderTile([info('t1', { title: 'zsh' }), info('t2')], { 'POST /app/terminals': info('t3', { title: 'zsh' }) })
    send(list([info('t1', { title: 'zsh', running: false, exit_code: 1 }), info('t2')]))
    expect(screen.getByRole('img', { name: 'ended with exit 1' })).toBeInTheDocument()
    const group = m.api.getPanel(tileId('t1'))!.group.id
    act(() => views.props.get('t1')!.onRestart())
    await waitFor(() => expect(m.api.getPanel(tileId('t3'))?.group.id).toBe(group))
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
    const post = fetch.mock.calls.find(([path, init]) => path === '/app/terminals' && init?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({ command: ['/bin/bash'], dir: '/home/me/code/payments-api', title: 'zsh', cols: 120, rows: 32 })
    await waitFor(() => expect(fetch.mock.calls.some(([path, init]) => path === '/app/terminals/t1' && init?.method === 'DELETE')).toBe(true))
  })

  it('says when its terminal is gone, and offers to start it again', async () => {
    const { send } = await renderTile([info('t1', { title: 'zsh' })])
    send(list([]))
    expect(screen.getByText('This terminal is gone')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start again' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close the tile' })).toBeInTheDocument()
  })

  it('takes its name and launch record from the list when it was opened by id', async () => {
    const { m } = await renderTile([info('t1', { title: 'zsh' })])
    act(() => {
      m.store.openTile('x42', { focus: false })
    })
    const panel = m.api.getPanel(tileId('x42'))!
    expect(panel.title).toBe('Terminal')
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <TerminalTile def={PANEL_BY_ID.terminal} instance={{ id: panel.id, key: 'x42', params: panel.params ?? {} }} api={panel.api} />
        </WorkbenchProvider>
      </Providers>,
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const ws = FakeWebSocket.last()
    act(() => ws.open())
    act(() => ws.deliver({ type: 'event', topic: 'terminals', data: list([info('t1', { title: 'zsh' }), info('x42', { title: 'bash' })]) }))
    await waitFor(() => expect(panel.title).toBe('bash'))
    expect(panel.params).toMatchObject({ launch: { command: ['/bin/bash'], dir: '/home/me/code/payments-api', title: 'bash' } })
  })

  it('takes the keys from the focus keys, in its terminal', async () => {
    const { m } = await renderTile([info('t1', { title: 'zsh' })])
    act(() => m.store.run({ kind: 'focus', direction: 'right' }))
    expect(views.focused).toContain('t1')
  })
})

describe('a terminal that starts after the user went elsewhere', () => {
  // starting holds back the answer of a start, as an agent that takes a while to start does.
  function starting(answer: TerminalInfo) {
    let start = () => {}
    const route = () => new Promise<TerminalInfo>((resolve) => (start = () => resolve(answer)))
    return { route, start: () => start() }
  }
  const tiles = (m: Mounted) => m.store.tilesHere().map((tile) => tile.panel)

  it('waits for the view it was asked on, and opens there as the user’s own change', async () => {
    const slow = starting(info('t1', { title: 'zsh' }))
    const prefs = { 'terminals.views': [{ id: 'main', name: 'Main' }, { id: 'logs', name: 'Logs' }] }
    stubFetch({ '/app/prefs': prefs, 'POST /app/terminals': slow.route })
    mounted = mountWorkbench(prefs, [], '#/terminals/main')
    const m = mounted
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <Watermark containerApi={m.api} />
        </WorkbenchProvider>
      </Providers>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'New terminal' }))
    act(() => m.store.go('#/runs/all'))
    const panels = m.api.panels.map((p) => p.id)
    slow.start()
    await act(settled)
    expect(m.api.panels.map((p) => p.id)).toEqual(panels)
    act(() => m.store.go('#/terminals/logs'))
    await act(settled)
    expect(tiles(m)).toEqual([])

    act(() => m.store.go('#/terminals/main'))
    await act(settled)
    expect(tiles(m)).toEqual([tileId('t1')])
    expect(m.api.getPanel(tileId('t1'))?.title).toBe('zsh')
    expect(m.store.undoLabel()).toBe('Added zsh')
    // Once: closed, it does not come back with the view.
    m.api.getPanel(tileId('t1'))!.api.close()
    act(() => m.store.go('#/runs/all'))
    act(() => m.store.go('#/terminals/main'))
    await act(settled)
    expect(tiles(m)).toEqual([])
  })

  it('takes the place of the tile it was started again from', async () => {
    const slow = starting(info('t3', { title: 'zsh' }))
    const { m, send } = await renderTile([info('t1', { title: 'zsh' }), info('t2')], { 'POST /app/terminals': slow.route })
    send(list([info('t1', { title: 'zsh', running: false, exit_code: 1 }), info('t2')]))
    const before = where(m.api, tileId('t1'))
    act(() => views.props.get('t1')!.onRestart())
    act(() => m.store.go('#/library/skills'))
    slow.start()
    await act(settled)
    expect(m.api.getPanel(tileId('t3'))).toBeUndefined()
    act(() => m.store.go('#/terminals'))
    await act(settled)
    expect(tiles(m).sort()).toEqual([tileId('t2'), tileId('t3')])
    expect(where(m.api, tileId('t3'))).toEqual(before)
  })
})
