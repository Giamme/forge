// Extensions' tabs on project and run pages (Z18, contract 8): a main panel with a scope is a tab of
// every page about that scope, after the app's own; it comes and goes with its extension, and an
// address that names it before the extensions' list came shows it once the list has.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { syncAll, syncPanels, type Extension } from '@/lib/extensions'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { frameMethods, type FrameEnv } from './extension-methods'
import { goInto } from './go-into'
import { resolve } from './pages'
import { registry } from './registry'
import { parse } from './address'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncAll([], false)
  registry.clear()
  vi.restoreAllMocks()
})

const settled = () => new Promise<void>((resolve) => setTimeout(resolve))

// listed is the extensions' list as the app follows it, whole or not yet.
async function listed(list: Extension[], complete = true) {
  syncAll(list, complete)
  await settled()
}

const PANEL = { icon: 'pull-request' as const, rail: false, closable: false, needsRun: false, summary: '' }
const PRS = { ...PANEL, panel: 'prs', title: 'Pull requests', role: 'main' as const, scope: 'project' as const }
const RUNS = { ...PANEL, panel: 'runs', title: 'CI runs', role: 'main' as const, scope: 'run' as const }
const DETAIL = { ...PANEL, panel: 'detail', title: 'GitHub detail', role: 'detail' as const }

const github = (state: Extension['state']): Extension => ({
  key: 'built-in:github',
  id: 'github',
  name: 'GitHub',
  source: 'built-in',
  trust: 'built-in',
  state,
  hash: 'h',
  problems: [],
  frame: '/ext/github/k/',
  manifest: {
    forge_dash_extension: 1,
    id: 'github',
    name: 'GitHub',
    panels: [
      { id: 'prs', title: 'Pull requests', page: 'prs.html', role: 'main', scope: 'project' },
      { id: 'milestones', title: 'Milestones', page: 'milestones.html', role: 'main' },
    ],
  },
})

const tabsGroup = (m: Mounted) => m.api.getGroup(m.store.tabsGroup ?? '')?.panels.map((p) => p.id) ?? []

describe('an extension’s tabs on project and run pages', () => {
  it('are the page’s tabs after its own, with an address each', () => {
    registry.setExtension('github', [PRS, DETAIL])
    registry.setExtension('ci', [RUNS])
    const project = resolve(parse('#/projects/shop/github.prs')!)!
    expect(project.tabs.map((t) => t.id)).toEqual(['runs', 'findings', 'memory', 'worktrees', 'github.prs'])
    expect(project.tab).toMatchObject({ panel: 'ext.github.prs', extension: true })
    expect(resolve(parse('#/runs/k1/ci.runs')!)!.tab).toMatchObject({ panel: 'ext.ci.runs' })
    // An unscoped or detail panel is no tab of them.
    expect(resolve(parse('#/projects/shop')!)!.tabs.some((t) => t.panel === 'ext.github.detail')).toBe(false)
  })

  it('come into the page with their extension, behind the tab in front, and go with it', () => {
    mounted = mountWorkbench({}, [], '#/projects/shop/runs')
    const m = mounted
    expect(tabsGroup(m)).not.toContain('ext.github.prs')
    syncPanels([github('on')])
    expect(tabsGroup(m)).toContain('ext.github.prs')
    expect(m.api.getGroup(m.store.tabsGroup ?? '')?.activePanel?.id).toBe('project-runs')
    // Turned off (or its tab hidden), it leaves the page; the app's own tabs stay as they were.
    syncPanels([github('off')])
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
    syncPanels([])
  })

  it('show the tab an address named before the extensions’ list came', () => {
    mounted = mountWorkbench({}, [], '#/projects/shop/github.prs')
    const m = mounted
    expect(m.store.resolved?.page.id).toBe('projects/project')
    expect(m.store.resolved?.tab).toBeNull()
    registry.setExtension('github', [PRS])
    expect(m.store.resolved?.tab?.panel).toBe('ext.github.prs')
    expect(m.api.getGroup(m.store.tabsGroup ?? '')?.activePanel?.id).toBe('ext.github.prs')
  })
})

