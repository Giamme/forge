// Triage: a read-only model reads a project's open findings, started with a model forge can dispatch, and
// what it proposes is approved or rejected one by one.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import TriagePanel from './triage'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const ID = '1a2b3c4d'
const ONE = 'aaaaaaaaaaaa'
const TWO = 'bbbbbbbbbbbb'
const finding = (fp: string, summary: string, more: Record<string, unknown> = {}) => ({
  fp,
  record_fp: fp,
  status: 'open',
  fileable: true,
  severity: 'P2',
  summary,
  location: 'src/pay.py:7',
  run: 'k1',
  run_id: 'r1',
  task: 'pay',
  id: `qa-${fp}:0`,
  ...more,
})
const rowsOf = (...rows: ReturnType<typeof finding>[]) => ({ [`/api/projects/${ID}/findings`]: { id: ID, rows } })
const FINDINGS = { id: ID, rows: [finding(ONE, 'A retry can run twice'), finding(TWO, 'Retries repeat a refund'), finding('cccccccccccc', 'Fixed long ago', { status: 'fixed', fileable: false })] }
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
    expect(await screen.findByLabelText("Model: opus xhigh, the profile's reviewer")).toBeInTheDocument()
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
    expect(await screen.findByLabelText('Model: sol high')).toBeInTheDocument()
    expect(screen.getByLabelText('At most')).toHaveValue('20')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a triage' })).toBeEnabled())
    fireEvent.change(screen.getByLabelText('At most'), { target: { value: '0' } })
    expect(screen.getByRole('alert')).toHaveTextContent('A whole number from 1 to 2000.')
    expect(screen.getByRole('button', { name: 'Start a triage' })).toBeDisabled()
  })

  it('names the findings of each proposal in their own words, what is to decide first', async () => {
    const { h, bodies } = await panel({
      id: ID,
      state: { state: 'done', triage: 3, spec: 'opus:high', finished: new Date(Date.now() - 140_000).toISOString(), findings: 2, proposals: 3 },
      proposals: {
        triage: 3,
        proposals: [
          { id: 'p1', kind: 'duplicate', hash: 'h1', state: 'rejected', fp: TWO, of: ONE, why: 'The same retry.' },
          { id: 'p2', kind: 'duplicate', hash: 'h2', state: 'pending', fp: ONE, of: TWO, why: 'One key would fix both.' },
          { id: 'p3', kind: 'fixed', hash: 'h3', state: 'pending', fp: ONE, evidence: 'The key is kept since then.', commit: '3f9a0c1d2b7e' },
        ],
      },
    })
    const state = await screen.findByText('2 to decide')
    expect(state.previousElementSibling).toHaveAttribute('data-state', 'hollow-red') // it waits for a person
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

  it('counts what the model reads, which is not all that the list shows as open', async () => {
    // The first came back in a second run, and one is of a task that still runs.
    await panel(undefined, rowsOf(finding(ONE, 'A retry can run twice'), finding(ONE, 'A retry can run twice', { run: 'k2' }), finding(TWO, 'Retries repeat a refund'), finding('dddddddddddd', 'Not judged yet', { fileable: false })))
    expect(await screen.findByText(/^A model reads 2 open findings and proposes/)).toBeInTheDocument()
    expect(screen.getByText(/^The list shows 4 open\. One that came back in several runs is read once/)).toBeInTheDocument()
  })

  it('says that a limit leaves some out', async () => {
    await panel(undefined, rowsOf(finding(ONE, 'A retry can run twice'), finding(TWO, 'Retries repeat a refund'), finding('dddddddddddd', 'A log line repeats')))
    expect(await screen.findByText(/^A model reads the 3 open findings and proposes/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('At most'), { target: { value: '2' } })
    expect(screen.getByText(/^A model reads the worst 2 of the 3 open findings and proposes/)).toBeInTheDocument()
  })

  it('starts none when forge has nothing to give the model', async () => {
    await panel(undefined, rowsOf(finding(ONE, 'Not judged yet', { fileable: false }), finding(TWO, 'Nor this', { fileable: false })))
    expect(await screen.findByText(/^A triage reads what ended runs left open\. The 2 open here are of work that goes on/)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Start a triage' })).toBeNull()
  })

  it('names the findings in a project with a GitHub address, where forge knows them by another fingerprint', async () => {
    const [first, second] = ['1111aaaaaaaa', '2222bbbbbbbb']
    const { bodies } = await panel(
      { id: ID, state: { state: 'done', triage: 1, findings: 2, proposals: 1 }, proposals: { triage: 1, proposals: [{ id: 'p1', kind: 'duplicate', hash: 'h1', state: 'pending', fp: first, of: second, why: 'The same retry.' }] } },
      rowsOf(
        finding(ONE, 'A retry can run twice.', { record_fp: first, location: 'src/pay.py:90', status: 'superseded' }),
        finding(ONE, 'A retry can run twice.', { record_fp: first, location: 'src/pay.py:12' }),
        finding(ONE, 'A retry can run twice.', { record_fp: first, location: 'src/pay.py:7' }),
        finding(TWO, 'Retries repeat a refund', { record_fp: second }),
      ),
    )
    const card = within(await screen.findByRole('region', { name: 'Duplicates' }))
    // Of the runs that found it, the newest where it is open.
    await waitFor(() => expect(card.getByText('A retry can run twice.').closest('button')).toHaveTextContent('src/pay.py:12'))
    expect(card.getByText('Retries repeat a refund')).toBeInTheDocument()
    expect(card.queryByText(/which is gone/)).toBeNull()
    // The question says it in the same words, not in fingerprints.
    fireEvent.click(card.getByRole('button', { name: 'Approve' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText('Mark it as a repeat?')).toBeInTheDocument()
    expect(dialog.getByText('It leaves the open findings: “A retry can run twice” repeats “Retries repeat a refund”, which stays.')).toBeInTheDocument()
    expect(bodies).toHaveLength(1)
  })

  it('says in words why one failed, what the model said, and offers another', async () => {
    await panel({ id: ID, state: { state: 'failed', triage: 1, spec: 'opus:high', reason: 'error', detail: 'API Error: 529 overloaded' }, proposals: null })
    expect(await screen.findByText('The triage failed')).toBeInTheDocument()
    expect(screen.getByText('The model could not be asked, or stopped before it was done.')).toBeInTheDocument()
    expect(screen.getByText('API Error: 529 overloaded')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Start a triage' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Triage again' }))
    expect(screen.getByRole('form', { name: 'Start a triage' })).toBeInTheDocument()
    expect(screen.getByLabelText("Model: opus high, the last triage's")).toBeInTheDocument()
  })

  it('keeps what the triage before proposed until a newer one has something', async () => {
    const older = {
      triage: 3,
      proposals: [
        { id: 'p1', kind: 'fixed', hash: 'h1', state: 'applied', decided: { at: '2026-12-23T08:00:00Z', actor: 'ui' }, fp: TWO, evidence: 'Decided before the newer one.' },
        { id: 'p2', kind: 'fixed', hash: 'h2', state: 'applied', decided: { at: '2026-12-23T09:30:00Z', actor: 'ui' }, fp: TWO, evidence: 'Decided since.' },
        { id: 'p3', kind: 'fixed', hash: 'h3', state: 'pending', fp: ONE, evidence: 'Still to decide.' },
      ],
    }
    const { bodies } = await panel({ id: ID, state: { state: 'failed', triage: 5, started: '2026-12-23T09:00:00Z', reason: 'timeout' }, proposals: older })
    expect(await screen.findByText('One proposal of the triage before still waits for you.')).toBeInTheDocument()
    expect(screen.getByText('The model took too long, so forge stopped it.')).toBeInTheDocument()
    expect(screen.queryByText('Decided before the newer one.')).toBeNull()
    expect(screen.getByText('Decided since.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Triage again' }))
    expect(screen.getByText('The one still to decide stays here until the new ones are in.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'triage.apply', project: ID, triage: '3', proposal: 'p3', hash: 'h3' }])
  })

  const plan = (more: Record<string, unknown>) => ({
    id: ID,
    state: { state: 'done', triage: 1, findings: 2, proposals: 1 },
    proposals: { triage: 1, proposals: [{ id: 'p1', kind: 'plan', hash: 'h1', title: 'Make retries safe', request: 'One key per charge.', fps: [ONE, TWO], ...more }] },
  })
  const approved = { state: 'applied', plan_dir: '/state/plans/triage-1-p1', run: 'f00dfeedbeef' }

  it('opens a plan that was approved, and the run it became', async () => {
    const waiting = { key: 'f00dfeedbeef', state: 'waiting', plan_dir: approved.plan_dir, app: true }
    const { h } = await panel(plan(approved), { '/app/plans': { plans: [waiting] } })
    const openPlan = vi.spyOn(h.store, 'openPlan').mockImplementation(() => {})
    const openRun = vi.spyOn(h.store, 'openRun').mockImplementation(() => {})
    fireEvent.click(await screen.findByRole('button', { name: 'Open the plan' }))
    expect(openPlan).toHaveBeenCalledWith('f00dfeedbeef')
    h.send('runs', { runs: [runSummary({ key: 'f00dfeedbeef', counts: { RUNNING: 1 } })] })
    fireEvent.click(await screen.findByRole('button', { name: 'Open its run' }))
    expect(openRun).toHaveBeenCalledWith('f00dfeedbeef')
  })

  it('says the folder of a plan that forge does not list', async () => {
    await panel(plan(approved), { '/app/plans': { plans: [] } })
    expect(await screen.findByText('/state/plans/triage-1-p1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open the plan' })).toBeNull()
  })

  it('says that a plan needs a default profile, for forge takes its models from it', async () => {
    const none = { profiles: { default: null, profiles: [{ name: 'house', default: false, body: {} }] } }
    await panel(plan({ state: 'pending' }), { '/app/setup': none })
    expect(await screen.findByText(/^No profile is the default, and forge takes the models of a plan from it\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Set one' })).toHaveAttribute('href', '#/library/models/profiles')
  })

  it('shows the beginning of a long text, and all of it when asked', async () => {
    const request = `${'Give each charge a key. '.repeat(40)}\n\nThe very end.`
    await panel(plan({ state: 'pending', request }), { '/app/setup': profile('opus:xhigh') })
    const more = await screen.findByRole('button', { name: 'Read all of it' })
    expect(screen.queryByText('The very end.')).toBeNull()
    expect(screen.queryByText(/^No profile is the default/)).toBeNull()
    fireEvent.click(more)
    expect(screen.getByText('The very end.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
  })
})
