// What comes next on the run page: the sentence, the keys and what each one asks for.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reviewersOf } from '@/lib/acts'
import type { CommandState } from '@/lib/commands'
import type { RunDetail, Task } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail, task } from '@/test/runs'
import { RunNext } from './run-next'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const merged = (id: string, over: Partial<Task> = {}) => task({ id, status: 'MERGED', ...over })
const done = (over: Partial<RunDetail> = {}) => runDetail({ tasks: [merged('prices'), merged('cart')], counts: { MERGED: 2 }, task_count: 2, verification_status: 'PASS', ...over })
const LANDING = { run: 'k1', gone: false, branch: 'main', has: false, dirty: null, change: { files: 3, added: 40, removed: 2 } }

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function next(run: RunDetail, landing: unknown = LANDING, routes: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(<RunNext runKey="k1" expected={!run.at_work} />, {
    routes: {
      '/api/runs/k1/landing': landing,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'x' }), state: 'running' },
      ...routes,
    },
  })
  h.send('run:k1', run)
  return { h, bodies }
}
const place = () => screen.queryByRole('region', { name: 'What comes next' })
const key = (name: string | RegExp) => screen.findByRole('button', { name })

describe('what comes next, on the run page', () => {
  it('is not there while the run simply works', async () => {
    await next(runDetail({ at_work: { command: 'run', at: 1 }, scheduler: { live: true, drained: false, stopping: null, max_parallel: 4, pauses: [] } }))
    expect(place()).toBeNull()
  })

  it('takes a finished run into the branch that is checked out', async () => {
    const { bodies } = await next(done())
    expect(await screen.findByText('All 2 tasks are in and the checks pass.')).toBeInTheDocument()
    await userEvent.click(await key('Take it into main'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Take this run into main?')).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1' })
    // The whole of it may be reviewed first, on its way in.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /reviewed as a whole first/ }))
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1', final_review: 'sol:high' }))
  })

  it('keeps its room until git has said where the work goes, and says it all at once', async () => {
    let tell = (_: unknown) => {}
    const told = new Promise((resolve) => (tell = resolve))
    await next(done(), LANDING, { 'GET /api/runs/k1/landing': () => told })
    expect(place()).toBeNull()
    expect(document.querySelector('[data-slot=next-to-come]')).toBeInTheDocument()
    await act(async () => tell(LANDING))
    expect(await key('Take it into main')).toBeInTheDocument()
    expect(document.querySelector('[data-slot=next-to-come]')).toBeNull()
  })

  it('says what to do first when the branch cannot take it', async () => {
    await next(done(), { ...LANDING, dirty: { paths: ['README.md'], total: 1 } })
    expect(await screen.findByText(/Commit or stash your own changes first: README.md/)).toBeInTheDocument()
    expect(await key('Take it into main')).toBeDisabled()
  })

  it('says that a run is in its branch, and offers no way in then', async () => {
    await next(done(), { ...LANDING, has: true })
    expect(await screen.findByText('All 2 tasks are in main.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Take it/ })).toBeNull()
  })

  it('opens a terminal with the merge typed, when the branch changed the same lines', async () => {
    const at = Date.now() / 1000 - 120
    const clash = { name: 'integrate-1', at, ended: at, state: 'conflict', branch: 'main', commit: null, conflicts: ['src/cart.py'] }
    const asked: unknown[] = []
    await next(done({ integration: { base: null, accepted: null, integrations: [clash] } }), LANDING, {
      'POST /app/terminals': (body: unknown) => {
        asked.push(body)
        return { id: 't1', title: 'Merge by hand', command: ['sh'], dir: '/r', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0 }
      },
    })
    await waitFor(() => expect(place()).toHaveTextContent('main and this run changed the same lines.tried 2 min ago'))
    expect(place()).toHaveTextContent('In src/cart.py.')
    await userEvent.click(await key('Open a terminal'))
    await waitFor(() => expect(asked).toEqual([{ dir: runDetail().repo, typed: `git merge forge/${runDetail().run_id}-integration`, title: 'Merge by hand' }]))
    expect(await key('Take it into main')).toBeEnabled()
  })

  it('has the whole run reviewed by the model you pick', async () => {
    const { bodies } = await next(done({ models: ['sonnet:high', 'opus:high'] }))
    await userEvent.click(await key('Review it as a whole'))
    const dialog = await screen.findByRole('alertdialog')
    expect(bodies.at(-1)).toEqual({ kind: 'run.review', plan: 'k1', qa: 'sol:high' })
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Reviewer' }), 'opus:high')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'run.review', plan: 'k1', qa: 'opus:high' }))
  })

  it('answers a question in place, and says so until the run has it', async () => {
    const asks = runDetail({ tasks: [task({ id: 'cart', status: 'NEEDS_INPUT', merged_at: null, needs_input: 'Which one?' })], counts: { NEEDS_INPUT: 1 }, task_count: 1 })
    const { h, bodies } = await next(asks)
    expect(within(place()!).getByText('Which one?')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your answer to cart' }), 'The first')
    await userEvent.click(await key('Send'))
    const dialog = await screen.findByRole('alertdialog')
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Send' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'control.answer' }), state: 'done', exit: 0 })
    expect(await screen.findByText('cart has your answer.')).toBeInTheDocument()
    expect(bodies.at(-1)).toMatchObject({ kind: 'control.answer', text: 'The first', go_on: true })
  })

  it('shows what failed, and the task that did', async () => {
    const { h } = await next(done({ verification_status: 'FAIL' }))
    const open = vi.spyOn(h.store, 'openRun')
    await userEvent.click(await key('See what failed'))
    expect(open).toHaveBeenCalledWith('k1', 'verification')
    const openTask = vi.spyOn(h.store, 'openTask')
    h.send('run:k1', runDetail({ tasks: [task({ id: 'cart', status: 'FAIL', merged_at: null })], counts: { FAIL: 1 }, task_count: 1 }))
    await userEvent.click(await key('See cart'))
    expect(openTask).toHaveBeenCalledWith('k1', 'cart')
  })
})

describe('reviewersOf', () => {
  it("is the plan's final reviewer, then the reviewers of its hardest tasks, then its other models", () => {
    const run = done({ tasks: [merged('a', { difficulty: 'low', qa: 'luna:medium' }), merged('b', { difficulty: 'high', qa: 'opus:high' })], models: ['luna:medium', 'sonnet:high'] })
    expect(reviewersOf(run)).toEqual(['opus:high', 'luna:medium', 'sonnet:high'])
    expect(reviewersOf({ ...run, settings: { ...run.settings, final_qa: 'sol:xhigh' } })[0]).toBe('sol:xhigh')
  })
})
