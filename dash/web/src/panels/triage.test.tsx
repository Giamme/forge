// Triage: a read-only model reads a project's open findings, started with a model forge can dispatch, and
// what it proposes is approved or rejected one by one.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import TriagePanel from './triage'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const ID = '1a2b3c4d'
const ONE = 'aaaaaaaaaaaa'
const TWO = 'bbbbbbbbbbbb'
const finding = (fp: string, summary: string, status = 'open') => ({ fp, status, severity: 'P2', summary, location: 'src/pay.py:7', run: 'k1', run_id: 'r1', task: 'pay', id: `qa-${fp}:0` })
const FINDINGS = { id: ID, rows: [finding(ONE, 'A retry can run twice'), finding(TWO, 'Retries repeat a refund'), finding('cccccccccccc', 'Fixed long ago', 'fixed')] }
const profile = (reviewer: string) => ({ profiles: { default: { name: 'house' }, profiles: [{ name: 'house', default: true, body: { routing: { planner: 'opus:high', qa: { hard: [reviewer] } } } }] } })

async function panel(triage: unknown = { id: ID, state: null, proposals: null }, routes: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(<TriagePanel />, {
    values: { 'projects.picked': ID },
    routes: {
      '/api/projects': { projects: [{ id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, runs: 1, live: 0 }] },
      [`/api/projects/${ID}/triage`]: triage,
      [`/api/projects/${ID}/findings`]: FINDINGS,
      '/api/specs/check?spec=sol%3Ahigh': { ok: true },
      '/api/specs/check?spec=opus%3Axhigh': { ok: true },
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return { id: 'c1', kind: body.kind, line: `forge ${String(body.kind)}`, copy: '', state: 'prepared', output: [], prepared: 1, timeout: 120 }
      },
      ...routes,
    },
  })
  return { h, bodies }
}

describe('Triage', () => {
  it('starts with the reviewer the default profile has for hard tasks', async () => {
    const { bodies } = await panel(undefined, { '/app/setup': profile('opus:xhigh') })
    expect(await screen.findByLabelText("Model: opus:xhigh, the profile's reviewer")).toBeInTheDocument()
    expect(await screen.findByText(/^A model reads the 2 open findings/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a triage' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Start a triage' }))
    expect(within(await screen.findByRole('alertdialog')).getByText('Triage the open findings with opus:xhigh?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'triage.start', project: ID, spec: 'opus:xhigh' }])
  })

  it('keeps the model and the limit you are writing while another page shows', async () => {
    const { h } = await panel()
    // No profile names one, so one has to be picked.
    await userEvent.click(await screen.findByLabelText('Model: Pick a model'))
    await userEvent.type(await screen.findByLabelText('Another model'), 'sol:high')
    await userEvent.click(screen.getByRole('button', { name: 'Use' }))
    fireEvent.change(screen.getByLabelText('At most'), { target: { value: '20' } })
    h.comeBack()
    expect(await screen.findByLabelText('Model: sol:high')).toBeInTheDocument()
    expect(screen.getByLabelText('At most')).toHaveValue('20')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a triage' })).toBeEnabled())
    fireEvent.change(screen.getByLabelText('At most'), { target: { value: '0' } })
    expect(screen.getByRole('alert')).toHaveTextContent('A whole number from 1 to 2000.')
    expect(screen.getByRole('button', { name: 'Start a triage' })).toBeDisabled()
  })

  it('names the findings of each proposal in their own words, what is to decide first', async () => {
    const { h, bodies } = await panel({
      id: ID,
      state: { state: 'done', triage: 3, spec: 'opus:high', finished: new Date(Date.now() - 120_000).toISOString(), findings: 2, proposals: 3 },
      proposals: {
        triage: 3,
        proposals: [
          { id: 'p1', kind: 'duplicate', hash: 'h1', state: 'rejected', fp: TWO, of: ONE, why: 'The same retry.' },
          { id: 'p2', kind: 'duplicate', hash: 'h2', state: 'pending', fp: ONE, of: TWO, why: 'One key would fix both.' },
          { id: 'p3', kind: 'fixed', hash: 'h3', state: 'pending', fp: ONE, evidence: 'The key is kept since then.', commit: '3f9a0c1d2b7e' },
        ],
      },
    })
    expect(await screen.findByText('2 to decide')).toBeInTheDocument()
    expect(screen.getByText('read 2 findings, 2 min ago')).toBeInTheDocument()
    const doubles = within(await screen.findByRole('region', { name: 'Duplicates' })).getAllByRole('listitem').filter((li) => li.hasAttribute('data-proposal'))
    expect(doubles.map((li) => li.getAttribute('data-proposal'))).toEqual(['p2', 'p1'])
    await waitFor(() => expect(within(doubles[0]).getByText('A retry can run twice')).toBeInTheDocument())
    expect(within(doubles[0]).getByText('Retries repeat a refund')).toBeInTheDocument()
    expect(within(doubles[1]).getByText('Rejected')).toBeInTheDocument()
    const fixed = within(screen.getByRole('region', { name: 'Already fixed' }))
    expect(fixed.getByText('The key is kept since then.')).toBeInTheDocument()
    expect(fixed.getByText('3f9a0c1d2')).toBeInTheDocument()

    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    fireEvent.click(fixed.getByTitle('See it in the diff'))
    expect(open).toHaveBeenCalledWith('diff')
    fireEvent.click(within(doubles[0]).getByRole('button', { name: 'Approve' }))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'triage.apply', project: ID, triage: '3', proposal: 'p2', hash: 'h2' }])
  })

  it('says why one failed, and offers another', async () => {
    await panel({ id: ID, state: { state: 'failed', triage: 1, spec: 'opus:high', reason: 'the reply held no block' }, proposals: null })
    expect(await screen.findByText('The triage failed')).toBeInTheDocument()
    expect(screen.getByText('the reply held no block')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Start a triage' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Triage again' }))
    expect(screen.getByRole('form', { name: 'Start a triage' })).toBeInTheDocument()
    expect(screen.getByLabelText("Model: opus:high, the last triage's")).toBeInTheDocument()
  })
})
