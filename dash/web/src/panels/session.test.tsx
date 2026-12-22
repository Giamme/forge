// Session (F3): what the picked task's dwarf or reviewer says and does, read from its log, and the steer
// line under it, each message through the confirm dialog.
import { act, screen, within } from '@testing-library/react'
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

const steerField = () => screen.getByRole('textbox', { name: 'Steer' })
const key = (name: string) => within(screen.getByRole('form', { name: 'Steer tests' })).getByRole('button', { name })

describe('Session', () => {
  it('reads the task at work while none is picked, each other one at work one press away', async () => {
    const docs = testsTask({ id: 'docs', executions: [execution({ id: 'docs-dwarf-1', state: 'running', started: T0 + 490, ended: null, duration_s: null })] })
    const { h } = await panel(null, runDetail({ tasks: [task(), testsTask(), docs] }))
    expect(await screen.findByRole('heading', { name: 'tests · dwarf' })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBeNull() // reading it picks nothing
    const busy = screen.getByRole('group', { name: 'Tasks at work' })
    expect(within(busy).getAllByRole('button').map((b) => b.textContent)).toEqual(['tests', 'docs'])
    await userEvent.click(within(busy).getByRole('button', { name: 'docs' }))
    expect(await screen.findByRole('heading', { name: 'docs · dwarf' })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBe('docs')
  })

  it('reads the last agent that worked once nothing runs, and offers the tasks when none ever did', async () => {
    const early = task({ id: 'early', executions: [execution({ id: 'early-dwarf-1', started: T0, ended: T0 + 50 })] })
    const { h } = await panel(null, runDetail({ tasks: [task(), early] }))
    expect(await screen.findByRole('heading', { name: 'token-model · dwarf' })).toBeInTheDocument()
    h.send('run:k1', runDetail({ tasks: [task({ status: 'PENDING', executions: [] })] }))
    expect(await screen.findByRole('list', { name: 'Tasks to pick' })).toBeInTheDocument()
  })

  it('shows what the running dwarf says and does, and the steps before it', async () => {
    await panel('tests')
    expect(await screen.findByRole('heading', { name: 'tests · dwarf' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'running' })).toBeInTheDocument()
    const log = screen.getByRole('log', { name: 'tests · dwarf, attempt 2' })
    expect(await within(log).findByText('The expired-token case asserted 200. Changing it to 401.')).toBeInTheDocument()
    expect(within(log).getByText('pytest tests/auth -q')).toBeInTheDocument()
    expect(within(log).getByText('exit 1')).toBeInTheDocument()
    expect(within(log).getByText('keep 403 for a missing header').previousElementSibling).toHaveTextContent('you')
    expect(within(log).getAllByText('dwarf')).toHaveLength(2)
    const steps = screen.getByRole('combobox', { name: 'Step' })
    expect(within(steps).getAllByRole('option').map((o) => o.textContent)).toEqual(['attempt 2 · dwarf · running', 'attempt 1 · QA · FAIL', 'attempt 1 · dwarf · done'])
    expect(steps).toHaveValue('tests-dwarf-2')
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
    const log = screen.getByRole('log', { name: 'tests · QA, attempt 1' })
    expect(await within(log).findByText('The expired-token test asserts 200, not 401.')).toBeInTheDocument()
    expect(within(log).getByText('qa')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'tests · QA' })).toBeInTheDocument()
    expect(screen.getByText('codex')).toBeInTheDocument()
    expect(h.fetch.mock.calls.map(([path]) => path)).toContain('/api/runs/k1/executions/tests-qa-1/transcript')
  })

  it('sends a message now to an implementer that takes messages', async () => {
    const { bodies } = await panel('tests')
    expect(await screen.findByText("Send now reaches attempt 2's implementer at its next tool call.")).toBeInTheDocument()
    expect(key('Send now')).toBeDisabled()
    await userEvent.type(steerField(), '  keep 403 for a missing header {Enter}')
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText("Send this message to tests's implementer now?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.steer', run: 'k1', task: 'tests', text: 'keep 403 for a missing header', now: true }])
  })

  it('keeps a message you are writing while another page shows, each task its own', async () => {
    const { h } = await panel('tests', runDetail({ tasks: [task({ status: 'RUNNING' }), testsTask()] }))
    await screen.findByRole('form', { name: 'Steer tests' })
    await userEvent.type(steerField(), 'keep 403')
    h.comeBack()
    await screen.findByRole('form', { name: 'Steer tests' })
    expect(steerField()).toHaveValue('keep 403')
    act(() => h.store.selection.pickTask('token-model'))
    await screen.findByRole('form', { name: 'Steer token-model' })
    expect(steerField()).toHaveValue('')
    act(() => h.store.selection.pickTask('tests'))
    await screen.findByRole('form', { name: 'Steer tests' })
    expect(steerField()).toHaveValue('keep 403')
  })

  it('queues a message for the next attempt when the implementer takes none now, and says why', async () => {
    const waiting = { actor: 'ui', at: T0, chars: 5, text: 'hello' }
    const run = runDetail({
      tasks: [
        task(),
        testsTask({
          steer_live: null,
          steer_waiting: [waiting, waiting],
          executions: [execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', started: T0 + 480, ended: null, duration_s: null, model: codex })],
        }),
      ],
    })
    const { bodies } = await panel('tests', run)
    expect(
      await screen.findByText(
        'Send now reaches a running claude or openclaude implementer; this one runs on codex. Queue gives the message to its next attempt. 2 messages wait for the next attempt.',
      ),
    ).toBeInTheDocument()
    await userEvent.type(steerField(), 'use the fixtures in conftest')
    expect(key('Send now')).toBeDisabled()
    await userEvent.click(key('Queue'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText("Queue this message for tests's next attempt?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.steer', run: 'k1', task: 'tests', text: 'use the fixtures in conftest' }])
  })

  it('says when nothing is logged yet, and when no dwarf has started', async () => {
    await panel('tests', undefined, { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events: [] }) })
    expect(await screen.findByText('Nothing logged yet: the agent has just started.')).toBeInTheDocument()
  })

  it('offers only the queue to a task no dwarf has started on', async () => {
    const docs = task({ id: 'docs', status: 'PENDING', verdict: null, merged_at: null, attempt: null, attempts_total: 0, executions: [] })
    await panel('docs', runDetail({ tasks: [task(), testsTask(), docs] }))
    expect(await screen.findByText('No dwarf has started on docs yet.')).toBeInTheDocument()
    expect(screen.getByText('No implementer runs now: Queue gives the message to the next attempt.')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Step' })).toBeNull()
  })

  it('has nothing to steer on a merged task, nor on a solo run', async () => {
    await panel('token-model', undefined, {
      '/api/runs/k1/executions/token-model-dwarf-1/transcript': transcript({ execution: 'token-model-dwarf-1', state: 'done', attempt: 1 }),
    })
    expect(await screen.findByText('Merged: there is nothing left to steer.')).toBeInTheDocument()
    expect(await within(screen.getByRole('log', { name: 'token-model · dwarf, attempt 1' })).findByText('Understood, asserting 403.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Steer' })).toBeNull()
  })

  it('takes no messages for a solo run', async () => {
    await panel('tests', runDetail({ kind: 'solo', tasks: [task(), testsTask()] }))
    expect(await screen.findByText('A solo run takes no messages: forge steers the tasks of a plan.')).toBeInTheDocument()
  })
})
