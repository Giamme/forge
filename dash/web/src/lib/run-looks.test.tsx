import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunDetail } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { renderPanel } from '@/test/panel'
import { finalReview, merged, planGroup, reviewed, runDetail, shot, task, taskDetail } from '@/test/runs'
import { useRunLooks } from './run-looks'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const seen: unknown[] = []
function Looks() {
  const { screens, reading } = useRunLooks(useRun('k1').value)
  seen.push(screens)
  return <output>{reading ? 'reading' : screens.map(({ name }) => name).join(', ')}</output>
}
const says = (words: string) => waitFor(() => expect(screen.getByRole('status').textContent).toBe(words))
const pictured = (id: string, merged_at: number, at = 1) => task({ id, merged_at, screens: { images: 1, taking: null, at } })
const page = (id: string) => taskDetail({ screenshots: merged([shot(`${id}.png`)]) })

async function looks(run: RunDetail) {
  const h = await renderPanel(<Looks />, { routes: Object.fromEntries(run.tasks.map(({ id }) => [`/api/runs/k1/tasks/${id}`, page(id)])) })
  h.send('run:k1', run)
  const read = () => h.fetch.mock.calls.map(([path]) => path).filter((path) => path.includes('/tasks/'))
  return { h, read }
}

describe('the pages of a whole run', () => {
  it('are read once for each task that has pictures, and again only for the one that has new ones', async () => {
    const cart = pictured('cart', 1), mail = pictured('mail', 2)
    const { h, read } = await looks(runDetail({ tasks: [cart, mail, task({ id: 'plain' })] }))
    await says('Cart, Mail')
    expect(read()).toEqual(['/api/runs/k1/tasks/cart', '/api/runs/k1/tasks/mail'])
    const now = seen.at(-1)
    h.send('run:k1', runDetail({ tasks: [cart, mail, task({ id: 'plain' })] }))
    expect(seen.at(-1)).toBe(now) // nothing changed: nothing is drawn anew
    h.send('run:k1', runDetail({ tasks: [cart, pictured('mail', 2, 9), task({ id: 'plain' })] }))
    await waitFor(() => expect(read()).toHaveLength(3))
    expect(read().at(-1)).toBe('/api/runs/k1/tasks/mail')
  })

  it('are also those of its groups and of its last final review, each read where it is', async () => {
    const screens = { images: 1, taking: null, at: 5 }
    const group = { ...planGroup({ id: 'shop', review: 'group' }), status: 'MERGED', merged: true, screens }
    const whole = finalReview({ name: 'final-review-9-1', screens })
    const pages = (file: string) => ({ review_screens: reviewed({ after: [shot(file)] }) })
    const h = await renderPanel(<Looks />, {
      routes: {
        '/api/runs/k1/tasks/cart': page('cart'),
        '/api/runs/k1/groups/shop': { id: 'shop', ...pages('shop.png') },
        '/api/runs/k1/final-reviews/final-review-9-1': { ...whole, findings: [], truncated: [], warnings: [], ...pages('whole.png') },
      },
    })
    h.send('run:k1', runDetail({ tasks: [pictured('cart', 1)], groups: [group], final_reviews: [finalReview({ name: 'final-review-7-1', at: 1, screens }), whole] }))
    await says('Cart, Shop, Whole')
  })

  it('are those of the 24 tasks that were merged last', async () => {
    const { read } = await looks(runDetail({ tasks: Array.from({ length: 30 }, (_, i) => pictured(`t${i}`, 100 - i)) }))
    await waitFor(() => expect(read()).toHaveLength(24))
    expect(read()).toContain('/api/runs/k1/tasks/t0')
    expect(read()).not.toContain('/api/runs/k1/tasks/t24')
  })
})
