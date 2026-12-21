// The palette by destination (Z27): every place and item has an address, one name never leads to two
// addresses, the addresses visited last head Go to, and an address is named as the breadcrumb names it.
import { describe, expect, it, vi } from 'vitest'
import { runSummary } from '@/test/runs'
import { destinations, nameOf, runAddress, type PaletteData, type PaletteNav } from './palette-destinations'
import { clashes } from './palette-search'
import { RecentAddresses } from './recent'

const LOGIN = runSummary()
const LOGIN_AGAIN = runSummary({ key: 'k3', run_id: '20261217-090000-bb22', repo: '/src/auth-service', updated: LOGIN.updated! + 100 })
const PLANNED = runSummary({ key: 'k4', goal: 'Plan the billing export', counts: {}, task_count: 0, task_statuses: [] })

function data(over: Partial<PaletteData> = {}): PaletteData {
  return {
    runs: [LOGIN_AGAIN, LOGIN, PLANNED],
    taskRuns: [LOGIN, LOGIN_AGAIN],
    projects: [
      { id: 'p1', name: 'Home', root: '/src/home', live: 0 }, // a project named as an area
      { id: 'p2', name: 'payments-api', root: '/src/payments-api', live: 1 },
      { id: 'p3', name: 'payments-api', root: '/work/payments-api', live: 0 },
    ],
    workspaces: [{ id: 'w1', name: 'Skills' }],
    terminalViews: [{ id: 'scratch', name: 'Scratch' }],
    extensions: [{ id: 'ci', name: 'CI', manage: '#/extensions/manage/ci', panels: [{ id: 'ext.ci.runs', panel: 'runs', title: 'Runs', icon: 'puzzle' }] }],
    ownViews: [{ id: 'v1', name: 'My runs', icon: 'star', address: '#/runs/all?filter=mine' }],
    recent: [],
    skills: [{ id: 'db-migrations', name: 'db-migrations', about: 'Write migrations' }],
    models: ['sonnet', 'opus'],
    areaPanels: new Map([['projects', 'projects']]),
    ...over,
  }
}

function nav() {
  return {
    go: vi.fn<PaletteNav['go']>(),
    pickRun: vi.fn<PaletteNav['pickRun']>(),
    pickTask: vi.fn<PaletteNav['pickTask']>(),
    openPanelBeside: vi.fn<PaletteNav['openPanelBeside']>(),
  }
}

describe('the palette by destination', () => {
  it('gives no two results the same name and different addresses', () => {
    const items = destinations(data(), nav())
    expect(clashes(items)).toEqual([])
    const names = (group: string) => items.filter((i) => i.group === group).map((i) => i.title)
    expect(names('Projects')).toEqual(['Home · /src/home', 'payments-api · /src/payments-api', 'payments-api · /work/payments-api'])
    expect(names('Go to')).toContain('Runs') // the area
    expect(names('Go to')).toContain('Runs · CI') // the extension's panel
    expect(names('Go to')).toContain('Terminals · Settings') // the settings section
    expect(names('Tasks').filter((t) => t.startsWith('token-model'))).toHaveLength(2) // one per run, told apart
  })

  it('shows an address on every place and item, and none on a command', () => {
    const items = destinations(data(), nav())
    expect(items.length).toBeGreaterThan(30)
    for (const item of items) expect(item.address, item.title).toMatch(/^#\//)
    const byId = Object.fromEntries(items.map((i) => [i.id, i]))
    expect(byId['area:runs'].address).toBe('#/runs')
    expect(byId['area:runs'].keys).toBe('Alt Shift 2')
    expect(byId['view:v1'].keys).toBe('Alt Shift 8')
    expect(byId['run:k1'].address).toBe('#/runs/k1')
    expect(byId['run:k4'].address).toBe('#/new/plan?plan=k4') // being planned: its plan
    expect(byId['task:k1:tests'].address).toBe('#/runs/k1/tasks?task=tests')
    expect(byId['project:p2'].address).toBe('#/projects/p2')
    expect(byId['skill:db-migrations'].address).toBe('#/library/skills/installed?skill=db-migrations')
    expect(byId['model:sonnet'].address).toBe('#/library/models/registry?model=sonnet')
    expect(byId['library:library/skills:marketplace'].title).toBe('Skills · Marketplace')
    expect(byId['workspace:w1'].title).toBe('Skills · workspace') // the Library's Skills keeps its name
  })

  it('goes to the address on Enter, and on Ctrl Enter picks a run, a task, or opens an area panel beside', () => {
    const n = nav()
    const byId = Object.fromEntries(destinations(data(), n).map((i) => [i.id, i]))
    byId['run:k1'].act(false)
    expect(n.go).toHaveBeenLastCalledWith('#/runs/k1')
    byId['run:k1'].act(true)
    expect(n.pickRun).toHaveBeenCalledWith('k1')
    byId['task:k1:tests'].act(true)
    expect(n.pickTask).toHaveBeenCalledWith('tests', 'k1')
    byId['area:projects'].act(true)
    expect(n.openPanelBeside).toHaveBeenCalledWith('projects')
    byId['area:home'].act(true) // no panel of its name: Ctrl Enter goes there too
    expect(n.go).toHaveBeenLastCalledWith('#/home')
    byId['extension-panel:ext.ci.runs'].act(false)
    expect(n.go).toHaveBeenLastCalledWith('#/extensions/ci/runs')
  })

  it('puts the addresses visited last first in Go to, the one shown left out', () => {
    const recent = new RecentAddresses()
    for (const a of ['#/home', '#/runs/k1/changes', '#/runs/k1/changes?task=tests', '#/library/models', '#/runs/all']) recent.visit(a)
    expect(recent.all()).toEqual(['#/runs/all', '#/library/models', '#/runs/k1/changes?task=tests', '#/home'])
    const items = destinations(data({ recent: recent.all(), current: '#/runs/all' }), nav())
    const goTo = items.filter((i) => i.group === 'Go to').slice(0, 3)
    expect(goTo.map((i) => [i.title, i.address])).toEqual([
      ['Models', '#/library/models'],
      ['Add auth: middleware, token model, login route, and docs · Changes · tests', '#/runs/k1/changes?task=tests'],
      ['Home', '#/home'],
    ])
    expect(items.filter((i) => i.address === '#/home')).toHaveLength(1) // moved, not doubled
  })

  it('names an address as the breadcrumb does, and knows none of its own', () => {
    const d = data()
    expect(nameOf('#/projects/p2/findings', d)).toBe('payments-api · Findings')
    expect(nameOf('#/extensions/ci/runs', d)).toBe('Runs · CI')
    expect(nameOf('#/new/plan?plan=k4', d)).toBe('Plan the billing export · Plan')
    expect(nameOf('#/settings/terminals', d)).toBe('Settings · Terminals')
    expect(nameOf('#/settings/storage', d)).toBe('Settings · Storage')
    expect(nameOf('#/nowhere', d)).toBeNull()
    expect(nameOf('javascript:alert(1)', d)).toBeNull()
    expect(runAddress(LOGIN)).toBe('#/runs/k1')
  })
})
