// The palette by destination (Z27): every place and item has an address, one name never leads to two
// addresses, the addresses visited last head Go to, and an address is named as the breadcrumb names it.
import { describe, expect, it, vi } from 'vitest'
import { partsIn, runSummary } from '@/test/runs'
import { destinations, nameOf, runAddress, type PaletteData, type PaletteNav } from './palette-destinations'
import { clashes, search } from './palette-search'
import { RecentAddresses } from './recent'

const LOGIN = runSummary()
const LOGIN_AGAIN = runSummary({ key: 'k3', run_id: '20261217-090000-bb22', repo: '/src/auth-service', updated: LOGIN.updated! + 100 })
const PLANNED = runSummary({ key: 'k4', goal: 'Plan the billing export', counts: {}, task_count: 0, task_statuses: [] })

function data(over: Partial<PaletteData> = {}): PaletteData {
  return {
    runs: [LOGIN_AGAIN, LOGIN, PLANNED],
    taskRuns: [LOGIN, LOGIN_AGAIN],
    projects: [
      { id: 'p1', name: 'Home', root: '/src/home', lamp: 'off' }, // a project named as an area
      { id: 'p2', name: 'payments-api', root: '/src/payments-api', lamp: 'amber' },
      { id: 'p3', name: 'payments-api', root: '/work/payments-api', lamp: 'off' },
    ],
    workspaces: [{ id: 'w1', name: 'Skills' }],
    terminalViews: [{ id: 'scratch', name: 'Scratch' }],
    extensions: [{ id: 'ci', name: 'CI', manage: '#/extensions/manage/ci', panels: [{ id: 'ext.ci.runs', panel: 'runs', title: 'Runs', icon: 'puzzle' }] }],
    ownViews: [{ id: 'v1', name: 'My runs', icon: 'star', address: '#/runs/all?filter=mine' }],
    recent: [],
    skills: [{ id: 'db-migrations', name: 'db-migrations', about: 'Write migrations' }],
    agents: [
      { id: 'user:backend', name: 'backend', about: 'Services and jobs' },
      { id: 'repo:backend', name: 'backend', about: 'Services of this repository' },
    ],
    models: ['sonnet', 'opus'],
    harnesses: [
      { id: 'claude', lamp: 'green', about: '2.4.0 · found' },
      { id: 'opus', lamp: 'off', about: 'not installed' }, // a harness named as a model
    ],
    terminals: [
      { id: 't1', name: 'claude · opus', about: 'Fix the login tests · payments-api', lamp: 'hollow-red', running: true, asks: 'asks you something', words: 'claude /src/payments-api' },
      { id: 't2', name: 'zsh', about: 'payments-api', lamp: 'green', running: false, words: 'zsh /src/payments-api' },
    ],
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
    showTerminal: vi.fn<PaletteNav['showTerminal']>(),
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

  it('has an address for every place and item', () => {
    const items = destinations(data({ terminals: [] }), nav())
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

  it('finds an extension that is off by its name, on the page that turns it on', () => {
    const design = { id: 'design', name: 'Design', off: 'off', manage: '#/extensions/manage/design', panels: [] }
    const items = destinations(data({ extensions: [...data().extensions, design] }), nav())
    const byId = Object.fromEntries(items.map((i) => [i.id, i]))
    expect(byId['extension:design']).toMatchObject({ title: 'Design', meta: 'extension · off', address: '#/extensions/manage/design' })
    expect(byId['extension:ci'].meta).toBe('extension')
  })

  it('shows a terminal where it is, or beside on Ctrl Enter, and says which one asks something', () => {
    const n = nav()
    const [claude, zsh] = destinations(data(), n).filter((i) => i.group === 'Terminals')
    expect(claude).toMatchObject({ title: 'claude · opus', meta: 'Fix the login tests · payments-api', note: { text: 'asks you something', alert: true }, offer: 0, beside: 'open beside' })
    expect(claude.address).toBeUndefined() // it is in a tile or in the drawer
    expect(zsh.offer).toBeUndefined() // it ended: found by typing
    claude.act(false)
    claude.act(true)
    expect(n.showTerminal.mock.calls).toEqual([
      ['t1', false],
      ['t1', true],
    ])
  })

  it('says what Ctrl Enter does where it is something else', () => {
    const byId = Object.fromEntries(destinations(data(), nav()).map((i) => [i.id, i]))
    expect(byId['area:projects'].beside).toBe('open beside')
    expect(byId['run:k1'].beside).toBe('pick it and stay here')
    expect(byId['settings:terminals'].beside).toBeUndefined()
  })

  it('finds a part of a task by its name, and says of both what waits for you', () => {
    const cart = { id: 'cart', status: 'BLOCKED', difficulty: null, title: 'A cart', accepted: false }
    const run = runSummary({ task_statuses: [cart], decomposition: partsIn({ 'cart/cart-code': 'NEEDS_INPUT', 'cart/cart-tests': 'MERGED' }) })
    const n = nav()
    const items = destinations(data({ runs: [run], taskRuns: [run] }), n)
    const [part] = search(items, 'cart-code').sections[0].items
    expect(part).toMatchObject({ group: 'Tasks', title: 'cart/cart-code', meta: 'The cart/cart-code', lamp: 'hollow-red', address: '#/runs/k1/tasks?task=cart%2Fcart-code' })
    expect(items.find((item) => item.group === 'Tasks' && item.title === 'cart')).toMatchObject({ lamp: 'hollow-red', note: part.note })
    part.act(true)
    expect(n.pickTask).toHaveBeenCalledWith('cart/cart-code', 'k1')
  })

  it('says of a run that it did not get into your branch', () => {
    const kept = (state: string) => destinations(data({ runs: [runSummary({ key: 'k9', counts: { MERGED: 2 }, not_taken: { branch: 'main', state, at: 1 } })] }), nav()).find((item) => item.id === 'run:k9')
    expect(kept('checks')).toMatchObject({ lamp: 'red', note: { text: 'Not in main', alert: true } })
    expect(kept('moved')).toMatchObject({ lamp: 'hollow-amber', note: { text: 'Not in main', alert: false } })
  })

  it('finds a setting by its name or by another word for it, and goes to it on its page', () => {
    const n = nav()
    const items = destinations(data(), n)
    const first = (query: string) => search(items, query).sections[0]
    expect(first('text size')).toMatchObject({ value: 'Settings', items: [{ title: 'Text size', meta: 'Terminals', address: '#/settings/terminals?setting=text-size' }] })
    expect(first('zoom').items[0]).toMatchObject({ title: 'Interface size', meta: 'Appearance' })
    expect(first('largest runs').items[0]).toMatchObject({ meta: 'Storage', address: '#/settings/storage?setting=largest-runs' })
    first('text size').items[0].act(false)
    expect(n.go).toHaveBeenCalledWith('#/settings/terminals?setting=text-size')
    // The word alone finds the pages of Settings, not every setting on them.
    expect(first('settings').items[0].title).toBe('Settings')
    expect(search(items, 'settings').sections.flatMap((s) => s.items).filter((i) => i.group === 'Settings').map((i) => i.title)).toEqual(['Settings file'])
    // What a command does too is found once.
    expect(items.filter((i) => i.title === 'Quit the app')).toEqual([])
  })

  it('holds the tabs of the run and of the project picked, and opens one beside on Ctrl Enter', () => {
    const none = destinations(data(), nav())
    expect(none.filter((i) => i.id.startsWith('tab:'))).toEqual([])
    const n = nav()
    const byId = Object.fromEntries(destinations(data({ run: LOGIN, project: { id: 'p2', name: 'payments-api' } }), n).map((i) => [i.id, i]))
    expect(byId['tab:runs/run:verification']).toMatchObject({ title: 'Verification', meta: 'Add auth: middleware, token model, login route, and docs', address: '#/runs/k1/verification' })
    expect(byId['tab:projects/project:findings']).toMatchObject({ title: 'Findings', meta: 'payments-api', address: '#/projects/p2/findings' })
    expect(byId['tab:projects/project:runs'].title).toBe('Runs · this project') // the area keeps its name
    byId['tab:runs/run:verification'].act(true)
    expect(n.openPanelBeside).toHaveBeenLastCalledWith('verification')
    byId['tab:runs/run:verification'].act(false)
    expect(n.go).toHaveBeenLastCalledWith('#/runs/k1/verification')
    // A run being planned has no page yet: its plan is New run's.
    expect(destinations(data({ run: PLANNED }), nav()).filter((i) => i.id.startsWith('tab:'))).toEqual([])
  })

  it('finds an agent and a harness by name, each on its page', () => {
    const items = destinations(data(), nav())
    expect(items.filter((i) => i.group === 'Agents').map((i) => [i.title, i.address])).toEqual([
      ['backend · user', '#/library/agents/list?agent=user%3Abackend'],
      ['backend · repo', '#/library/agents/list?agent=repo%3Abackend'],
    ])
    expect(items.filter((i) => i.title.startsWith('opus')).map((i) => i.title)).toEqual(['opus · model', 'opus · harness'])
    expect(items.find((i) => i.group === 'Harnesses')).toMatchObject({ title: 'claude', meta: '2.4.0 · found', lamp: 'green', address: '#/library/harnesses/installed?harness=claude' })
  })

  it('tells two runs of one goal apart by when they started', () => {
    const at = new Date()
    at.setHours(9, 30, 0, 0)
    const [one, two] = [at.getTime() / 1000, at.getTime() / 1000 + 900]
    const runs = [runSummary({ key: 'a1', created: two }), runSummary({ key: 'a2', created: one })]
    const items = destinations(data({ runs, taskRuns: runs }), nav())
    const ends = (group: string, of = '') => items.filter((i) => i.group === group && i.title.startsWith(of)).map((i) => i.title.split(' · ').at(-1))
    expect(ends('Runs')).toEqual(['09:45', '09:30'])
    expect(ends('Tasks', 'tests')).toEqual(['09:45', '09:30']) // and so their tasks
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
    expect(nameOf('#/library/agents/list?agent=user%3Abackend', d)).toBe('Agents · Agents · backend')
    expect(nameOf('#/nowhere', d)).toBeNull()
    expect(nameOf('javascript:alert(1)', d)).toBeNull()
    expect(runAddress(LOGIN)).toBe('#/runs/k1')
  })
})
