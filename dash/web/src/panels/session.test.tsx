// Session (F3): what the picked task's dwarf or reviewer says and does, read from its log, and the line under
// it that talks to the task, each message through the confirm dialog.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { RunDetail, Task, Transcript } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, task } from '@/test/runs'
import SessionPanel from './session'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000
const codex = { spec: 'sol:high', alias: 'sol', harness: 'codex', model: 'gpt-sol', effort: 'high', clamped: null }

function testsTask(over: Partial<Task> = {}): Task {
  return task({
    id: 'tests',
    title: 'Tests for the token model',
    wave: 2,
    status: 'RUNNING',
    verdict: null,
    merged_at: null,
    attempt: 2,
    attempts_total: 2,
    now: { role: 'dwarf', execution: 'tests-dwarf-2', attempt: 2, phase: 'work', phase_started: T0 + 500, started: T0 + 480 },
    executions: [
      execution({ id: 'tests-dwarf-1', attempt: 1, started: T0 + 10 }),
      execution({ id: 'tests-qa-1', role: 'qa', attempt: 1, started: T0 + 400, verdict: 'FAIL', model: codex }),
      execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', started: T0 + 480, ended: null, duration_s: null }),
    ],
    steer_live: 2,
    steer_waiting: [],
    steer_sending: [],
    ...over,
  })
}

function transcript(over: Partial<Transcript> = {}): Transcript {
  return {
    execution: 'tests-dwarf-2',
    role: 'dwarf',
    state: 'running',
    attempt: 2,
    spec: 'sonnet:high',
    harness: 'claude',
    source: 'log',
    events: [
      { kind: 'prompt', text: 'Write the tests for the token model.' },
      { kind: 'message', text: 'The expired-token case asserted 200. Changing it to 401.' },
      { kind: 'command', command: 'pytest tests/auth -q', output: 'FAILED tests/auth/test_middleware.py::test_missing_header', exit: 1 },
      { kind: 'steer', text: 'keep 403 for a missing header' },
      { kind: 'message', text: 'Understood, asserting 403.' },
    ],
    truncated: false,
    warnings: [],
    ...over,
  }
}

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function panel(pick: string | null, run: RunDetail = runDetail({ tasks: [task(), testsTask()] }), routes: Record<string, unknown> = {}) {
  const bodies: unknown[] = []
  const h = await renderPanel(<SessionPanel />, {
    values: { selection: { run: 'k1', task: pick } },
    routes: {
      '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript(),
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      ...routes,
    },
  })
  h.send('run:k1', run)
  return { h, bodies }
}

const word = (id = 'tests') => screen.getByRole('textbox', { name: `A word to ${id}` })
const key = (name: string) => screen.getByRole('button', { name })
const words = () => screen.getAllByRole('option').map((option) => option.textContent)

