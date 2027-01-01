// The run page's strip: which stages are done, which one is current, and what it says of the run. It has its place, and a
// project's too, before the run or the project is read.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunSummary } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { partTask, runDetail, runSummary, soloRun, splitTask, task } from '@/test/runs'
import { RunStrip } from './RunStrip'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

async function stages(over: Partial<RunSummary>) {
  const h = await renderPanel(<RunStrip runKey="k1" />)
  h.send('runs', { runs: [runSummary({ key: 'k1', ...over })] })
  return within(await screen.findByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem')
}

describe('RunStrip', () => {
  it('counts the tasks of a run at work, and says the stages before it are done', async () => {
    const items = await stages({ task_count: 8, counts: { MERGED: 5, RUNNING: 2, PENDING: 1 } })
    expect(items.map((item) => item.textContent)).toEqual(['Goal, done', 'Plan, done', 'Approval, done', 'Work5/8', 'Review', 'Shipped'])
    expect(items[3]).toHaveAttribute('aria-current', 'step')
  })

  it('says which chat it comes from, and leads to it', async () => {
    const h = await renderPanel(<RunStrip runKey="k1" />)
    const from = (origin: RunSummary['origin']) => h.send('runs', { runs: [runSummary({ key: 'k1', origin })] })
    from({ kind: 'chat', key: 'c1', title: 'Dark mode for the shop', message: 3 })
    const chat = await screen.findByRole('link', { name: 'Dark mode for the shop' })
    expect(chat).toHaveAttribute('href', '#/runs/k1/chat')
    expect(chat).toHaveAttribute('title', 'The planning chat that this run comes from: Dark mode for the shop')
    from({ kind: 'session', harness: 'codex', session: 's-1' })
    expect(await screen.findByRole('link', { name: 'a chat with Codex' })).toHaveAttribute('href', '#/runs/k1/chat')
    for (const none of [{ kind: 'hand' } as const, undefined]) {
      from(none)
      await waitFor(() => expect(screen.queryByText('from')).toBeNull())
    }
  })

  it('lets a screen reader say it when a run at work stops, but not each second of it', async () => {
    const h = await renderPanel(<RunStrip runKey="k1" />)
    const says = (status: string, over: object) => {
      const run = { key: 'k1', counts: { [status]: 1 }, task_count: 1, ...over }
      h.send('runs', { runs: [runSummary(run)] })
      h.send('run:k1', runDetail({ ...run, tasks: [task({ id: 'cart', status, verdict: null })] } as never))
    }
    says('RUNNING', { at_work: { command: 'run', at: Date.now() / 1000 } })
    await screen.findByText('Running', { selector: 'span:not(.sr-only)' })
    const live = document.querySelector('[data-slot=run-strip] > [aria-live=polite]')!
    expect(live).toBeEmptyDOMElement()
    says('FAIL', { at_work: undefined })
    const said = await within(live as HTMLElement).findByText(/cart failed/)
    expect(said.closest('[aria-live]')).toBe(live)
    for (const time of live.querySelectorAll('p > span')) expect(time).toHaveAttribute('aria-live', 'off')
  })

  it('says Shipped is done once the work is in your branch, for it is the end of the way', async () => {
    const passed = { task_count: 2, counts: { MERGED: 2 }, final_review: 'PASS', final_review_outdated: false, verification_status: 'PASS' } as const
    const before = await stages(passed)
    // Reviewed and well: what is left is to take it in, so the review is behind it.
    expect(before[4]).toHaveTextContent('Review, done')
    expect(before[5]).toHaveAttribute('aria-current', 'step')
    expect(before[5]).toHaveTextContent('to take in')
    expect(before[5]).not.toHaveTextContent('done')
    cleanup()
    const items = await stages({ ...passed, landed: { branch: 'main', at: 1_765_900_600 } })
    expect(items[5]).toHaveTextContent('Shipped, done')
    expect(items[5]).toHaveAttribute('aria-current', 'step')
    cleanup()
    // So it is for the team once a pull request of it was merged.
    expect((await stages({ ...passed, landed: { branch: 'origin/main', at: null, remote: true } }))[5]).toHaveTextContent('Shipped, done')
  })

  it('has an amber bar only while something works, and sends a light along them all once the work is in', async () => {
    const bar = (item: HTMLElement) => item.querySelector('[aria-hidden=true] > span')!
    const run = { task_count: 2, counts: { MERGED: 2 }, final_review: 'PASS', final_review_outdated: false } as const
    const h = await renderPanel(<RunStrip runKey="k1" />)
    const says = (over: Partial<RunSummary>) => h.send('runs', { runs: [runSummary({ key: 'k1', ...run, verification_status: 'PASS', ...over })] })
    const items = () => within(screen.getByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem')
    says({ counts: { RUNNING: 1, MERGED: 1 }, at_work: { command: 'run', at: Date.now() / 1000 } })
    await screen.findByRole('list', { name: 'Stages of this run' })
    expect(bar(items()[3])).toHaveClass('bg-lamp-amber', 'bar-live')
    expect(bar(items()[4])).toHaveClass('scale-x-0')
    says({ at_work: undefined }) // done and reviewed: it waits to be taken in
    expect(items()[5]).toHaveTextContent('to take in')
    expect(bar(items()[5])).toHaveClass('bg-ink-2')
    expect(document.querySelector('.bg-lamp-amber')).toBeNull()
    expect(document.querySelector('.bar-arrives')).toBeNull()
    says({ at_work: undefined, landed: { branch: 'main', at: 1_765_900_600 } })
    expect(items().map((item) => bar(item).classList.contains('bar-arrives'))).toEqual(Array(6).fill(true))
  })

  it('is as high as the window last showed it, until the run is read', async () => {
    window.localStorage.setItem('forge-dash-strip', JSON.stringify({ name: 'k1', height: 126.5, width: window.innerWidth }))
    const strip = async (key: string) => {
      await renderPanel(<RunStrip runKey={key} />)
      return (await screen.findByText('Reading the run.')).closest('[data-slot=run-strip]')
    }
    const known = await strip('k1')
    expect(known).toHaveStyle({ height: '126.5px' })
    expect(known).not.toHaveAttribute('data-to-come')
    cleanup()
    // Of another run it is not known: the page's tabs wait for it (index.css).
    const other = await strip('k2')
    expect(other).not.toHaveStyle({ height: '126.5px' })
    expect(other).toHaveAttribute('data-to-come', 'true')
  })

  it('says what a person asked of a run that is still up: Paused once nothing is at work, and Stopping', async () => {
    const up = { live: true, drained: false, stopping: null, pauses: [], max_parallel: 3, stale: [] }
    const at_work = { command: 'run', at: Date.now() / 1000 - 65 }
    const h = await renderPanel(<RunStrip runKey="k1" />)
    const says = (counts: Record<string, number>, scheduler: object) => {
      const run = { key: 'k1', counts, task_count: 2, at_work }
      h.send('runs', { runs: [runSummary(run)] })
      h.send('run:k1', runDetail({ ...run, scheduler: { ...up, ...scheduler } } as never))
    }
    says({ RUNNING: 1, PENDING: 1 }, { drained: true })
    expect(await screen.findByText('Running', { selector: 'span:not(.sr-only)' })).toBeInTheDocument()
    says({ MERGED: 1, PENDING: 1 }, { drained: true })
    expect(screen.getByText('Paused')).toBeInTheDocument()
    expect(document.querySelector('.bar-live')).toBeNull() // no light passes where nothing moves
    says({ MERGED: 1, RUNNING: 1 }, { stopping: 'graceful' })
    expect(screen.getByText('Stopping')).toBeInTheDocument()
    expect(document.querySelector('.bar-live')).not.toBeNull()
    // Its clock is the time it has been at work.
    expect(document.querySelector('[data-slot=clock]')).toHaveTextContent(/^1m0\ds$/)
  })

  it('has its place while the run is read, with no stage said', async () => {
    await renderPanel(<RunStrip runKey="k1" />)
    expect(await screen.findByText('Reading the run.')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelectorAll('[data-slot=run-strip] li')).toHaveLength(6)
    expect(screen.queryByRole('list', { name: 'Stages of this run' })).toBeNull()
  })

  it('stays with the run before until the next one was read, as the panels under it do', async () => {
    const Two = () => {
      const [run, setRun] = useState('k1')
      return (
        <>
          <button onClick={() => setRun('k2')}>the other</button>
          <RunStrip runKey={run} />
        </>
      )
    }
    const h = await renderPanel(<Two />)
    const goals = { k1: 'Add a cart', k2: 'Mend the prices' }
    h.send('runs', { runs: Object.entries(goals).map(([key, goal]) => runSummary({ key, goal })) })
    h.send('run:k1', runDetail({ key: 'k1', goal: goals.k1 }))
    expect(screen.getByRole('heading', { name: goals.k1 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'the other' }))
    expect(screen.getByRole('heading', { name: goals.k1 })).toBeInTheDocument()
    h.send('run:k2', runDetail({ key: 'k2', goal: goals.k2 }))
    expect(screen.getByRole('heading', { name: goals.k2 })).toBeInTheDocument()
  })

  it('leads from the plan of a task that was split to the page of its run, once that has its parts', async () => {
    const h = await renderPanel(<RunStrip runKey="cart-parts" />)
    const open = vi.spyOn(h.store, 'openWhole')
    h.send('runs', { runs: [] })
    h.send('run:cart-parts', runDetail({ key: 'cart-parts', parent: { key: 'k1', task: 'cart', run_id: null, path: '/p' } }))
    // An older forge does not send them: the plan keeps its page.
    const cart = splitTask([partTask('cart-code')])
    h.send('run:k1', runDetail({ tasks: [{ ...cart, decomposition: { ...cart.decomposition!, tasks: undefined } }] }))
    expect(open).not.toHaveBeenCalled()
    h.send('run:k1', runDetail({ tasks: [cart] }))
    expect(open.mock.calls).toEqual([['k1', 'cart']])
  })

  it('says that the run changed nothing once git was asked', async () => {
    const run = { key: 'k1', task_count: 1, counts: { NOCHANGES: 1 } }
    const landing = { run: 'k1', gone: false, branch: 'main', has: false, dirty: null, change: { files: 0, added: 0, removed: 0 } }
    const h = await renderPanel(<RunStrip runKey="k1" />, { routes: { '/api/runs/k1/landing': landing } })
    h.send('runs', { runs: [runSummary(run)] })
    h.send('run:k1', runDetail({ ...run, tasks: [task({ status: 'NOCHANGES' })] }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem')[4]).toHaveTextContent('Reviewchanged nothing'))
  })

  it('has no plan and no approval on the way of a run of one task, and ends it with your commit', async () => {
    const run = soloRun('PASS')
    const { final_review: _, ...summary } = run
    const landing = { run: 'k1', gone: false, branch: 'main', has: false, dirty: { paths: ['a.py'], total: 1 }, others: 0, alone: true, change: { files: 1, added: 3, removed: 0 } }
    let now: object = landing
    const h = await renderPanel(<RunStrip runKey="k1" />, { routes: { 'GET /api/runs/k1/landing': () => now } })
    h.send('runs', { runs: [runSummary(summary as Partial<RunSummary>)] })
    h.send('run:k1', run)
    const said = () => within(screen.getByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem').map((item) => item.textContent)
    await waitFor(() => expect(said()).toEqual(['Goal, done', 'Work, done', 'Review, done', 'Shippedto commit']))
    expect(screen.queryByRole('button', { name: /Follow in Terminals/ })).toBeNull() // nobody takes it up again
    now = { ...landing, has: true, dirty: { paths: [], total: 0 } }
    cleanup()
    const later = await renderPanel(<RunStrip runKey="k1" />, { routes: { 'GET /api/runs/k1/landing': () => now } })
    later.send('runs', { runs: [runSummary(summary as Partial<RunSummary>)] })
    later.send('run:k1', run)
    await waitFor(() => expect(said().at(-1)).toBe('Shipped, done'))
  })

  it('finds the work a person took in by hand, which only git knows', async () => {
    const run = { key: 'k1', task_count: 1, counts: { MERGED: 1 } }
    const landing = { run: 'k1', gone: false, branch: 'main', has: true, dirty: null, change: null }
    const h = await renderPanel(<RunStrip runKey="k1" />, { routes: { '/api/runs/k1/landing': landing } })
    h.send('runs', { runs: [runSummary(run)] })
    expect(within(await screen.findByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem')[5]).not.toHaveTextContent('done')
    h.send('run:k1', runDetail({ ...run, tasks: [task({ status: 'MERGED' })] }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Stages of this run' })).getAllByRole('listitem')[5]).toHaveTextContent('Shipped, done'))
  })
})
