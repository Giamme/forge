// A terminal by a key: where it opens from each page, in which folder, and who has the keys as the drawer opens and
// closes. A tile that fills the page goes on doing so when a task joins the view by itself.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { wantedTerminal, type TerminalInfo } from '@/lib/terminals'
import { stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { onPanelFocus } from './panel-focus'
import { VIEWS_KEY } from './terminal-views'
import { noteTile, taskTileId, tileId } from './tiles'

let mounted: Mounted | undefined
const leave: (() => void)[] = []
afterEach(() => {
  leave.splice(0).forEach((undo) => undo())
  mounted?.unmount()
  mounted = undefined
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const shell = (id: string, dir = '/src/shop'): TerminalInfo => ({ id, title: 'zsh', command: ['/bin/zsh'], dir, opener: 'you', cols: 80, rows: 24, pid: 1, started: '2026-12-21T10:00:00Z', running: true, attached: 1 })

let n = 0
function mount(hash: string, values: Record<string, unknown> = {}) {
  const fetch = stubFetch({ 'POST /app/terminals': () => shell(`n${++n}`) })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  m.store.setProjects(['shop'], { shop: '/src/shop' })
  m.store.setRuns([{ key: 'k1', repo: 'api', repo_root: '/src/api' }])
  const started = () => fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => (JSON.parse(String(init?.body)) as { dir?: string }).dir)
  return { m, started }
}

// takes gives a panel an element of its own for the keys, as a terminal has.
function takes(panel: string, inside?: HTMLElement) {
  const input = (inside ?? document.body).appendChild(document.createElement('textarea'))
  leave.push(onPanelFocus(panel, () => input.focus()))
  return input
}

describe('a new terminal by its key', () => {
  it('is a tile on the Terminals page, in the folder of the tile in use', async () => {
    const { m, started } = mount('#/terminals')
    m.store.openTile(shell('k1', '/src/web'))
    noteTile(tileId('k1'), { name: 'zsh', dir: '/src/web/app' }) // where its shell is by now
    m.store.run({ kind: 'terminal' })
    await settled()
    expect(started()).toEqual(['/src/web/app'])
    expect(m.api.getPanel(tileId(`n${n}`))).toBeDefined()
    expect(m.api.groups).toHaveLength(2)
  })

  it('opens in the drawer elsewhere, in the folder of the run or project that the page is about', async () => {
    const { m, started } = mount('#/runs/k1/tasks')
    m.store.run({ kind: 'terminal' })
    await settled()
    expect(started()).toEqual(['/src/api'])
    expect(where(m.api, 'terminals')).toBe('bottom')
    expect(wantedTerminal()).toEqual({ id: `n${n}`, keys: true })
    m.store.go('#/projects/shop')
    m.store.run({ kind: 'terminal' })
    await settled()
    m.store.go('#/library/skills')
    m.store.run({ kind: 'terminal' })
    await settled()
    expect(started()).toEqual(['/src/api', '/src/shop', undefined])
  })

  it('leaves the keys to who began to write while it started', async () => {
    const { m } = mount('#/runs/k1/tasks')
    const field = document.body.appendChild(document.createElement('input'))
    m.store.run({ kind: 'terminal' })
    field.focus()
    await settled()
    expect(wantedTerminal()).toEqual({ id: `n${n}`, keys: false })
    m.store.run({ kind: 'terminal' }) // asked for from the field: it is where the person was
    await settled()
    expect(wantedTerminal()).toEqual({ id: `n${n}`, keys: true })
  })

  it('splits the tile in use, and no panel that is none; a locked view takes neither', async () => {
    const { m, started } = mount('#/terminals')
    m.store.openTile(shell('k2'))
    m.store.run({ kind: 'split', to: 'below' })
    await settled()
    const [first, second] = [m.api.getPanel(tileId('k2'))!.group, m.api.getPanel(tileId(`n${n}`))!.group]
    expect(second.id).not.toBe(first.id)
    expect(second.width).toBe(first.width)
    m.store.setLocked(true)
    m.store.run({ kind: 'split', to: 'right' })
    m.store.run({ kind: 'terminal' })
    m.store.setLocked(false)
    m.store.go('#/library/skills')
    m.store.run({ kind: 'split', to: 'right' })
    await settled()
    expect(started()).toHaveLength(1)
  })
})

describe('the drawer', () => {
  it('takes the keys as it opens, and gives them back as it closes', async () => {
    const { m } = mount('#/runs/k1/tasks')
    m.store.openPanel('terminals')
    m.store.run({ kind: 'region', region: 'drawer' })
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    const terminal = takes('terminals', m.api.getPanel('terminals')!.group.element)
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(m.api.isEdgeGroupVisible('bottom')).toBe(true)
    expect(terminal).toHaveFocus()
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(m.api.isEdgeGroupVisible('bottom')).toBe(false)
    expect(field).toHaveFocus()
  })

  // The palette has the keys while its command runs, and gives them back to the terminal as it goes: out of sight by
  // then, and what was typed next went there.
  it('gives them back to where they were too when a command of the palette closes it', () => {
    const { m } = mount('#/runs/k1/tasks')
    m.store.openPanel('terminals')
    m.store.run({ kind: 'region', region: 'drawer' })
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    const terminal = takes('terminals', m.api.getPanel('terminals')!.group.element)
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(terminal).toHaveFocus()
    const palette = document.body.appendChild(document.createElement('input'))
    palette.dataset.baseUiPortal = ''
    palette.focus()
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(palette).toHaveFocus()
    palette.remove()
    m.store.giveKeys()
    expect(field).toHaveFocus()
  })

  it('takes them to its New terminal key while nothing is in it', async () => {
    const { m } = mount('#/terminals')
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    m.store.run({ kind: 'region', region: 'drawer' })
    // What an empty drawer says is drawn a moment after it opens.
    const drawer = m.api.groups.find((group) => group.api.location.type === 'edge')!
    const drawn = drawer.element.appendChild(document.createElement('div'))
    drawn.dataset.slot = 'empty'
    const key = drawn.appendChild(document.createElement('button'))
    await vi.waitFor(() => expect(key).toHaveFocus())
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(m.api.isEdgeGroupVisible('bottom')).toBe(false)
    expect(field).toHaveFocus()
  })

  it('gives them back as well when a new terminal took them', async () => {
    const { m } = mount('#/runs/k1/tasks')
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    m.store.run({ kind: 'terminal' })
    await settled()
    const terminal = m.api.getPanel('terminals')!.group.element.appendChild(document.createElement('textarea'))
    terminal.focus()
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(field).toHaveFocus()
  })

  // Its terminal is drawn a moment after the page: the keys are on the tab till then.
  it('has the keys in its terminal again on a page that one left it on', async () => {
    const { m } = mount('#/home')
    m.store.openPanel('terminals')
    m.store.go('#/library/skills')
    m.store.go('#/home')
    expect(m.api.activePanel?.id).toBe('terminals')
    m.store.giveKeys()
    const terminal = takes('terminals')
    await settled()
    expect(terminal).toHaveFocus()
  })

  // The tile that a key would close next is the one that the person worked in, not the largest.
  it('goes back to the tile in use, also a small one, whoever closes it', async () => {
    const { m } = mount('#/terminals')
    m.store.openTile(shell('k1'))
    m.store.run({ kind: 'split', to: 'below' })
    await settled()
    m.store.run({ kind: 'split', to: 'right' })
    await settled()
    const [large, small] = [m.api.getPanel(tileId('k1'))!, m.api.getPanel(tileId(`n${n}`))!]
    expect(large.group.width * large.group.height).toBeGreaterThan(small.group.width * small.group.height)
    for (const inUse of [small, large]) {
      inUse.api.setActive()
      m.store.openPanel('session')
      expect(where(m.api, 'session')).toBe('bottom')
      expect(m.api.activePanel?.id).toBe('session')
      m.store.toggleRegion('drawer')
      expect(m.api.activePanel?.id).toBe(inUse.id)
    }
  })

  it('leaves the keys where they are when it closes and has none', () => {
    const { m } = mount('#/runs/k1/tasks')
    m.store.openPanel('terminals')
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(m.api.isEdgeGroupVisible('bottom')).toBe(false)
    expect(field).toHaveFocus()
  })
})

describe('a view that follows a run', () => {
  it('goes on showing the tile that fills it as a task joins', () => {
    const { m } = mount('#/terminals/auth', { [VIEWS_KEY]: [{ id: 'auth', name: 'Auth', follows: 'k1' }] })
    m.store.openTile(shell('k3'))
    m.api.getPanel(tileId('k3'))!.api.maximize()
    m.store.syncFollow('auth', 'k1', [{ id: 'tests', atWork: true }])
    expect(m.api.getPanel(taskTileId('k1', 'tests'))).toBeDefined()
    expect(m.api.getPanel(tileId('k3'))!.api.isMaximized()).toBe(true)
    expect(m.api.activePanel?.id).toBe(tileId('k3'))
    // One the person opens is shown.
    m.store.openTile(shell('k4'))
    expect(m.api.hasMaximizedGroup()).toBe(false)
  })
})
