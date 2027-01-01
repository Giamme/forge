// The Tasks panel (E5): the picked run's tasks in the grid, the State column, the bank of states, summaries,
// the decomposition tree, the selection it drives, and a live update that changes a row without losing the
// user's place.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DecompositionNode, RunDetail } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { inTwo, runDetail, task } from '@/test/runs'
import TasksPanel from './tasks'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const PICKED = { selection: { run: 'k1', task: null } }

function threeTasks(): RunDetail {
  const detail = runDetail()
  detail.tasks.push(
    task({ id: 'docs', title: 'Docs for the login route', wave: 3, status: 'PENDING', verdict: null, merged_at: null, executions: [], attempts_total: 0, waiting: { kind: 'deps', on: ['tests'] } }),
  )
  return detail
}

const node = (over: Partial<DecompositionNode> & { id: string; parent: string }): DecompositionNode => ({
  run: 'sub1',
  task: over.id.split('/').pop()!,
  level: over.id.split('/').length - 1,
  title: null,
  status: 'MERGED',
  model: 'sonnet:high',
  attempts: 1,
  has_diff: true,
  ...over,
})

const grid = () => screen.getByLabelText('Tasks', { selector: 'table' })
const row = (id: string) => grid().querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)
const rowIds = () => [...grid().querySelectorAll<HTMLElement>('[data-row]')].map((r) => r.dataset.row)

