// Conversation (E9): the picked task's dwarf or reviewer, event by event: kept to one kind, searched,
// from error to error, long outputs folded, following the end while it runs; and opened at one event
// from the inspector's checks.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetail, Task, TaskChecks, Transcript, TranscriptEvent } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, task } from '@/test/runs'
import ConversationPanel from './conversation'
import InspectorPanel from './inspector'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000

function testsTask(over: Partial<Task> = {}): Task {
  return task({
    id: 'tests',
    title: 'Tests for the token model',
    status: 'RUNNING',
    verdict: null,
    merged_at: null,
    attempt: 2,
    attempts_total: 2,
    now: { role: 'dwarf', execution: 'tests-dwarf-2', attempt: 2, phase: 'work', phase_started: T0 + 500, started: T0 + 480 },
    executions: [
      execution({ id: 'tests-dwarf-1', attempt: 1, started: T0 + 10 }),
      execution({ id: 'tests-qa-1', role: 'qa', attempt: 1, started: T0 + 400, verdict: 'FAIL' }),
      execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', started: T0 + 480, ended: null, duration_s: null }),
    ],
    ...over,
  })
}

const LONG = Array.from({ length: 30 }, (_, i) => `tests/auth/test_${i}.py .`).join('\n')

const EVENTS: TranscriptEvent[] = [
  { kind: 'prompt', text: 'Write the tests for the token model.\nKeep them fast.' },
  { kind: 'reasoning', text: 'The expired-token case.\nIt asserts 200.\nIt should assert 401.', t: T0 + 480 },
  { kind: 'message', text: 'The expired-token case asserted 200. Changing it to 401.', t: T0 + 485 },
  {
    kind: 'edit',
    tool: 'Edit',
    files: ['/tmp/forge-worktrees/tests/tests/auth/test_tokens.py'],
    patch: '-    assert response.status_code == 200\n+    assert response.status_code == 401\n+    assert "expired" in response.text',
    t: T0 + 490,
  },
  { kind: 'command', command: 'pytest tests/auth -q', output: 'FAILED tests/auth/test_middleware.py::test_missing_header - assert 403 == 401', exit: 1, error: true, t: T0 + 500, ended: T0 + 503.2 },
  { kind: 'steer', text: 'keep 403 for a missing header', t: T0 + 520 },
  { kind: 'command', command: 'pytest tests/auth -v', output: LONG, exit: 0, error: false, t: T0 + 530 },
  { kind: 'tool', tool: 'Read', target: '/tmp/forge-worktrees/tests/tests/conftest.py', error: true, output: 'No such file', t: T0 + 540 },
  { kind: 'message', text: 'Understood, asserting 403.', t: T0 + 545 },
  { kind: 'result', text: 'Understood, asserting 403.', same: true, tokens: { input: 138000, cached: 110400, output: 22000 } },
]

function transcript(over: Partial<Transcript> = {}): Transcript {
  return {
    execution: 'tests-dwarf-2',
    role: 'dwarf',
    state: 'running',
    attempt: 2,
    spec: 'sonnet:high',
    harness: 'claude',
    source: 'log',
    repo: '/tmp/forge-worktrees/tests',
    session: '6f03675a',
    tokens: { input: 138000, cached: 110400, output: 22000 },
    cost: 0.4521,
    events: EVENTS,
    truncated: false,
    warnings: [],
    ...over,
  }
}