// Findings 15, 16 and 17 of the review of #451: these tabs are the app's to put there and take away.
describe('an extension that goes takes its tabs along', () => {
  const start = async (hash = '#/projects/shop/runs') => {
    const said = vi.spyOn(toast, 'add')
    await listed([github('on')])
    mounted = mountWorkbench({}, [], hash)
    await settled()
    return { m: mounted, said }
  }

  it('as the app’s own doing: no notice, no Undo, and the page is not Customized', async () => {
    const { m, said } = await start()
    expect(tabsGroup(m)).toContain('ext.github.prs')
    await listed([github('off')])
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
    expect(said).not.toHaveBeenCalled()
    expect(m.store.canUndo()).toBe(false)
    expect(m.store.isChanged()).toBe(false)
    // Turned on, it comes back the same way.
    await listed([github('on')])
    expect(tabsGroup(m)).toContain('ext.github.prs')
    expect(m.store.canUndo()).toBe(false)
    expect(m.store.isChanged()).toBe(false)
  })

  it('and leaves a page gone to in the same moment as it was', async () => {
    const { m } = await start()
    registry.setExtension('ci', [RUNS])
    m.store.go('#/library/skills')
    await settled()
    expect(m.store.resolved?.page.id).toBe('library/skills')
    expect(m.store.isChanged()).toBe(false)
  })

  it('from every page about a project, those not shown then too, once the list says it is not there', async () => {
    const { m } = await start()
    m.store.go('#/home')
    // Not in the list yet: the picked project may bring it.
    await listed([], false)
    m.store.go('#/projects/shop/runs')
    expect(tabsGroup(m)).toContain('ext.github.prs')
    await listed([])
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
    m.store.go('#/home')
    await listed([github('on')])
    m.store.go('#/projects/shop/runs')
    expect(tabsGroup(m)).toContain('ext.github.prs')
    m.store.go('#/home')
    await listed([])
    m.store.go('#/projects/shop/runs')
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
  })

  it('and brings them back where the user had put them, a dock the user hid staying hidden', async () => {
    const { m } = await start()
    m.store.moveTo(m.api.getPanel('ext.github.prs')!, 'detail')
    m.store.toggleRegion('detail')
    await settled()
    await listed([])
    expect(m.api.getPanel('ext.github.prs')).toBeUndefined()
    await listed([github('on')])
    expect(where(m.api, 'ext.github.prs')).toBe('right')
    expect(m.store.dockVisible('right')).toBe(false)
  })

  it('and brings several of them back in the order that they had, also in one of the user’s', async () => {
    const both = github('on')
    both.manifest!.panels!.push({ id: 'issues', title: 'Issues', page: 'issues.html', role: 'main', scope: 'project' })
    const { m } = await start()
    const theirs = () => tabsGroup(m).slice(4)
    await listed([both])
    expect(theirs()).toEqual(['ext.github.prs', 'ext.github.issues'])
    await listed([])
    await listed([both])
    expect(theirs()).toEqual(['ext.github.prs', 'ext.github.issues'])
    const { api } = m.api.getPanel('ext.github.issues')!
    api.moveTo({ group: api.group, index: 4 })
    await settled()
    expect(theirs()).toEqual(['ext.github.issues', 'ext.github.prs'])
    await listed([])
    await listed([both])
    expect(theirs()).toEqual(['ext.github.issues', 'ext.github.prs'])
  })

  it('and those of two extensions, whichever goes and comes back first', async () => {
    const both = github('on')
    both.manifest!.panels!.push({ id: 'issues', title: 'Issues', page: 'issues.html', role: 'main', scope: 'project' })
    const ci: Extension = { ...github('on'), key: 'built-in:ci', id: 'ci', name: 'CI', frame: '/ext/ci/k/' }
    ci.manifest = { forge_dash_extension: 1, id: 'ci', name: 'CI', panels: [{ id: 'workflows', title: 'Workflows', page: 'w.html', role: 'main', scope: 'project' }] }
    const { m } = await start()
    const theirs = () => tabsGroup(m).slice(4)
    await listed([ci, both])
    const order = ['ext.github.prs', 'ext.ci.workflows', 'ext.github.issues'] // the first was there from the start
    expect(theirs()).toEqual(order)
    for (const stays of [ci, both]) {
      for (const first of [ci, both]) {
        await listed([stays])
        await listed([])
        expect(theirs()).toEqual([])
        await listed([first])
        await listed([ci, both])
        expect(theirs()).toEqual(order)
      }
    }
  })

  it('leaves a panel of it that the user added, which says what is missing', async () => {
    const { m } = await start()
    m.store.addFromHeader('ext.github.milestones')
    await settled()
    await listed([])
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees', 'ext.github.milestones'])
  })

  it('is not back with an Undo of what came before', async () => {
    const { m } = await start()
    m.api.getPanel('findings')!.api.close()
    await settled()
    await listed([])
    m.store.undo()
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
  })
})

