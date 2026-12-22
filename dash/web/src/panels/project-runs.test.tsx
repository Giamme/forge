// A project's Runs tab and strip (Z14): the runs in the project's folder, and New run here.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { draftNow } from '@/lib/plans'
import { runsIn, sameFolder } from '@/lib/projects'
import { fakeSocket, Providers } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { WorkbenchProvider } from '@/workbench/context'
import { ProjectStrip } from '@/workbench/ProjectStrip'
import ProjectRunsPanel from './project-runs'

afterEach(() => {
  vi.restoreAllMocks()
})

const PROJECTS = {
  projects: [
    { id: 'pay', name: 'payments-api', root: '/src/payments-api', exists: true, runs: 2, live: 1, last: 1_765_800_000, open_findings: 3 },
    { id: 'shop', name: 'shop', root: '/src/shop', exists: true, runs: 1, live: 0, last: 1_765_700_000 },
  ],
}

const runs = [
  runSummary({ key: 'k1', repo: '/src/payments-api/', repo_root: '/src/payments-api/', updated: 100 }),
  runSummary({ key: 'k2', goal: 'Paginate the search', repo: '/src/shop', repo_root: '/src/shop', updated: 300 }),
  runSummary({ key: 'k3', goal: 'Fix payout rounding', repo: '/src/payments-api', repo_root: null, updated: 200 }),
]

describe('runs in a project', () => {
  it('compares folders as forge writes them', () => {
    expect(sameFolder('/src/a/', '/src/a')).toBe(true)
    expect(sameFolder('C:\\src\\A', 'c:/src/a')).toBe(true)
    expect(sameFolder('/src/A', '/src/a')).toBe(false)
    expect(sameFolder(null, '/src/a')).toBe(false)
  })

  it('lists the runs of the folder, the newest first', () => {
    expect(runsIn(runs, '/src/payments-api').map((r) => r.key)).toEqual(['k3', 'k1'])
  })
})

describe('the Runs tab', () => {
  it('lists the picked project’s runs', async () => {
    const h = await renderPanel(<ProjectRunsPanel />, { values: { 'projects.picked': 'pay' }, routes: { '/api/projects': PROJECTS } })
    h.send('runs', { runs })
    const list = await screen.findByRole('listbox', { name: 'Runs in payments-api' })
    expect(within(list).getAllByRole('option').map((o) => o.getAttribute('data-run'))).toEqual(['k3', 'k1'])
  })
})

describe('the project strip', () => {
  it('names the folder and starts New run in the project', async () => {
    const h = await renderPanel(<div />, { routes: { '/api/projects': PROJECTS, '/api/projects/pay': { id: 'pay', name: 'payments-api', root: '/src/payments-api', exists: true, live: 1, checkouts: [{ path: '/src/payments-api', exists: true, branch: 'main', runs: 2, root: true }], runs: [] } } })
    render(
      <Providers socket={fakeSocket()} prefs={h.prefs}>
        <WorkbenchProvider store={h.store}>
          <ProjectStrip store={h.store} id="pay" />
        </WorkbenchProvider>
      </Providers>,
    )
    const strip = await screen.findByRole('region', { name: 'This project' })
    expect(strip).toHaveTextContent('/src/payments-api')
    expect(await within(strip).findByText(/· main ·/)).toBeInTheDocument()
    const go = vi.spyOn(h.store, 'go')
    await userEvent.click(within(strip).getByRole('button', { name: 'New run here' }))
    expect(go).toHaveBeenCalledWith('#/new/describe')
    expect(draftNow(h.prefs).repo).toBe('/src/payments-api')
  })
})
