// The workbench store on a real dockview (Z1 to Z10): every view at an address, pages built from their
// roles, one arrangement per page, the regions, and the placement contract's ten rules, one test each.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { watchDesktop } from '@/lib/desktop'
import type { TerminalInfo } from '@/lib/terminals'
import { stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { format, parse } from './address'
import { crumbs, PAGES, resolve } from './pages'
import { onCloseInside } from './panel-close'
import { onFindInside } from './panel-find'
import { registry } from './registry'
import type { SavedLayout } from './saved-layouts'
import { working } from './store'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const RUNS = [
  { key: 'k1', repo: 'shop', repo_root: '/src/shop' },
  { key: 'k2', repo: 'shop', repo_root: '/src/shop' },
  { key: 'k3', repo: 'site', repo_root: '/src/site' },
]

function mount(values: Record<string, unknown> = {}, layouts: SavedLayout[] = [], hash = '') {
  mounted = mountWorkbench(values, layouts, hash)
  mounted.store.setRuns(RUNS)
  return mounted
}

// restart unmounts the workbench and mounts it again on what the app kept, at the address it showed.
function restart(m: Mounted): Mounted {
  const hash = window.location.hash
  m.unmount() // saves the arrangement, as closing the page does
  mounted = undefined
  return mount(Object.fromEntries(m.saved), [...m.layouts.values()], hash)
}

// settled lets the dock's own events for a change arrive (they come in a microtask), and the history's
// (jsdom sends popstate in a task).
const settled = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms))

// shape is the arrangement as the user sees it: which panel is where, in which order; not which one has
// the focus, nor the order dockview happened to list the panels in.
function shape(m: Mounted): string {
  const json = m.api.toJSON() as unknown as Record<string, unknown>
  return JSON.stringify(json, (key, value) => {
    if (key === 'activeView' || key === 'activeGroup' || key === 'id') return undefined
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    return value
  })
}

const hash = () => window.location.hash

describe('addresses (Z1)', () => {
  it('opens the bare app at Home and writes the address', () => {
    const m = mount()
    expect(hash()).toBe('#/home')
    expect(m.store.page()?.id).toBe('home')
    expect(m.store.area()).toBe('home')
  })

  it('opens at the address the page was opened at, else the last one the user saw', () => {
    let m = mount({}, [], '#/library/skills')
    expect(m.store.page()?.id).toBe('library/skills')
    m.unmount()
    mounted = undefined
    m = mount({ 'nav.last': { address: '#/terminals' } })
    expect(m.store.page()?.id).toBe('terminals')
    expect(hash()).toBe('#/terminals/scratch') // the first view
  })

  it('shows the page, item and tab an address names', () => {
    const m = mount()
    m.store.go('#/runs/k1/changes')
    expect(m.store.page()?.id).toBe('runs/run')
    expect(m.store.selection.get().run).toBe('k1')
    expect(m.store.shows('diff')).toBe(true)
    expect(m.store.tabPanels().map((p) => p.id)).toContain('tasks')
  })

  it('shows an area’s bare root at its first page', () => {
    const m = mount()
    m.store.go('#/library')
    expect(hash()).toBe('#/library/models')
    m.store.go('#/runs')
    expect(hash()).toBe('#/runs/all')
  })

  it('goes to the nearest page above an address that shows nothing, and says so', () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/library/skills/nothing-here')
    expect(hash()).toBe('#/library/skills')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'There is nothing at that address', description: 'Showing Skills instead.' }))
    m.store.go('#/nowhere')
    expect(hash()).toBe('#/home')
    // No address at all is Home, and nothing is said.
    const told = add.mock.calls.length
    m.store.go('#/')
    expect(hash()).toBe('#/home')
    expect(add.mock.calls).toHaveLength(told)
    // The run is there, but not that page of it.
    m.store.go('#/runs/k9/no-such-page')
    expect(hash()).toBe('#/runs/k9')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'There is nothing at that address', description: 'Showing the run instead.' }))
  })

  it('says a run that is gone is gone, and shows the runs', () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/runs/k9/tasks')
    m.store.runGone('k9') // its own read said so
    expect(hash()).toBe('#/runs/all')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'That run is gone', description: 'Showing All runs instead.' }))
    expect(m.store.selection.get().run).toBeNull()
  })

  it('names the tab in front, and the picked run and task, in place of the address', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.api.getPanel('run-changes')!.api.setActive()
    expect(hash()).toBe('#/runs/k1/changes')
    m.store.selection.pickTask('t2', 'k1')
    expect(parse(hash())?.query).toEqual({ task: 't2' })
    m.store.selection.pickRun('k2')
    expect(hash()).toBe('#/runs/k2/changes')
  })

  it('goes Back and Forward through the addresses', async () => {
    const m = mount()
    m.store.go('#/library/skills')
    m.store.go('#/settings')
    expect(m.store.history.canBack()).toBe(true)
    m.store.back()
    await vi.waitFor(() => expect(hash()).toBe('#/library/skills'))
    expect(m.store.page()?.id).toBe('library/skills')
    m.store.forward()
    await vi.waitFor(() => expect(m.store.page()?.id).toBe('settings'))
  })

  it('shows an address that moved under its new one', () => {
    const m = mount()
    m.store.go('#/settings/harness-updates') // it stood among the app's own settings
    expect(hash()).toBe('#/settings/harnesses')
    expect(m.api.activePanel?.id).toBe('harness-settings')
  })

  it('goes to an area where the user last was in it, and to its root from inside it', () => {
    const m = mount()
    m.store.go('#/library/agents')
    m.store.goArea('home')
    m.store.goArea('library')
    expect(hash()).toBe('#/library/agents')
    m.store.goArea('library')
    expect(hash()).toBe('#/library/models')
  })
})