describe('an extension’s tab the user closed', () => {
  it('stays closed on that page, until it is asked for or the page is reset', async () => {
    await listed([github('on')])
    mounted = mountWorkbench({}, [], '#/projects/shop/runs')
    const m = mounted
    m.api.getPanel('ext.github.prs')!.api.close()
    await settled()
    m.store.go('#/home')
    m.store.go('#/projects/shop/runs')
    expect(tabsGroup(m)).toEqual(['project-runs', 'findings', 'memories', 'worktrees'])
    // Its extension turned off and on again is no reason for it to come.
    await listed([github('off')])
    await listed([github('on')])
    expect(tabsGroup(m)).not.toContain('ext.github.prs')
    m.store.resetPage()
    expect(tabsGroup(m)).toContain('ext.github.prs')
    m.api.getPanel('ext.github.prs')!.api.close()
    await settled()
    m.store.go('#/projects/shop/github.prs')
    expect(tabsGroup(m)).toContain('ext.github.prs')
    m.store.go('#/home')
    m.store.go('#/projects/shop/runs')
    expect(tabsGroup(m)).toContain('ext.github.prs')
  })
})

describe('scope.get', () => {
  const env = (m: Mounted, panel: string, project: FrameEnv['project'] = () => null) =>
    ({
      key: 'built-in:x',
      id: panel === 'runs' ? 'ci' : 'github',
      panel,
      extension: () => undefined,
      data: {} as FrameEnv['data'],
      store: m.store,
      prefs: m.prefs,
      frame: () => null,
      project,
      onProject: () => () => {},
    }) satisfies FrameEnv

  it('gives a run tab the run its page shows, and says when the page shows another', async () => {
    registry.setExtension('ci', [RUNS])
    registry.setExtension('github', [PRS, DETAIL])
    mounted = mountWorkbench({}, [], '#/runs/k1/ci.runs')
    const m = mounted
    const sent: unknown[] = []
    const keep: (() => void)[] = []
    const call = { signal: new AbortController().signal, emit: (_: string, v: unknown) => sent.push(v), keep: (_: string, undo: () => void) => keep.push(undo) } as never
    expect(await frameMethods(env(m, 'runs'))['scope.get']({}, call)).toEqual({ scope: 'run', run: 'k1' })
    m.store.go('#/runs/k2/ci.runs')
    expect(sent).toEqual([{ scope: 'run', run: 'k2' }])
    keep.forEach((undo) => undo())

    const shop = { id: 'shop', name: 'shop', root: '/work/shop' }
    expect(await frameMethods(env(m, 'prs', () => shop))['scope.get']({}, call)).toEqual({ scope: 'project', project: shop })
    expect(await frameMethods(env(m, 'detail'))['scope.get']({}, call)).toEqual({ scope: null })
  })
})

