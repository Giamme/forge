// Home: the composer begins a chat and clears the page for it, or plans what is written; the widgets come from a registry,
// each a tile that says the one thing to know, with a tip for the rest, or an open card with its links and keys; with no run
// and no chat yet, what is ready and how it goes.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { deskAt, talkPlace } from '@/lib/chat-desk'
import { chatPlace } from '@/lib/extension-chats'
import { syncPanels } from '@/lib/extensions'
import { draftNow } from '@/lib/plans'
import { dayKey } from '@/lib/results'
import { CI, DESIGN, OFF } from '@/test/agents'
import { harnessUse, report } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { runDetail, runSummary, task } from '@/test/runs'
import { HOME_OPEN, homeWidgets, registerHomeWidget } from '@/workbench/home-cards'
import HomePanel from './home'

afterEach(() => {
  vi.restoreAllMocks()
})

const HOUR = 3600
const OPEN = { [HOME_OPEN]: ['needs', 'work', 'chats', 'results', 'projects', 'harnesses'] }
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
  it('says on the first day what is ready and how it goes, and nothing of what there is none of', async () => {
    const h = await renderPanel(<HomePanel />, { routes: { '/app/setup': { profiles: { default: null, profiles: [{ name: 'balanced', default: false }] } } } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const ready = await screen.findByRole('region', { name: 'What is ready' })
    expect(ready).toHaveTextContent('3 to settle')
    expect(within(ready).getByRole('link', { name: /^See them: .*claude/ }).getAttribute('href')).toBe('#/library/harnesses/installed')
    expect(within(ready).getByRole('link', { name: 'Pick one: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
    expect(within(ready).getByRole('link', { name: 'Open one: A project' }).getAttribute('href')).toBe('#/projects/all')
    expect(within(ready).getByText('not in openclaude')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'How it goes' })).getAllByRole('listitem')).toHaveLength(4)
    expect(screen.queryByRole('button', { name: /At work/ })).toBeNull()
  })

  it('says that the default profile is one that forge cannot use, and leads to where it is mended', async () => {
    const odd = { name: 'odd', default: true, problems: ['routing.qa: not an object of difficulties'], body: { routing: { qa: 'opus' } } }
    const h = await renderPanel(<HomePanel />, { routes: { '/app/setup': { profiles: { default: { name: 'odd' }, profiles: [odd] } } } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const ready = await screen.findByRole('region', { name: 'What is ready' })
    expect(ready).toHaveTextContent('forge cannot use the default profile, odd.')
    expect(within(ready).getByRole('link', { name: 'Mend it: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
  })

  it('does not say that there is no default profile where forge did not say', async () => {
    const h = await renderPanel(<HomePanel />, { routes: { 'GET /app/setup': new Response('{"error":"unavailable","detail":"no answer within 2m0s"}', { status: 503 }) } })
    h.send('runs', { runs: [] })
    h.event('harnesses', report())
    const ready = await screen.findByRole('region', { name: 'What is ready' })
    expect(ready).toHaveTextContent('forge did not say whether there is one: no answer within 2m0s')
    expect(within(ready).getByRole('link', { name: 'Look again: A default profile' }).getAttribute('href')).toBe('#/library/models/profiles')
  })

  it('has a tile for each widget, closed until one opens it, and stays as it was left', async () => {
    const chat = { key: 'c1', chat_dir: '/d/c1', repo: '/src/shop', model: 'opus:high', title: 'Paginate the search', made: now(), updated: now() - HOUR, state: 'idle', count: 4 }
    const h = await renderPanel(<HomePanel />, { routes: { '/app/chats': { chats: [chat] } } })
    h.send('runs', { runs: [runSummary({ key: 'k4', goal: 'Add CSV export', approval: 'waiting', updated: now() - 60, counts: { PENDING: 2 }, task_statuses: [] }), runSummary(), finished({ final_review: 'PASS' })] })
    h.send('run:k1', runDetail())
    const tile = await screen.findByRole('button', { name: /^Needs you/ })
    const tiles = screen.getAllByRole('button', { expanded: false }).map((one) => one.textContent).filter((text) => /^(Needs|At|Go|Recent|Projects|Harn)/.test(text ?? ''))
    expect(tiles).toEqual(['Needs you11 plan', expect.stringMatching(/^At work1\d of \d$/), 'Go on talkingPaginate the search', 'Recent resultsFinished'])
    expect(screen.queryByRole('region', { name: 'Needs you' })).toBeNull()
    // Its tip says the rest.
    fireEvent.mouseEnter(tile)
    fireEvent.mouseMove(tile)
    await waitFor(() => expect(document.querySelector('.home-tip')).toHaveTextContent(/To approve.*Add CSV export.*2 tasks|To approve.*Add CSV export/))
    await userEvent.click(tile)
    expect(await screen.findByText('Plan ready: Add CSV export')).toBeInTheDocument()
    expect(h.prefs.get(HOME_OPEN)).toEqual(['needs'])
    await userEvent.click(screen.getByRole('button', { name: 'Open all' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Close Recent results' }))
    expect(h.prefs.get(HOME_OPEN)).not.toContain('results')
    expect(h.prefs.get(HOME_OPEN)).toContain('work')
  })

  it('clears for the chat that a first message begins, and what is typed meanwhile is the next one', async () => {
    let answer: (chat: unknown) => void = () => {}
    const posted: unknown[] = []
    const h = await renderPanel(<HomePanel />, {
      values: { 'newrun.draft': { repo: '/src/shop' }, 'chat.model': 'opus:high' },
      routes: {
        'POST /app/chats': (body: unknown) => {
          posted.push(body)
          return new Promise((done) => (answer = done))
        },
      },
    })
    h.send('runs', { runs: [runSummary()] })
    h.send('run:k1', runDetail())
    await screen.findByRole('button', { name: /^At work/ })
    const open = vi.spyOn(h.store, 'openChat').mockImplementation(() => {})
    const box = screen.getByRole('textbox', { name: 'Your message' })
    await userEvent.type(box, 'Paginate the search{Enter}')
    await waitFor(() => expect(posted).toEqual([expect.objectContaining({ text: 'Paginate the search', repo: '/src/shop', model: 'opus:high' })]))
    // The same field, at the foot of the talk that begins.
    expect(screen.queryByRole('button', { name: /^At work/ })).toBeNull()
    expect(within(screen.getByRole('log')).getByText('Paginate the search')).toBeInTheDocument()
    expect(box).toHaveValue('')
    expect(box).toHaveFocus()
    await userEvent.type(box, 'And')
    const chat = { key: 'c9', chat_dir: '/d/c9', id: 'c9', repo: '/src/shop', model: 'opus:high', title: 'Paginate the search', made: now(), updated: now(), state: 'replying', messages: [], turn: null }
    await act(async () => answer(chat))
    await waitFor(() => expect(open).toHaveBeenCalledWith('c9'))
    expect(deskAt(talkPlace('c9'))).toMatchObject({ text: 'And', answered: { key: 'c9' } })
    expect(draftNow(h.prefs).goal).toBe('')
  })

  it('has the ways to start, and a chat that one of them begins goes on beside that extension’s page', async () => {
    const posted: unknown[] = []
    const about = { extension: 'design', key: DESIGN.key, chat: 'designer', title: 'Design with AI' }
    const h = await renderPanel(<HomePanel />, {
      values: { 'newrun.draft': { repo: '/src/shop' }, 'chat.model': 'opus:high' },
      routes: {
        '/api/projects': { projects: [{ id: 'p1', name: 'Shop', root: '/src/shop', exists: true, runs: 1, archived: 0, latest: null }] },
        'POST /app/chats': (body: unknown) => {
          posted.push(body)
          return { key: 'c9', chat_dir: '/d/c9', id: 'c9', repo: '/src/shop', model: 'opus:high', title: 'A page of orders', made: now(), updated: now(), state: 'replying', about, messages: [], turn: null }
        },
      },
    })
    syncPanels([DESIGN, CI])
    onTestFinished(() => syncPanels([]))
    h.event('extensions', { dir: '/x', extensions: [DESIGN, CI, OFF] })
    h.send('runs', { runs: [runSummary()] })
    h.send('run:k1', runDetail())
    const ways = await screen.findByRole('group', { name: 'Ways to start' })
    expect(within(ways).getAllByRole('button').map((way) => way.textContent)).toEqual(['Draw a screen', 'Why did CI fail?'])
    const box = screen.getByRole('textbox', { name: 'Your message' })
    await userEvent.click(within(ways).getByRole('button', { name: 'Draw a screen' }))
    expect(within(ways).getByRole('button', { name: 'Draw a screen' })).toHaveAttribute('aria-pressed', 'true')
    expect(box).toHaveAttribute('placeholder', 'Say what to draw')
    expect(screen.getByRole('button', { name: /^Who answers/ })).toHaveTextContent('Design')
    expect(screen.queryByRole('button', { name: /^Plan it/ })).toBeNull() // that is Forge's
    const goes = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    await userEvent.type(box, 'A page of orders{Enter}')
    await waitFor(() => expect(goes.mock.calls.map(([id]) => id)).toEqual(['ext.design.main', 'ext.design.designer']))
    expect(posted).toEqual([expect.objectContaining({ text: 'A page of orders', repo: '/src/shop', model: 'opus:high', extension: { key: DESIGN.key, chat: 'designer' } })])
    expect(deskAt(chatPlace('design', 'designer', '/src/shop')).chat).toBe('c9')
  })

  it('gives a way that is pressed again back to Forge', async () => {
    const h = await renderPanel(<HomePanel />, { values: { 'newrun.draft': { repo: '/src/shop' } } })
    h.event('extensions', { dir: '/x', extensions: [CI] })
    h.send('runs', { runs: [] })
    const way = await screen.findByRole('button', { name: 'Why did CI fail?' })
    await userEvent.click(way)
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveAttribute('placeholder', 'Say which check')
    await userEvent.click(way)
    expect(way).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /^Who answers/ })).toHaveTextContent('Forge')
  })

  it('is as it was, with the message and why, when no chat could start', async () => {
    const h = await renderPanel(<HomePanel />, {
      values: { 'newrun.draft': { repo: '/src/shop' }, 'chat.model': 'opus:high' },
      routes: { 'POST /app/chats': new Response('{"error":"failed","detail":"the disk is full"}', { status: 500 }) },
    })
    h.send('runs', { runs: [runSummary()] })
    h.send('run:k1', runDetail())
    await userEvent.type(screen.getByRole('textbox', { name: 'Your message' }), 'Paginate the search{Enter}')
    expect(await screen.findByText(/The chat could not start.*the disk is full/i)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your message' })).toHaveValue('Paginate the search')
    expect(await screen.findByRole('button', { name: /^At work/ })).toBeInTheDocument()
    expect(screen.queryByRole('log')).toBeNull()
  })

  it('lists the runs at work and the recent results, each a link to its page', async () => {
    const h = await renderPanel(<HomePanel />, { values: OPEN })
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
    const h = await renderPanel(<HomePanel />, { values: OPEN })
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
    const h = await renderPanel(<HomePanel />, { values: OPEN })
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

  it('shows a plan being made as work, the very first one too, each a link to its page', async () => {
    const making = { key: 'p1', app: true, plan_dir: '/plans/p1', state: 'planning', repo: '/src/shop', goal: 'Add CSV export', made: now() - 140 }
    const h = await renderPanel(<HomePanel />, { values: OPEN, routes: { '/app/plans': { plans: [making, { ...making, key: 'p2', state: 'started', goal: 'Ran already' }] } } })
    h.send('runs', { runs: [] })
    const work = await screen.findByRole('region', { name: 'At work' })
    expect(within(work).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/runs/all', '#/plans/p1'])
    expect(within(work).getByRole('link', { name: /Add CSV export/ })).toHaveTextContent(/shop.*Being planned.*2m/)
    // Planned, forge lists it as a run that waits: Needs you has it then.
    h.send('runs', { runs: [runSummary({ key: 'p1', goal: 'Add CSV export', approval: 'waiting', counts: { PENDING: 2 } })] })
    expect(within(work).queryByRole('link', { name: /Add CSV export/ })).toBeNull()
  })

  it('keeps what is written there, and plans it once you confirm the command', async () => {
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
    const goal = () => screen.getByRole('textbox', { name: 'Your message' })
    expect(screen.getByRole('button', { name: 'Plan it' })).toBeDisabled()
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
    const h = await renderPanel(<HomePanel />, { values: OPEN })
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
    const h = await renderPanel(<HomePanel />, { values: OPEN })
    const blocks = () => screen.getAllByRole('region').map((block) => block.getAttribute('aria-label'))
    h.send('runs', { runs: [asks, runSummary(), finished()] })
    h.send('run:k1', runDetail())
    expect(screen.getByRole('textbox', { name: 'Your message' })).toBeInTheDocument()
    expect(screen.queryAllByRole('region')).toEqual([])
    h.send('run:k3', runDetail({ key: 'k3', tasks: [task({ id: 'csv', status: 'NEEDS_INPUT', needs_input: 'Which separator?' })] }))
    await waitFor(() => expect(blocks()).toEqual(['Needs you', 'At work', 'Recent results']))
    // What comes later moves nothing out of sight.
    h.send('runs', { runs: [asks, runSummary(), runSummary({ key: 'k9' }), finished()] })
    expect(blocks()).toHaveLength(3)
  })

  it('draws how the runs of the last weeks ended; the keyboard reads a day and opens its runs', async () => {
    const h = await renderPanel(<HomePanel />, { values: OPEN })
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
    const chart = await screen.findByRole('region', { name: 'Recent results' })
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
      values: OPEN,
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

  it('has the harnesses only while one of them asks for something', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary()] })
    h.send('run:k1', runDetail())
    await screen.findByRole('button', { name: /^At work/ })
    expect(screen.queryByRole('button', { name: /^Harnesses/ })).toBeNull()
    h.event('harnesses', report())
    expect(await screen.findByRole('button', { name: /^Harnesses/ })).toHaveTextContent(/ask for something|:/)
  })

  it('shows the widgets of the registry, in their order', async () => {
    const off = [
      registerHomeWidget({ id: 'b', order: 72, Widget: () => <section aria-label="Widget B" /> }),
      registerHomeWidget({ id: 'a', order: 71, Widget: () => <section aria-label="Widget A" /> }),
    ]
    try {
      const h = await renderPanel(<HomePanel />, { values: OPEN })
      h.send('runs', { runs: [runSummary()] })
      h.send('run:k1', runDetail())
      await screen.findByRole('region', { name: 'Widget A' })
      const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
      expect(names.indexOf('Widget A')).toBeLessThan(names.indexOf('Widget B'))
      expect(names.indexOf('At work')).toBeLessThan(names.indexOf('Widget A'))
    } finally {
      act(() => off.forEach((remove) => remove()))
    }
    expect(homeWidgets().map((widget) => widget.id)).toEqual(['needs', 'work', 'chats', 'results', 'projects', 'harnesses'])
  })
})

describe('the registry of the widgets', () => {
  it('orders by order, then id; one with the same id replaces the other; the remover takes only its own', () => {
    const one = registerHomeWidget({ id: 'x', order: 5, Widget: () => null })
    const two = registerHomeWidget({ id: 'x', order: 1, Widget: () => null })
    expect(homeWidgets().find((widget) => widget.id === 'x')?.order).toBe(1)
    one()
    expect(homeWidgets().some((widget) => widget.id === 'x')).toBe(true)
    two()
    expect(homeWidgets().some((widget) => widget.id === 'x')).toBe(false)
  })
})