describe('the breadcrumb', () => {
  const linksOf = (a: string) =>
    crumbs(resolve(parse(a)!)!, 'The item')
      .map((crumb) => crumb.href)
      .filter((href) => href !== null)

  it('leads to a page with each of its links', () => {
    const panel = { icon: 'branch' as const, closable: true, needsRun: false, summary: 'A panel.', role: 'main' as const }
    registry.setExtension('github', [
      { ...panel, panel: 'prs', title: 'Pull requests' },
      { ...panel, panel: 'issues', title: 'Issues' },
    ])
    for (const a of ['#/home', '#/runs/all/cloud', '#/runs/k1/changes', '#/projects/shop/findings', '#/plans/k1', '#/terminals/scratch', '#/library/skills/marketplace', '#/extensions/manage/github', '#/extensions/github/issues', '#/workspaces/u-abc123', '#/settings/storage']) {
      for (const href of linksOf(a)) expect(resolve(parse(href)!), `${a}: ${href}`).not.toBeNull()
    }
    // An extension's name leads to its first panel.
    expect(linksOf('#/extensions/github/issues')).toEqual(['#/extensions', '#/extensions/github/prs'])
  })

  it('says a name once, where a page and its tab have the same one', () => {
    const names = (a: string) => crumbs(resolve(parse(a)!)!, null).map((crumb) => crumb.label)
    expect(names('#/library/models/registry')).toEqual(['Library', 'Models'])
    expect(names('#/library/models/profiles')).toEqual(['Library', 'Models', 'Profiles'])
  })
})