describe('Session', () => {
  it('reads the task at work while none is picked, each other one at work one press away', async () => {
    const docs = testsTask({ id: 'docs', executions: [execution({ id: 'docs-dwarf-1', state: 'running', started: T0 + 490, ended: null, duration_s: null })] })
    const { h } = await panel(null, runDetail({ tasks: [task(), testsTask(), docs] }))
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBeNull() // reading it picks nothing
    const others = () => within(screen.getByRole('group', { name: 'Also at work' })).getAllByRole('button').map((key) => key.textContent)
    expect(others()).toEqual(['docs'])
    await userEvent.click(key('docs'))
    expect(await screen.findByRole('heading', { name: 'docs' })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBe('docs')
    expect(others()).toEqual(['tests'])
  })

  it('offers those at work at the end of its head: what it says of its own task stays where it is as they come and go', async () => {
    const { h } = await panel('token-model', runDetail({ tasks: [task()] }))
    const name = await screen.findByRole('heading', { name: 'token-model' })
    const head = name.parentElement!
    const before = [...head.children]
    expect(screen.queryByRole('group', { name: 'Also at work' })).toBeNull()
    h.send('run:k1', runDetail({ tasks: [task(), testsTask()] }))
    expect(within(await screen.findByRole('group', { name: 'Also at work' })).getByRole('button', { name: 'tests' })).toBeInTheDocument()
    expect([...head.children]).toEqual(before)
    expect(head.lastElementChild).toContainElement(screen.getByRole('group', { name: 'Also at work' }))
  })

  it('reads the last agent that worked once nothing runs, and offers the tasks when none ever did', async () => {
    const early = task({ id: 'early', executions: [execution({ id: 'early-dwarf-1', started: T0, ended: T0 + 50 })] })
    const { h } = await panel(null, runDetail({ tasks: [task(), early] }))
    expect(await screen.findByRole('heading', { name: 'token-model' })).toBeInTheDocument()
    h.send('run:k1', runDetail({ tasks: [task({ status: 'PENDING', executions: [] })] }))
    expect(await screen.findByRole('list', { name: 'Tasks to pick' })).toBeInTheDocument()
  })

  it('reads the final review once it is the last thing that was at work', async () => {
    const review = {
      name: 'final',
      source: 'log',
      at: T0 + 900,
      published: true,
      verdict: 'PASS',
      state: 'done',
      spec: 'opus:high',
      threshold: null,
      outdated: null,
      merged_since: [],
      findings: null,
      execution: 'final-1',
      started: T0 + 800,
      ended: T0 + 900,
      duration_s: 100,
    }
    const { h } = await panel(null, runDetail({ tasks: [task()], final_reviews: [review] }), {
      '/api/runs/k1/executions/final-1/transcript': transcript({ execution: 'final-1', role: 'qa', state: 'done', attempt: null, events: [{ kind: 'message', text: 'The parts hold together.' }] }),
    })
    expect(await screen.findByRole('heading', { name: 'Final review' })).toBeInTheDocument()
    expect(await within(screen.getByRole('log', { name: 'Final review' })).findByText('The parts hold together.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'passed' })).toBeInTheDocument()
    expect(screen.getByText('passed')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    act(() => h.store.selection.pickTask('token-model'))
    expect(await screen.findByRole('heading', { name: 'token-model' })).toBeInTheDocument()
  })

  it('shows what the running dwarf says and does, and the steps before it', async () => {
    await panel('tests')
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'at work' })).toBeInTheDocument()
    const log = screen.getByRole('log', { name: 'tests: Try 2' })
    expect(await within(log).findByText('The expired-token case asserted 200. Changing it to 401.')).toBeInTheDocument()
    expect(within(log).getByText('pytest tests/auth -q')).toBeInTheDocument()
    expect(within(log).getByText('exit 1')).toBeInTheDocument()
    expect(within(log).getByText('keep 403 for a missing header').previousElementSibling).toHaveTextContent('you')
    expect(within(log).getAllByText('dwarf')).toHaveLength(2)
    expect(words()).toEqual(['Try 2, at work', 'Review of try 1, asks for changes', 'Try 1'])
    expect(screen.getByRole('combobox', { name: 'Step' })).toHaveValue('tests-dwarf-2')
  })

  it("reads an earlier step's log when it is picked", async () => {
    const { h } = await panel('tests', undefined, {
      '/api/runs/k1/executions/tests-qa-1/transcript': transcript({
        execution: 'tests-qa-1',
        role: 'qa',
        state: 'done',
        attempt: 1,
        harness: 'codex',
        events: [{ kind: 'message', text: 'The expired-token test asserts 200, not 401.' }],
      }),
    })
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Step' }), 'tests-qa-1')
    const log = screen.getByRole('log', { name: 'tests: Review of try 1' })
    expect(await within(log).findByText('The expired-token test asserts 200, not 401.')).toBeInTheDocument()
    expect(within(log).getByText('reviewer')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'asks for changes' })).toBeInTheDocument()
    expect(h.fetch.mock.calls.map(([path]) => path)).toContain('/api/runs/k1/executions/tests-qa-1/transcript')
  })

  it('sends a message now to a dwarf that takes them', async () => {
    const { bodies } = await panel('tests')
    await screen.findByRole('heading', { name: 'tests' })
    expect(word()).toHaveAttribute('placeholder', 'Tell tests something while it works')
    expect(key('Send')).toBeDisabled()
    await userEvent.type(word(), '  keep 403 for a missing header {Enter}')
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Tell tests this now?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.steer', run: 'k1', task: 'tests', text: 'keep 403 for a missing header', now: true }])
  })

  it('shows a message that was sent in the log at once, until its dwarf has read it', async () => {
    const log = (text: string) => within(screen.getByRole('log')).queryByText(text)
    let events: Transcript['events'] = [{ kind: 'message', text: 'I look around first.' }]
    const { h } = await panel('tests', undefined, {
      'GET /api/runs/k1/executions/tests-dwarf-2/transcript': () => transcript({ events }),
      'POST /app/commands/c1/run': { ...prepared({ kind: 'control.steer' }), state: 'running' },
    })
    await screen.findByText('I look around first.')
    await userEvent.type(word(), 'keep 403{Enter}')
    await userEvent.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Send' }))
    h.event('command:c1', { ...prepared({ kind: 'control.steer' }), line: 'forge control steer /runs/k1 tests --file - --now --actor ui', state: 'done', exit: 0 })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(word()).toHaveValue('')
    expect(screen.getByText(/^keep 403\s+\(it reads this at its next step\)$/)).toBeInTheDocument()
    events = [...events, { kind: 'steer', text: 'keep 403' }]
    await waitFor(() => expect(log('keep 403')).toBeInTheDocument(), { timeout: 4000 })
    expect(screen.queryByText(/it reads this at its next step/)).toBeNull()
  })

  it('keeps a message you are writing while another page shows, each task its own', async () => {
    const { h } = await panel('tests', runDetail({ tasks: [task({ status: 'RUNNING' }), testsTask()] }))
    await screen.findByRole('heading', { name: 'tests' })
    await userEvent.type(word(), 'keep 403')
    h.comeBack()
    await screen.findByRole('heading', { name: 'tests' })
    expect(word()).toHaveValue('keep 403')
    act(() => h.store.selection.pickTask('token-model'))
    await screen.findByRole('heading', { name: 'token-model' })
    expect(word('token-model')).toHaveValue('')
    act(() => h.store.selection.pickTask('tests'))
    await screen.findByRole('heading', { name: 'tests' })
    expect(word()).toHaveValue('keep 403')
  })

  it('keeps a message for the next try when the dwarf takes none now, says why, and shows what waits', async () => {
    const waiting = { actor: 'ui', at: T0, chars: 5, text: 'use the fixtures\nin conftest' }
    const deaf = (messages: object[]) =>
      runDetail({
        tasks: [
          task(),
          testsTask({
            steer_live: null,
            steer_waiting: messages as Task['steer_waiting'],
            executions: [execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', started: T0 + 480, ended: null, duration_s: null, model: codex })],
          }),
        ],
      })
    const { h, bodies } = await panel('tests', deaf([waiting]))
    expect(await screen.findByText('codex takes no words while it works: tests reads this on its next try.')).toBeInTheDocument()
    expect(screen.getByText('Waits for its next try: use the fixtures in conftest')).toBeInTheDocument()
    await userEvent.type(word(), 'one more thing')
    await userEvent.click(key('Keep it'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText("Keep this for tests's next try?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.steer', run: 'k1', task: 'tests', text: 'one more thing' }])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    h.send('run:k1', deaf(Array.from({ length: 20 }, () => waiting)))
    expect(await screen.findByText('Waits for its next try: 20 messages')).toBeInTheDocument()
    expect(key('Keep it')).toBeDisabled() // forge keeps no more
  })

  it('says when nothing is logged yet', async () => {
    await panel('tests', undefined, { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events: [] }) })
    expect(await screen.findByText('Nothing logged yet: the agent has just started.')).toBeInTheDocument()
  })

  it('says what a task waits for that no dwarf has started on, and keeps a message for its start', async () => {
    const docs = task({ id: 'docs', status: 'PENDING', verdict: null, merged_at: null, attempt: null, attempts_total: 0, deps: ['tests'], executions: [] })
    await panel('docs', runDetail({ tasks: [task(), testsTask(), docs] }))
    expect(await screen.findByText('No dwarf has started on docs yet. It waits for tests.')).toBeInTheDocument()
    expect(word('docs')).toHaveAttribute('placeholder', 'Tell docs something before it starts')
    expect(screen.queryByRole('combobox', { name: 'Step' })).toBeNull()
  })

  it('answers the question of a task that asked, under what it said', async () => {
    const asked = testsTask({ status: 'NEEDS_INPUT', now: null, needs_input: 'Which status?', executions: [execution({ id: 'tests-dwarf-2', attempt: 2 })] })
    const { bodies } = await panel('tests', runDetail({ at_work: undefined, scheduler: null, tasks: [task(), asked] }))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your answer to tests' }), '403{Enter}')
    expect(within(await screen.findByRole('alertdialog')).getByText('Send this answer to tests?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.answer', run: 'k1', task: 'tests', text: '403', go_on: true }])
  })

  it('tries a task that stopped again, with a word to it or without', async () => {
    const failed = testsTask({ status: 'FAIL', now: null, executions: [execution({ id: 'tests-dwarf-2', attempt: 2 })] })
    const { bodies } = await panel('tests', runDetail({ at_work: undefined, scheduler: null, tasks: [task(), failed] }))
    await screen.findByRole('heading', { name: 'tests' })
    expect(word()).toHaveAttribute('placeholder', 'Tell tests what to do differently')
    await userEvent.type(word(), 'Read the spec first')
    await userEvent.click(key('Try again'))
    expect(within(await screen.findByRole('alertdialog')).getByText('Try tests again?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'tests', text: 'Read the spec first', go_on: true }])
  })

  it('leads to the form for a decision', async () => {
    const { h } = await panel('tests', runDetail({ tasks: [task(), testsTask({ status: 'NEEDS_DECISION', now: null })] }))
    const openPanel = vi.spyOn(h.store, 'openPanel').mockImplementation(() => undefined)
    expect(await screen.findByText('tests waits for your decision.')).toBeInTheDocument()
    await userEvent.click(key('Decide'))
    expect(openPanel).toHaveBeenCalledWith('task-controls')
  })

  it('has no line for a merged task, nor on a solo run', async () => {
    const { h } = await panel('token-model', undefined, {
      '/api/runs/k1/executions/token-model-dwarf-1/transcript': transcript({ execution: 'token-model-dwarf-1', state: 'done', attempt: 1 }),
    })
    expect(await within(await screen.findByRole('log', { name: 'token-model: Try 1' })).findByText('Understood, asserting 403.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    act(() => h.store.selection.pickTask('tests'))
    h.send('run:k1', runDetail({ kind: 'solo', tasks: [task(), testsTask()] }))
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
