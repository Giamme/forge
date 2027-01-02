// Task: what happened to the picked task, the ways on, what its review found, its tries, and how forge runs it. Each
// change goes through the confirm dialog.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { Controls, RunDetail, Task, TaskDetail } from '@/lib/forge'
import { forgetSharedScan } from '@/lib/model-scan'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { pickModel } from '@/test/pick-model'
import { unseen } from '@/test/project-screens'
import { awaiting, controlsAnswer, controlTask, execution, merged, planGroup, reviewed, runDetail, shot, task } from '@/test/runs'
import TaskControlsPanel from './task-controls'

afterEach(() => {
  forgetSharedScan()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

const review = (over: object = {}) => ({ kind: 'primary', execution: 'qa-1', attempt: 1, spec: 'sol:high', verdict: 'FAIL', state: 'done', findings: [], tests: null, ...over })
const finding = (severity: string, summary: string, location: string) => ({ severity, status: 'CONFIRMED', location, line: 4, summary: `- [${severity}][CONFIRMED] ${location} — ${summary}`, facts: null, text: summary })

async function panel(
  pick: string | null,
  controls: Controls = controlsAnswer(),
  run: RunDetail = runDetail(),
  { reviews = [] as object[], answers = [] as object[], pictures = {} as Partial<TaskDetail>, routes = {} as Record<string, unknown> } = {},
) {
  const bodies: unknown[] = []
  const h = await renderPanel(<TaskControlsPanel />, {
    values: { selection: { run: 'k1', task: pick } },
    routes: {
      '/api/runs/k1/controls': controls,
      ...routes,
      ...Object.fromEntries(run.tasks.map((t) => [`/api/runs/k1/tasks/${t.id}`, { run: 'k1', id: t.id, texts: TEXTS, reviews, answers, ...pictures, truncated: [], warnings: [] }])),
      '/api/agents?run=k1': { agents: [{ name: 'backend', roles: ['dwarf'] }, { name: 'strict', roles: ['qa'] }] },
      '/api/skills': { skills: [{ name: 'pdf' }, { name: 'tdd' }] },
      '/app/models': SCAN,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
    },
  })
  h.send('run:k1', run)
  return { h, bodies }
}
const TEXTS = { prompt: null, approach: null, retry_findings: null, accepted_by: null, known_issues: null, dwarf_input: null, qa_input: null }

const dialogTitle = async (text: string | RegExp) => within(await screen.findByRole('alertdialog')).getByText(text)
const settings = async () => userEvent.click(await screen.findByText('How forge runs it'))
const with_ = (one: ReturnType<typeof task>, over: Partial<RunDetail> = {}) => runDetail({ tasks: [task(), one], ...over })

describe('Task', () => {
  it('is about the task that needs somebody while none is picked, and about the run when none does', async () => {
    const { h } = await panel(null, controlsAnswer(), with_(task({ id: 'tests', status: 'ERROR', stopped: { why: 'error', said: 'segmentation fault' } })))
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(screen.getByText('It stopped with an error.')).toBeInTheDocument()
    expect(screen.getByText('segmentation fault')).toBeInTheDocument()
    h.send('run:k1', runDetail({ goal: 'Tidy up', request: '# Tidy up\n\nand keep the tests', tasks: [task(), task({ id: 'tests' })] }))
    expect(await screen.findByText('and keep the tests')).toBeInTheDocument()
    expect(screen.getByText('Pick a task to see what happened to it.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tidy up' })).toBeNull() // the page has the run's name already
  })

  it('has the whole of what was asked where the name of the run is too long for the header', async () => {
    const goal = 'Rebuild the shop around a cart: prices in cents, a coupon per order, totals by country, and a receipt as a file.'
    const { h } = await panel(null, controlsAnswer(), runDetail({ goal, request: `${goal}\n\nKeep the old helpers.`, tasks: [task(), task({ id: 'tests' })] }))
    const asked = await screen.findByRole('region', { name: 'What was asked' })
    expect(within(asked).getByText(goal)).toBeInTheDocument()
    expect(within(asked).getByText('Keep the old helpers.')).toBeInTheDocument()
    h.send('run:k1', runDetail({ goal, request: null, tasks: [task(), task({ id: 'tests' })] }))
    expect(within(await screen.findByRole('region', { name: 'What was asked' })).getByText(goal)).toBeInTheDocument()
    h.send('run:k1', runDetail({ goal: 'Tidy up', request: null, tasks: [task(), task({ id: 'tests' })] }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'What was asked' })).toBeNull())
  })

  it('is about the only task of a run of one, at work and done, with what came of the run below it', async () => {
    const one = (over: Partial<RunDetail>) => runDetail({ tasks: [task({ id: 'task', title: 'Dark mode' })], ...over })
    const { h } = await panel(null, controlsAnswer(), one({ verification_status: 'PASS', counts: { MERGED: 1 }, task_count: 1 }))
    expect(await screen.findByRole('heading', { name: 'task' })).toBeInTheDocument()
    expect(screen.getByText('It passed its review and is merged.')).toBeInTheDocument()
    const checks = screen.getByText('Checks pass')
    expect(screen.getByRole('heading', { name: 'task' }).compareDocumentPosition(checks)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(screen.queryByText('Pick a task to see what happened to it.')).toBeNull()
    // The same when it is picked, and with nothing to say of the run yet.
    act(() => h.store.selection.pickTask('task', 'k1'))
    expect(screen.getByText('Checks pass')).toBeInTheDocument()
    h.send('run:k1', one({ verification_status: null }))
    expect(screen.queryByText('Checks pass')).toBeNull()
    expect(screen.getByRole('heading', { name: 'task' })).toBeInTheDocument()
  })

  it('has nothing to change for a merged task, and shows its changes', async () => {
    const { h } = await panel('token-model')
    expect(await screen.findByText(/It passed its review/)).toBeInTheDocument()
    expect(screen.queryByText('How forge runs it')).toBeNull()
    expect(screen.queryByRole('group', { name: /What to do with/ })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'See its changes' }))
    expect(h.store.selection.getDiff()).toMatchObject({ run: 'k1', url: '/api/runs/k1/tasks/token-model/diff', finding: null })
    expect(h.store.history.current().path).toEqual(['runs', 'k1', 'changes'])
  })

  it('offers the changes of a task once a reviewer had them', async () => {
    const empty = (attempts: number) =>
      task({
        id: 'tests',
        status: 'FAIL',
        attempts_total: attempts,
        stopped: { why: 'empty', said: null },
        trail: Array.from({ length: attempts }, (_, i) => ({ attempt: i + 1, dwarf: 'sonnet:high', verdict: i + 1 < attempts ? 'FAIL' : null, findings: null, worst: null, reason: i ? 'retry' : 'first', executions: [] })),
      })
    const { h } = await panel('tests', controlsAnswer({ live: false }), with_(empty(1)))
    expect(await screen.findByText('It ended without changing anything. Its work may be in the code already.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'See its changes' })).toBeNull()
    h.send('run:k1', with_(empty(2)))
    expect(await screen.findByRole('button', { name: 'See its changes' })).toBeInTheDocument()
    // One that was cut off before its review left its work where it was: forge keeps no copy of it.
    h.send('run:k1', with_(task({ id: 'tests', status: 'INTERRUPTED', executions: [execution({ role: 'dwarf', exit_code: 143 })] })))
    expect(await screen.findByText('It was cut off, and is taken up again when the run goes on.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'See its changes' })).toBeNull()
    // Taken as done, it has none either.
    h.send('run:k1', with_(task({ id: 'tests', status: 'MERGED', accepted: true, unchanged: true })))
    expect(await screen.findByText('It had nothing to change, and was taken as done.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'nothing changed' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'See its changes' })).toBeNull()
  })

  it('shows what the last review found, the worst first, each in the diff that review read', async () => {
    const reviews = [review({ findings: [finding('P3', 'the error could name `x`', 'a.py:8'), finding('P1', 'a total can fall below zero', 'a.py:44')] })]
    const { h } = await panel('tests', controlsAnswer(), with_(task({ id: 'tests', status: 'FAIL' })), { reviews })
    const part = await screen.findByRole('region', { name: 'What its last review found' })
    const found = within(part).getAllByRole('listitem')
    expect(found.map((item) => item.textContent)).toEqual(['severity P1A total can fall below zeroa.py:44', 'severity P3The error could name xa.py:8'])
    await userEvent.click(within(found[0]).getByRole('button'))
    expect(h.store.selection.getDiff()).toMatchObject({ url: '/api/runs/k1/executions/qa-1/diff', finding: 'qa-1:1' })
  })

  describe('how its pages look', () => {
    const screens = (images: number, taking: number | null = null) => ({ images, taking, at: images ? 1 : null })
    const looks = () => screen.findByRole('region', { name: 'How it looks' })
    const start = shot('1-start.png', { title: 'The start page' })

    it('is in the pictures that forge took of them, and those that its brief names after them', async () => {
      const references = [{ file: 'design.png', path: 'docs/design.png', note: 'as drawn' }]
      await panel('token-model', controlsAnswer(), runDetail({ tasks: [task({ screens: screens(1) })] }), { pictures: { screenshots: merged([start]), review_screens: reviewed({}, { references }) } })
      expect(within(await looks()).getAllByRole('button').map((one) => one.title)).toEqual(['The start page · / · 1280 wide', 'As drawn'])
    })

    it('has what there is to say of them, also where there is none', async () => {
      const { h } = await panel('token-model', controlsAnswer(), runDetail({ tasks: [task({ screens: screens(0, 5) })] }))
      expect(await looks()).toHaveTextContent('forge takes pictures of it now.')
      expect(within(await looks()).queryByRole('list')).toBeNull()
      h.send('run:k1', runDetail({ tasks: [task({ screens: screens(0) })] }))
      await waitFor(() => expect(screen.queryByRole('region', { name: 'How it looks' })).toBeNull())
    })

    it('says where nobody saw them, with the key that lets forge look', async () => {
      const why = { reason: "its pages need the project's own server (`npm run dev`), which nobody has allowed forge to start", offer: 'npm run dev' }
      const blind = (id: string) => task({ id, screens: { ...screens(0), at: 1, unseen: why } })
      const run = runDetail({ repo_root: '/src/shop', tasks: [blind('token-model'), blind('tests')] })
      const pictures = { review_screens: { ...reviewed({})!, status: 'unseen', ...why } }
      const routes = { '/api/projects': { projects: [{ id: 'p1', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0 }] }, '/app/screens?project=p1': unseen() }
      await panel('token-model', controlsAnswer(), run, { pictures, routes })
      expect(await looks()).toHaveTextContent("Nobody saw the pages it changed: they need the project's own server (npm run dev), which nobody has allowed forge to start.")
      expect(await within(await looks()).findByRole('button', { name: 'Let forge start it' })).toBeInTheDocument()
      cleanup()
      await panel(null, controlsAnswer(), run, { pictures, routes })
      expect(await looks()).toHaveTextContent("Nobody saw the pages that token-model and tests changed: they need the project's own server (npm run dev)")
      expect(within(await looks()).queryByRole('list')).toBeNull()
    })

    it('is what the one review of its group saw, where it has none of its own', async () => {
      const group = planGroup({ id: 'shop', review: 'group', title: 'The shop', members: ['token-model', 'tests'], status: 'REVIEWING', screens: screens(2) })
      const run = runDetail({ repo_root: '/src/shop', tasks: [task({ status: 'IMPLEMENTED' }), task({ id: 'tests', status: 'IMPLEMENTED' })], groups: [group] })
      const covered = 'A click on "Start" does not reach it.'
      const path = '/api/runs/k1/groups/shop'
      await panel('token-model', controlsAnswer(), run, { routes: { [path]: { id: 'shop', review_screens: reviewed({ before: [start], after: [{ ...start, notes: [covered] }] }) } } })
      expect(await looks()).toHaveTextContent('One review looked at the work of token-model and tests together.')
      expect(within(await looks()).getByRole('list', { name: 'What stands out' })).toHaveTextContent(covered)
      await userEvent.click(within(await looks()).getByRole('button', { name: /The start page 1280 wide/ }))
      expect(await screen.findByText('In the review of the group “The shop”.')).toBeInTheDocument()
      cleanup()
      const unseen = { status: 'unseen', reason: 'there is no Chrome, Chromium, Edge or Brave on this computer', offer: null }
      await panel('tests', controlsAnswer(), { ...run, groups: [{ ...group, screens: { ...screens(0), unseen } }] }, { routes: { [path]: { id: 'shop', review_screens: { ...reviewed({})!, ...unseen } } } })
      expect(await looks()).toHaveTextContent('Nobody saw the pages that token-model and tests changed: there is no Chrome, Chromium, Edge or Brave on this computer.')
      expect(await looks()).not.toHaveTextContent('One review')
    })

    it('is on the page of the run for all of its tasks', async () => {
      const both = [task({ screens: screens(1) }), task({ id: 'tests', merged_at: 9, screens: screens(1) })]
      const { h } = await panel(null, controlsAnswer(), runDetail({ tasks: both }), { pictures: { screenshots: merged([start]) } })
      expect(within(await looks()).getAllByRole('listitem', { hidden: true })).toHaveLength(1)
      expect(await within(await looks()).findByRole('button', { name: /The start page 1280 wide$/ })).toBeInTheDocument()
      h.send('run:k1', runDetail({ tasks: [task(), task({ id: 'tests' })] }))
      await waitFor(() => expect(screen.queryByRole('region', { name: 'How it looks' })).toBeNull())
    })
  })

  it('lists its tries, and opens what each agent said', async () => {
    const steps = [execution({ id: 'dwarf-1', role: 'dwarf', attempt: 1, state: 'done' }), execution({ id: 'qa-1', role: 'qa', attempt: 1, state: 'done' })]
    const trail = [{ attempt: 1, dwarf: 'sonnet:high', verdict: 'FAIL', findings: null, worst: null, reason: 'first', executions: [] }]
    const { h } = await panel('tests', controlsAnswer(), with_(task({ id: 'tests', status: 'FAIL', trail, executions: steps })))
    expect(within(await screen.findByRole('region', { name: 'Its one try' })).getByText('Try 1 failed its review')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Its review, try 1' }))
    expect(h.store.selection.getConvo()).toMatchObject({ task: 'tests', execution: 'qa-1' })
  })

  it('keeps the place of the keys of a try from its first moment: its agent comes later, and its model after that', async () => {
    const at = (over: Partial<Task>) => with_(task({ id: 'tests', status: 'RUNNING', executions: [execution({ id: 'task-1', role: 'task', attempt: 1, state: 'running' })], ...over }))
    const { h } = await panel('tests', controlsAnswer(), at({}))
    const kept = within(await screen.findByRole('region', { name: 'Its one try' })).getByText('Its session')
    expect(kept).toHaveAttribute('aria-hidden')
    expect(screen.queryByRole('button', { name: 'Its session, try 1' })).toBeNull()
    const dwarf = execution({ id: 'dwarf-1', role: 'dwarf', attempt: 1, state: 'running' })
    const trail = [{ attempt: 1, dwarf: 'sonnet:high', verdict: null, findings: null, worst: null, reason: 'first', executions: [] }]
    h.send('run:k1', at({ executions: [dwarf], trail }))
    const key = await screen.findByRole('button', { name: 'Its session, try 1' })
    expect(key.parentElement!.textContent).toMatch(/^Its session.*high$/i) // the model at its end
    expect(screen.getAllByText('Its session')).toEqual([key])
  })

  it('says under a try what its reviewer repaired itself, and why forge did not take it', async () => {
    const trail = [{ attempt: 1, dwarf: 'sonnet:high', verdict: 'FAIL', findings: null, worst: null, reason: 'first', executions: [] }]
    const repair = { taken: false, findings: 2, files: null, lines: null, why: 'it changed 240 lines, over the limit of 200' }
    const steps = [execution({ id: 'dwarf-1', role: 'dwarf', attempt: 1, state: 'done' }), execution({ id: 'qa-1', role: 'qa', attempt: 1, state: 'done', verdict: 'PASS', repair })]
    await panel('tests', controlsAnswer(), with_(task({ id: 'tests', status: 'FAIL', trail, executions: steps })))
    const [one] = within(await screen.findByRole('region', { name: 'Its one try' })).getAllByRole('listitem')
    expect(one).toHaveTextContent('Try 1 failed its review')
    expect(within(one).getByText('Its reviewer repaired 2 findings itself, but forge did not take that: it changed 240 lines, over the limit of 200.')).toBeInTheDocument()
  })

  it('says under a try what it asked, and what the person answered', async () => {
    const trail = [1, 2, 3].map((attempt) => ({ attempt, dwarf: 'sonnet:high', verdict: attempt === 3 ? 'PASS' : null, findings: null, worst: null, reason: attempt > 1 ? 'answer' : 'first', executions: [] }))
    const attempts = [
      { attempt: 1, status: 'NEEDS_INPUT', infra: null },
      { attempt: 2, status: 'NEEDS_INPUT', infra: null },
    ]
    const answers = [
      { at: 5, attempt: 1, question: 'The implementer asked:\n\nI read the shop.\n\nRound each line, or the order? I cannot go on without it.', answer: 'Once for\nthe whole order.' },
      { at: 9, attempt: 2, question: 'The implementer asked:\nWhich currency? And which locale?', answer: 'EUR, it.' },
    ]
    await panel('tests', controlsAnswer(), with_(task({ id: 'tests', attempt: 3, attempts_total: 3, trail, attempts })), { answers })
    const [last, second, first] = within(await screen.findByRole('region', { name: 'Its tries' })).getAllByRole('listitem')
    expect(within(first).getByText('Try 1 asked a question')).toBeInTheDocument()
    expect(within(first).getByText('Round each line, or the order?')).toBeInTheDocument()
    expect(first).toHaveTextContent('You answered: Once for the whole order.')
    expect(first).not.toHaveTextContent('I read the shop')
    expect(within(second).getByText('Which currency? And which locale?')).toBeInTheDocument() // two of them: as they were asked
    expect(second).toHaveTextContent('You answered: EUR, it.')
    expect(last).not.toHaveTextContent('You answered')
  })

  describe('the ways on for a task that stopped', () => {
    const failed = (over: Partial<RunDetail> = {}) => with_(task({ id: 'tests', status: 'FAIL', attempts_total: 3 }), { at_work: undefined, scheduler: null, ...over })

    it('try it again, and start a run again that nothing works on', async () => {
      const { bodies } = await panel('tests', controlsAnswer({ live: false }), failed())
      const ways = await screen.findByRole('group', { name: 'What to do with tests' })
      expect(within(ways).getAllByRole('button').map((key) => key.textContent)).toEqual(['Try again', 'Another way', 'Split it into parts', 'Take it as it is'])
      await userEvent.click(within(ways).getByRole('button', { name: 'Try again' }))
      expect(await dialogTitle('Try tests again?')).toBeInTheDocument()
      expect(await dialogTitle('It goes on from its own work so far, with what its last review found, and the run goes on.')).toBeInTheDocument()
      expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'tests', go_on: true }])
    })

    it('try it another way: with a word to it, another model, or both, in the run at work', async () => {
      const { bodies } = await panel('tests', controlsAnswer(), failed({ at_work: { command: 'run', at: 1 } }))
      await userEvent.click(await screen.findByRole('button', { name: 'Another way' }))
      expect(screen.getByRole('button', { name: 'Try it' })).toBeDisabled()
      await userEvent.type(screen.getByLabelText('What tests should do differently'), 'Read the spec first')
      expect(screen.getByRole('button', { name: 'Try it' })).toBeEnabled()
      expect(screen.getByRole('button', { description: 'The model for tests' })).toHaveTextContent('forge chooses the model')
      await pickModel(screen.getByRole('button', { description: 'The model for tests' }), 'opus')
      // The effort is a press away.
      await userEvent.click(await screen.findByRole('button', { name: 'Effort of opus for tests: medium' }))
      await userEvent.click(await screen.findByRole('menuitemradio', { name: 'high' }))
      await userEvent.click(screen.getByRole('button', { name: 'Try it' }))
      expect(await dialogTitle('Try tests again with opus:high?')).toBeInTheDocument()
      expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'tests', dwarf: 'opus:high', text: 'Read the spec first', go_on: true }])
    })

    it('take its work as it is, with the reason', async () => {
      const { bodies } = await panel('tests', controlsAnswer({ live: false }), failed())
      await userEvent.click(await screen.findByRole('button', { name: 'Take it as it is' }))
      await userEvent.type(screen.getByLabelText('Why its findings may stay'), 'They are fine')
      await userEvent.click(screen.getByRole('button', { name: 'Take it' }))
      expect(await dialogTitle('Take tests as it is?')).toBeInTheDocument()
      expect(bodies).toEqual([{ kind: 'control.accept', run: 'k1', task: 'tests', reason: 'They are fine', go_on: true }])
    })

    it('take one that had nothing to change as done, or ask it the same once more', async () => {
      const { bodies } = await panel('tests', controlsAnswer({ live: false }), with_(task({ id: 'tests', status: 'FAIL', stopped: { why: 'empty', said: 'The tests are there already.' } }), { at_work: undefined, scheduler: null }))
      const ways = await screen.findByRole('group', { name: 'What to do with tests' })
      expect(within(ways).getAllByRole('button').map((key) => key.textContent)).toEqual(['Try again', 'Another way', 'Take it as done'])
      expect(screen.getByText('It ended without changing anything. Its model said: “The tests are there already.”')).toBeInTheDocument()
      await userEvent.click(within(ways).getByRole('button', { name: 'Take it as done' }))
      expect(await dialogTitle('Take tests as done?')).toBeInTheDocument()
      expect(await dialogTitle('You say that its work is in the code already. forge merges it with no change of its own, and the run goes on.')).toBeInTheDocument()
      expect(bodies).toEqual([{ kind: 'control.accept', run: 'k1', task: 'tests', reason: 'The work is in the code already', go_on: true }])
      await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
      await userEvent.click(within(ways).getByRole('button', { name: 'Try again' }))
      expect(await dialogTitle('It is asked the same once more, and the run goes on.')).toBeInTheDocument()
    })

    it('are not there for one that works or waits', async () => {
      await panel('tests')
      await screen.findByRole('heading', { name: 'tests' })
      expect(screen.queryByRole('group', { name: 'What to do with tests' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Follow its session' })).toBeInTheDocument()
    })
  })

  it('says what its agent does in one line that keeps its place, with the command behind it in the tip', async () => {
    const at = Date.now() / 1000 - 20
    const works = (call: object | null, over: object = {}) =>
      with_(task({ id: 'tests', status: 'RUNNING', now: { role: 'dwarf', execution: 'dwarf-1', attempt: 1, phase: 'model', phase_started: at, started: at, last_output_at: at, call }, ...over } as never))
    const tests = { kind: 'command', tool: null, command: 'python3 -m unittest discover -s tests\necho done', started: at, check: 'test' }
    const { h } = await panel('tests', controlsAnswer(), works(null))
    const line = (await screen.findByText('Thinks')).closest('p')!
    expect(line).toHaveTextContent(/^Thinks2\ds$/)
    h.send('run:k1', works(tests))
    expect(line).toHaveTextContent(/^Runs the tests2\dspython3 -m unittest discover -s tests$/) // the same line, with other words
    expect(line).toHaveAttribute('title', 'python3 -m unittest discover -s tests')
    expect(line.parentElement!.querySelectorAll('p')).toHaveLength(2) // the title of the task, and the line
    // The next try can be followed, and what the reviewer had can be seen, side by side.
    const trail = [{ attempt: 1, dwarf: 'sonnet:high', verdict: 'FAIL', findings: null, worst: null, reason: 'first', executions: [] }]
    h.send('run:k1', works(tests, { trail }))
    const follow = screen.getByRole('button', { name: 'Follow its session' })
    expect(screen.getByRole('button', { name: 'See its changes' }).parentElement).toBe(follow.parentElement)
  })

  it('has the form for what a task asks, unless the run page has it above', async () => {
    const run = with_(task({ id: 'tests', status: 'NEEDS_INPUT', needs_input: 'Which one?' }), { at_work: undefined, scheduler: null })
    const { h } = await panel('tests', controlsAnswer({ live: false }), run)
    expect(await screen.findByLabelText('Your answer to tests')).toBeInTheDocument()
    act(() => h.store.openRun('k1', 'tasks'))
    expect(await screen.findByText('Answer it at the top of the page.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Your answer to tests')).toBeNull()
  })

  it('says whose work a task waits for, that forge goes on by itself then, and lets you decide before', async () => {
    const { bodies } = await panel('tests', controlsAnswer(), with_(awaiting('tests', 'cart'), { at_work: { command: 'run', at: 1 } }))
    expect(await screen.findByText('tests waits for the work of cart')).toBeInTheDocument()
    expect(screen.getByText(/^Its review wants a change in shop\/cart\.py, which belongs to cart\. forge reviews tests again by itself once cart has merged\./)).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('group', { name: 'Decide tests' })).getByRole('button', { name: 'Take it as it is' }))
    await userEvent.type(screen.getByLabelText('Why'), 'cart brings it')
    await userEvent.click(screen.getByRole('button', { name: 'Decide' }))
    expect(await dialogTitle('Take tests as it is?')).toBeInTheDocument()
    expect(bodies.at(-1)).toMatchObject({ kind: 'control.accept', run: 'k1', task: 'tests', reason: 'cart brings it' })
  })

  it('takes one that asked instead of working as it stands, beside the form for an answer', async () => {
    const run = (why: string) => with_(task({ id: 'tests', status: 'NEEDS_INPUT', needs_input: 'The spec says so. Shall I still?', stopped: { why, said: null } } as never), { at_work: undefined, scheduler: null })
    const { h } = await panel('tests', controlsAnswer({ live: false }), run('empty'))
    const ways = await screen.findByRole('group', { name: 'What to do with tests' })
    expect(screen.getByLabelText('Your answer to tests')).toBeInTheDocument()
    expect(within(ways).getAllByRole('button').map((key) => key.textContent)).toEqual(['Take it as done'])
    expect(screen.getAllByRole('button', { name: 'Take it as done' })).toHaveLength(1)
    // With work that its last review read, the reviewer is overruled, which takes a reason.
    h.send('run:k1', run('same'))
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'What to do with tests' })).getAllByRole('button').map((key) => key.textContent)).toEqual(['Take it as it is']))
  })

  it("shows the task's values, and sets its own threshold or follows the run's", async () => {
    const { bodies } = await panel('tests')
    await settings()
    const bank = await screen.findByRole('group', { name: 'Findings that send tests back' })
    expect(within(bank).getByRole('button', { name: "The run's" })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('P2 and worse')).toBeInTheDocument()
    expect(screen.getByText('1 of 3 used, as the run gives each task.')).toBeInTheDocument()
    await userEvent.click(within(bank).getByRole('button', { name: 'P0' }))
    expect(await dialogTitle('Send tests back for only P0?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'P0', task: 'tests' }])
  })

  it('drops its own threshold and retries to follow the run', async () => {
    const controls = controlsAnswer({ tasks: { ...controlsAnswer().tasks, tests: controlTask({ status: 'RUNNING', qa_threshold: 'P1', retry_budget: 5, retries_used: 2 }) } })
    const { bodies } = await panel('tests', controls)
    await settings()
    const bank = await screen.findByRole('group', { name: 'Findings that send tests back' })
    expect(within(bank).getByRole('button', { name: 'P1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Retries by itself')).toHaveValue('5')
    expect(screen.getByText('2 of 5 used.')).toBeInTheDocument()
    await userEvent.click(within(bank).getByRole('button', { name: "The run's" }))
    expect(await dialogTitle('Let tests follow the run (P2 and worse)?')).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: "Use the run's" }))
    expect(await dialogTitle('Let tests have the retries the run gives?')).toBeInTheDocument()
    expect(bodies).toEqual([
      { kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'inherit', task: 'tests' },
      { kind: 'control.set', run: 'k1', key: 'retry-budget', value: 'inherit', task: 'tests' },
    ])
  })

  it('sets the model of its next try, says what it runs, and gives the choice back', async () => {
    const { bodies } = await panel('tests')
    await settings()
    const pin = await screen.findByRole('button', { description: "The model for tests's next try" })
    expect(pin).toHaveTextContent('sol xhigh') // the one forge would take
    await pickModel(pin, 'opus')
    await userEvent.click(await screen.findByRole('button', { name: 'Use it' }))
    expect(await dialogTitle("Use opus:medium for tests's next try?")).toBeInTheDocument()
    expect(await dialogTitle(/^opus:medium runs claude-opus-5-5 on claude\./)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.pin', run: 'k1', task: 'tests', spec: 'opus:medium' }])
  })

  it('keeps a model and a skill you are writing while another page shows', async () => {
    const { h } = await panel('tests')
    await settings()
    await pickModel(await screen.findByRole('button', { description: "The model for tests's next try" }), 'opus')
    await userEvent.click(screen.getByRole('button', { name: 'Add a skill' }))
    await userEvent.type(screen.getByLabelText('Skill'), 'td')
    h.comeBack()
    expect(await screen.findByRole('button', { name: "Another model than opus for tests's next try" })).toBeInTheDocument()
    expect(screen.getByLabelText('Skill')).toHaveValue('td')
  })

  it('lets forge choose again after a model was set', async () => {
    const controls = controlsAnswer({ tasks: { ...controlsAnswer().tasks, tests: controlTask({ status: 'RUNNING', pin: 'opus:high' }) } })
    const { bodies } = await panel('tests', controls)
    await settings()
    await userEvent.click(await screen.findByRole('button', { name: 'Let forge choose' }))
    expect(await dialogTitle("Let forge choose tests's next model?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.unpin', run: 'k1', task: 'tests' }])
  })

  it("chooses the task's agent per role from this machine's agents", async () => {
    const { bodies } = await panel('tests')
    await settings()
    const dwarf = await screen.findByLabelText('Agent of its dwarf')
    await waitFor(() => expect(within(dwarf).getAllByRole('option').map((o) => o.textContent)).toEqual(["The plan's (none)", 'None', 'backend']))
    expect(within(screen.getByLabelText('Agent of its reviewer')).getAllByRole('option').map((o) => o.textContent)).toEqual(["The plan's (none)", 'None', 'strict'])
    await userEvent.selectOptions(dwarf, 'backend')
    expect(await dialogTitle("Run tests's dwarf with agent backend?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.agent', run: 'k1', task: 'tests', agent: 'backend', role: 'dwarf' }])
  })

  it('loads a skill or leaves it out, and drops a line', async () => {
    const agents = {
      roles: {},
      agents: {},
      tasks: {
        tests: {
          dwarf: { agent: null, from: null, forced: ['tdd'], blocked: [] },
          qa: { agent: null, from: null, forced: [], blocked: [] },
          skills: ['dwarf:+tdd'],
        },
      },
    }
    const { bodies } = await panel('tests', controlsAnswer({ agents }))
    await settings()
    const skills = await screen.findByRole('list', { name: 'Skills for tests' })
    expect(within(skills).getByText('+ tdd')).toBeInTheDocument()
    await userEvent.click(within(skills).getByRole('button', { name: 'Drop dwarf:+tdd' }))
    expect(await dialogTitle('Drop the line dwarf:+tdd from tests?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.skills', run: 'k1', task: 'tests', drop: ['tdd'], role: 'dwarf' }])
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(within(skills).getByRole('button', { name: 'Add a skill' }))
    await userEvent.type(screen.getByLabelText('Skill'), 'pdf')
    await userEvent.selectOptions(screen.getByLabelText('For'), 'qa')
    await userEvent.click(screen.getByRole('button', { name: 'Leave it out' }))
    expect(await dialogTitle("Keep pdf away from tests's reviewer?")).toBeInTheDocument()
    expect(bodies[1]).toEqual({ kind: 'control.skills', run: 'k1', task: 'tests', block: ['pdf'], role: 'qa' })
  })

  it('gives its next try another extension of the app, or takes one away', async () => {
    const one = { id: 'design', name: 'Design', about: 'Draws the screens', skill: 'forge-design', tools: 21 }
    const extensions = { extensions: [one, { ...one, id: 'svg', name: 'SVG Studio' }], tasks: { tests: ['design'] }, first: [] }
    const { bodies } = await panel('tests', controlsAnswer({ extensions }))
    await settings()
    const its = within(await screen.findByRole('list', { name: 'The extensions that tests works with' }))
    await userEvent.click(its.getByRole('button', { name: 'Take Design away' }))
    expect(await dialogTitle('Take Design away from tests?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.extensions', run: 'k1', task: 'tests', take: ['design'] }])
  })
})