describe('pages and regions (Z2, Z3)', () => {
  it('builds a page from its roles: tabs in the main area, detail on the right, the drawer below', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    expect(where(m.api, 'tasks')).toBe('grid')
    expect(where(m.api, 'inspector')).toBe('right')
    expect(where(m.api, 'session')).toBe('bottom')
    expect(m.api.getEdgeGroup('left')).toBeUndefined() // no left dock: the sidebar is the app's own
  })

  it('builds every page without a panel it does not know', () => {
    const m = mount()
    for (const page of PAGES) {
      if (page.id === 'extensions/panel') continue
      const a = page.id === 'runs/run' ? '#/runs/k1' : page.id === 'projects/project' ? '#/projects/shop' : page.id === 'extensions/extension' ? '#/extensions/manage/github' : page.id === 'runs/plan' ? '#/plans/k1' : `#/${page.id}`
      m.store.go(a)
      expect(m.store.page()?.id, a).toBe(page.id)
      for (const panel of m.api.panels) expect(registry.get(panel.id), `${a}: ${panel.id}`).toBeDefined()
    }
  })

  it('opens an extension on its Overview, whichever tab the one before it was on', () => {
    const m = mount()
    m.store.go('#/extensions/manage/github/problems')
    expect(m.store.frontTab()?.panel).toBe('extension-problems')
    m.store.go('#/extensions/manage/ci') // it may wait for an OK, and its card is on the first tab
    expect(m.store.frontTab()?.panel).toBe('extension-overview')
    // A run opens on the tab the last one was on: there a person compares two of them.
    m.store.go('#/runs/k1/changes')
    m.store.go('#/runs/k2')
    expect(m.store.frontTab()?.panel).toBe('run-changes')
  })

  it('shows and hides a region without marking the page Customized', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    expect(m.store.regionShown('detail')).toBe(true)
    m.store.toggleRegion('detail')
    expect(m.store.regionShown('detail')).toBe(false)
    m.store.toggleRegion('drawer')
    m.store.toggleRegion('sidebar')
    expect(m.store.regionShown('sidebar')).toBe(false)
    expect(m.store.isChanged()).toBe(false)
    m.store.toggleRegion('detail')
    expect(m.store.regionShown('detail')).toBe(true)
  })

  it('has no panel in use that is in a region closed, so that no key moves or closes one out of sight', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const inUse = () => m.api.activePanel?.id
    for (const region of ['drawer', 'detail'] as const) {
      const id = region === 'drawer' ? 'session' : 'inspector'
      m.api.getPanel(id)!.api.setActive()
      expect(inUse()).toBe(id)
      m.store.toggleRegion(region)
      expect(m.store.regionShown(region)).toBe(false)
      expect(inUse()).toBe('tasks')
    }
    const groups = m.api.groups.filter((group) => group.api.location.type === 'grid').length
    m.store.run({ kind: 'move', direction: 'down' })
    expect(m.api.groups.filter((group) => group.api.location.type === 'grid')).toHaveLength(groups + 1)
    expect(inUse()).toBe('tasks')
  })

  it('goes on with the page once the last panel of a region is closed by its key', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const drawer = m.api.getPanel('session')!
    drawer.api.setActive()
    for (let left = drawer.group.panels.length; left; left--) m.store.run({ kind: 'close' })
    expect(m.store.regionShown('drawer')).toBe(false)
    expect(m.api.activePanel?.id).toBe('tasks')
  })

  it('looks for a newer Forge on the page that says what is known of it', async () => {
    const fetch = stubFetch({ 'POST /app/harnesses/check': () => new Response('{"error":"busy","detail":"a check is under way"}', { status: 409 }) })
    const m = mount()
    m.store.run({ kind: 'updates' })
    expect(hash()).toMatch(/^#\/settings\/about/)
    await vi.waitFor(() => expect(fetch.mock.calls.some(([path]) => path === '/app/harnesses/check')).toBe(true))
    vi.unstubAllGlobals()
  })

  it('opens the settings by a key, and closes by another the terminal in front, or else the window', () => {
    const sent: string[] = []
    const closed = () => sent.filter((message) => message === 'wails:event:emit:forge:window:close').length
    window._wails = { invoke: (message) => sent.push(message), environment: { OS: 'darwin' } }
    const leave = watchDesktop()
    try {
      const m = mount()
      m.store.run({ kind: 'settings' })
      expect(hash()).toMatch(/^#\/settings/)
      m.store.go('#/terminals')
      m.store.openTile({ id: 't1', title: 'zsh', command: ['zsh'], dir: '/src/shop', running: true } as TerminalInfo)
      expect(m.api.activePanel?.id).toBe('terminal:t1')
      m.store.run({ kind: 'close-front' })
      expect(m.api.getPanel('terminal:t1')).toBeUndefined()
      expect(closed()).toBe(0)
      m.store.run({ kind: 'close-front' })
      expect(closed()).toBe(1)

      m.store.go('#/runs/k1/tasks')
      const panels = m.api.panels.length
      m.store.run({ kind: 'close-front' }) // a panel of the app's own page stays: its key is Close the panel
      expect(m.api.panels).toHaveLength(panels)
      expect(closed()).toBe(2)

      // In the drawer it closes what the panel has to close, then the drawer: all of it stays, and the page as it was.
      const inside = vi.fn(() => inside.mock.calls.length < 2)
      const no = onCloseInside('session', inside)
      m.api.getPanel('session')!.api.setActive()
      m.store.run({ kind: 'close-front' })
      expect(m.store.regionShown('drawer')).toBe(true)
      m.store.run({ kind: 'close-front' })
      no()
      expect(inside).toHaveBeenCalledTimes(2)
      expect(m.store.regionShown('drawer')).toBe(false)
      expect(m.api.panels).toHaveLength(panels)
      expect(m.store.customized()).toBe(false)
      expect(m.api.activePanel?.id).toBe('tasks')
      expect(closed()).toBe(2)
    } finally {
      leave()
      delete window._wails
    }
  })

  it('searches in the panel in use when that has a search of its own, else in the page', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const show = vi.spyOn(m.store.search, 'show').mockResolvedValue()
    const inside = vi.fn()
    const no = onFindInside('session', inside)
    m.api.getPanel('tasks')!.api.setActive()
    m.store.run({ kind: 'find' })
    expect([show, inside].map((search) => search.mock.calls.length)).toEqual([1, 0])
    m.api.getPanel('session')!.api.setActive()
    m.store.run({ kind: 'find' })
    expect([show, inside].map((search) => search.mock.calls.length)).toEqual([1, 1])
    no()
    m.store.run({ kind: 'find' })
    expect([show, inside].map((search) => search.mock.calls.length)).toEqual([2, 1])
  })

  it('leaves the sidebar as it is for the other pages on a page that has none', () => {
    const m = mount({ 'sidebar.hidden': true })
    m.store.go('#/home')
    m.store.run({ kind: 'region', region: 'sidebar' })
    m.store.go('#/settings')
    expect(m.store.regionShown('sidebar')).toBe(false)
    expect(m.saved.has('sidebar.hidden')).toBe(false)
  })

  it('opens a region a page has none of', () => {
    const m = mount()
    m.store.go('#/library/models/registry')
    if (m.api.getEdgeGroup('bottom')) m.api.removeEdgeGroup('bottom')
    m.store.toggleRegion('drawer')
    expect(m.store.regionShown('drawer')).toBe(true)
  })

  it('keeps a page whose name has signs a setting cannot hold', () => {
    expect(working('runs/run')).toBe('page.runs.run')
    expect(working('ext:github.prs')).toBe('page.ext.github.prs')
    expect(working('runs/run@/Users/Me/Projects/Shop')).toMatch(/^page\.h[0-9a-f]{8}$/)
  })
})

