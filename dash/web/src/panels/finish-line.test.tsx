// What stays of a run (E14): its retro, the notes for the next session, where it lives, Export and Delete, the delete only
// after its dry run; and Finish line, the same under how the run ended.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail, task } from '@/test/runs'
import FinishLinePanel from './finish-line'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000

// A finished run: both tasks merged, verified, reviewed.
function finishedRun() {
  return runDetail({
    counts: { MERGED: 2 },
    verification_status: 'PASS',
    verification: { status: 'PASS', command: 'pytest -q', state: null, mode: null },
    tasks: [task(), task({ id: 'tests', title: 'Tests' })],
    timeline: { started: T0, ended: T0 + 2280, runs: [], verifications: [] },
    final_review: {
      name: 'final-review',
      source: 'run',
      at: T0 + 2200,
      published: true,
      verdict: 'PASS',
      state: 'done',
      spec: 'opus:high',
      threshold: 'P2',
      outdated: false,
      merged_since: [],
      findings: { P0: 0, P1: 0, P2: 0, P3: 1, unlabelled: 0, plausible: 0, confirmed: 1, worst: 'P3' },
      execution: null,
      started: T0 + 2000,
      ended: T0 + 2200,
      duration_s: 200,
    },
    retro: { text: '# Retro\nThe tests lane was slow.', notes: 3, user: 1, forge: 2, unsure: 0, verified: 1, claimed: 2, blocking: 0 },
    handoff: { driver: null, notes: [{ at: T0 + 2300, actor: 'claude', text: 'Docs still name the old flag.' }], notes_total: 1 },
  })
}

function prepared(body: { kind: string; dry_run?: boolean }, id = 'c1'): CommandState {
  const line = `forge runs rm /runs/k1 ${body.dry_run ? '--dry-run' : '--yes'}`
  return { id, kind: body.kind, run: 'k1', line, copy: line, state: 'prepared', output: [], prepared: 1, timeout: 900, dry_run: body.dry_run }
}

async function panel(run = finishedRun(), routes = {}) {
  const bodies: { kind: string; dry_run?: boolean }[] = []
  const h = await renderPanel(<FinishLinePanel />, {
    values: { selection: { run: 'k1', task: null } },
    routes: {
      'POST /app/commands': (body: { kind: string; dry_run?: boolean }) => {
        bodies.push(body)
        return prepared(body, `c${bodies.length}`)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'runs.rm', dry_run: true }), state: 'running' },
      'POST /app/commands/c2/run': { ...prepared({ kind: 'runs.rm' }, 'c2'), state: 'running' },
      ...routes,
    },
  })
  h.send('run:k1', run)
  await screen.findByRole('region', { name: 'The run itself' })
  return { h, bodies }
}

const part = (name: string) => screen.getByText(name).closest('details')!