describe('the project that such a tab is about', () => {
  const LIST = [
    { key: 'k1', repo: '/work/shop' },
    { key: 'k2', repo: '/work/site/.worktrees/a', repo_root: '/work/site' },
    { key: 'k3', repo: null },
  ]
  const FOLDERS = { shop: '/work/shop', site: '/work/site' }
  const begin = (hash: string) => {
    registry.setExtension('ci', [RUNS])
    registry.setExtension('github', [PRS, DETAIL])
    return (mounted = mountWorkbench({ 'projects.picked': 'shop' }, [], hash))
  }
  const picked = (m: Mounted) => m.prefs.get('projects.picked')

  it('is that of the page’s run, or the page’s own, whichever is picked', () => {
    const m = begin('#/runs/k2/tasks')
    expect(m.store.projectInScope('run')).toBeNull() // forge has not said yet whose run it is
    m.store.setRuns(LIST)
    expect(m.store.projectInScope('run')).toBe('/work/site')
    m.store.go('#/runs/k3/tasks')
    expect(m.store.projectInScope('run')).toBeUndefined() // nothing says where it ran
    m.store.go('#/projects/site/runs')
    expect(m.store.projectInScope('project')).toBe('site')
    // Elsewhere, as in a workspace, it is that of the run that is picked, and the picked project.
    m.store.selection.pickRun('k2')
    m.store.go('#/home')
    expect(m.store.projectInScope('run')).toBe('/work/site')
    expect(m.store.projectInScope('project')).toBeUndefined()
    // One that is gone stays picked, and the tab says of it what it can say in the picked project.
    m.store.setRuns(LIST.slice(0, 1))
    expect(m.store.projectInScope('run')).toBeUndefined()
  })

  it('is told to those who draw one as soon as forge’s list has the run', () => {
    const m = begin('#/runs/k2/ci.runs')
    const heard: unknown[] = []
    const stop = m.store.subscribe(() => heard.push(m.store.projectInScope('run')))
    m.store.setRuns(LIST)
    expect(heard).toEqual(['/work/site'])
    m.store.setRuns(LIST) // each second, while something runs
    expect(heard).toHaveLength(1)
    stop()
  })

  it('is the picked one once its tab is in front, for the chat beside it and what it opens', () => {
    const m = begin('#/runs/k2/tasks')
    m.store.setRuns(LIST)
    m.store.setProjects(['shop', 'site'], FOLDERS)
    expect(picked(m)).toBe('shop') // the app's own tabs leave the pick alone
    m.store.go('#/runs/k2/ci.runs')
    expect(picked(m)).toBe('site')
    m.store.go('#/runs/k1/ci.runs')
    expect(picked(m)).toBe('shop')
  })

  it('is picked too when forge’s lists come after the page, and once only', () => {
    const m = begin('#/runs/k2/ci.runs')
    m.store.setRuns(LIST)
    m.store.setProjects(['shop', 'site'], FOLDERS)
    expect(picked(m)).toBe('site')
    // Another window goes to another project: this one, where nobody does anything, leaves it that.
    void m.prefs.set('projects.picked', 'shop')
    m.store.setRuns([...LIST, { key: 'k4', repo: '/work/shop' }])
    m.store.setProjects(['site', 'shop'], FOLDERS)
    expect(picked(m)).toBe('shop')
    expect(m.store.projectInScope('run')).toBe('/work/site')
  })
})

describe('a tab that is asked for from another page', () => {
  const begin = (hash: string, picked: Record<string, unknown> = {}) => {
    registry.setExtension('ci', [RUNS])
    registry.setExtension('github', [PRS, DETAIL])
    mounted = mountWorkbench(picked, [], hash)
    mounted.store.setRuns([{ key: 'k1', repo: '/work/shop' }, { key: 'k2', repo: '/work/shop' }])
    return mounted
  }

  it('opens on the page of the run that it is to be about', () => {
    const m = begin('#/projects/shop')
    goInto(m.store, 'ext.ci.runs', { about: { run: 'k2', job: 7 } })
    expect(window.location.hash).toBe('#/runs/k2/ci.runs')
    goInto(m.store, 'ext.ci.runs', { about: { run: 'k1' } })
    expect(window.location.hash).toBe('#/runs/k1/ci.runs')
    m.store.openPanel('tasks')
    goInto(m.store, 'ext.ci.runs', { about: { run: 'k1' } })
    expect(window.location.hash).toBe('#/runs/k1/ci.runs')
  })

  it('opens on the page of the run that is picked, where nothing names one that is there', () => {
    const m = begin('#/runs/k1')
    m.store.go('#/projects/shop')
    goInto(m.store, 'ext.ci.runs', { about: { run: 'of somebody else' } })
    expect(window.location.hash).toBe('#/runs/k1/ci.runs')
  })

  it('opens on the page of the project that is picked', () => {
    const m = begin('#/projects/shop')
    m.store.go('#/home')
    goInto(m.store, 'ext.github.prs')
    expect(window.location.hash).toBe('#/projects/shop/github.prs')
  })
})