describe('the placement contract', () => {
  it('rule 1, Navigation never rearranges: going to an address never moves a panel', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.store.openPanelBeside('verification') // the user's own arrangement
    await settled()
    const mine = shape(m)
    m.store.go('#/library/skills')
    m.store.goArea('home')
    m.store.openRun('k1')
    expect(shape(m)).toBe(mine)
    m.store.selection.pickRun('k2') // another run: the same arrangement
    expect(shape(m)).toBe(mine)
  })

  it('rule 2, One name, one destination: a panel opens on the page it belongs to', () => {
    const m = mount()
    m.store.selection.pickRun('k1')
    m.store.openPanel('diff')
    expect(hash()).toBe('#/runs/k1/changes')
    m.store.openPanel('skills')
    expect(hash()).toMatch(/^#\/library\/skills/)
    expect(m.store.shows('skills')).toBe(true)
  })

  it('rule 2, One name, one destination: a panel a tab draws inside it opens that tab, here or on its page', () => {
    const m = mount()
    m.store.selection.pickRun('k1')
    m.store.openPanel('diff')
    expect(hash()).toBe('#/runs/k1/changes')
    expect(m.store.shows('run-changes')).toBe(true)
    expect(m.store.shows('diff')).toBe(true)
    expect(m.store.hasPanel('diff')).toBe(false)
    m.store.openPanel('finish-line')
    expect(hash()).toBe('#/runs/k1/controls')
    expect(m.store.shows('finish-line')).toBe(true)
    expect(m.store.hasPanel('finish-line')).toBe(false)
  })

  it('rule 3, Roles, not sides: a panel opened for the first time lands in its role’s region', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.api.getPanel('change-log')?.api.close()
    m.api.getPanel('session')?.api.close()
    m.store.openHere('change-log') // detail
    expect(where(m.api, 'change-log')).toBe('right')
    m.store.openHere('session') // stream
    expect(where(m.api, 'session')).toBe('bottom')
    m.store.openHere('worktrees') // main
    expect(where(m.api, 'worktrees')).toBe('grid')
  })

  // A narrow window lays the pane over the page, and only once it is told (detail-over.ts).
  it('tells that a pane is there again when a page opens a panel in it', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.store.openHere('inspector')
    m.store.openHere('change-log')
    m.store.toggleRegion('detail')
    expect(m.store.dockVisible('right')).toBe(false)
    const seen: boolean[] = []
    m.store.subscribe(() => seen.push(m.store.dockVisible('right')))
    m.store.openHere('inspector')
    expect([m.store.dockVisible('right'), seen.at(-1)]).toEqual([true, true])
  })

  it('rule 4, Click selects, Enter or double click opens: a pick stays on the page, opening goes to the address', () => {
    const m = mount()
    m.store.go('#/runs/all')
    m.store.selection.pickRun('k2')
    expect(hash()).toBe('#/runs/all')
    m.store.openRun('k2')
    expect(hash()).toMatch(/^#\/runs\/k2\//)
  })

  it('rule 4, Click selects, Enter or double click opens: a pick that nothing on screen would show opens the item', () => {
    const m = mount()
    m.store.go('#/home')
    expect(m.store.showsRun()).toBe(false)
    m.store.openRun('k1')
    expect(m.store.showsRun()).toBe(true)
  })

  it('rule 5, Open in place, beside on request', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const tabs = m.store.tabsGroup
    m.api.getPanel('verification')!.api.setActive()
    expect(m.api.getPanel('verification')!.group.id).toBe(tabs)
    m.store.openPanelBeside('worktrees')
    expect(m.api.getPanel('worktrees')!.group.id).not.toBe(tabs)
    expect(where(m.api, 'worktrees')).toBe('grid')
  })

  it('rule 6, Reopen where it was: a closed panel comes back where it was, and Undo brings it back', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    const group = m.api.getPanel('change-log')!.group.id
    m.api.getPanel('change-log')!.api.close()
    await settled()
    m.store.undo()
    expect(m.api.getPanel('change-log')!.group.id).toBe(group)
    m.api.getPanel('change-log')!.api.close()
    await settled()
    m.store.openPanel('change-log')
    expect(where(m.api, 'change-log')).toBe('right')
  })

  it('rule 7, Every view has an address: an address shows the same view every time', async () => {
    const m = mount()
    const addresses = ['#/home', '#/runs/all', '#/runs/all/cloud', '#/runs/k1/tasks', '#/runs/k1/changes', '#/runs/k3/map', '#/library/models', '#/library/skills', '#/library/agents', '#/library/harnesses', '#/terminals', '#/settings', '#/settings/forge', '#/chats', '#/chats/c1', '#/plans/p1', '#/projects/shop', '#/extensions/manage', '#/extensions/manage/github', '#/extensions/manage/ci/problems', '#/workspaces']
    const seen = new Map<string, string>()
    let seed = 7
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
    for (let i = 0; i < 200; i++) {
      const a = addresses[next() % addresses.length]
      m.store.go(a)
      await settled()
      const shown = format(m.store.address())
      expect(resolve(m.store.address())?.page.id, a).toBe(resolve(parse(a)!)!.page.id)
      const view = `${shown} ${shape(m)}`
      if (seen.has(shown)) expect(view, shown).toBe(seen.get(shown))
      else seen.set(shown, view)
    }
  }, 30_000) // two seconds for the 200 pages, and more than vitest's five on a busy machine

  it('rule 8, Context stays on screen: the page says where the user is', () => {
    const m = mount()
    m.store.go('#/runs/k1/changes')
    expect(m.store.pageName()).toBe('the Run page')
    expect(m.store.area()).toBe('runs')
  })

  it('rule 9, The arrangement is the user’s, and undoable: Customized, Reset and Undo', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await vi.advanceTimersByTimeAsync(10)
    const built = shape(m)
    m.store.openPanelBeside('worktrees')
    await vi.advanceTimersByTimeAsync(10)
    expect(m.store.isChanged()).toBe(true)
    const mine = shape(m)
    m.store.resetPage()
    expect(shape(m)).toBe(built)
    expect(m.store.isChanged()).toBe(false)
    const notice = add.mock.lastCall![0] as { title: string; actionProps: { onClick: () => void } }
    expect(notice.title).toBe('Reset the Run page')
    notice.actionProps.onClick()
    expect(shape(m)).toBe(mine)
    expect(m.store.isChanged()).toBe(true)
  })

  it('rule 10, Extensions follow the same rules: an extension has a page of its own, its main panels as tabs, the others in their regions', () => {
    const panel = { icon: 'branch' as const, closable: true, needsRun: false, summary: 'A panel.' }
    registry.setExtension('github', [
      { ...panel, panel: 'prs', title: 'Pull requests', role: 'main' },
      { ...panel, panel: 'issues', title: 'Issues', role: 'main' },
      { ...panel, panel: 'detail', title: 'GitHub detail', role: 'detail' },
    ])
    const m = mount()
    m.store.openPanel('ext.github.prs')
    expect(hash()).toBe('#/extensions/github/prs')
    expect(m.store.key).toBe('ext:github')
    expect(m.store.tabPanels().map((p) => p.id)).toEqual(['ext.github.prs', 'ext.github.issues'])
    expect(m.store.pageName()).toBe('the github page')
    m.store.openHere('ext.github.detail') // what a panel of it opens stays on its page
    expect(where(m.api, 'ext.github.detail')).toBe('right')
    m.store.openPanel('ext.github.issues')
    expect(hash()).toBe('#/extensions/github/issues')
    expect(m.store.hasPanel('ext.github.detail')).toBe(true)
  })

  it('keeps what the page of an extension says once another page is on, with the one that it was on', () => {
    registry.setExtension('github', [{ panel: 'prs', title: 'Pull requests', role: 'main', icon: 'branch', closable: true, needsRun: false, summary: 'A panel.' }])
    const m = mount({}, [], '#/extensions/github/prs')
    const draft = () => m.api.getPanel('ext.github.prs')!.params?.state
    m.api.getPanel('ext.github.prs')!.api.updateParameters({ state: 'a red' })
    m.store.go('#/home')
    m.store.keepState('ext:github', 'ext.github.prs', 'a red boat')
    m.store.keepState('ext:github', 'ext.github.gone', 'of a panel that is not there')
    m.store.go('#/extensions/github/prs')
    expect(draft()).toBe('a red boat')
    // Now the page that is on says what is kept, and one that was left before it does not.
    m.api.getPanel('ext.github.prs')!.api.updateParameters({ state: 'a red boat at dawn' })
    m.store.keepState('ext:github', 'ext.github.prs', 'a red boat on')
    m.store.go('#/home')
    m.store.go('#/extensions/github/prs')
    expect(draft()).toBe('a red boat at dawn')
  })

  it('is as it was while a page keeps something of its own, and another one once a document has another name', async () => {
    registry.setExtension('github', [{ panel: 'prs', title: 'Pull requests', role: 'main', icon: 'branch', closable: true, needsRun: false, summary: 'A panel.' }])
    const m = mount({}, [], '#/extensions/github/prs')
    const { api } = m.api.getPanel('ext.github.prs')!
    const says = async (params: Record<string, unknown>) => {
      const before = m.store.getVersion()
      api.updateParameters(params)
      await settled()
      return m.store.getVersion() > before
    }
    await says({ state: { x: 0 } })
    expect(await says({ state: { x: 1 } })).toBe(false)
    expect(await says({ state: { x: 2 } })).toBe(false)
    expect(await says({ state: { x: 2 }, document: 'issues/8' })).toBe(true)
  })

  it('updates never move things: a kept page comes back as the user left it', async () => {
    let m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.openPanelBeside('worktrees')
    await settled()
    const mine = shape(m)
    m = restart(m)
    expect(m.store.page()?.id).toBe('runs/run')
    expect(shape(m)).toBe(mine)
    expect(m.store.isChanged()).toBe(true)
  })
})

