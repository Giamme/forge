// The palette's commands for the run and the task picked: what the run's page offers, in words that stand alone.
import { act, cleanup, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { RunDetail, Task } from '@/lib/forge'
import { useAskedLooks } from '@/lib/run-looks'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { partTask, runDetail, soloRun, splitTask, task } from '@/test/runs'
import { useRunCommands } from './palette-run'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const NAME = 'Carts that remember'
const LANDING = { run: 'k1', gone: false, branch: 'main', has: false, dirty: null, change: { files: 3, added: 40, removed: 2 } }
const LIVE = { live: true, drained: false, stopping: null, max_parallel: 4, pauses: [] }
const AT_WORK = { command: 'run', at: 1 }

// run is one whose tasks stand as said.
function run(tasks: Record<string, Partial<Task> & { status: string }>, over: Partial<RunDetail> = {}): RunDetail {
  const all = Object.entries(tasks).map(([id, one]) => task({ id, verdict: null, merged_at: null, ...one }))
  const counts: Record<string, number> = {}
  for (const { status } of all) counts[status] = (counts[status] ?? 0) + 1
  return runDetail({ goal: NAME, tasks: all, counts, task_count: all.length, verification_status: null, approval: undefined, at_work: undefined, ...over })
}
const done = (over: Partial<RunDetail> = {}) => run({ prices: { status: 'MERGED' }, cart: { status: 'MERGED' } }, { verification_status: 'PASS', ...over })

function Commands({ picked = null }: { picked?: string | null }) {
  return useRunCommands({ run: 'k1', task: picked }).map((item) => (
    <button key={item.id} type="button" onClick={() => item.act(false)} data-offered={item.offer !== undefined} data-meta={item.meta} data-also={item.also}>
      {[item.title, item.note?.text].filter(Boolean).join(' | ')}
    </button>
  ))
}

async function commands(one: RunDetail, { picked, landing = LANDING, at }: { picked?: string; landing?: unknown; at?: string } = {}) {
  const bodies: unknown[] = []
  const h = await renderPanel(<Commands picked={picked} />, {
    routes: {
      'GET /api/runs/k1/landing': landing,
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return { id: 'c1', kind: body.kind, run: 'k1', line: 'forge', copy: 'forge', state: 'prepared', output: [], prepared: 1, timeout: 120 }
      },
    },
  })
  if (at) act(() => h.store.go(at))
  h.send('run:k1', one)
  return { h, bodies }
}
const names = () => screen.queryAllByRole('button').map((key) => key.textContent)
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))

