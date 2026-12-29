// The run panels (E2): Runs, Every run with its Filters and the fade rule, Selected run, and the gate of
// the panels that show the picked run.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail, runSummary, task } from '@/test/runs'
import { PanelFrame } from '@/workbench/PanelFrame'
import { PANEL_BY_ID } from '@/workbench/panels'
import EveryRunPanel from './every-run'
import RunFiltersPanel from './run-filters'
import RunsPanel from './runs'
import SelectedRunPanel from './selected-run'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const now = () => Math.floor(Date.now() / 1000)
const RUNS = () => [
  runSummary({ key: 'old', goal: 'Rename the CLI flags', counts: { MERGED: 2 }, updated: now() - 3 * 86400, created: now() - 3 * 86400 - 600 }),
  runSummary({ key: 'work', goal: 'Add auth', created: now() - 600, updated: now() - 5 }),
  runSummary({ key: 'ask', goal: 'Split the billing module', counts: { MERGED: 1, NEEDS_INPUT: 1 }, updated: now() - 3600 }),
  runSummary({
    key: 'web',
    goal: 'Dark mode for the site',
    repo: '/src/site',
    repo_root: '/src/site',
    counts: { MERGED: 2 },
    final_review: 'FAIL',
    updated: now() - 7220, // two hours, also for a page whose clock is a tick behind
  }),
]

const options = (list: HTMLElement) => within(list).getAllByRole('option').map((option) => option.dataset.run)

describe('Runs', () => {
  it('lists the runs at work first, then those that wait on you, then the rest; All adds the older ones', async () => {
    const m = await renderPanel(<RunsPanel />)
    expect(screen.getByText('Reading the runs.')).toBeInTheDocument()
    m.send('runs', { runs: RUNS() })
    const list = screen.getByRole('listbox', { name: 'Runs' })
    expect(options(list)).toEqual(['work', 'ask', 'web'])
    const ask = within(list).getByRole('option', { name: /Split the billing module/ })
    expect(ask).toHaveTextContent('payments-api')
    expect(ask).toHaveTextContent('Needs input')
    expect(within(list).getByRole('option', { name: /Dark mode/ })).toHaveTextContent('Review failed')
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(options(list)).toEqual(['work', 'ask', 'web', 'old'])
    expect(m.saved.get('runs.scope')).toBe('all')
  })

  it('finds runs by words, and says why a list is empty', async () => {
    const m = await renderPanel(<RunsPanel />)
    m.send('runs', { runs: [] })
    expect(screen.getByText('No runs yet')).toBeInTheDocument()
    m.send('runs', { runs: RUNS() })
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter runs' }), 'site')
    expect(options(screen.getByRole('listbox', { name: 'Runs' }))).toEqual(['web'])
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Filter runs' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter runs' }), 'rename')
    expect(screen.getByText(/No run matches the filter/)).toHaveTextContent('No run matches the filter. 1 older run is under All.')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter runs' }), ' nothing')
    expect(screen.getByText(/No run matches the filter/)).toHaveTextContent(/^No run matches the filter\.$/)
  })

  it('picks a run with a click or the arrows, and opens it with a double click or Enter', async () => {
    const m = await renderPanel(<RunsPanel />)
    vi.spyOn(m.store, 'showsRun').mockReturnValue(true) // a panel on screen follows the pick (Run)
    const openRun = vi.spyOn(m.store, 'openRun')
    m.send('runs', { runs: RUNS() })
    const list = screen.getByRole('listbox', { name: 'Runs' })
    await userEvent.click(within(list).getByText('Split the billing module'))
    expect(m.store.selection.get()).toEqual({ run: 'ask', task: null })
    expect(within(list).getByRole('option', { name: /Split the billing/ })).toHaveAttribute('aria-selected', 'true')
    expect(m.saved.get('selection')).toEqual({ run: 'ask', task: null })
    list.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(m.store.selection.get().run).toBe('web')
    await userEvent.keyboard('{Home}')
    expect(m.store.selection.get().run).toBe('work')
    await userEvent.keyboard('{Enter}')
    expect(openRun).toHaveBeenCalledWith('work')
    await userEvent.dblClick(within(list).getByText('Dark mode for the site'))
    expect(openRun).toHaveBeenLastCalledWith('web')
  })

  it('opens a run on one click where nothing on screen would show the pick (Home)', async () => {
    const m = await renderPanel(<RunsPanel />)
    vi.spyOn(m.store, 'showsRun').mockReturnValue(false)
    const openRun = vi.spyOn(m.store, 'openRun')
    m.send('runs', { runs: RUNS() })
    const list = screen.getByRole('listbox', { name: 'Runs' })
    await userEvent.click(within(list).getByText('Split the billing module'))
    expect(openRun).toHaveBeenCalledWith('ask')
    // The arrows still only pick: moving through the list opens nothing.
    openRun.mockClear()
    list.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(m.store.selection.get().run).toBe('web')
    expect(openRun).not.toHaveBeenCalled()
  })

  it('opens Every run', async () => {
    const m = await renderPanel(<RunsPanel />)
    const openPanel = vi.spyOn(m.store, 'openPanel')
    await userEvent.click(screen.getByRole('button', { name: 'Every run' }))
    expect(openPanel).toHaveBeenCalledWith('every-run')
  })
})