// What a page shows by default changes with an update of the app, or of the extension whose page it is.
describe('a page an update gives new panels', () => {
  const tabs = (m: Mounted) => m.store.tabPanels().map((p) => p.id)
  const front = (m: Mounted, side: 'right' | 'bottom') => m.api.getGroup(m.api.getEdgeGroup(side)!.id)?.activePanel?.id

  // The Run page as an app that had no Controls tab and no Change log kept it, once a user had hidden its
  // drawer and gone to another tab of its detail pane.
  async function earlier() {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    await settled()
    m.store.toggleRegion('drawer')
    m.api.getPanel('task-controls')!.api.setActive()
    m.store.saveNow()
    expect(m.store.isChanged()).toBe(false)
    const text = JSON.stringify(m.saved.get('page.runs.run'))
    m.unmount()
    mounted = undefined
    const taken = ['run-controls', 'change-log']
    const kept = JSON.parse(text, (key, value) => (key === 'views' ? (value as string[]).filter((id) => !taken.includes(id)) : value)) as { panels: Record<string, object>; forge_default?: string }
    for (const id of taken) delete kept.panels[id]
    return { ...kept, forge_default: taken.reduce((was, id) => was?.replace(` ${id}`, ''), kept.forge_default) }
  }

  it('has them when the user left it as it came, with the regions they had shown and hidden', async () => {
    const m = mount({ 'page.runs.run': await earlier() })
    m.store.go('#/runs/k1/changes')
    expect(tabs(m)).toContain('run-controls')
    expect(m.api.getPanel('change-log')?.api.location.type).toBe('edge')
    expect(m.store.frontTab()?.id).toBe('changes')
    expect(m.store.regionShown('drawer')).toBe(false)
    expect(front(m, 'right')).toBe('task-controls')
    expect(m.store.isChanged()).toBe(false)
    expect(m.store.canUndo()).toBe(false)
  })

  it('has a new one in front of one that stood alone: nobody picked that', async () => {
    const m = mount()
    m.store.go('#/projects/shop/findings')
    m.store.openPanel('triage')
    m.store.saveNow()
    const text = JSON.stringify(m.saved.get('page.projects.project'))
    m.unmount()
    mounted = undefined
    // The page as an app without the Task panel kept it: Triage alone in the detail pane, and so in front.
    const kept = JSON.parse(text, (key, value) => (key === 'views' ? (value as string[]).filter((id) => id !== 'project-detail') : value)) as { panels: Record<string, object>; forge_default?: string }
    delete kept.panels['project-detail']
    const again = mount({ 'page.projects.project': { ...kept, forge_default: kept.forge_default?.replace(' project-detail', '') } })
    again.store.go('#/projects/shop/findings')
    expect(again.api.getPanel('project-detail')?.api.location.type).toBe('edge')
    expect(front(again, 'right')).toBe('project-detail')
    expect(again.store.isChanged()).toBe(false)
  })

  it('has them when an earlier build, which did not say what it was made from, kept it', async () => {
    const { forge_default: _, ...kept } = await earlier()
    const m = mount({ 'page.runs.run': kept })
    m.store.go('#/runs/k1/tasks')
    expect(tabs(m)).toContain('run-controls')
    expect(m.store.regionShown('drawer')).toBe(false)
  })

  it('stays as it is when the user changed it, until it is reset', async () => {
    const m = mount({ 'page.runs.run': await earlier(), 'pages.changed': ['runs/run'] })
    m.store.go('#/runs/k1/tasks')
    await settled()
    expect(tabs(m)).not.toContain('run-controls')
    expect(m.store.hasPanel('change-log')).toBe(false)
    m.store.resetPage()
    expect(tabs(m)).toContain('run-controls')
    m.store.go('#/home')
    m.store.go('#/runs/k1/tasks')
    expect(tabs(m)).toContain('run-controls')
  })

  it('follows the panels of the extension whose page it is, which may come after it', async () => {
    const panel = (id: string, role: 'main' | 'detail' = 'main') => ({ panel: id, title: id, role, icon: 'branch' as const, closable: true, needsRun: false, summary: '' })
    const m = mount()
    m.store.go('#/extensions/github/issues')
    expect(tabs(m)).toEqual(['ext.github.issues'])
    registry.setExtension('github', [panel('prs'), panel('issues'), panel('detail', 'detail')])
    expect(tabs(m)).toEqual(['ext.github.prs', 'ext.github.issues'])
    expect(m.store.frontTab()?.id).toBe('issues')
    registry.setExtension('github', [panel('prs'), panel('issues'), panel('checks'), panel('detail', 'detail')])
    expect(tabs(m)).toEqual(['ext.github.prs', 'ext.github.issues', 'ext.github.checks'])
    // Off, it leaves the page as it is, for when it is on again.
    registry.setExtension('github', [])
    expect(tabs(m)).toHaveLength(3)
    registry.setExtension('github', [panel('prs'), panel('issues'), panel('checks')])
    expect(m.store.isChanged()).toBe(false)
    expect(m.store.canUndo()).toBe(false)
    // The page the user has changed is theirs.
    await settled()
    m.api.getPanel('ext.github.checks')!.api.close()
    await settled()
    registry.setExtension('github', [panel('prs'), panel('issues'), panel('checks'), panel('milestones')])
    expect(tabs(m)).toEqual(['ext.github.prs', 'ext.github.issues'])
  })
})