describe('what the palette can do with the run picked', () => {
  it('has a finished run taken in, reviewed or gone on from, by the words of the dialogs', async () => {
    const { bodies } = await commands(done())
    await waitFor(() => expect(names()).toEqual(['Take this run into main', 'Have the whole run reviewed', 'Plan a follow-up']))
    const take = screen.getByRole('button', { name: 'Take this run into main' })
    expect(take).toHaveAttribute('data-meta', NAME)
    expect(take).toHaveAttribute('data-also', 'Take it into main') // as its key on the page says
    await userEvent.click(take)
    expect(within(await screen.findByRole('alertdialog')).getByText('Take this run into main?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'run.integrate', plan: 'k1' }])
  })

  it('shows how its pages look, where forge took pictures of them', async () => {
    await commands(run({ prices: { status: 'MERGED' }, cart: { status: 'MERGED', screens: { images: 2, taking: null, at: 1 } } }, { verification_status: 'PASS' }))
    await waitFor(() => expect(names()).toEqual(['Take this run into main', 'Have the whole run reviewed', 'See how this run looks', 'Plan a follow-up']))
    await press('See how this run looks')
    expect(renderHook(useAskedLooks).result.current).toBe('k1')
  })

  it('offers what comes next before anything is typed on the page of that run alone', async () => {
    await commands(done(), { at: '#/runs/k1/changes' })
    await waitFor(() => expect(names()).toHaveLength(3))
    expect(screen.getAllByRole('button').map((key) => key.dataset.offered)).toEqual(['true', 'false', 'false'])
    cleanup()
    await commands(done(), { at: '#/home' })
    await waitFor(() => expect(names()).toHaveLength(3))
    expect(screen.getAllByRole('button').some((key) => key.dataset.offered === 'true')).toBe(false)
  })

  it('names the branch once git said it, and says what has to come first', async () => {
    let tell = (_: unknown) => {}
    const told = new Promise((resolve) => (tell = resolve))
    const say = vi.spyOn(toast, 'add').mockReturnValue('')
    await commands(done(), { landing: () => told, at: '#/runs/k1' })
    expect(names()).toEqual([])
    await act(async () => tell({ ...LANDING, branch: 'release', dirty: { paths: ['README.md'], total: 1 } }))
    await press('Take this run into release | something comes first')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(say).toHaveBeenCalledWith(expect.objectContaining({ description: 'Commit or stash your own changes first: README.md.' }))
    expect(screen.getByRole('button', { name: /release/ }).dataset.offered).toBe('false')
  })

  it('merges by hand what git could not', async () => {
    const at = Date.now() / 1000
    const clash = { name: 'integrate-1', at, ended: at, state: 'conflict', branch: 'main', commit: null, conflicts: ['src/cart.py'] }
    await commands(done({ integration: { base: null, accepted: null, integrations: [clash] } }))
    await waitFor(() => expect(names()).toEqual(['Merge this run with main by hand', 'Take this run into main']))
  })

  it('plans what puts a failed run right', async () => {
    await commands(done({ verification_status: 'FAIL' }))
    await waitFor(() => expect(names()).toEqual(['Plan a fix', 'Run the checks on this run']))
  })

  it('tries again what broke, and the task picked alone', async () => {
    const broken = run({ prices: { status: 'FAIL' }, cart: { status: 'ERROR' }, receipt: { status: 'BLOCKED', deps: ['cart'] } })
    const { bodies } = await commands(broken, { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try prices and cart again', 'Try cart again']))
    await press('Try cart again')
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'cart', go_on: true }])
    cleanup()
    // The one that broke is the one picked: once is enough.
    await commands(run({ prices: { status: 'MERGED' }, cart: { status: 'ERROR' } }), { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try cart again']))
    cleanup()
    await commands(run({ prices: { status: 'FAIL' }, cart: { status: 'BLOCKED', deps: ['prices'] } }), { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try prices again']))
  })

  it('tries a part of a task again, by its path', async () => {
    const cart = splitTask([partTask('cart-code', { status: 'ERROR' }), partTask('cart-tests', { status: 'TIMEOUT' })])
    const { bodies } = await commands(runDetail({ goal: NAME, tasks: [cart], counts: { BLOCKED: 1 }, task_count: 1, at_work: undefined }), { picked: 'cart/cart-tests' })
    await waitFor(() => expect(names()).toEqual(['Try cart/cart-code and cart/cart-tests again', 'Try cart/cart-tests again']))
    await press('Try cart/cart-tests again')
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'cart/cart-tests', go_on: true }])
  })

  it('takes what had nothing to change as done, and the task picked beside one that broke', async () => {
    const empty = { status: 'FAIL', stopped: { why: 'empty' as const } }
    const { bodies } = await commands(run({ prices: empty, cart: empty }), { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try prices and cart again', 'Take prices and cart as done', 'Try cart again', 'Take cart as done']))
    await press('Take cart as done')
    expect(bodies).toEqual([{ kind: 'control.accept', run: 'k1', task: 'cart', reason: 'The work is in the code already', go_on: true }])
    cleanup()
    await commands(run({ prices: { status: 'MERGED' }, cart: empty }), { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try cart again', 'Take cart as done']))
    cleanup()
    await commands(run({ prices: { status: 'ERROR' }, cart: empty }), { picked: 'cart' })
    await waitFor(() => expect(names()).toEqual(['Try prices and cart again', 'Try cart again', 'Take cart as done']))
  })

  it('goes on with a run that stopped, and leads to a plan that waits', async () => {
    await commands(run({ prices: { status: 'MERGED' }, cart: { status: 'PENDING' } }))
    await waitFor(() => expect(names()).toEqual(['Go on with this run']))
    cleanup()
    const { h } = await commands(run({ prices: { status: 'PENDING' }, cart: { status: 'PENDING' } }, { approval: 'waiting' }))
    const open = vi.spyOn(h.store, 'openPlan')
    await press('Review plan')
    expect(open).toHaveBeenCalledWith('k1')
  })

  it('pauses a run at work, lets it go on, or ends it', async () => {
    const working = (scheduler: object) => run({ prices: { status: 'RUNNING' }, cart: { status: 'PENDING' } }, { at_work: AT_WORK, scheduler: { ...LIVE, ...scheduler } })
    const stops = ['Stop the run once its tasks at work are done', 'Stop the run now']
    const { h, bodies } = await commands(working({}))
    expect(names()).toEqual(['Pause the run', ...stops])
    await press('Stop the run now')
    expect(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Stop now' })).toHaveAttribute('data-variant', 'destructive')
    expect(bodies).toEqual([{ kind: 'control.stop', run: 'k1', now: true }])
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    h.send('run:k1', working({ drained: true }))
    await waitFor(() => expect(names()).toEqual(['Let the run go on', ...stops]))
    h.send('run:k1', working({ stopping: 'drain' }))
    await waitFor(() => expect(names()).toEqual(['Stop the run now']))
    h.send('run:k1', working({ stopping: 'now' }))
    await waitFor(() => expect(names()).toEqual([]))
  })

  it('still lets a paused run go on while a task of it asks', async () => {
    await commands(run({ prices: { status: 'NEEDS_INPUT' }, cart: { status: 'RUNNING' } }, { at_work: AT_WORK, scheduler: { ...LIVE, drained: true } }))
    expect(names()[0]).toBe('Let the run go on')
  })

  it('commits what a run of one task changed, or stops it, and offers no try again', async () => {
    const landing = { ...LANDING, dirty: { paths: ['shop/prices.py'], total: 1 }, others: 0, alone: true }
    const { h } = await commands(soloRun('FAIL'), { picked: 'solo', landing })
    await waitFor(() => expect(names()).toEqual(['Commit what this run changed']))
    h.send('run:k1', soloRun('RUNNING', { steps: [{ state: 'running', exit_code: null }], at_work: { command: 'solo', at: 1 } }))
    await waitFor(() => expect(names()).toEqual(['Stop this run']))
  })

  it('leaves the plan of a task’s parts, and a run that is gone, to their owner', async () => {
    await commands(done({ parent: { run: 'k0', task: 'cart' } as never }))
    expect(names()).toEqual([])
    cleanup()
    await commands(run({ cart: { status: 'FAIL' } }, { removed: { at: 1 } as never }), { picked: 'cart' })
    expect(names()).toEqual([])
  })
})