// Both draws the Filters panel and All runs, as the page has them side by side.
async function renderBoth(values: Record<string, unknown> = {}, runs = RUNS()) {
  const m = await renderPanel(
    <>
      <RunFiltersPanel />
      <EveryRunPanel />
    </>,
    { values },
  )
  m.send('runs', { runs })
  return m
}

describe('the table of All runs', () => {
  const grid = () => screen.getByRole('grid', { name: 'All runs' })
  const lines = () =>
    within(grid())
      .getAllByRole('row')
      .slice(1)
      .map((row) => (row.dataset.group ? `# ${row.dataset.group}` : row.dataset.row))

  it('lists every run under its repository, the ones at work first, each with how it stands', async () => {
    await renderBoth()
    expect(lines()).toEqual(['# payments-api', 'work', 'ask', 'old', '# site', 'web'])
    const row = (key: string) => grid().querySelector<HTMLElement>(`[data-row="${key}"]`)!
    expect(row('ask')).toHaveTextContent(/Split the billing module.*Needs input/)
    expect(row('web')).toHaveTextContent(/Dark mode for the site.*Failed.*Failed.*2 h ago/)
    expect(grid().querySelector('[data-group="payments-api"]')).toHaveTextContent('payments-api 31 at work1 needs you')
  })

  it('tells a run that is in main from one that waits to be taken in, and from one that did not get in', async () => {
    const done = { counts: { MERGED: 2 }, final_review: 'PASS', verification_status: 'PASS' } as const
    await renderBoth({}, [
      runSummary({ key: 'waits', goal: 'One', ...done }),
      runSummary({ key: 'taken', goal: 'Two', ...done, landed: { branch: 'main', at: 1 } }),
      runSummary({ key: 'kept', goal: 'Three', ...done, not_taken: { branch: 'main', state: 'checks', at: 1 } }),
    ])
    const states = lines().slice(1).map((key) => within(grid().querySelector<HTMLElement>(`[data-row="${key}"]`)!).getAllByRole('gridcell').map((cell) => cell.textContent))
    expect(states.map((cells) => cells.filter((text) => ['Finished', 'In main', 'Not in main'].includes(text ?? '')))).toEqual(expect.arrayContaining([['Finished'], ['In main'], ['Not in main']]))
  })

  it('groups by state or by day, or not at all, and folds a heading; both are kept', async () => {
    const m = await renderBoth()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'State')
    expect(lines()).toEqual(['# running', 'work', '# needs-you', 'ask', '# failed', 'web', '# finished', 'old'])
    expect(within(grid()).queryByRole('columnheader', { name: /^State/ })).toBeNull()
    await userEvent.click(within(grid()).getByRole('button', { name: 'Finished 1' }))
    expect(lines()).not.toContain('old')
    expect(m.saved.get('runs.folded')).toEqual(['state:finished'])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'Day')
    expect(within(grid()).getAllByRole('button', { name: /^Today/ })).toHaveLength(1)
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'Nothing')
    expect(lines()).toEqual(['work', 'ask', 'web', 'old'])
    expect(m.saved.get('runs.group')).toBe('none')
  })

  it('leaves out what the words, a state and the other filters do not match, and says how many are left', async () => {
    const m = await renderBoth()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find runs' }), 'payments split')
    expect(lines()).toEqual(['# payments-api', 'ask'])
    expect(screen.getByText('1 of 4 match')).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('group', { name: 'Which runs' })).getByRole('button', { name: /^Failed/ }))
    expect(screen.getByText('No run matches')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear them' }))
    expect(lines()).toHaveLength(6)
    expect(m.saved.get('runs.filter.home')).toMatchObject({ hiddenStates: [] })
  })

  it('shows one state with one press, and each other filter as a chip that takes it off', async () => {
    const m = await renderBoth({ 'runs.filter.home': { hiddenStates: [], hiddenRepos: ['site'], kind: 'plan', model: null, age: 'all', review: 'any' } })
    const bank = screen.getByRole('group', { name: 'Which runs' })
    expect(within(bank).getAllByRole('button').map((b) => b.textContent)).toEqual(['All 3', 'Running 1', 'Needs you 1', 'Finished 1'])
    await userEvent.click(within(bank).getByRole('button', { name: /^Finished/ }))
    expect(lines()).toEqual(['# payments-api', 'old'])
    const on = screen.getByRole('list', { name: 'Filters that are on' })
    expect(within(on).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Without site', 'Planned runs'])
    await userEvent.click(within(on).getByRole('button', { name: 'Take off: Without site' }))
    expect(m.saved.get('runs.filter.home')).toMatchObject({ hiddenRepos: [], kind: 'plan' })
    await userEvent.click(within(bank).getByRole('button', { name: /^All/ }))
    expect(lines()).toEqual(['# payments-api', 'work', 'ask', 'old', '# site', 'web'])
    // A state that had runs keeps its key.
    expect(within(bank).getAllByRole('button').map((b) => b.textContent)).toEqual(['All 4', 'Running 1', 'Needs you 1', 'Failed 1', 'Finished 1'])
    m.send('runs', { runs: RUNS().filter((run) => run.key !== 'web') })
    expect(within(bank).getAllByRole('button').map((b) => b.textContent)).toEqual(['All 3', 'Running 1', 'Needs you 1', 'Failed 0', 'Finished 1'])
  })

  it('picks a run with a click or the arrows and opens it with Enter', async () => {
    const m = await renderBoth()
    const openRun = vi.spyOn(m.store, 'openRun')
    await userEvent.click(within(grid()).getByText('Dark mode for the site'))
    expect(m.store.selection.get().run).toBe('web')
    grid().focus()
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(m.store.selection.get().run).toBe('old')
    expect(openRun).toHaveBeenCalledWith('old')
  })

  it('says that there is no run, and what forge said when it could not read them', async () => {
    const m = await renderPanel(<EveryRunPanel />)
    expect(screen.getByText('Reading the runs.')).toBeInTheDocument()
    m.event('runs', { seq: 1, at: Date.now(), error: 'forge-ui stopped' })
    expect(screen.getByText('forge could not read the runs: forge-ui stopped.')).toBeInTheDocument()
    m.send('runs', { runs: [] })
    expect(screen.getByText('No runs yet')).toBeInTheDocument()
  })
})