describe('arrangements (Z3)', () => {
  it('keeps one arrangement per page, not per run', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.store.openPanelBeside('worktrees')
    await settled()
    m.store.openRun('k3')
    expect(m.store.hasPanel('worktrees')).toBe(true)
  })

  it('keeps one per project when the user asks for it', async () => {
    const m = mount()
    m.store.setPerProject(true)
    m.store.go('#/runs/k1/tasks')
    m.store.openPanelBeside('worktrees')
    await settled()
    m.store.openRun('k3') // another project
    expect(m.store.hasPanel('worktrees')).toBe(false)
    m.store.openRun('k2') // the first one's
    expect(m.store.hasPanel('worktrees')).toBe(true)
    // Opened at a run, the app learns its project from the run list: the page is that project's from then on.
    const hash = window.location.hash
    m.unmount()
    mounted = mountWorkbench(Object.fromEntries(m.saved), [], hash)
    expect(mounted.store.hasPanel('worktrees')).toBe(false)
    mounted.store.setRuns(RUNS)
    expect(mounted.store.hasPanel('worktrees')).toBe(true)
  })

  it('does not count a tab picked or a region hidden as a change', async () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    m.api.getPanel('run-changes')!.api.setActive()
    m.store.toggleRegion('drawer')
    await settled()
    expect(m.store.isChanged()).toBe(false)
  })

  it('locks a page: nothing moves by drag, key or menu', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const options = vi.spyOn(m.api, 'updateOptions')
    m.store.setLocked(true)
    expect(m.store.locked()).toBe(true)
    expect(options).toHaveBeenLastCalledWith({ disableDnd: true, locked: true })
    const before = shape(m)
    m.api.getPanel('tasks')!.api.setActive()
    m.store.run({ kind: 'move', direction: 'right' })
    m.store.addFromHeader('worktrees')
    expect(shape(m)).toBe(before)
    m.store.run({ kind: 'float' })
    expect(where(m.api, 'tasks')).toBe('grid')
    m.store.go('#/library/skills')
    expect(m.store.locked()).toBe(false) // per page
    expect(options).toHaveBeenLastCalledWith({ disableDnd: false, locked: false })
  })

  it('moves a panel between the main area, the detail pane and the drawer', () => {
    const m = mount()
    m.store.go('#/runs/k1/tasks')
    const panel = m.api.getPanel('verification')!
    m.store.moveTo(panel, 'detail')
    expect(where(m.api, 'verification')).toBe('right')
    m.store.moveTo(m.api.getPanel('verification')!, 'drawer')
    expect(where(m.api, 'verification')).toBe('bottom')
    m.store.moveTo(m.api.getPanel('verification')!, 'main')
    expect(where(m.api, 'verification')).toBe('grid')
  })
})