const qaTranscript = transcript({
  execution: 'tests-qa-1',
  role: 'qa',
  state: 'done',
  attempt: 1,
  harness: 'codex',
  events: [
    { kind: 'message', text: 'Reading the diff.' },
    { kind: 'command', command: 'git diff --stat', output: ' 1 file changed', exit: 0 },
    { kind: 'command', command: 'pytest tests/auth -q', output: Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n'), exit: 1, error: true },
    { kind: 'message', text: 'The expired-token test asserts 200, not 401.' },
  ],
})

async function panel(pick: string | null, { run = runDetail({ tasks: [task(), testsTask()] }), routes = {}, ui = <ConversationPanel /> }: { run?: RunDetail; routes?: Record<string, unknown>; ui?: React.ReactNode } = {}) {
  const h = await renderPanel(ui, {
    values: { selection: { run: 'k1', task: pick } },
    routes: {
      '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript(),
      '/api/runs/k1/executions/tests-qa-1/transcript': qaTranscript,
      ...routes,
    },
  })
  h.send('run:k1', run)
  return h
}

const events = () => screen.getByRole('list', { name: 'Events' })
const shows = async (text: string) => within(await screen.findByRole('list', { name: 'Events' })).findByText(text)
const rows = () => within(events()).getAllByRole('listitem', { hidden: true })
const visible = () => rows().filter((row) => !row.hidden)

describe('Conversation', () => {
  it('reads the task at work while none is picked, and goes to another by its Task field', async () => {
    const h = await panel(null)
    expect(await screen.findByRole('heading', { name: 'tests: Try 2, at work' })).toBeInTheDocument()
    const field = screen.getByRole('combobox', { name: 'Task' })
    expect(field).toHaveValue('tests')
    await userEvent.selectOptions(field, 'token-model')
    expect(await screen.findByRole('heading', { name: /^token-model: / })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBe('token-model')
  })

  it("picks the task with a step of it chosen, so the step stays", async () => {
    const h = await panel(null)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Step' }), 'tests-qa-1')
    expect(await screen.findByRole('heading', { name: 'tests: Review of try 1, asks for changes' })).toBeInTheDocument()
    expect(h.store.selection.get().task).toBe('tests')
  })

  it("shows each thing the step at work said and did, its thinking folded, its edits' files", async () => {
    const h = await panel('tests')
    expect(await screen.findByRole('heading', { name: 'tests: Try 2, at work' })).toBeInTheDocument()
    await shows('The expired-token case asserted 200. Changing it to 401.')
    expect(rows().map((row) => row.dataset.kind)).toEqual(['prompt', 'reasoning', 'message', 'edit', 'command', 'steer', 'command', 'tool', 'message', 'result'])
    expect(rows().map((row) => row.firstElementChild?.textContent)).toEqual(['Task', 'Thinking', 'Said', 'Edit', 'Ran', 'You', 'Ran', 'Tool', 'Said', 'Answer'])
    // The meta line: where it was read from, the tokens, the cost and the events.
    expect(screen.getByText('claude · read from its log')).toBeInTheDocument()
    expect(screen.getAllByText('138,000 in · 110,400 cached · 22,000 out')).toHaveLength(2) // and the final answer's
    expect(screen.getByText('$0.452')).toBeInTheDocument()
    expect(screen.getByText('10 events')).toBeInTheDocument()
    // Thinking is folded: its lines and its first line show, the rest on click.
    const thinking = rows()[1]
    const fold = thinking.querySelector('details')!
    expect(fold.open).toBe(false)
    expect(within(thinking).getByText('3 lines')).toBeInTheDocument()
    await userEvent.click(within(thinking).getByText('3 lines'))
    expect(fold.open).toBe(true)
    // A failed command shows its exit, its time and its output; times run from the first event.
    const failed = rows()[4]
    expect(within(failed).getByRole('img', { name: 'failed' })).toBeInTheDocument()
    expect(within(failed).getByText('Exit 1')).toBeInTheDocument()
    expect(within(failed).getByText('+0:20')).toBeInTheDocument()
    expect(within(failed).getByText(/assert 403 == 401/)).toBeInTheDocument()
    // The final answer repeats the last message: that message is marked, the answer only counts tokens.
    expect(within(rows()[8]).getByText('Final answer')).toBeInTheDocument()
    expect(within(rows()[9]).queryByText('Understood, asserting 403.')).toBeNull()
    // An edit names its files as the diff does, with what it changed, and opens the diff there.
    const edit = rows()[3]
    expect(within(edit).getByText('tests/auth/test_tokens.py')).toBeInTheDocument()
    expect(within(edit).getByText('+2')).toBeInTheDocument()
    expect(within(edit).getByText('−1')).toBeInTheDocument()
    const openPanel = vi.spyOn(h.store, 'openPanel')
    await userEvent.click(within(edit).getByRole('button', { name: 'Open in diff: tests/auth/test_tokens.py' }))
    expect(h.store.selection.getDiff()).toMatchObject({ run: 'k1', url: '/api/runs/k1/executions/tests-dwarf-2/diff', file: 'tests/auth/test_tokens.py' })
    expect(openPanel).toHaveBeenCalledWith('diff')
  })

  it('shows a thought of one line as it is, and says once that a command runs', async () => {
    const events: TranscriptEvent[] = [
      { kind: 'reasoning', text: 'The test never checks a revoked token.\n' },
      { kind: 'command', command: 'git status', output: 'clean', exit: 0 },
      { kind: 'command', command: 'pytest -q', running: true },
    ]
    await panel('tests', { routes: { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events }) } })
    await shows('pytest -q')
    expect(rows().map((row) => row.firstElementChild?.textContent)).toEqual(['Thinking', 'Ran', 'Runs'])
    expect(rows()[0].querySelector('details')).toBeNull()
    expect(rows()[0]).toHaveTextContent('The test never checks a revoked token.')
    expect(within(rows()[1]).getByRole('img', { name: 'passed' })).toBeInTheDocument()
    expect(rows()[1]).not.toHaveTextContent(/exit/i)
    expect(within(rows()[2]).getByRole('img', { name: 'running' })).toBeInTheDocument()
    expect(rows()[2]).not.toHaveTextContent('running')
  })

  it('folds a long output, and opens a failed one', async () => {
    await panel('tests')
    await shows('pytest tests/auth -v')
    const long = rows()[6]
    expect(within(long).getByText('Output · 30 lines')).toBeInTheDocument()
    expect(long.querySelector('details')!.open).toBe(false)
    await userEvent.click(within(long).getByText('Output · 30 lines'))
    expect(long.querySelector('details')!.open).toBe(true)
    // A tool call that failed keeps its output in view.
    expect(within(rows()[7]).getByText('Failed')).toBeInTheDocument()
    expect(within(rows()[7]).getByText('tests/conftest.py')).toBeInTheDocument()
  })

  // As real models work: one long command that changes the files and tests them, and an answer in Markdown.
  it('shows a command with its lines, a long one folded, and sets what the agent wrote as Markdown', async () => {
    const script = ["python3 - <<'E'", ...Array.from({ length: 30 }, (_, i) => `line_${i} = ${i}`), 'E', 'python3 -m unittest'].join('\n')
    const events: TranscriptEvent[] = [
      { kind: 'command', command: 'cd src\nls -la', output: 'cart.py', error: false },
      { kind: 'command', command: script, output: 'OK', error: false },
      { kind: 'message', text: 'It is **done** in `cart.py`.\n\n| Input | Result |\n|---|---|\n| none | exit 1 |' },
      { kind: 'result', text: 'It is **done**.', same: true },
    ]
    await panel('tests', { routes: { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events }) } })
    await shows("python3 - <<'E'")
    const [short, long, message] = rows()
    expect(short.querySelector('code')!.textContent).toBe('cd src\nls -la')
    expect(short.querySelector('details')).toBeNull()
    expect(long.querySelector('code')!.textContent).toBe("python3 - <<'E'")
    expect(long.querySelector('details')!.open).toBe(false)
    await userEvent.click(within(long).getByText('Command · 33 lines'))
    expect(within(long).getByRole('group', { name: 'Command' }).textContent).toBe(script)
    expect(within(message).getByRole('columnheader', { name: 'Input' })).toBeInTheDocument()
    expect(within(message).getByText('done').tagName).toBe('STRONG')
    expect(within(message).getByText('Final answer')).toBeInTheDocument()
  })

  it('says of a step with no edit in it where to see what a command changed', async () => {
    const h = await panel('tests', { routes: { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events: [{ kind: 'command', command: 'sed -i s/a/b/ cart.py', error: false }] }) } })
    await shows('sed -i s/a/b/ cart.py')
    await userEvent.click(screen.getByRole('button', { name: 'Changed' }))
    const openPanel = vi.spyOn(h.store, 'openPanel')
    expect(screen.getByText(/^It made no edit with a tool for edits, but a command may have changed files\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'See what changed' }))
    expect(h.store.selection.getDiff()).toMatchObject({ run: 'k1', url: '/api/runs/k1/executions/tests-dwarf-2/diff', file: null })
    expect(openPanel).toHaveBeenCalledWith('diff')
    // A reviewer has no diff of its own.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Step' }), 'tests-qa-1')
    await shows('git diff --stat')
    await userEvent.click(screen.getByRole('button', { name: 'Changed' }))
    expect(screen.getByText('It made no edit with a tool for edits.')).toBeInTheDocument()
  })

  it('keeps one kind of event, and searches what it said and ran', async () => {
    await panel('tests')
    await shows('pytest tests/auth -q')
    await userEvent.click(screen.getByRole('button', { name: 'Ran' }))
    expect(visible().map((row) => row.dataset.kind)).toEqual(['command', 'command', 'tool'])
    expect(screen.getByText('3 of 10')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Changed' }))
    expect(visible().map((row) => row.dataset.kind)).toEqual(['edit'])
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the conversation' }), '403')
    expect(visible().map((row) => row.dataset.kind)).toEqual(['command', 'steer', 'message', 'result'])
    expect(screen.getByText('4 of 10')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search the conversation' }), 'xyz')
    expect(visible()).toHaveLength(0)
    expect(screen.getByText('No event matches "403xyz".')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(visible()).toHaveLength(10)
  })

  it('goes from error to error with E, showing every kind again, and / searches', async () => {
    await panel('tests')
    await shows('pytest tests/auth -q')
    expect(screen.getByText('2 errors')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Changed' }))
    const log = screen.getByRole('log')
    log.focus()
    await userEvent.keyboard('e')
    await waitFor(() => expect(document.activeElement).toBe(rows()[4]))
    expect(visible()).toHaveLength(10)
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: /Next error/ }))
    await waitFor(() => expect(document.activeElement).toBe(rows()[7]))
    await userEvent.click(screen.getByRole('button', { name: /Next error/ }))
    await waitFor(() => expect(document.activeElement).toBe(rows()[4]))
    rows()[4].focus()
    await userEvent.keyboard('/')
    expect(screen.getByRole('searchbox', { name: 'Search the conversation' })).toHaveFocus()
  })

  it('follows the end while the step runs, stops when the user scrolls up, and Follow takes it back', async () => {
    await panel('tests')
    await shows('pytest tests/auth -q')
    const log = screen.getByRole('log')
    let top = 0
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 })
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 200 })
    Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => (top = value) })
    const follow = screen.getByRole('button', { name: 'Follow' })
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    top = 800
    fireEvent.scroll(log)
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    top = 300
    fireEvent.scroll(log)
    expect(follow).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(follow)
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    expect(top).toBe(1000)
  })

  it('has no Follow for a step that ended, and reads an earlier step when it is picked', async () => {
    const h = await panel('tests')
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Step' }), 'tests-qa-1')
    expect(await shows('The expired-token test asserts 200, not 401.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'tests: Review of try 1, asks for changes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull()
    expect(h.store.selection.getConvo()).toMatchObject({ run: 'k1', task: 'tests', execution: 'tests-qa-1', event: null })
    // Picking another task forgets the step picked: that task's step at work shows.
    h.store.selection.pickTask('token-model')
    await waitFor(() => expect(h.store.selection.getConvo()).toBeNull())
  })

  it("opens at the event of a check picked in the inspector, its folds open", async () => {
    const checks: TaskChecks = {
      run: 'k1',
      task: 'tests',
      criteria: [],
      attempts: [
        {
          attempt: 1,
          running: false,
          executions: [
            {
              execution: 'tests-qa-1',
              role: 'qa',
              state: 'done',
              attempt: 1,
              spec: 'sol:high',
              harness: 'codex',
              checks: [{ index: 2, command: 'pytest tests/auth -q', kind: 'test', exit: 1, failed: true, running: false, started: null, ended: null, duration_s: 3, counts: null, tail: null }],
              environment: [],
            },
          ],
          criteria: [],
        },
      ],
      truncated: [],
      warnings: [],
    }
    const h = await panel('tests', {
      ui: (
        <>
          <InspectorPanel />
          <ConversationPanel />
        </>
      ),
      routes: { '/api/runs/k1/tasks/tests/checks': checks },
    })
    const openPanel = vi.spyOn(h.store, 'openPanel')
    await userEvent.click(await screen.findByRole('button', { name: 'pytest tests/auth -q: open it in the conversation' }))
    expect(openPanel).toHaveBeenCalledWith('conversation')
    expect(await shows('The expired-token test asserts 200, not 401.')).toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toBe(rows()[2]))
    expect(rows()[2].querySelector('details')!.open).toBe(true)
    await waitFor(() => expect(h.store.selection.getConvo()).toMatchObject({ execution: 'tests-qa-1', event: null }))
    // A step in the Inspector opens its conversation.
    await userEvent.click(within(screen.getByRole('list', { name: 'Steps of try 2' })).getByRole('button', { name: /^Dwarf/ }))
    expect(await screen.findByRole('heading', { name: 'tests: Try 2, at work' })).toBeInTheDocument()
  })

  it('says when nothing is logged yet, and when no dwarf has started', async () => {
    await panel('tests', { routes: { '/api/runs/k1/executions/tests-dwarf-2/transcript': transcript({ events: [] }) } })
    expect(await screen.findByText('Nothing logged yet: the agent has just started.')).toBeInTheDocument()
  })

  it('says no dwarf has started on a task with no step yet', async () => {
    const docs = task({ id: 'docs', status: 'PENDING', verdict: null, merged_at: null, attempt: null, attempts_total: 0, executions: [] })
    await panel('docs', { run: runDetail({ tasks: [task(), testsTask(), docs] }) })
    expect(await screen.findByText('No dwarf has started on docs yet.')).toBeInTheDocument()
  })
})
