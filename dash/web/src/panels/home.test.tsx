// Home (Z11): one feed. The composer goes to New run with the goal written in; the runs are links to
// their pages; with no run, three ways to start; the cards come from the registry.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { draftNow } from '@/lib/plans'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { homeCards, registerHomeCard } from '@/workbench/home-cards'
import HomePanel from './home'

afterEach(() => {
  vi.restoreAllMocks()
})

const finished = runSummary({ key: 'k2', goal: 'Remove the legacy XML exporter', counts: { MERGED: 2 }, task_statuses: [
  { id: 'a', status: 'MERGED', difficulty: 'easy', title: 'A', accepted: false },
  { id: 'b', status: 'MERGED', difficulty: 'easy', title: 'B', accepted: false },
] })

describe('Home', () => {
  it('shows three ways to start when there is no run yet', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [] })
    const ways = screen.getByRole('list', { name: 'Ways to start' })
    expect(within(ways).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/new/describe', '#/new/chat', '#/terminals'])
    expect(screen.queryByRole('region', { name: 'At work' })).not.toBeInTheDocument()
  })

  it('lists the runs at work and the recent results, each a link to its page', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary(), finished] })
    const work = screen.getByRole('region', { name: 'At work' })
    const link = within(work).getByRole('link', { name: /Add auth/ })
    expect(link.getAttribute('href')).toBe('#/runs/k1/tasks')
    const recent = screen.getByRole('region', { name: 'Recent results' })
    expect(within(recent).getByRole('link', { name: /legacy XML/ }).getAttribute('href')).toBe('#/runs/k2/tasks')
    const open = vi.spyOn(h.store, 'openRun')
    await userEvent.click(link)
    expect(open).toHaveBeenCalledWith('k1')
  })

  it('shows a plan being made as work, the very first one too, each a link to New run', async () => {
    const making = { key: 'p1', app: true, plan_dir: '/plans/p1', state: 'planning', repo: '/src/shop', goal: 'Add CSV export', made: Math.floor(Date.now() / 1000) - 120 }
    const h = await renderPanel(<HomePanel />, { routes: { '/app/plans': { plans: [making, { ...making, key: 'p2', state: 'started', goal: 'Ran already' }] } } })
    h.send('runs', { runs: [] })
    const work = await screen.findByRole('region', { name: 'At work' })
    expect(within(work).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/runs/all', '#/new/plan?plan=p1'])
    expect(within(work).getByRole('link', { name: /Add CSV export/ })).toHaveTextContent(/shop.*Being planned.*2m/)
    // Planned, forge lists it as a run that waits: Needs you has it then.
    h.send('runs', { runs: [runSummary({ key: 'p1', goal: 'Add CSV export', approval: 'waiting', counts: { PENDING: 2 } })] })
    expect(within(work).queryByRole('link', { name: /Add CSV export/ })).toBeNull()
  })

  it('starts a run: New run, with the goal written in', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary()] })
    const go = vi.spyOn(h.store, 'go')
    await userEvent.type(screen.getByRole('textbox', { name: 'Goal for a new run' }), 'Add CSV export{Enter}')
    expect(go).toHaveBeenCalledWith('#/new/describe')
    expect(draftNow(h.prefs).goal).toBe('Add CSV export')
  })

  it('keeps a goal you are writing while another page shows, until it goes out', async () => {
    const h = await renderPanel(<HomePanel />)
    h.send('runs', { runs: [runSummary()] })
    const goal = () => screen.getByRole('textbox', { name: 'Goal for a new run' })
    await userEvent.type(goal(), 'Add CSV')
    h.comeBack()
    expect(goal()).toHaveValue('Add CSV')
    await userEvent.type(goal(), ' export{Enter}')
    expect(draftNow(h.prefs).goal).toBe('Add CSV export')
    h.comeBack()
    expect(goal()).toHaveValue('')
  })

  it('shows the cards of the registry, in their order', async () => {
    const off = [
      registerHomeCard({ id: 'b', order: 20, Card: () => <section aria-label="Card B" /> }),
      registerHomeCard({ id: 'a', order: 10, Card: () => <section aria-label="Card A" /> }),
    ]
    try {
      const h = await renderPanel(<HomePanel />)
      h.send('runs', { runs: [runSummary()] })
      const names = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))
      expect(names.indexOf('Card A')).toBeLessThan(names.indexOf('Card B'))
      expect(names.indexOf('Recent results')).toBeLessThan(names.indexOf('Card A'))
    } finally {
      off.forEach((remove) => remove())
    }
    expect(homeCards().map((c) => c.id)).toEqual(['updates'])
  })
})

describe('the Home cards registry', () => {
  it('orders by order, then id; a card with the same id replaces the other; the remover takes only its own', () => {
    const one = registerHomeCard({ id: 'x', order: 5, Card: () => null })
    const two = registerHomeCard({ id: 'x', order: 1, Card: () => null })
    expect(homeCards().find((c) => c.id === 'x')?.order).toBe(1)
    one()
    expect(homeCards().some((c) => c.id === 'x')).toBe(true)
    two()
    expect(homeCards().some((c) => c.id === 'x')).toBe(false)
  })
})