describe('workspaces', () => {
  it('saves a page as a workspace, opens it at its address, and keeps it over a restart', async () => {
    let m = mount()
    m.store.go('#/runs/k1/tasks')
    const id = await m.store.saveAsWorkspace('Review')
    expect(hash()).toBe(`#/workspaces/${id}`)
    expect(m.store.workspaceName(id)).toBe('Review')
    expect(m.store.hasPanel('tasks')).toBe(true)
    m = restart(m)
    expect(m.store.page()?.id).toBe('workspaces')
    expect(m.store.hasPanel('tasks')).toBe(true)
  })

  it('renames and deletes one: its address then shows the workspaces, with a notice', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    const id = await m.store.saveAsWorkspace('Review')
    await m.store.renameWorkspace(id, 'Deep review')
    expect(m.store.workspaceName(id)).toBe('Deep review')
    expect(m.store.nameProblem('Deep review')).not.toBeNull()
    await m.store.deleteWorkspace(id)
    m.store.go(`#/workspaces/${id}`)
    expect(hash()).toBe('#/workspaces')
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'That workspace is gone' }))
  })

  it('takes no panel with none open: that page is kept nowhere the user would find it', async () => {
    const m = mount({}, [], '#/workspaces')
    m.store.addFromHeader('skills')
    expect(m.store.hasPanel('skills')).toBe(false)
    expect(m.store.canAddPanel()).toBe(false)
    await m.store.newWorkspace('Desk', { blank: true })
    m.store.addFromHeader('skills')
    expect(m.store.hasPanel('skills')).toBe(true)
    expect(m.store.canAddPanel()).toBe(true)
  })

  it('imports one, leaving out a panel the app does not have, and opens it', async () => {
    const m = mount()
    m.store.go('#/library/skills')
    const page = m.store.exportPage()!
    expect(page.name).toBe('Skills')
    const { name, skipped } = await m.store.importWorkspace(page.text.replaceAll('"skill-install"', '"no-such-panel"'))
    expect(name).toBe('Skills')
    expect(skipped).toEqual(['no-such-panel'])
    expect(m.store.page()?.id).toBe('workspaces')
    expect(m.store.hasPanel('skills')).toBe(true)
  })
})

describe('keyboard commands', () => {
  it('go to the areas, show the regions and step through the tabs', () => {
    const m = mount()
    m.store.run({ kind: 'area', index: 1 })
    expect(m.store.area()).toBe('runs')
    m.store.run({ kind: 'area', index: 4 })
    expect(m.store.area()).toBe('library')
    m.store.run({ kind: 'new-chat' })
    expect(m.store.area()).toBe('home')
    m.store.go('#/runs/k1/tasks')
    m.api.getPanel('tasks')!.api.setActive()
    m.store.run({ kind: 'next-tab' })
    expect(m.api.activePanel?.id).not.toBe('tasks')
    const shown = m.store.regionShown('drawer')
    m.store.run({ kind: 'region', region: 'drawer' })
    expect(m.store.regionShown('drawer')).toBe(!shown)
  })

  it('do nothing without a dock', () => {
    const m = mount()
    m.unmount()
    mounted = undefined
    expect(() => m.store.run({ kind: 'maximize' })).not.toThrow()
  })
})