describe('Finish line', () => {
  it('says how the run ended', async () => {
    await panel()
    expect(screen.getByRole('heading', { level: 2, name: 'Finished' })).toBeInTheDocument()
    expect(screen.getByText(/payments-api · 2 of 2 done · 38m · ended/)).toBeInTheDocument()
  })

  it('opens on the retro and the notes of a run that has some, with where it lives folded', async () => {
    await panel()
    expect(within(part('Retro')).getByText('3 notes')).toBeInTheDocument()
    expect(within(part('Retro')).getByText('1 for you to fix · 2 for forge to fix')).toBeInTheDocument()
    expect(within(part('Retro')).getByText(/The tests lane was slow/)).toBeInTheDocument()
    expect(within(part('Notes for the next session')).getByText('Docs still name the old flag.')).toBeInTheDocument()
    expect(screen.queryByText('/home/me/.forge/runs/k1')).toBeNull()
    await userEvent.click(screen.getByText('Where it lives, and how it was made'))
    const facts = part('Where it lives, and how it was made')
    expect(within(facts).getByText('/home/me/.forge/runs/k1')).toBeInTheDocument()
    expect(within(facts).getByText('45 min')).toBeInTheDocument()
    expect(within(facts).getByRole('button', { name: 'Copy the path of its folder' })).toBeInTheDocument()
  })

  it('has no retro for a run that kept none, and its notes folded while there are none', async () => {
    await panel(runDetail())
    expect(screen.queryByText('Retro')).toBeNull()
    expect(screen.queryByLabelText('A note for the next session')).toBeNull()
    await userEvent.click(screen.getByText('Notes for the next session'))
    expect(screen.getByLabelText('A note for the next session')).toBeInTheDocument()
  })

  it('says who drives the run, when it is not this app', async () => {
    const driver = { harness: 'claude', session: null, since: T0, last_seen: Date.now() / 1000 - 200, stale: true }
    await panel(runDetail({ handoff: { driver, notes: [{ at: T0, actor: 'ui', text: 'Go on.' }], notes_total: 1 } }))
    expect(screen.getByText(/^claude has driven this run since .* last seen 3 min ago\. Another session may take it over\.$/)).toBeInTheDocument()
    cleanup()
    await panel(runDetail({ handoff: { driver: { ...driver, harness: 'forge-dash' }, notes: [{ at: T0, actor: 'ui', text: 'Go on.' }], notes_total: 1 } }))
    expect(screen.queryByText(/has driven this run/)).toBeNull()
  })

  it('leaves a handoff note through the confirm dialog', async () => {
    const { bodies } = await panel()
    await userEvent.type(screen.getByLabelText('A note for the next session'), 'Check the docs flag first.')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByText('Leave this note for the next session?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'handoff.note', run: 'k1', text: 'Check the docs flag first.' }])
  })

  it('keeps a note you are writing while another page shows', async () => {
    const { h } = await panel()
    await userEvent.type(screen.getByLabelText('A note for the next session'), 'Check the docs')
    h.comeBack()
    expect(await screen.findByLabelText('A note for the next session')).toHaveValue('Check the docs')
  })

  it('exports with texts and full paths left out unless asked for', async () => {
    const files: string[] = []
    const took = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push(`${this.download} ${this.href}`)
    })
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (file: Blob) => `blob:${file.size}`, revokeObjectURL: () => {} }))
    const file = (text: string) => () => new Response(text, { headers: { 'Content-Disposition': 'attachment; filename="forge-run-k1.html"' } })
    let come = () => {}
    const slow = new Promise<void>((resolve) => (come = resolve))
    await panel(finishedRun(), {
      'GET /api/runs/k1/export?texts=0&paths=0': () => slow.then(file('short')),
      'GET /api/runs/k1/export?texts=1&paths=1': file('with all of it'),
    })
    const open = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Export' }))
      return within(await screen.findByRole('alertdialog'))
    }
    let dialog = await open()
    expect(dialog.getByText(/loads three\.js from cdn\.jsdelivr\.net/)).toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Export' }))
    expect(dialog.getByRole('button', { name: 'Exporting…' })).toBeDisabled()
    expect(files).toEqual([])
    come()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(files).toEqual(['forge-run-k1.html blob:5'])

    dialog = await open()
    await userEvent.click(dialog.getByLabelText(/With prompts, reports, logs and diffs/))
    expect(dialog.getByText(/Share this file only with people who may read/)).toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Export' })) // which this app does not answer
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Export' })).toBeEnabled())
    await userEvent.click(dialog.getByLabelText(/Hide local paths/))
    await userEvent.click(dialog.getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(files).toEqual(['forge-run-k1.html blob:5', 'forge-run-k1.html blob:14']))
    took.mockRestore()
  })

  it('deletes only after its dry run, with the choices made', async () => {
    const { h, bodies } = await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const choices = await screen.findByRole('alertdialog')
    await userEvent.click(within(choices).getByLabelText(/Remove its worktrees/))
    await userEvent.click(within(choices).getByRole('button', { name: 'Dry run' }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByText('Delete this run?')).toBeInTheDocument())
    expect(bodies).toEqual([{ kind: 'runs.rm', run: 'k1', archive: true, worktrees: true, branches: false, dry_run: true }])
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    expect(bodies).toHaveLength(1) // nothing but the dry run so far
    h.event('command:c1', { ...prepared({ kind: 'runs.rm', dry_run: true }), state: 'done', exit: 0, output: [{ stream: 'out', text: '  ok   remove     would remove /plans/p1 (144.5 KB)\n  worktree  /w/a  forge/p1/a  (run)\nforge runs rm: dry run, nothing was changed\n' }] })
    expect(await within(dialog).findByText("Its files go (144.5 KB), with a copy in forge's archive. Its worktree goes.")).toBeInTheDocument()
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]).toEqual({ kind: 'runs.rm', run: 'k1', archive: true, worktrees: true, branches: false })
    const del = await within(screen.getByRole('alertdialog')).findByRole('button', { name: 'Delete' })
    expect(del).toHaveAttribute('data-variant', 'destructive')
  })

  it('keeps Delete off while the run is at work', async () => {
    await panel(runDetail())
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(screen.getByRole('heading', { level: 2, name: 'Still at work' })).toBeInTheDocument()
  })
})