describe('Tasks', () => {
  it("lists the run's tasks with where each is now and why it waits", async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    expect(screen.getByText('Reading the run.')).toBeInTheDocument()
    m.send('run:k1', threeTasks())
    const bank = screen.getByRole('group', { name: 'Which tasks' })
    expect(within(bank).getAllByRole('button').map((b) => b.textContent)).toEqual(['All 3', 'At work 1', 'Waiting 1', 'Done 1'])
    expect(rowIds()).toEqual(['token-model', 'tests', 'docs'])
    expect(row('tests')).toHaveTextContent('Thinks')
    expect(row('tests')).toHaveTextContent(/2\d+m/)
    expect(row('docs')).toHaveTextContent('Waits for tests')
    expect(row('token-model')).toHaveTextContent('Token table, hashing and expiry')
    expect(within(row('token-model')!).getByRole('img', { name: 'merged' })).toBeInTheDocument()
  })

  it('says of each task where it works, in a run of several repositories alone', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', threeTasks())
    expect(within(grid()).queryByRole('columnheader', { name: /Repository/ })).toBeNull()
    m.send('run:k1', { ...threeTasks(), ...inTwo(), tasks: [task({ id: 'page', repo: 'web' }), task({ id: 'codes', repo: 'api' })] })
    await waitFor(() => expect(row('codes')).toHaveTextContent('api'))
    expect(row('page')).toHaveTextContent('web')
  })

  it('leaves out a title that only says the name of its task again', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', runDetail({ tasks: [task({ id: 'csv-reader', title: 'CSV reader' }), task({ id: 'docs', title: 'API docs' })] }))
    expect(row('csv-reader')).not.toHaveTextContent('CSV reader')
    expect(row('docs')).toHaveTextContent('API docs')
  })

  it('keeps the tasks of one state, and says when none is in it any more', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', threeTasks())
    await userEvent.click(screen.getByRole('button', { name: 'At work 1' }))
    expect(rowIds()).toEqual(['tests'])
    m.event('run:k1', { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/1/status', value: 'MERGED' }, { op: 'replace', path: '/tasks/1/now', value: null }] })
    expect(screen.getByText('No task is in this state now')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show all of them' }))
    expect(rowIds()).toEqual(['token-model', 'tests', 'docs'])
  })

  it('keeps the key of a state that no task is in for a moment, until all are done', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', threeTasks())
    const keys = () => within(screen.getByRole('group', { name: 'Which tasks' })).getAllByRole('button').map((key) => key.textContent)
    m.event('run:k1', { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/1/status', value: 'MERGED' }, { op: 'replace', path: '/tasks/1/now', value: null }] })
    expect(keys()).toEqual(['All 3', 'At work 0', 'Waiting 1', 'Done 2'])
    m.event('run:k1', { seq: 3, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/2/status', value: 'MERGED' }, { op: 'replace', path: '/tasks/2/waiting', value: null }] })
    expect(screen.queryByRole('group', { name: 'Which tasks' })).toBeNull()
    expect(screen.getByText('3 tasks')).toBeInTheDocument()
  })

  it('stands the tasks under what their planner calls their groups, which fold', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const detail = threeTasks()
    const groups = [
      { id: 'login', title: 'Who may come in', goal: 'A token opens the door.', members: ['tests', 'token-model'], review: 'task' },
      { id: 'words', title: null, goal: null, members: ['docs'], review: 'task' },
    ]
    m.send('run:k1', { ...detail, groups, tasks: detail.tasks.map((t) => ({ ...t, group: t.id === 'docs' ? 'words' : 'login' })) })
    const heads = () => [...grid().querySelectorAll('[data-group]')].map((head) => head.textContent)
    expect(heads()).toEqual(['Who may come in 21 at work1 done', 'words 1'])
    expect(screen.getByText('Who may come in')).toHaveAttribute('title', 'A token opens the door.')
    expect(rowIds()).toEqual(['token-model', 'tests', 'docs'])
    await userEvent.click(screen.getByRole('button', { name: /Who may come in/ }))
    expect(rowIds()).toEqual(['docs'])
    // One review for all of its tasks that waits for you is said on the group.
    m.send('run:k1', { ...detail, groups: [groups[0], { ...groups[1], review: 'group', status: 'NEEDS_DECISION' }], tasks: detail.tasks.map((t) => ({ ...t, group: t.id === 'docs' ? 'words' : 'login' })) })
    expect(heads()[1]).toBe('words 1needs your decision')
  })

  it('counts the tasks of a run that has them all in one state, with nothing to choose', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', runDetail({ tasks: [task(), task({ id: 'docs' })] }))
    expect(screen.getByText('2 tasks')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Which tasks' })).toBeNull()
  })

  it('sorts by where tasks are now: running, then waiting, then the rest', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', threeTasks())
    await userEvent.click(screen.getByRole('button', { name: 'State' }))
    expect(rowIds()).toEqual(['tests', 'docs', 'token-model'])
  })

  it("shows each task's summary sentence while Summaries is on, and its title when off", async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const detail = threeTasks()
    detail.tasks[0] = task({ summary: { text: 'Adds a token table.', sentence: 'Tokens are stored hashed, with an expiry.', model: null, generated_at: 1, stale: false, error: null } })
    m.send('run:k1', detail)
    expect(row('token-model')).toHaveTextContent('Tokens are stored hashed, with an expiry.')
    await userEvent.click(screen.getByRole('button', { name: 'Summaries', pressed: true }))
    expect(row('token-model')).toHaveTextContent('Token table, hashing and expiry')
    expect(m.saved.get('tasks.summaries')).toBe(false)
  })

  it('opens a split task into its subtasks, through every level', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const detail = threeTasks()
    detail.tasks[1] = {
      ...detail.tasks[1],
      decomposition: {
        decision: 'split',
        reason: null,
        by: 'planner',
        sub: { key: 'sub1', run_id: null, path: '/runs/sub1' },
        nodes: [
          node({ id: 'tests/unit', parent: 'tests', title: 'Unit tests' }),
          node({ id: 'tests/e2e', parent: 'tests', title: 'End-to-end tests', status: 'RUNNING' }),
          node({ id: 'tests/unit/hashing', parent: 'tests/unit', title: 'Hashing' }),
        ],
      },
    }
    m.send('run:k1', detail)
    expect(grid()).toHaveAttribute('role', 'treegrid')
    await userEvent.click(within(row('tests')!).getByRole('button', { name: 'Show its parts' }))
    expect(rowIds()).toEqual(['token-model', 'tests', 'tests/unit', 'tests/e2e', 'docs'])
    expect(row('tests/unit')).toHaveAttribute('aria-level', '2')
    expect(row('tests/e2e')).toHaveTextContent('End-to-end tests')
    await userEvent.click(within(row('tests/unit')!).getByRole('button', { name: 'Show its parts' }))
    expect(row('tests/unit/hashing')).toHaveAttribute('aria-level', '3')
    expect(row('tests/unit/hashing')).toHaveTextContent('hashing')
  })

  it('picks a task, and opens its details with Enter', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const openPanel = vi.spyOn(m.store, 'openPanel')
    m.send('run:k1', threeTasks())
    await userEvent.click(within(row('docs')!).getByText('Docs for the login route'))
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'docs' })
    grid().focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(m.store.selection.get().task).toBe('tests')
    await userEvent.keyboard('{Enter}')
    expect(openPanel).toHaveBeenCalledWith('task-controls')
  })

  it("opens the picked task's session", async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const openPanel = vi.spyOn(m.store, 'openPanel')
    m.send('run:k1', threeTasks())
    expect(screen.getByRole('button', { name: 'Session' })).toBeDisabled()
    await userEvent.click(within(row('tests')!).getByText('tests'))
    await userEvent.click(screen.getByRole('button', { name: 'Session' }))
    expect(openPanel).toHaveBeenCalledWith('session')
  })

  it('keeps the selection, the scroll and the rows that did not change across a live update', async () => {
    const m = await renderPanel(<TasksPanel />, { values: { selection: { run: 'k1', task: 'docs' } } })
    m.send('run:k1', threeTasks())
    const scroller = grid().parentElement!
    scroller.scrollTop = 80
    const untouched = row('token-model')
    expect(row('docs')).toHaveAttribute('aria-selected', 'true')
    m.event('run:k1', {
      seq: 2,
      at: Date.now(),
      ops: [
        { op: 'replace', path: '/tasks/1/status', value: 'MERGED' },
        { op: 'replace', path: '/tasks/1/now', value: null },
        { op: 'replace', path: '/tasks/2/waiting', value: null },
        { op: 'replace', path: '/tasks/2/status', value: 'RUNNING' },
      ],
    })
    expect(row('tests')).toHaveTextContent('Merged')
    expect(row('docs')).toHaveTextContent('Running')
    expect(row('docs')).toHaveAttribute('aria-selected', 'true')
    expect(scroller.scrollTop).toBe(80)
    expect(row('token-model')).toBe(untouched)
  })

  it('has a column for tries and for findings only when a task has some to tell', async () => {
    const heads = () => within(grid()).getAllByRole('columnheader').map((head) => head.textContent)
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', runDetail({ tasks: [task({ attempts_total: 1, findings: null }), task({ id: 'docs', attempts_total: 1, findings: null })] }))
    expect(heads()).toEqual(['Task', 'State', 'Dwarf', 'Time'])
    m.event('run:k1', { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/1/attempts_total', value: 2 }] })
    expect(heads()).toEqual(['Task', 'State', 'Dwarf', 'Tries', 'Time'])
    expect(row('docs')).toHaveTextContent(/2/)
  })

  const found = (P1: number, P2: number, P3: number, bare = 0) => ({ P0: 0, P1, P2, P3, unlabelled: bare, plausible: 0, confirmed: P1 + P2 + P3 + bare, worst: P1 ? ('P1' as const) : null })

  it('puts one finding of a severity before any number of the next, and shows one without a severity', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    const one = (id: string, findings: ReturnType<typeof found> | null) => task({ id, trail: [], findings })
    m.send('run:k1', runDetail({ tasks: [one('a', null), one('b', found(0, 12, 0)), one('c', found(1, 0, 0)), one('d', found(0, 0, 0, 1)), one('e', found(0, 0, 14))] }))
    await userEvent.click(screen.getByRole('button', { name: 'Findings' }))
    expect(rowIds()).toEqual(['c', 'b', 'e', 'd', 'a'])
    expect(within(row('d')!).getByTitle('Its reviewer gave no severity')).toBeInTheDocument()
  })

  it('gives the findings the room of the task that has the most, so that no number is cut', async () => {
    const room = () => {
      const at = within(grid()).getAllByRole('columnheader').findIndex((head) => head.textContent === 'Findings')
      return Number.parseFloat(grid().querySelectorAll('col')[at].style.width)
    }
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', runDetail({ tasks: [task({ trail: [], findings: found(5, 0, 0) }), task({ id: 'docs', trail: [], findings: null })] }))
    expect(room()).toBe(96)
    // Two badges of 30 px and their digits of 7.8, 2 px before each and 4 between the two, 10 at both edges of the cell: 104.
    m.event('run:k1', { seq: 2, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/1/findings', value: found(5, 9, 0) }] })
    expect(room()).toBeGreaterThanOrEqual(104)
    // With three and five digits it is 163.
    m.event('run:k1', { seq: 3, at: Date.now(), ops: [{ op: 'replace', path: '/tasks/1/findings', value: found(12, 4, 10) }] })
    expect(row('docs')).toHaveTextContent('P112')
    expect(room()).toBeGreaterThanOrEqual(163)
    expect(room()).toBeLessThan(175)
  })

  it('says why it has no rows', async () => {
    const m = await renderPanel(<TasksPanel />, { values: PICKED })
    m.send('run:k1', runDetail({ tasks: [], waves: [] }))
    expect(screen.getByText('No tasks yet')).toBeInTheDocument()
    m.event('run:k1', { seq: 9, at: Date.now(), error: 'forge-ui answered 500' })
    expect(screen.getByText('forge could not read the run: forge-ui answered 500.')).toBeInTheDocument()
  })
})
