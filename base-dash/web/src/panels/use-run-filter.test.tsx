// The run filter All runs shows: the user's own, or the one its address names (a view on the bar, a
// model's runs), which is laid over it and never saved in its place.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { filterKey, NO_FILTER } from '@/lib/runfilter'
import { fakeSocket, FakeWebSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { runFilterAddress } from '@/workbench/bar-views'
import { WorkbenchProvider } from '@/workbench/context'
import RunFiltersPanel from './run-filters'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

const OWN = { ...NO_FILTER, hiddenRepos: ['site'] }
const KEY = filterKey('runs/all')

async function filters(at: string) {
  const values = { [KEY]: OWN }
  stubFetch({ '/app/prefs': values })
  const m = (mounted = mountWorkbench(values, [], at))
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <RunFiltersPanel />
      </WorkbenchProvider>
    </Providers>,
  )
  const ws = FakeWebSocket.last()
  act(() => ws.open())
  const runs = [
    runSummary({ key: 'ask', goal: 'Split the billing module', repo: '/src/shop', repo_root: '/src/shop', counts: { MERGED: 1, NEEDS_INPUT: 1 }, models: ['sonnet:high'] }),
    runSummary({ key: 'web', goal: 'Dark mode', repo: '/src/site', repo_root: '/src/site', counts: { MERGED: 1 }, models: ['haiku:low'] }),
  ]
  act(() => ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs }) }))
  await waitFor(() => expect(screen.getByText(/of 2 match/)).toBeInTheDocument())
  return m
}

// ticked is the names of the states and repositories the filter shows.
const ticked = () => screen.getAllByRole<HTMLInputElement>('checkbox').filter((box) => box.checked).map((box) => box.labels?.[0].textContent)

describe('a filter the address names', () => {
  it('is laid over the user’s own, which stays theirs', async () => {
    const m = await filters('#/runs/all/table')
    expect(ticked()).not.toContain('site')
    act(() => m.store.go(runFilterAddress('waiting')))
    expect(ticked()).toEqual(['Needs you', 'shop', 'site'])
    expect(m.prefs.get(KEY)).toEqual(OWN)
    act(() => m.store.go('#/runs/all'))
    expect(ticked()).not.toContain('site')
    expect(ticked()).toContain('Finished')
  })

  it('once cleared, stays off: the address names it no more', async () => {
    const m = await filters(runFilterAddress('waiting'))
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(window.location.hash).toBe('#/runs/all/table')
    expect(screen.getByText('2 of 2 match')).toBeInTheDocument()
    act(() => m.store.goArea('home'))
    act(() => m.store.goArea('runs'))
    expect(window.location.hash).toBe('#/runs/all/table')
    expect(screen.getByText('2 of 2 match')).toBeInTheDocument()
  })

  it('once changed, is the user’s own as they left it', async () => {
    const m = await filters(runFilterAddress('waiting'))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Finished' }))
    expect(ticked()).toEqual(['Needs you', 'Finished', 'shop', 'site'])
    expect(window.location.hash).toBe('#/runs/all/table')
    expect(m.prefs.get(KEY)).toMatchObject({ hiddenStates: ['running', 'planned', 'failed', 'stopped'], hiddenRepos: [] })
  })

  it('can be a model’s runs', async () => {
    const m = await filters('#/runs/all/table?model=haiku')
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveValue('haiku')
    expect(screen.getByText('1 of 2 match')).toBeInTheDocument()
    expect(m.prefs.get(KEY)).toEqual(OWN)
  })
})
