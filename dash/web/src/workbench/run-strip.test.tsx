// The run page's strip: which stages are done, which one is current, and what it says of the run. It has its place, and a
// project's too, before the run or the project is read.
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunSummary } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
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

  it('says Shipped is done, for it is the end of the way', async () => {
    const items = await stages({ task_count: 2, counts: { MERGED: 2 }, final_review: 'PASS', final_review_outdated: false, verification_status: 'PASS' })
    expect(items[5]).toHaveTextContent('Shipped, done')
    expect(items[5]).toHaveAttribute('aria-current', 'step')
  })

  it('has its place while the run is read, with no stage said', async () => {
    await renderPanel(<RunStrip runKey="k1" />)
    expect(await screen.findByText('Reading the run.')).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelectorAll('[data-slot=run-strip] li')).toHaveLength(6)
    expect(screen.queryByRole('list', { name: 'Stages of this run' })).toBeNull()
  })
})
