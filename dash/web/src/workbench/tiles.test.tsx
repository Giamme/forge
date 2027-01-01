// Terminal tiles (Z20): each terminal a panel of its own on the Terminals page, placed by the tiling
// rule, with its own keys in its head; closing a tile keeps the terminal, ending one asks first when that stops
// something.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { createElement, useImperativeHandle } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { answered } from '@/lib/terminal-asks'
import { showTerminal, wantedTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { TerminalAsks } from '@/panels/terminal-asks'
import TerminalTile from '@/panels/terminal-tile'
import type { TerminalViewProps } from '@/panels/terminal-view'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { HeaderActions, Tab, Watermark } from './chrome'
import { WorkbenchProvider } from './context'
import { PANEL_BY_ID } from './panels'
import { instanceOf } from './registry'
import { roomiest, SPLIT_MIN, splitOf, TILE_MIN, tileId } from './tiles'

const views = vi.hoisted(() => ({ props: new Map<string, TerminalViewProps>(), focused: [] as string[] }))

vi.mock('@/panels/terminal-view', () => ({
  TerminalView(props: TerminalViewProps) {
    views.props.set(props.session.id, props)
    useImperativeHandle(props.ref, () => ({
      focus: () => views.focused.push(props.session.id) > 0,
      size: () => ({ cols: 120, rows: 32 }),
      element: () => null,
      find: () => props.onSearch(),
    }))
    return createElement('div', { 'data-testid': `view ${props.session.id}` })
  },
}))

let mounted: Mounted | undefined
afterEach(() => {
  answered()
  cleanup()
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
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
    // Not laid out yet: as asked, else to the right.
    expect(splitOf({ width: 0, height: 0 })).toBe('right')
    expect(splitOf({ width: 0, height: 0 }, 'below')).toBe('below')
  })

  it('splits the way the user said while the halves are of any use, else the other way, else a tab', () => {
    expect(splitOf({ width: 1400, height: 800 }, 'below')).toBe('below')
    expect(splitOf({ width: 1400, height: 300 }, 'below')).toBe('below') // smaller than one the app would make
    expect(splitOf({ width: 1400, height: SPLIT_MIN.height * 2 - 2 }, 'below')).toBe('right')
    expect(splitOf({ width: SPLIT_MIN.width * 2 - 2, height: 400 }, 'right')).toBe('below')
    expect(splitOf({ width: SPLIT_MIN.width * 2 - 2, height: SPLIT_MIN.height * 2 - 2 }, 'right')).toBe('within')
  })

  it('takes half of the largest tile, the one in focus when it is as large, and none with no room for two', () => {
    const large = { width: 900, height: 800 }
    const small = { width: 480, height: 800 }
    expect(roomiest([small, large])).toBe(large)
    expect(roomiest([small, large], small)).toBe(large)
    // Tiles of one size differ by the gaps between them: the one in focus is as large as any.
    const [first, second] = [{ width: 694, height: 800 }, { width: 690, height: 800 }]
    expect(roomiest([first, second], second)).toBe(second)
    expect(roomiest([first, second])).toBe(first)
    // A strip that is too low to halve is passed over for a smaller tile that is not.
    const strip = { width: 1200, height: 150 }
    const low = { width: 700, height: 200 }
    expect(roomiest([strip, low], strip)).toBe(low)
    expect(roomiest([strip], strip)).toBeNull()
    expect(roomiest([])).toBeNull()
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

  it('tiles new terminals in half of the largest tile, evenly, until each would be too small, then tabs them', () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const m = mounted
    const groupOf = (n: number) => m.api.getPanel(tileId(`t${n}`))!.group
    const areas = (upTo: number) => Array.from({ length: upTo }, (_, i) => groupOf(i + 1)).map(({ width, height }) => width * height)
    for (let n = 1; n <= 18; n++) {
      m.store.openTile(info(`t${n}`))
      // Four are quarters of the page and eight are eighths: none has shrunk to a corner of it.
      if (n === 4 || n === 8) expect(Math.min(...areas(n))).toBeGreaterThan(Math.max(...areas(n)) * 0.9)
    }
    // 1396 by 830 has room for sixteen of at least 320 by 160; the last two are tabs of the tile in focus.
    expect(new Set(Array.from({ length: 16 }, (_, i) => groupOf(i + 1).id)).size).toBe(16)
    expect(groupOf(17).id).toBe(groupOf(16).id)
    expect(groupOf(18).id).toBe(groupOf(16).id)
    for (let n = 1; n <= 16; n++) {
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
  it('undoes a tile that went beside another one, and several that went together', async () => {
    mounted = mountWorkbench({}, [], '#/terminals')
    const { store, api } = mounted
    const names = (group: { panels: { id: string }[] }) => group.panels.map(({ id }) => instanceOf(id)?.key).join('+')
    // The tiles as they stand: a list for each column of the page, or each row.
    type Node = { type: 'leaf'; data: { views: string[] } } | { type: 'branch'; data: Node[] }
    const stand = (node = api.toJSON().grid.root as Node): unknown => (node.type === 'leaf' ? names({ panels: node.data.views.map((id) => ({ id })) }) : node.data.map(stand))
    const group = (id: string) => api.getPanel(tileId(id))!.group
    for (const id of ['a', 'b', 'c']) store.openTile(info(id))
    await settled()
    const first = stand()
    expect(first).toEqual(['a', ['b', 'c']])
    // dockview takes a tile that stands alone to its new place with its group, as it is.
    group('a').api.moveTo({ group: group('c'), position: 'right' })
    await settled()
    const second = stand()
    expect(second).not.toEqual(first)
    expect(store.undoLabel()).toBe('Moved shell a beside shell c')
    group('b').api.moveTo({ group: group('c') })
    await settled()
    expect(store.undoLabel()).toBe('Moved shell b into the tabs of shell c')
    const third = stand()
    group('c').api.moveTo({ group: group('a'), position: 'right' }) // two at once, by their head
    await settled()
    expect(stand()).toEqual(['a', 'c+b'])
    expect(store.undoLabel()).toBe('Moved 2 terminals beside shell a')
    store.undo()
    expect(stand()).toEqual(third)
    store.undo()
    expect(stand()).toEqual(second)
    store.undo()
    expect(stand()).toEqual(first)
    store.redo()
    expect(stand()).toEqual(second)
    // Back on its own place it has gone nowhere.
    const label = store.undoLabel()
    group('b').api.moveTo({ group: group('b'), position: 'right' })
    await settled()
    expect(store.undoLabel()).toBe(label)
  })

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

  it('keeps how a terminal was started where it does not say so itself: the folder that its harness has its chats in', () => {
    mounted = mountWorkbench({}, [], '#/home')
    const m = mounted
    const launch = { harness: 'claude', session: 's-1', home: '/work/.claude', dir: '/src/shop' }
    m.store.openInTerminals(info('t1', { harness: 'claude', command: ['/usr/bin/claude', '--resume', 's-1'], dir: '/src/shop' }), launch)
    expect(m.api.getPanel(tileId('t1'))?.params).toMatchObject({ launch })
  })
})

// renderTile draws a tile's body, its tab and its head's keys around a real dock, with the app's
// terminals on the socket, and the dialogs that ask about them.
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
        <HeaderActions {...({ api: panel.group.api, containerApi: m.api, activePanel: panel } as unknown as IDockviewHeaderActionsProps)} />
        <TerminalAsks />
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
  it('draws its terminal, with its lamp, the folder it is in, and three keys of its own', async () => {
    const { m, panel } = await renderTile([info('t1', { title: 'zsh' })])
    expect(screen.getByTestId('view t1')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'open' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('payments-api')
    expect(document.querySelector('[data-slot="tile-folder"]')).toBeNull() // its tab says it
    const keys = () => within(document.querySelector<HTMLElement>('[data-slot="tile-keys"]')!).getAllByRole('button')
    expect(keys().map((key) => key.getAttribute('aria-label'))).toEqual(['Split zsh right', 'More actions for zsh', 'Take zsh off this view'])
    expect(panel.title).toBe('zsh')
    // One that fills the page has the way back in sight.
    act(() => m.store.openTile(info('t2'), { focus: false }) && panel.api.maximize())
    expect(keys().map((key) => key.getAttribute('aria-label'))).toEqual(['Split zsh right', 'More actions for zsh', 'Restore zsh', 'Take zsh off this view'])
    await userEvent.click(screen.getByRole('button', { name: 'Restore zsh' }))
    expect(panel.api.isMaximized()).toBe(false)
    expect(screen.queryByRole('button', { name: /^(Restore|Maximise) zsh$/ })).not.toBeInTheDocument()
  })

  it('says what its program does, and then its folder beside its keys', async () => {
    const claude = info('t1', { title: 'claude · payments-api · opus', harness: 'claude', said: 'Claude Code' })
    const { send } = await renderTile([claude])
    expect(screen.getByText('claude · opus')).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('payments-api')
    send(list([{ ...claude, said: 'Fix the login tests', turn: 'work' }]))
    expect(document.querySelector('[data-slot="tile-about"]')).toHaveTextContent('Fix the login tests')
    expect(screen.getByRole('tab', { name: 'claude · opus Fix the login tests' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'at work' })).toBeInTheDocument()
    expect(document.querySelector('[data-slot="tile-folder"]')).toHaveTextContent('payments-api')
    // Its keys and its notices call it by what it does.
    expect(screen.getByRole('button', { name: 'Take Fix the login tests off this view' })).toBeInTheDocument()
  })

  it('is told from the others of its name, follows its folder, and has the person’s name for it when it has one', async () => {
    const zsh = info('t1', { title: 'zsh', nth: 2 })
    const { m, send } = await renderTile([zsh])
    expect(screen.getByRole('tab', { name: 'zsh 2 payments-api' })).toBeInTheDocument()
    send(list([{ ...zsh, folder: '/home/me/code/web' }]))
    expect(screen.getByRole('tab', { name: 'zsh 2 web' })).toBeInTheDocument()
    send(list([{ ...zsh, folder: '/home/me/code/web', name: 'server' }]))
    expect(screen.getByRole('tab', { name: 'server zsh 2 · web' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Take server off this view' }))
    await settled()
    expect(m.store.undoLabel()).toBe('Closed server')
  })

  it('splits a new shell beside it, or below it from its menu, in the folder it is in now', async () => {
    let n = 1
    const { m, fetch, send } = await renderTile([info('t1', { title: 'zsh' })], { 'POST /app/terminals': () => info(`t${++n}`, { title: 'bash' }) })
    send(list([info('t1', { title: 'zsh', folder: '/home/me/code/web' })]))
    const box = (id: string) => m.api.getPanel(tileId(id))!.group.element.closest<HTMLElement>('.dv-view')!.style
    await userEvent.click(screen.getByRole('button', { name: 'Split zsh right' }))
    await waitFor(() => expect(m.api.getPanel(tileId('t2'))).toBeDefined())
    await userEvent.click(screen.getByRole('button', { name: 'More actions for zsh' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Split down/ }))
    await waitFor(() => expect(m.api.getPanel(tileId('t3'))).toBeDefined())
    const starts = fetch.mock.calls.filter(([path, init]) => path === '/app/terminals' && init?.method === 'POST')
    expect(starts.map(([, init]) => (JSON.parse(String(init?.body)) as { dir: string }).dir)).toEqual(['/home/me/code/web', '/home/me/code/web'])
    const group = (id: string) => m.api.getPanel(tileId(id))!.group
    expect(new Set(['t1', 't2', 't3'].map((id) => group(id).id)).size).toBe(3)
    expect(group('t2').width).toBeLessThan(750) // to its right
    expect(group('t3').width).toBe(group('t1').width) // below it
    expect(group('t3').height).toBeLessThan(450)
    expect(box('t3').top).not.toBe(box('t1').top)
  })

  it('says so when a split has no room and the terminal comes as a tab', async () => {
    const add = vi.spyOn(toast, 'add').mockReturnValue('')
    const { m } = await renderTile([info('t1', { title: 'zsh' })], { 'POST /app/terminals': info('t2', { title: 'bash' }) })
    m.api.layout(390, 190)
    await userEvent.click(screen.getByRole('button', { name: 'Split zsh right' }))
    await waitFor(() => expect(m.api.getPanel(tileId('t2'))).toBeDefined())
    expect(m.api.getPanel(tileId('t2'))!.group.id).toBe(m.api.getPanel(tileId('t1'))!.group.id)
    expect(add).toHaveBeenCalledWith({ title: 'No room to split here', description: 'The terminal opened as a tab.' })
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

  it('asks before it ends a terminal that runs something, then ends it and takes the tile off for good', async () => {
    const { m, fetch } = await renderTile([info('t1', { title: 'zsh', runs: 'npm run dev' }), info('t2', { title: 'bash' })])
    const ends = () => fetch.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([path]) => path)
    await userEvent.click(screen.getByRole('button', { name: 'More actions for npm run dev' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'End the terminal…' }))
    const ask = await screen.findByRole('alertdialog', { name: 'End npm run dev?' })
    expect(ends()).toEqual([])
    await userEvent.click(within(ask).getByRole('button', { name: 'End it' }))
    await waitFor(() => expect(ends()).toEqual(['/app/terminals/t1']))
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
    // No Undo brings a tile back whose terminal is gone.
    while (m.store.canUndo()) act(() => m.store.undo())
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
  })

  it('ends a shell that runs nothing without a question', async () => {
    const { m, fetch } = await renderTile([info('t1', { title: 'zsh' })])
    await userEvent.click(screen.getByRole('button', { name: 'More actions for zsh' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'End the terminal' }))
    await waitFor(() => expect(fetch.mock.calls.some(([path, init]) => path === '/app/terminals/t1' && init?.method === 'DELETE')).toBe(true))
    await waitFor(() => expect(m.api.getPanel(tileId('t1'))).toBeUndefined())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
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

  // A chat with an agent that the app went on with (panels/run-chat.tsx).
  it.each([
    ['claude', '--resume', 's-1'],
    ['codex', 'resume', 's-1'],
    ['pi', '--session', 's-1'],
  ])('goes on with the same chat of %s once it is started again', async (harness, ...way) => {
    const own = { title: `${harness} · payments-api`, harness, command: [`/usr/bin/${harness}`, ...way] }
    const start = `/app/harnesses/${harness}/sessions`
    const { m, fetch, send } = await renderTile([info('t1', own)], { [`POST ${start}`]: info('t3', own) })
    send(list([info('t1', { ...own, running: false, exit_code: 0 })]))
    act(() => views.props.get('t1')!.onRestart())
    await waitFor(() => expect(m.api.getPanel(tileId('t3'))).toBeDefined())
    const post = fetch.mock.calls.find(([path]) => path === start)
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ dir: '/home/me/code/payments-api', session: 's-1', cols: 120, rows: 32 })
  })

  it('says when its terminal is gone, what ran in it and where, and offers to start it again', async () => {
    const { m, send } = await renderTile([info('t1', { title: 'claude · payments-api · opus', harness: 'claude' })])
    send(list([]))
    expect(screen.getByText('This terminal is gone')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'claude · opus payments-api' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'gone' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Start all/ })).not.toBeInTheDocument()
    act(() => m.store.run({ kind: 'focus', direction: 'right' }))
    expect(screen.getByRole('button', { name: 'Start again' })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Close the tile' }))
    expect(m.api.getPanel(tileId('t1'))).toBeUndefined()
  })

  // Ids of their own: the page remembers the terminals it opened, from one test to the next.
  it('starts all that are gone at once, in their places and their order, with their tabs in front', async () => {
    let n = 3
    const open = [info('g1', { title: 'zsh' }), info('g2', { title: 'claude · payments-api · opus', harness: 'claude' }), info('g3', { title: 'zsh' })]
    const { m, fetch, send } = await renderTile(open, {
      'POST /app/terminals': () => info(`g${++n}`, { title: 'zsh' }),
      'POST /app/harnesses/claude/sessions': () => info(`g${++n}`, { title: 'claude · payments-api · opus', harness: 'claude' }),
    })
    // The third is a tab of the second, behind it.
    act(() => {
      m.api.getPanel(tileId('g3'))!.api.moveTo({ group: m.api.getPanel(tileId('g2'))!.group, position: 'center' })
      m.api.getPanel(tileId('g2'))!.api.setActive()
    })
    const groups = [m.api.getPanel(tileId('g1'))!.group.id, m.api.getPanel(tileId('g2'))!.group.id]
    send(list([]))
    await userEvent.click(screen.getByRole('button', { name: 'Start all 3 again' }))
    await waitFor(() => expect(m.api.getPanel(tileId('g6'))).toBeDefined())
    await settled()
    const starts = fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path)
    expect(starts).toEqual(['/app/terminals', '/app/harnesses/claude/sessions', '/app/terminals'])
    expect(m.api.panels.map((panel) => panel.id).sort()).toEqual(['g4', 'g5', 'g6'].map(tileId))
    expect(m.api.getPanel(tileId('g4'))!.group.id).toBe(groups[0])
    expect(m.api.getPanel(tileId('g5'))!.group.id).toBe(groups[1])
    expect(m.api.getPanel(tileId('g6'))!.group.id).toBe(groups[1])
    expect(m.api.getPanel(tileId('g5'))!.group.activePanel?.id).toBe(tileId('g5'))
    expect(m.api.activePanel?.id).toBe(tileId('g4')) // the one whose key was pressed
  })

  it('gives no keys to the others that start, nor takes them from who types somewhere else meanwhile', async () => {
    let n = 3
    const { m, send } = await renderTile([info('h1', { title: 'zsh' }), info('h2', { title: 'zsh' }), info('h3', { title: 'zsh' })], { 'POST /app/terminals': () => info(`h${++n}`, { title: 'zsh' }) })
    send(list([]))
    const active = vi.fn()
    const said = m.api.onDidActivePanelChange((change) => active(change?.panel?.id))
    const field = document.body.appendChild(document.createElement('input'))
    await userEvent.click(screen.getByRole('button', { name: 'Start all 3 again' }))
    field.focus()
    await waitFor(() => expect(m.api.getPanel(tileId('h6'))).toBeDefined())
    await settled()
    expect(field).toHaveFocus()
    expect(active.mock.calls.flat()).not.toEqual(expect.arrayContaining([tileId('h5')]))
    expect(active.mock.calls.flat()).not.toEqual(expect.arrayContaining([tileId('h6')]))
    said.dispose()
    field.remove()
  })

  it('says why one of them did not start, and starts the others', async () => {
    const add = vi.spyOn(toast, 'add').mockReturnValue('')
    let n = 1
    const full = () => new Response(JSON.stringify({ error: 'the terminal did not open', detail: '16 terminals are open: close one first' }), { status: 429 })
    const { m, send } = await renderTile([info('g1', { title: 'zsh' }), info('g2', { title: 'zsh' })], { 'POST /app/terminals': () => (++n === 2 ? info('g3', { title: 'zsh' }) : full()) })
    send(list([]))
    await userEvent.click(screen.getByRole('button', { name: 'Start all 2 again' }))
    await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'The terminal did not start', description: '16 terminals are open: close one first.' })))
    expect(m.api.panels.map((panel) => panel.id).sort()).toEqual([tileId('g2'), tileId('g3')])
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
