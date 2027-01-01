// What comes next on the run page: the sentence, the keys and what each one asks for.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reviewersOf } from '@/lib/acts'
import type { CommandState } from '@/lib/commands'
import type { RunDetail, Task } from '@/lib/forge'
import { RAN } from '@/lib/fresh'
import { draftNow } from '@/lib/plans'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { finding, merged as pictures, runDetail, runSummary, shot, soloRun, task, taskDetail } from '@/test/runs'
import { RunLooksViewer } from './looks'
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
  const ui = (
    <>
      <RunNext runKey="k1" expected={!run.at_work} />
      <RunLooksViewer />
    </>
  )
  const h = await renderPanel(ui, {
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

  it('says once which task asks: a question has its name under it, a decision has it in its title', async () => {
    const waits = task({ id: 'receipt', status: 'PENDING', deps: ['cart'] })
    const asks = (over: Partial<Task>) => runDetail({ tasks: [merged('prices'), task({ id: 'cart', ...over }), waits], task_count: 3 })
    await next(asks({ status: 'NEEDS_DECISION', attempts_total: 8, attempt_cap: 8, decision: { reasons: ['cap'], text: null } }))
    expect(within(place()!).getByText('cart used all of its 8 tries')).toBeInTheDocument()
    expect(within(place()!).getByText('receipt waits for it.')).toBeInTheDocument()
    expect(within(place()!).queryByText(/waits for your decision/)).toBeNull()
    cleanup()
    await next(asks({ status: 'NEEDS_INPUT', needs_input: 'Round down?' }))
    expect(within(place()!).getByText('cart has a question. receipt waits for it.')).toBeInTheDocument()
  })

  it('says that a pre-commit hook of the repository does not run on it', async () => {
    for (const [hooks, said] of [[['pre-commit', 'commit-msg'], true], [['commit-msg'], false], [undefined, false]] as const) {
      await next(done(), { ...LANDING, hooks })
      await userEvent.click(await key('Take it into main'))
      expect(!!within(await screen.findByRole('alertdialog')).queryByText(/The repository's pre-commit hook does not run on it\.$/)).toBe(said)
      cleanup()
    }
  })

  it('takes a finished run into the branch that is checked out', async () => {
    const { bodies } = await next(done())
    expect(await screen.findByText('Both tasks are in and the checks pass.')).toBeInTheDocument()
    await userEvent.click(await key('Take it into main'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Take this run into main?')).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1' })
    // The whole of it may be reviewed first, on its way in.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /reviewed as a whole first/ }))
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1', final_review: 'sol:high' }))
  })

  it('shows the pictures of its pages over the page', async () => {
    const run = done({ tasks: [merged('prices'), merged('cart', { screens: { images: 1, taking: null, at: 1 } })] })
    const { h } = await next(run, LANDING, { '/api/runs/k1/tasks/cart': taskDetail({ screenshots: pictures([shot('1-cart.png', { title: 'The cart' })]) }) })
    await userEvent.click(await key('See how it looks'))
    h.send('run:k1', run)
    expect(await screen.findByRole('dialog', { name: 'The cart' })).toHaveTextContent('With cart merged.')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says what stands out on its pages, once it has read their pictures', async () => {
    const covered = 'A click on "Pay" does not reach it.'
    const noted = (notes: string[]) => ({ '/api/runs/k1/tasks/cart': taskDetail({ screenshots: pictures([{ ...shot('1-cart.png', { title: 'The cart' }), notes }]) }) })
    const run = (notes?: number) => done({ tasks: [merged('prices'), merged('cart', { screens: { images: 1, taking: null, at: 1, notes: notes ? [covered] : [] } })] })
    const { h } = await next(run(1), LANDING, noted([covered]))
    h.send('run:k1', run(1))
    expect(await screen.findByText(`One thing stands out on its pages: ${covered}`, { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take it into main' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'See how it looks' })).toBeInTheDocument()
    cleanup()
    // Nothing is asked for where nothing stands out, or where the run is in main.
    for (const [shown, landing] of [[run(), LANDING], [run(1), { ...LANDING, has: true }]] as const) {
      const { h } = await next(shown, landing, noted([covered]))
      h.send('run:k1', shown)
      expect(await key('See how it looks')).toBeInTheDocument()
      expect(h.fetch.mock.calls.filter(([path]) => path.includes('/tasks/cart'))).toEqual([])
      expect(screen.queryByText(/stands out/)).toBeNull()
      cleanup()
    }
  })

  it('promises no checks on the way in where the project has none', async () => {
    for (const [verification_status, said] of [['PASS', 'runs the checks on both together. main moves only when they pass.'], ['UNVERIFIED', 'main moves once that went well. The project has no checks to run on the two.']] as const) {
      await next(done({ verification_status }))
      await userEvent.click(await key('Take it into main'))
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(said)
      cleanup()
    }
  })

  it('offers the review on the way in as long as none has settled anything', async () => {
    const reviewed = (verdict: string) => done({ final_review: { verdict, published: true } as RunDetail['final_review'] })
    for (const [verdict, offered] of [['ACCEPTED', false], ['UNKNOWN', true]] as const) {
      await next(reviewed(verdict))
      await userEvent.click(await key('Take it into main'))
      expect(!!within(await screen.findByRole('alertdialog')).queryByRole('checkbox', { name: /reviewed as a whole first/ })).toBe(offered)
      cleanup()
    }
  })

  // forge reviews such a run on its way in without being asked, so the box has to say so, and to be a way out of it.
  it('has the review that the run’s profile asks for ticked, and takes the run in without it when it is not', async () => {
    const run = (over: Partial<RunDetail>) => {
      const one = done(over)
      return { ...one, settings: { ...one.settings, profile: { name: 'strict', level: 'user', overridden: [], final_reviewer: 'opus:high' } } }
    }
    const reviewed = (verdict: string) => ({ final_review: { verdict, published: true } as RunDetail['final_review'] })
    for (const [over, name, hint] of [
      [{}, 'Have it reviewed as a whole first', 'opus:high reads all of it. Changes it asks for keep the run out.'],
      [reviewed('PASS'), 'Have it reviewed again first', 'opus:high reads all of it again. Changes it asks for keep the run out.'],
      [reviewed('FAIL'), 'Have it reviewed again first', 'opus:high reads all of it again. Without the tick the run goes in as it is.'],
    ] as const) {
      const { bodies } = await next(run(over))
      await userEvent.click(await key('Take it into main'))
      const dialog = await screen.findByRole('alertdialog')
      const box = within(dialog).getByRole('checkbox', { name: new RegExp(name) })
      expect(box).toBeChecked()
      expect(dialog).toHaveTextContent(`The run's profile asks for this: ${hint}`)
      expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1' })
      await userEvent.click(box)
      await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'run.integrate', plan: 'k1', no_final_review: true }))
      cleanup()
    }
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

  it('keeps the line for what git says as a run ends before your eyes', async () => {
    let tell = (_: unknown) => {}
    const told = new Promise((resolve) => (tell = resolve))
    const { h } = await next(done({ verification_status: null, at_work: { command: 'verify', at: 1 } }), LANDING, { 'GET /api/runs/k1/landing': () => told })
    const lines = () => [...place()!.querySelectorAll('p')].map((line) => line.textContent)
    expect(lines()).toEqual([expect.stringContaining('The checks run on the whole run.')])
    h.send('run:k1', done())
    await waitFor(() => expect(lines()).toEqual(['Both tasks are in and the checks pass.', '\u00a0']))
    expect(screen.queryByRole('button', { name: /Take it/ })).toBeNull() // it names the branch
    await act(async () => tell(LANDING))
    await waitFor(() => expect(lines()).toEqual(['Both tasks are in and the checks pass.', expect.stringContaining('3 files')]))
    expect(await key('Take it into main')).toBeInTheDocument()
  })

  it('says what to do first when the branch cannot take it', async () => {
    await next(done(), { ...LANDING, dirty: { paths: ['README.md'], total: 1 } })
    expect(await screen.findByText(/Commit or stash your own changes first: README.md/)).toBeInTheDocument()
    expect(await key('Take it into main')).toBeDisabled()
  })

  it('says that a run is in its branch, and offers no way in then', async () => {
    await next(done(), { ...LANDING, has: true })
    expect(await screen.findByText('Both tasks are in main.')).toBeInTheDocument()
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

  it('opens a terminal with the line that brings your branch up to date, when the server has the run already', async () => {
    const asked: unknown[] = []
    const remote = { branch: 'origin/main', behind: 3, ahead: 0 }
    await next(done(), { ...LANDING, remote }, {
      'POST /app/terminals': (body: unknown) => {
        asked.push(body)
        return { id: 't1', title: 'Bring main up to date', dir: '/work', command: [], opener: 'you', harness: '', cols: 80, rows: 24, pid: 1, started: 1, exit: null, ended: null }
      },
    })
    expect(await screen.findByText('Both tasks are in origin/main.')).toBeInTheDocument()
    expect(place()).toHaveTextContent('Your own main does not have them yet.')
    expect(screen.queryByRole('button', { name: /^Take it/ })).toBeNull()
    await userEvent.click(await key('Bring main up to date'))
    await waitFor(() => expect(asked).toEqual([{ dir: runDetail().repo, typed: 'git pull', title: 'Bring main up to date' }]))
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

  it('takes one that asks whether there is anything to do as done, with no answer', async () => {
    const asks = (over: object) => runDetail({ tasks: [task({ id: 'cart', status: 'NEEDS_INPUT', merged_at: null, needs_input: 'It rounds once already. Anything else?', ...over })], counts: { NEEDS_INPUT: 1 }, task_count: 1 })
    const { h, bodies } = await next(asks({ stopped: { why: 'empty', said: null } }))
    await userEvent.click(await key('Take it as done'))
    expect(await screen.findByRole('alertdialog', { name: 'Take cart as done?' })).toBeInTheDocument()
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'control.accept', run: 'k1', task: 'cart', reason: 'The work is in the code already', go_on: true }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    // One that left work beside its question is not done by saying so.
    h.send('run:k1', asks({}))
    await waitFor(() => expect(within(place()!).queryByRole('button', { name: 'Take it as done' })).toBeNull())
  })

  it('asks which task puts right what one review for several found, and tries it again', async () => {
    const waits = (id: string) => task({ id, status: 'IMPLEMENTED', merged_at: null })
    const group = { id: 'w1', title: 'The cart', goal: null, members: ['prices', 'cart', 'receipt'], review: 'group', status: 'NEEDS_DECISION', merged: false, implicated: ['receipt'], decision: 'reasons: ambiguous', asks: [finding({ summary: '- [P1][CONFIRMED] src/a.py:4 — rounded twice' })] }
    const run = runDetail({ tasks: [waits('prices'), waits('cart'), waits('receipt')], counts: { IMPLEMENTED: 3 }, task_count: 3, groups: [group] })
    const { h, bodies } = await next(run)
    await userEvent.click(await key('Say who fixes it'))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('The task you pick gets another try with what was found, and so does receipt.')
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Task' }), 'cart')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'group.retry', run: 'k1', group: 'w1', tasks: ['cart'], retry: ['cart', 'receipt'], go_on: true }))
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Task' }), 'All of them')
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ tasks: ['prices', 'cart', 'receipt'], retry: ['prices', 'cart', 'receipt'] }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    // A run at work tries them again by itself.
    h.send('run:k1', { ...run, at_work: { command: 'run', at: 1 }, scheduler: { live: true, drained: false, stopping: null, max_parallel: 4, pauses: [] } })
    await userEvent.click(await key('Say who fixes it'))
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'group.retry', run: 'k1', group: 'w1', tasks: ['prices'] }))
  })

  it('gives each task a review of its own where one cannot read them together', async () => {
    const waits = (id: string) => task({ id, status: 'IMPLEMENTED', merged_at: null })
    const group = { id: 'w1', title: 'The cart', goal: null, members: ['prices', 'cart'], review: 'group', status: 'CONFLICT', merged: false }
    const { bodies } = await next(runDetail({ tasks: [waits('prices'), waits('cart')], counts: { IMPLEMENTED: 2 }, task_count: 2, groups: [group] }))
    await userEvent.click(await key('Review each alone'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Review each task of “The cart” alone?' })
    expect(dialog).toHaveTextContent('The run goes on with a review for each, and each goes in once its own passes. Where two changed the same lines, the second waits')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'group.alone', run: 'k1', group: 'w1', go_on: true }))
  })

  it('stops the checks of a run for what goes on from there, or by themselves', async () => {
    const failed = task({ id: 'cart', status: 'FAIL', merged_at: null, trail: [{ attempt: 1, dwarf: null, verdict: 'FAIL', findings: null, worst: null, reason: '', executions: [] }] })
    const run = done({
      tasks: [merged('prices'), failed],
      counts: { MERGED: 1, FAIL: 1 },
      at_work: { command: 'run', at: 1 },
      verification_status: null,
      verification: { ...runDetail().verification!, state: 'running' },
    })
    const { bodies } = await next(run)
    await userEvent.click(await key('Try again'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText(/Then the run goes on\. The checks that run now stop, and run again at the end\.$/)).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'run.resume', plan: 'k1', retry: ['cart'], stop_checks: true })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(await key('Stop the checks'))
    expect(await screen.findByText('Stop the checks?')).toBeInTheDocument()
    expect(bodies.at(-1)).toEqual({ kind: 'control.stop', run: 'k1', now: true })
  })

  it('takes tasks that had nothing to change as done, all at once', async () => {
    const empty = (id: string) => task({ id, status: 'FAIL', merged_at: null, attempts_total: 1, attempt: 1, stopped: { why: 'empty', said: 'It is there already.' } })
    const run = runDetail({ tasks: [empty('prices'), empty('cart'), empty('coupons')], counts: { FAIL: 3 }, task_count: 3 })
    const { h, bodies } = await next(run)
    expect(await screen.findByText('prices, cart and coupons ended without changing anything.')).toBeInTheDocument()
    await userEvent.click(await key('Take them as done'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Take prices, cart and coupons as done?' })
    expect(dialog).toHaveTextContent('You say that their work is in the code already. forge merges them with no change of their own, and the run goes on.')
    expect(bodies).toEqual([{ kind: 'control.accept', run: 'k1', tasks: ['prices', 'cart', 'coupons'], reason: 'The work is in the code already', go_on: true }])
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    // Another session drives the run: going on from here is yours to say.
    const now = Date.now() / 1000
    h.send('run:k1', { ...run, handoff: { driver: { harness: 'claude', session: null, since: now - 900, last_seen: now - 120, stale: false }, notes: [], notes_total: 0 } })
    await userEvent.click(await key('Take them as done'))
    const other = await screen.findByRole('alertdialog')
    expect(other).toHaveTextContent('forge merges them with no change of their own.')
    expect(bodies.at(-1)).not.toHaveProperty('go_on')
    await userEvent.click(within(other).getByRole('checkbox', { name: /Go on with the run from here/ }))
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ kind: 'control.accept', tasks: ['prices', 'cart', 'coupons'], go_on: true, take_over: true }))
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

describe('going on from a finished run', () => {
  const checks = { status: 'FAIL', command: 'npm test', state: 'done', mode: 'single', log_tail: 'AssertionError: 1900 != 1899' }
  const review = { name: 'final-review-5-1', at: 5, verdict: 'FAIL', published: true, findings: { total: 1, confirmed: 1, worst: 'P1' } } as unknown as RunDetail['final_review']

  it('writes the goal of a fix from what the checks printed, on the work of the run', async () => {
    const { h, bodies } = await next(done({ goal: 'Carts that remember', verification_status: 'FAIL', verification: checks }))
    await userEvent.click(await key('Plan a fix'))
    await waitFor(() => expect(window.location.hash).toBe('#/new/describe'))
    const draft = draftNow(h.prefs)
    expect(draft).toMatchObject({ repo: runDetail().repo_root, after: { key: 'k1', title: 'Carts that remember' } })
    expect(draft.goal).toMatch(/^Make the checks pass after "Carts that remember"\n/)
    expect(draft.goal).toContain('AssertionError: 1900 != 1899')
    // Nothing is asked of forge before the goal was read.
    expect(bodies).toEqual([])
  })

  it('starts a fix where your branch and the run are together, when that is what fails', async () => {
    const tried = { name: 'integrate-9-1', at: Date.now() / 1000, ended: null, state: 'checks', branch: 'main', commit: '3c'.repeat(20), conflicts: [], checks }
    const { h } = await next(done({ goal: 'Carts that remember', verification_status: 'PASS', integration: { base: null, accepted: null, integrations: [tried] } }))
    expect(await screen.findByText('The checks fail on main and this run together.')).toBeInTheDocument()
    await userEvent.click(await key('Plan a fix'))
    await waitFor(() => expect(draftNow(h.prefs)).toMatchObject({ after: { key: 'k1', title: 'Carts that remember', at: '3c'.repeat(20) } }))
    expect(draftNow(h.prefs).goal).toMatch(/^Make the checks pass with "Carts that remember" in main\n/)
    expect(draftNow(h.prefs).goal).toContain('AssertionError: 1900 != 1899')
  })

  it('has the findings of the final review in the goal, and shows them on their own', async () => {
    const text = '- [P1][CONFIRMED] src/cart.py:12 — Totals are rounded twice'
    const found = { findings: [finding({ severity: 'P1', location: 'src/cart.py:12', summary: text, text, facts: null })] }
    const { h } = await next(done({ final_review: review }), LANDING, { '/api/runs/k1/final-reviews/final-review-5-1': found })
    const open = vi.spyOn(h.store, 'openRun')
    await userEvent.click(await key('See its findings'))
    expect(open).toHaveBeenCalledWith('k1', 'changes')
    await userEvent.click(await key('Plan a fix'))
    await waitFor(() => expect(draftNow(h.prefs).goal).toContain('- **P1** in `src/cart.py:12`: Totals are rounded twice'))
  })

  it('leaves the goal of a follow-up to you', async () => {
    const { h } = await next(done())
    await userEvent.click(await key('Plan a follow-up'))
    await waitFor(() => expect(draftNow(h.prefs)).toMatchObject({ goal: '', after: { key: 'k1' } }))
  })

  it('plans the next stage of its goal once you said so', async () => {
    const { h, bodies } = await next(done({ later: { stages: [{ title: 'Orders from a cart', goal: '' }, { title: 'Receipts', goal: '' }], stage: null } }))
    expect(await screen.findByText(/^This is stage 1 of 3 of its goal\. Next: Orders from a cart\./)).toBeInTheDocument()
    await userEvent.click(await key('Plan the next stage'))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Plan the next stage?')).toBeInTheDocument()
    expect(dialog).toHaveTextContent('“Orders from a cart”: forge calls the planner alone')
    expect(bodies).toEqual([{ kind: 'run.next', plan: 'k1' }])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Plan it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'run.next' }), state: 'done', exit: 0, plan: 'k2' })
    await waitFor(() => expect(window.location.hash).toBe('#/new/plan?plan=k2'))
  })

  it('leads to the run that goes on from it, and says what taking it in brings', async () => {
    const run = done({ goal: 'Carts that remember', after: { key: 'k0', run_id: null, path: '/plans/k0' } })
    const { h } = await next(run)
    const before = runSummary({ key: 'k0', goal: 'Prices in cents', counts: { MERGED: 1 }, task_count: 1, verification_status: 'FAIL' })
    h.send('runs', { runs: [run, before] })
    expect(await screen.findByText(/Taking it in brings “Prices in cents” too\.$/)).toBeInTheDocument()
    h.send('runs', { runs: [run, before, runSummary({ key: 'k2', goal: 'Refunds', after: { key: 'k1', run_id: null, path: '/plans/k1' }, counts: { RUNNING: 1 }, task_count: 1, created: 9 })] })
    expect(await screen.findByText('“Refunds” goes on from here: it is at work.')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openRun')
    await userEvent.click(await key('Open that run'))
    expect(open).toHaveBeenCalledWith('k2')
  })

  it('has no key to the page that is shown', async () => {
    const { h } = await next(done({ verification_status: 'FAIL', verification: checks }))
    expect(await key('See what failed')).toBeInTheDocument()
    act(() => h.store.openRun('k1', 'verification'))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'See what failed' })).toBeNull())
    expect(await key('Plan a fix')).toBeInTheDocument()
  })
})

