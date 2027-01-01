// Home (Z11): one feed. The composer writes the next run's goal, one draft with Describe; what waits, by
// kind; the runs are links to their pages, with what their agents do now; how the runs of the last weeks
// ended; with no run, three ways to start; the cards come from the registry.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { draftNow } from '@/lib/plans'
import { dayKey } from '@/lib/results'
import { harnessUse, report } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { runDetail, runSummary, task } from '@/test/runs'
import { homeCards, registerHomeCard } from '@/workbench/home-cards'
import HomePanel from './home'

afterEach(() => {
  vi.restoreAllMocks()
})

const HOUR = 3600
const now = () => Math.floor(Date.now() / 1000)
// The page's clock is a tick behind this one: an age that a test reads is some seconds past the minute, never on it.

const finished = (over: Parameters<typeof runSummary>[0] = {}) =>
  runSummary({
    key: 'k2',
    goal: 'Remove the legacy XML exporter',
    counts: { MERGED: 2 },
    updated: now() - 2 * HOUR - 20,
    task_statuses: [
      { id: 'a', status: 'MERGED', difficulty: 'easy', title: 'A', accepted: false },
      { id: 'b', status: 'MERGED', difficulty: 'easy', title: 'B', accepted: false },
    ],
    ...over,
  })