describe('the blocks of All runs and the filters', () => {
  const renderBlocks = (values: Record<string, unknown> = {}) => renderBoth({ 'runs.view': 'blocks', ...values })

  const map = () => screen.getByRole('listbox', { name: 'Every run, by repository' })
  const faded = () =>
    within(map())
      .getAllByRole('option')
      .filter((block) => block.dataset.faded)
      .map((block) => block.dataset.run)

  it('groups the runs by repository, the biggest first, and counts them', async () => {
    await renderBlocks()
    const districts = within(map()).getAllByRole('group')
    expect(districts.map((d) => d.getAttribute('aria-label'))).toEqual(['payments-api', 'site'])
    expect(options(districts[0])).toEqual(['work', 'ask', 'old'])
  })

  it('says of a run how it ended, how long ago, and once how many of its tasks are in', async () => {
    const part = runSummary({ key: 'part', goal: 'Typo-tolerant queries', counts: { MERGED: 1, FAIL: 1 }, updated: now() - 2 * 86400 - 60 })
    await renderBoth({ 'runs.view': 'blocks' }, [...RUNS(), part])
    const said = (name: RegExp) => within(map()).getByRole('option', { name })
    expect(said(/Dark mode/)).toHaveTextContent(/Review failed/)
    expect(said(/Dark mode/)).toHaveTextContent(/2 h ago$/)
    expect(said(/Rename the CLI flags/)).toHaveTextContent(/3 d ago$/)
    expect(said(/Add auth/)).toHaveTextContent(/10m/) // at work: for how long
    expect(said(/Typo-tolerant/)).toHaveTextContent('1/2')
    expect(said(/Typo-tolerant/)).not.toHaveTextContent('1 of 2')
  })

  it('fades the runs a filter leaves out and keeps them where they were, with how many match', async () => {
    const m = await renderBlocks()
    const before = options(map())
    await userEvent.click(screen.getByRole('checkbox', { name: 'Running' }))
    expect(faded()).toEqual(['work'])
    expect(options(map())).toEqual(before)
    expect(within(map()).getByRole('group', { name: 'payments-api' })).toHaveTextContent('2 match')
    expect(screen.getAllByText('3 of 4 match')).toHaveLength(2) // the Filters panel and Every run say it
    expect(m.saved.get('runs.filter.home')).toMatchObject({ hiddenStates: ['running'] })
    await userEvent.click(screen.getByRole('checkbox', { name: 'site' }))
    expect(faded()).toEqual(['work', 'web'])
    expect(within(map()).getByRole('group', { name: 'site' })).toHaveTextContent('none match')
    await userEvent.click(screen.getByRole('button', { name: 'Fail' }))
    expect(faded()).toEqual(['work', 'ask', 'old', 'web'])
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear' })[0]) // the Filters panel's
    expect(faded()).toEqual([])
    expect(within(map()).queryByText(/match$/)).toBeNull()
    expect(screen.getAllByText('4 of 4 match')).toHaveLength(1) // Every run says it only while it filters
  })

  it('counts the runs of each state and repository, and lists the models used', async () => {
    await renderBlocks()
    const row = (name: string) => screen.getByRole('checkbox', { name }).parentElement!
    expect(row('Running')).toHaveTextContent('1')
    expect(row('Needs you')).toHaveTextContent('1')
    expect(row('Failed')).toHaveTextContent('1')
    expect(row('Finished')).toHaveTextContent('1')
    expect(row('payments-api')).toHaveTextContent('3')
    expect(within(screen.getByRole('combobox', { name: 'Model' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any', 'sonnet:high'])
  })

  it('opens with the filters the layout kept', async () => {
    await renderBlocks({ 'runs.filter.home': { hiddenStates: [], hiddenRepos: ['payments-api'], kind: 'any', model: null, age: 'all', review: 'any' } })
    expect(faded()).toEqual(['work', 'ask', 'old'])
    expect(screen.getByRole('checkbox', { name: 'payments-api' })).not.toBeChecked()
  })

  it('picks a run from its block and opens it with Enter', async () => {
    const m = await renderBlocks()
    const openRun = vi.spyOn(m.store, 'openRun')
    await userEvent.click(within(map()).getByText('Dark mode for the site'))
    expect(m.store.selection.get().run).toBe('web')
    map().focus()
    await userEvent.keyboard('{Home}{Enter}')
    expect(openRun).toHaveBeenCalledWith('work')
  })

  it('filters 500 runs without a stall', async () => {
    const many = Array.from({ length: 500 }, (_, i) =>
      runSummary({ key: `r${i}`, goal: `Run ${i}`, repo: `/src/repo-${i % 12}`, repo_root: `/src/repo-${i % 12}`, counts: i % 3 ? { MERGED: 2 } : { MERGED: 1, FAIL: 1 } }),
    )
    const m = await renderPanel(
      <>
        <RunFiltersPanel />
        <EveryRunPanel />
      </>,
      { values: { 'runs.view': 'blocks' } },
    )
    m.send('runs', { runs: many })
    const started = performance.now()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Failed' }))
    expect(faded()).toHaveLength(167)
    expect(performance.now() - started).toBeLessThan(1500)
  })
})

describe('Selected run', () => {
  it('sums up the picked run and opens it', async () => {
    const m = await renderPanel(<SelectedRunPanel />, { values: { selection: { run: 'k1', task: null } } })
    const openRun = vi.spyOn(m.store, 'openRun')
    expect(screen.getByText('Reading the run.')).toBeInTheDocument()
    const detail = runDetail()
    detail.tasks[0] = task({ attempts_total: 2, findings: { P0: 0, P1: 1, P2: 2, P3: 0, unlabelled: 0, plausible: 0, confirmed: 3, worst: 'P1' } })
    m.send('run:k1', detail)
    expect(screen.getByRole('heading', { name: 'Add auth: middleware, token model, login route, and docs' })).toBeInTheDocument()
    expect(screen.getByText('Running').parentElement).toHaveTextContent(/^Running · payments-api · /)
    const totals = screen.getByLabelText('Run totals')
    expect(within(totals).getByText('tasks').nextElementSibling).toHaveTextContent('2')
    expect(within(totals).getByText('tries').nextElementSibling).toHaveTextContent('4')
    expect(within(totals).getByText('findings').nextElementSibling).toHaveTextContent('3')
    expect(screen.getByText('Kind').parentElement).toHaveTextContent('Plan')
    // Its tasks, each with what it does now, open it at that task.
    const tasks = within(screen.getByRole('region', { name: 'Tasks of this run' })).getAllByRole('button')
    expect(tasks.map((b) => b.textContent)).toEqual([expect.stringMatching(/^token-model.*Merged/), expect.stringMatching(/^tests.*Thinks/)])
    expect(tasks.map((b) => b.tabIndex)).toEqual([0, -1]) // one stop, and the arrow keys go through them
    tasks[0].focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(tasks[1]).toHaveFocus()
    await userEvent.click(tasks[1])
    expect(openRun).toHaveBeenLastCalledWith('k1', 'tasks', 'tests')
    await userEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(openRun).toHaveBeenLastCalledWith('k1')
    await userEvent.click(screen.getByRole('button', { name: 'Changes' }))
    expect(openRun).toHaveBeenLastCalledWith('k1', 'changes')
  })
})

describe('the run gate', () => {
  const Body = () => <p>the body</p>

  it('offers the latest runs to pick when none is picked, and shows the one picked', async () => {
    const m = await renderPanel(<PanelFrame def={PANEL_BY_ID.tasks} Body={Body} />)
    expect(screen.getByText('No run picked')).toBeInTheDocument()
    expect(screen.queryByText('the body')).toBeNull()
    m.send('runs', { runs: [runSummary({ key: 'k1', goal: 'Add the login page' }), runSummary({ key: 'k2', goal: 'Fix the refund retries' })] })
    const list = await screen.findByRole('list', { name: 'Runs to pick' })
    await userEvent.click(within(list).getByText('Fix the refund retries'))
    expect(m.store.selection.get().run).toBe('k2')
  })

  it('offers New run when there is no run to pick', async () => {
    const m = await renderPanel(<PanelFrame def={PANEL_BY_ID.tasks} Body={Body} />)
    const openPlan = vi.spyOn(m.store, 'openPlan')
    m.send('runs', { runs: [] })
    await userEvent.click(await screen.findByRole('button', { name: 'New run' }))
    expect(openPlan).toHaveBeenCalledWith(null)
  })

  it('says when the picked run is gone, and shows the body while it is there', async () => {
    const m = await renderPanel(<PanelFrame def={PANEL_BY_ID.tasks} Body={Body} />, { values: { selection: { run: 'k1', task: null } } })
    expect(screen.getByText('the body')).toBeInTheDocument()
    m.event('run:k1', { seq: 1, at: Date.now(), error: 'not found' })
    await waitFor(() => expect(screen.getByText('This run is gone')).toBeInTheDocument())
    m.send('runs', { runs: [runSummary({ key: 'k2', goal: 'Fix the refund retries' })] })
    await userEvent.click(await screen.findByText('Fix the refund retries'))
    expect(m.store.selection.get().run).toBe('k2')
  })

  it('keeps a panel that fails to itself', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => {
      throw new Error('bad answer')
    }
    await renderPanel(<PanelFrame def={PANEL_BY_ID.runs} Body={Broken} />)
    expect(screen.getByText('Runs stopped')).toBeInTheDocument()
    expect(screen.getByText('bad answer')).toBeInTheDocument()
    error.mockRestore()
  })
})