describe('a run whose harness lost its account', () => {
  it('opens a terminal with the command that signs you in, typed and not run', async () => {
    const asked: unknown[] = []
    const infra = { cause: 'auth', harness: 'codex', model: 'gpt-6.2-sol', reset_at: null, detail: null, needs_you: true, hint: 'log in to codex again' }
    const { bodies } = await next(runDetail({ tasks: [task({ id: 'cart', status: 'INFRA', merged_at: null, infra })], counts: { INFRA: 1 }, task_count: 1 }), LANDING, {
      'POST /app/terminals': (body: unknown) => {
        asked.push(body)
        return { id: 't1', title: 'Sign in to Codex', command: ['sh'], dir: '/r', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0 }
      },
    })
    expect(await screen.findByText('Codex is not signed in.')).toBeInTheDocument()
    expect(await key('Go on')).toBeInTheDocument()
    await userEvent.click(await key('Sign in to Codex'))
    await waitFor(() => expect(asked).toEqual([{ dir: runDetail().repo, typed: 'codex login', title: 'Sign in to Codex' }]))
    expect(bodies).toEqual([])
  })
})

describe('what comes next on a run of one task', () => {
  const CHANGE = { ...LANDING, dirty: { paths: ['shop/prices.py'], total: 1 }, others: 0, alone: true, change: { files: 1, added: 30, removed: 0 } }

  it('opens a terminal with the line typed that commits what it left in your files', async () => {
    const asked: unknown[] = []
    const { bodies } = await next(soloRun('PASS'), CHANGE, {
      'POST /app/terminals': (body: unknown) => {
        asked.push(body)
        return { id: 't1', title: 'Commit', command: ['sh'], dir: '/r', opener: 'you', cols: 80, rows: 24, pid: 1, started: '', running: true, attached: 0 }
      },
    })
    expect(await screen.findByText('The change passed its review. It is in your files, not committed yet.')).toBeInTheDocument()
    expect(place()).toHaveTextContent('1 file, 30 lines added. A terminal opens with the line typed for you.')
    await userEvent.click(await key('Commit it'))
    await waitFor(() => expect(asked).toEqual([{ dir: runDetail().repo, typed: 'git add -A; git commit -m "A module that adds up prices"', title: 'Commit' }]))
    expect(bodies).toEqual([]) // forge itself commits nothing
  })

  it('sees the commit a moment after Enter in a terminal, not at its next look', async () => {
    let told: unknown = CHANGE
    await next(soloRun('PASS'), CHANGE, { 'GET /api/runs/k1/landing': () => told })
    await key('Commit it')
    told = { ...CHANGE, has: true, dirty: { paths: [], total: 0 } }
    const terminal = document.body.appendChild(document.createElement('div'))
    terminal.className = 'xterm'
    fireEvent.keyDown(terminal, { key: 'Enter' })
    expect(await screen.findByText('The change passed its review. It is in main.', undefined, { timeout: 3 * RAN })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Commit it' })).toBeNull()
    terminal.remove()
  })

  it('shows its change, which only its task has', async () => {
    const { h } = await next(soloRun('PASS'), CHANGE)
    const pick = vi.spyOn(h.store.selection, 'pickDiff')
    await userEvent.click(await key('See the changes'))
    expect(pick).toHaveBeenCalledWith({ run: 'k1', url: '/api/runs/k1/tasks/solo/diff', finding: null })
    await waitFor(() => expect(window.location.hash).toBe('#/runs/k1/changes'))
  })

  it('leads to all that its dwarf said, and has no key to it there', async () => {
    const { h } = await next(soloRun('NOCHANGES', { steps: [{}], task: { stopped: { why: 'empty', said: 'Which prices?' } } }), { ...CHANGE, dirty: { paths: [], total: 0 }, change: { files: 0, added: 0, removed: 0 } })
    const pick = vi.spyOn(h.store.selection, 'pickConvo')
    await userEvent.click(await key('Read all it said'))
    expect(pick).toHaveBeenCalledWith({ run: 'k1', task: 'solo', execution: 'dwarf-1', event: null })
    await waitFor(() => expect(window.location.hash).toContain('#/runs/k1/conversation'))
    expect(place()).toHaveTextContent('It said: “Which prices?”')
    expect(screen.queryByRole('button', { name: 'Read all it said' })).toBeNull()
  })

  it('is stopped while it works, and says what stays', async () => {
    const steps = [{ state: 'running', exit_code: null, ended: null } as const]
    const { bodies } = await next(soloRun('RUNNING', { steps, at_work: { command: 'solo', at: 1 } }), {})
    expect(await screen.findByText('Its dwarf works in your own files.')).toBeInTheDocument()
    await userEvent.click(await key('Stop it'))
    const dialog = await screen.findByRole('alertdialog', { name: 'Stop this run?' })
    expect(dialog).toHaveTextContent('It is cut off. What it changed so far stays in your files.')
    expect(bodies).toEqual([{ kind: 'control.stop', run: 'k1', now: true }])
  })
})

describe('reviewersOf', () => {
  it("is the plan's final reviewer, then the reviewers of its hardest tasks, then its other models", () => {
    const run = done({ tasks: [merged('a', { difficulty: 'low', qa: 'luna:medium' }), merged('b', { difficulty: 'high', qa: 'opus:high' })], models: ['luna:medium', 'sonnet:high'] })
    expect(reviewersOf(run)).toEqual(['opus:high', 'luna:medium', 'sonnet:high'])
    expect(reviewersOf({ ...run, settings: { ...run.settings, final_qa: 'sol:xhigh' } })[0]).toBe('sol:xhigh')
  })
})