describe('Home', () => {
  it('shows three ways to start and how a run goes when there is no run yet', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [] })
    const ways = screen.getByRole('list', { name: 'Ways to start' })
    expect(within(ways).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/new/describe', '#/new/chat', '#/terminals'])
    expect(within(screen.getByRole('list', { name: 'How a run goes' })).getAllByRole('listitem').map((li) => li.textContent?.slice(0, 5))).toEqual(['1Goal', '2Plan', '3Appr', '4Work', '5Revi', '6Ship'])
    expect(screen.queryByRole('region', { name: 'At work' })).not.toBeInTheDocument()
  })

  it('says what a run stands on while there is none: a harness, a profile, forge in the harness', async () => {
    const h = await renderPanel(<HomePanel />, { routes: { '/app/setup': { profiles: { default: null, profiles: [{ name: 'balanced', default: false }] } } } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const needs = await screen.findByRole('region', { name: 'What a run stands on' })
    expect(needs).toHaveTextContent('2 to settle')
    expect(within(needs).getByRole('link', { name: 'See them: A harness' }).getAttribute('href')).toBe('#/library/harnesses/installed')
    expect(within(needs).getByRole('link', { name: 'Pick one: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
    expect(within(needs).getByText(/forge's skill is not in openclaude yet/)).toBeInTheDocument()
  })

  it('says that the default profile is one that forge cannot use, and leads to where it is mended', async () => {
    const odd = { name: 'odd', default: true, problems: ['routing.qa: not an object of difficulties'], body: { routing: { qa: 'opus' } } }
    const h = await renderPanel(<HomePanel />, { routes: { '/app/setup': { profiles: { default: { name: 'odd' }, profiles: [odd] } } } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const needs = await screen.findByRole('region', { name: 'What a run stands on' })
    expect(needs).toHaveTextContent('forge cannot use the default profile, odd.')
    expect(within(needs).getByRole('link', { name: 'Mend it: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
  })

  it('does not say that there is no default profile where forge did not say', async () => {
    const h = await renderPanel(<HomePanel />, { routes: { 'GET /app/setup': new Response('{"error":"unavailable","detail":"no answer within 2m0s"}', { status: 503 }) } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const needs = await screen.findByRole('region', { name: 'What a run stands on' })
    expect(needs).toHaveTextContent('forge did not say whether there is one: no answer within 2m0s')
    expect(within(needs).getByRole('link', { name: 'Look again: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
    expect(within(needs).queryByRole('link', { name: 'Pick one: A default profile' })).not.toBeInTheDocument()
  })

  it('lists the runs at work and the recent results, each a link to its page', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary(), finished({ final_review: 'PASS', verification_status: 'PASS' })] })
    h.send('run:k1', runDetail())
    const work = await screen.findByRole('region', { name: 'At work' })
    const link = within(work).getByRole('link', { name: /Add auth/ })
    expect(link.getAttribute('href')).toBe('#/runs/k1/tasks')
    const recent = screen.getByRole('region', { name: 'Recent results' })
    const result = within(recent).getByRole('link', { name: /^Finished.*legacy XML/ })
    expect(result.getAttribute('href')).toBe('#/runs/k2/tasks')
    expect(result).toHaveTextContent(/payments-api.*Review passed.*Checks pass.*2 h ago/)
    expect(within(recent).getByRole('link', { name: 'Changes of Remove the legacy XML exporter' }).getAttribute('href')).toBe('#/runs/k2/changes')
    const open = vi.spyOn(h.store, 'openRun')
    await userEvent.click(link)
    expect(open).toHaveBeenCalledWith('k1')
  })

  it('tells a result that is in main from one that waits to be taken in, and from one that did not get in', async () => {
    const h = await renderPanel(<HomePanel />)
    const done = { verification_status: 'PASS', final_review: 'PASS' } as const
    const kept = { not_taken: { branch: 'main', state: 'checks', at: 1 } }
    h.send('runs', { runs: [finished({ key: 'k2', goal: 'One', ...done }), finished({ key: 'k3', goal: 'Two', ...done, landed: { branch: 'main', at: 1 } }), finished({ key: 'k4', goal: 'Three', ...done, ...kept })] })
    const recent = await screen.findByRole('region', { name: 'Recent results' })
    expect(within(recent).getByRole('link', { name: /^Finished.*One/ })).toHaveTextContent(/Review passed.*Checks pass/)
    const taken = within(recent).getByRole('link', { name: /^Finished.*Two/ })
    expect(taken).toHaveTextContent(/Review passed.*In main/)
    expect(taken).not.toHaveTextContent('Checks pass')
    expect(within(recent).getByRole('link', { name: /^Not in main.*Three/ })).toHaveTextContent(/Review passed.*Not in main/)
  })

  it('says what each agent of a run at work does now, each a link to its task', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary()] })
    const at = now()
    h.send(
      'run:k1',
      runDetail({
        tasks: [
          task(),
          task({
            id: 'tests',
            title: 'Tests for the token model',
            status: 'RUNNING',
            now: { role: 'dwarf', execution: 'e2', attempt: 1, phase: 'work', phase_started: at - 90, started: at - 90, last_output_at: at, call: { kind: 'command', tool: null, command: 'pytest -q', started: at - 84, check: 'test' } } as never,
          }),
        ],
      }),
    )
    const agents = await screen.findByRole('list', { name: /At work in Add auth/ })
    const agent = within(agents).getByRole('link')
    expect(agent.getAttribute('href')).toBe('#/runs/k1/tasks?task=tests')
    // One line for each agent: the command behind it comes and goes, and is in the row's tip.
    expect(agent).toHaveTextContent(/^testsRuns the tests 1m2\ds$/)
    expect(agent).toHaveAttribute('title', 'Tests for the token model\npytest -q')
  })

  it('shows a plan being made as work, the very first one too, each a link to New run', async () => {
    const making = { key: 'p1', app: true, plan_dir: '/plans/p1', state: 'planning', repo: '/src/shop', goal: 'Add CSV export', made: now() - 140 }
    const h = await renderPanel(<HomePanel />, { routes: { '/app/plans': { plans: [making, { ...making, key: 'p2', state: 'started', goal: 'Ran already' }] } } })
    h.send('runs', { runs: [] })
    const work = await screen.findByRole('region', { name: 'At work' })
    expect(within(work).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/runs/all', '#/new/plan?plan=p1'])
    expect(within(work).getByRole('link', { name: /Add CSV export/ })).toHaveTextContent(/shop.*Being planned.*2m/)
    // Planned, forge lists it as a run that waits: Needs you has it then.
    h.send('runs', { runs: [runSummary({ key: 'p1', goal: 'Add CSV export', approval: 'waiting', counts: { PENDING: 2 } })] })
    expect(within(work).queryByRole('link', { name: /Add CSV export/ })).toBeNull()
  })

  it('writes the goal of the next run, one draft with Describe, and plans it once you confirm the command', async () => {
    const asked: unknown[] = []
    const h = await renderPanel(<HomePanel />, {
      values: { 'newrun.draft': { repo: '/src/shop' } },
      routes: {
        'POST /app/commands': (body: { kind: string }) => {
          asked.push(body)
          return { id: 'c1', kind: body.kind, line: 'forge run plan', copy: 'forge run plan', state: 'prepared', output: [], prepared: 1, timeout: 120 }
        },
      },
    })
    h.send('runs', { runs: [runSummary()] })
    const goal = () => screen.getByRole('textbox', { name: 'Goal for a new run' })
    expect(screen.getByRole('button', { name: /Plan it/ })).toBeDisabled()
    await userEvent.type(goal(), 'Add CSV')
    h.comeBack()
    expect(goal()).toHaveValue('Add CSV')
    await userEvent.type(goal(), ' export')
    expect(draftNow(h.prefs).goal).toBe('Add CSV export')
    fireEvent.keyDown(goal(), { key: 'Enter', code: 'Enter', ctrlKey: true })
    expect(await screen.findByText('Plan this run?')).toBeInTheDocument()
    await waitFor(() => expect(asked).toEqual([{ kind: 'run.plan', repo: '/src/shop', goal: 'Add CSV export' }]))
  })

  it('shows one kind of what waits, while several do', async () => {
    const h = await renderPanel(<HomePanel />)
    const asks = runSummary({ key: 'k3', goal: 'Import the ledger', counts: { NEEDS_INPUT: 1 }, task_statuses: [{ id: 'csv', status: 'NEEDS_INPUT', difficulty: 'easy', title: 'CSV reader', accepted: false }] })
    const plan = runSummary({ key: 'k4', goal: 'Paginate the search', approval: 'waiting', updated: now() - 60, counts: { PENDING: 2 }, task_statuses: [] })
    h.send('runs', { runs: [asks, plan] })
    h.send('run:k3', runDetail({ key: 'k3', goal: 'Import the ledger', tasks: [task({ id: 'csv', title: 'CSV reader', status: 'NEEDS_INPUT', needs_input: 'Which separator?' })] }))
    const needs = await screen.findByRole('region', { name: 'Needs you' })
    expect(within(needs).getByText('Which separator?')).toBeInTheDocument()
    const kinds = within(needs).getByRole('group', { name: 'What waits for you' })
    expect(within(kinds).getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Questions 1', 'Plans 1'])
    await userEvent.click(within(kinds).getByRole('button', { name: 'Plans 1' }))
    expect(within(needs).queryByText('Which separator?')).toBeNull()
    expect(within(needs).getByText('Plan ready: Paginate the search')).toBeInTheDocument()
    // The last plan went: one kind is left, so all of it shows again.
    h.send('runs', { runs: [asks] })
    expect(within(needs).queryByRole('group')).toBeNull()
    expect(within(needs).getByText('Which separator?')).toBeInTheDocument()
  })

  it('comes in one go once forge has said it all, under a composer that is there at once', async () => {
    const asks = runSummary({ key: 'k3', goal: 'Import the ledger', counts: { NEEDS_INPUT: 1 }, task_statuses: [{ id: 'csv', status: 'NEEDS_INPUT', difficulty: 'easy', title: 'CSV reader', accepted: false }] })
    const h = await renderPanel(<HomePanel />)
    const blocks = () => screen.getAllByRole('region').map((block) => block.getAttribute('aria-label'))
    h.send('runs', { runs: [asks, runSummary(), finished()] })
    h.send('run:k1', runDetail())
    expect(blocks()).toEqual(['Start a run'])
    expect(screen.getByText('Reading the runs.')).toHaveAttribute('aria-busy', 'true')
    h.send('run:k3', runDetail({ key: 'k3', tasks: [task({ id: 'csv', status: 'NEEDS_INPUT', needs_input: 'Which separator?' })] }))
    await waitFor(() => expect(blocks()).toEqual(['Start a run', 'Needs you', 'Recent results', 'At work', 'How runs ended']))
    // What comes later moves nothing out of sight.
    h.send('runs', { runs: [asks, runSummary(), runSummary({ key: 'k9' }), finished()] })
    expect(blocks()).toHaveLength(5)
  })

  it('draws how the runs of the last weeks ended; the keyboard reads a day and opens its runs', async () => {
    const h = await renderPanel(<HomePanel />)
    const yesterday = now() - 24 * HOUR
    h.send('runs', {
      runs: [
        finished({ key: 'a', updated: yesterday }),
        finished({ key: 'b', updated: yesterday }),
        finished({ key: 'c', updated: yesterday, counts: { FAIL: 1, MERGED: 1 } }),
        finished({ key: 'old', updated: now() - 60 * 24 * HOUR }),
      ],
    })
    h.send('run:c', runDetail({ key: 'c' }))
    const chart = await screen.findByRole('region', { name: 'How runs ended' })
    expect(within(chart).getByRole('list', { name: 'How the runs of the last 4 weeks ended' })).toHaveTextContent('2 finished1 failed')
    const days = within(chart).getByRole('listbox', { name: 'Runs that ended, by day' })
    expect(within(days).getAllByRole('option')).toHaveLength(28)
    const go = vi.spyOn(h.store, 'go').mockImplementation(() => {})
    act(() => days.focus())
    fireEvent.keyDown(days, { key: 'Enter' }) // today: nothing ended, nothing opens
    expect(go).not.toHaveBeenCalled()
    fireEvent.keyDown(days, { key: 'ArrowLeft' })
    const day = document.getElementById(days.getAttribute('aria-activedescendant')!)!
    expect(day).toHaveAccessibleName(/: 2 finished, 1 failed$/)
    expect(day).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(days, { key: 'Enter' })
    expect(go).toHaveBeenCalledWith(`#/runs/all/table?ended=${dayKey(yesterday * 1000)}`)
  })

  it('shows the projects worked in last, and the harnesses with their use and updates', async () => {
    const project = { id: 'p1', name: 'payments-api', root: '/src/payments-api', exists: true, runs: 3, live: 1, last: now() - HOUR, open_findings: 2 }
    const h = await renderPanel(<HomePanel />, {
      routes: {
        '/api/projects': { projects: [{ ...project, id: 'p2', name: 'gone-app', live: 0, exists: false, open_findings: 0 }, project] },
        '/app/harnesses/usage': { uses: [harnessUse({ harness: 'claude' })] },
      },
    })
    h.send('runs', { runs: [runSummary()] })
    h.send('run:k1', runDetail())
    h.event('harnesses', report())
    const projects = await screen.findByRole('region', { name: 'Projects' })
    expect(within(projects).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/projects/all', '#/projects/p1', '#/projects/p2'])
    expect(within(projects).getByRole('link', { name: /payments-api/ })).toHaveTextContent('2 open findings')
    expect(within(projects).getByRole('link', { name: /gone-app/ })).toHaveTextContent('folder gone')
    const harnesses = screen.getByRole('region', { name: 'Harnesses' })
    expect(await within(harnesses).findByRole('link', { name: /claude.*1 session/ })).toBeInTheDocument()
  })

  it('shows the cards of the registry, in their order', async () => {
    const off = [
      registerHomeCard({ id: 'b', order: 20, Card: () => <section aria-label="Card B" /> }),
      registerHomeCard({ id: 'a', order: 10, Card: () => <section aria-label="Card A" /> }),
    ]
    try {
      const h = await renderPanel(<HomePanel />)
      h.send('runs', { runs: [runSummary()] })
      h.send('run:k1', runDetail())
      await screen.findByRole('region', { name: 'Card A' })
      const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
      expect(names.indexOf('Card A')).toBeLessThan(names.indexOf('Card B'))
      expect(names.indexOf('At work')).toBeLessThan(names.indexOf('Card A'))
    } finally {
      off.forEach((remove) => remove())
    }
    expect(homeCards().map((c) => c.id)).toEqual(['projects', 'harnesses'])
  })
})

describe('the Home cards registry', () => {
  it('orders by order, then id; a card with the same id replaces the other; the remover takes only its own', () => {
    const one = registerHomeCard({ id: 'x', order: 5, Card: () => null })
    const two = registerHomeCard({ id: 'x', order: 1, Card: () => null })
    expect(homeCards().find((c) => c.id === 'x')?.order).toBe(1)
    one()
    expect(homeCards().some((c) => c.id === 'x')).toBe(true)
    two()
    expect(homeCards().some((c) => c.id === 'x')).toBe(false)
  })
})
