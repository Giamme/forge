// The Harnesses panel (G3): a row per harness with its lamp, version and "update ready", its models,
// what uses it, and its next key; Check now and Scan; a skipped version; no harness at all.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { missing, report, harnessUse } from '@/test/harnesses'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { runSummary } from '@/test/runs'
import type { PanelDef } from '@/workbench/panels'
import HarnessesPanel from './harnesses'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const DEF = { id: 'harnesses' } as PanelDef

async function render(values: Record<string, unknown> = {}, routes: Record<string, unknown> = {}): Promise<PanelHarness> {
  return renderPanel(<HarnessesPanel def={DEF} />, {
    values,
    routes: { '/app/harnesses/usage': { uses: [harnessUse()] }, 'POST /app/commands': { id: 'c1', state: 'prepared', line: 'x', copy: 'x', output: [], prepared: 1, timeout: 1 }, ...routes },
  })
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-harness="${id}"]`)!

function posted(m: PanelHarness, path: string): unknown[] {
  return m.fetch.mock.calls.filter(([p, init]) => p === path && init?.method === 'POST').map(([, init]) => (init?.body ? JSON.parse(String(init.body)) : undefined))
}

describe('Harnesses', () => {
  it('waits for the report, then shows each harness with its version, models, uses and next key', async () => {
    const m = await render()
    expect(document.querySelector('[data-slot="harnesses"]')).toHaveAttribute('aria-busy', 'true')
    m.event('harnesses', report())
    expect(screen.getByRole('table', { name: 'Harnesses' })).toBeInTheDocument()
    expect(within(row('codex')).getByText('0.178.0')).toBeInTheDocument()
    expect(within(row('codex')).getByText('0.180.0 ready')).toBeInTheDocument()
    expect(within(row('codex')).getByRole('img', { name: 'found' })).toBeInTheDocument()
    await waitFor(() => expect(within(row('codex')).getByText('1 session')).toBeInTheDocument())
    expect(within(row('claude')).getByText('idle')).toBeInTheDocument()
    expect(within(row('codex')).getByRole('button', { name: 'Update codex' })).toBeInTheDocument()
    expect(within(row('claude')).queryByRole('button', { name: /^(Update|Install|Link forge|Why) claude$/ })).toBeNull()
    expect(within(row('openclaude')).getByRole('img', { name: 'forge not linked' })).toBeInTheDocument()
    expect(within(row('openclaude')).getByRole('button', { name: 'Link forge openclaude' })).toBeInTheDocument()
    expect(within(row('antigravity')).getByText('Not installed')).toBeInTheDocument()
    expect(within(row('antigravity')).queryByRole('img')).toBeNull() // its lamp would say those words again
    expect(within(row('antigravity')).getByRole('button', { name: 'Install antigravity' })).toBeInTheDocument()
    expect(within(row('grok')).getByText('1')).toBeInTheDocument() // one model in forge's registry
    expect(screen.getByText('Checked for new versions 9 min ago')).toBeInTheDocument()
    m.event('harnesses', report({ no_answer: true }))
    expect(screen.getByText('Asked for new versions 9 min ago, but nothing answered')).toBeInTheDocument()
    expect(screen.getByText('Looked in PATH and 2 known folders')).toBeInTheDocument()
  })

  it('asks before an update, with what uses the harness, and waits for it', async () => {
    const m = await render()
    m.event('harnesses', report())
    await waitFor(() => expect(within(row('codex')).getByText('1 session')).toBeInTheDocument())
    fireEvent.click(within(row('codex')).getByRole('button', { name: 'Update codex' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Update codex to 0.180.0?')).toBeInTheDocument()
    expect(within(dialog).getByText(/1 session uses it now: the update waits for it to end/)).toBeInTheDocument()
    await waitFor(() => expect(posted(m, '/app/commands')).toEqual([{ kind: 'harness.update', harness: 'codex' }]))
    expect(within(dialog).getByRole('button', { name: 'Update when idle' })).toBeInTheDocument()
    // This harness shows the one being updated, during the update and after it.
    expect(m.saved.get('harness.picked')).toBe('codex')
  })

  it('links forge with forge install, and shows a missing harness in This harness', async () => {
    const m = await render()
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('harnesses', report())
    fireEvent.click(within(row('openclaude')).getByRole('button', { name: 'Link forge openclaude' }))
    await waitFor(() => expect(posted(m, '/app/commands')).toEqual([{ kind: 'harness.link' }]))
    expect(m.saved.get('harness.picked')).toBe('openclaude')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(row('antigravity')).getByRole('button', { name: 'Install antigravity' }))
    expect(m.saved.get('harness.picked')).toBe('antigravity')
    expect(open).toHaveBeenCalledWith('harness')
  })

  it('asks for the install of a missing harness from its row, also of the one picked already', async () => {
    const m = await render({ 'harness.picked': 'antigravity' })
    m.event('harnesses', report())
    fireEvent.click(within(row('antigravity')).getByRole('button', { name: 'Install antigravity' }))
    expect(await screen.findByRole('alertdialog', { name: "Install antigravity with Antigravity's installer?" })).toBeInTheDocument()
    await waitFor(() => expect(posted(m, '/app/commands')).toEqual([{ kind: 'harness.install', harness: 'antigravity', channel: 'installer' }]))
  })

  it('only shows a missing harness that one installs by hand', async () => {
    const m = await render()
    const byHand = { channel: 'installer', name: "Antigravity's installer", manual: { note: 'It asks questions, so run it in a terminal.' } }
    m.event('harnesses', report({ install: { antigravity: [byHand] } }))
    fireEvent.click(within(row('antigravity')).getByRole('button', { name: 'Install antigravity' }))
    expect(m.saved.get('harness.picked')).toBe('antigravity')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('picks a harness for This harness, from its row', async () => {
    const m = await render()
    m.event('harnesses', report())
    // With nothing picked, the first update ready is.
    expect(row('codex')).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(within(row('claude')).getByRole('button', { name: 'claude' }))
    expect(m.saved.get('harness.picked')).toBe('claude')
    expect(row('claude')).toHaveAttribute('aria-selected', 'true')
  })

  it('opens a harness that needs nothing: in a folder and with a model of your choice, on the Terminals page', async () => {
    const SESSION = { id: 't9', title: 'claude', command: ['claude'], dir: '/home/u/code/api', harness: 'claude', running: true }
    const m = await render({}, { 'POST /app/harnesses/claude/sessions': SESSION })
    m.event('harnesses', report())
    const start = vi.spyOn(m.store, 'openInTerminals').mockReturnValue()
    fireEvent.click(within(row('claude')).getByRole('button', { name: 'Open claude' }))
    expect(m.saved.get('harness.picked')).toBe('claude')
    const form = await screen.findByRole('form', { name: 'Open claude' })
    m.send('runs', { runs: [runSummary({ repo_root: '/home/u/code/api' })] })
    expect(within(form).queryByRole('combobox', { name: 'Open' })).toBeNull() // the harness is given
    fireEvent.change(within(form).getByRole('combobox', { name: 'In' }), { target: { value: '/home/u/code/api' } })
    fireEvent.change(within(form).getByRole('combobox', { name: 'Model' }), { target: { value: 'sol' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(SESSION))
    expect(posted(m, '/app/harnesses/claude/sessions')).toEqual([{ dir: '/home/u/code/api', model: 'sol' }])
  })

  it('does not offer a version the user skipped', async () => {
    const m = await render({ 'harness.skip.codex': '0.180.0' })
    m.event('harnesses', report())
    expect(within(row('codex')).queryByText('0.180.0 ready')).toBeNull()
    expect(within(row('codex')).queryByRole('button', { name: 'Update codex' })).toBeNull()
  })

  it('checks and scans on request', async () => {
    const m = await render()
    m.event('harnesses', report())
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }))
    await waitFor(() => expect(posted(m, '/app/harnesses/check')).toHaveLength(1))
    await waitFor(() => expect(posted(m, '/app/harnesses/scan')).toHaveLength(1))
    m.event('harnesses', report({ scanning: true, checking: true }))
    expect(screen.getByRole('button', { name: 'Scanning…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled()
    expect(screen.getByText('Checking for new versions')).toBeInTheDocument()
  })

  it('looks at the machine again when one comes back to it after a while: a harness may have been installed in a terminal', async () => {
    const m = await render()
    m.event('harnesses', report())
    m.comeBack()
    fireEvent(window, new Event('focus'))
    expect(posted(m, '/app/harnesses/scan')).toHaveLength(0) // it did just now
    m.event('harnesses', report({ at: Date.now() - 61_000 }))
    expect(posted(m, '/app/harnesses/scan')).toHaveLength(0) // nobody came back yet
    fireEvent(window, new Event('focus'))
    expect(posted(m, '/app/harnesses/scan')).toHaveLength(1)
    m.event('harnesses', report({ at: Date.now() - 61_000, scanning: true }))
    fireEvent(window, new Event('focus'))
    expect(posted(m, '/app/harnesses/scan')).toHaveLength(1) // it looks now
  })

  it('points to the Marketplace when no harness is installed', async () => {
    const m = await render()
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('harnesses', report({ harnesses: ['codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok'].map((id) => missing(id)) }))
    expect(screen.getByText('No harness on this machine')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the Marketplace' }))
    expect(open).toHaveBeenCalledWith('marketplace')
  })

  it('keeps its keys in read-only mode, where the dialog shows the command to copy', async () => {
    const m = await render()
    m.event('status', { read_only: true, data_server: { state: 'up' } })
    m.event('harnesses', report({ read_only: true }))
    expect(within(row('claude')).getByRole('button', { name: 'Open claude' })).toBeDisabled() // no terminal opens
    expect(within(row('codex')).getByRole('button', { name: 'Update codex' })).toBeEnabled()
    fireEvent.click(within(row('openclaude')).getByRole('button', { name: 'Link forge openclaude' }))
    expect(within(await screen.findByRole('alertdialog')).getByText('Read-only: copy the command')).toBeInTheDocument()
  })
})
