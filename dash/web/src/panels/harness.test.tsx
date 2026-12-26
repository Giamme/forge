// This harness (G4, G5): an installed harness with its update (the lines, what uses it, Update, Skip),
// one updated by hand, and a missing one with its channels and Install.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetCatalogue } from '@/lib/harnesses'
import { FakeWebSocket } from '@/test/fakes'
import { catalogue, report, harnessUse } from '@/test/harnesses'
import { renderPanel, type PanelHarness } from '@/test/panel'
import type { PanelDef } from '@/workbench/panels'
import HarnessPanel from './harness'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
  forgetCatalogue()
})

const DEF = { id: 'harness' } as PanelDef
const PREPARED = { id: 'c1', state: 'prepared', line: 'x', copy: 'x', output: [], prepared: 1, timeout: 1 }

async function render(picked: string, uses = [harnessUse()]): Promise<PanelHarness> {
  const m = await renderPanel(<HarnessPanel def={DEF} />, {
    values: { 'harness.picked': picked },
    routes: { '/app/harnesses/usage': { uses }, '/app/harnesses/catalogue': catalogue(), 'POST /app/commands': PREPARED },
  })
  m.event('harnesses', report())
  return m
}

function posted(m: PanelHarness): unknown[] {
  return m.fetch.mock.calls.filter(([p, init]) => p === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

// typed is what was typed into a terminal that the panel opened, and not run.
function typed(m: PanelHarness): unknown[] {
  return m.fetch.mock.calls.filter(([p, init]) => p === '/app/terminals' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

const byAdmin = (copy: string) => ({
  copy,
  runs: true,
  note: 'npm keeps its packages in /usr/local/lib/node_modules, which only an administrator may change. Run this in a terminal, which asks for your password.',
})

const willRun = () => [...document.querySelectorAll('[data-slot="will-run"] code')].map((code) => code.textContent)

describe('This harness', () => {
  it('shows an update ready: what it runs, what uses the harness, and keys to update or skip it', async () => {
    const m = await render('codex')
    expect(screen.getByText('Update ready')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'codex 0.180.0' })).toBeInTheDocument()
    expect(screen.getByText('Installed 0.178.0')).toBeInTheDocument()
    expect(willRun()).toEqual(['npm install -g @openai/codex@latest', 'codex --version', 'forge doctor'])
    expect(screen.getByText('Through npm under nvm, the way it was installed, into ~/.nvm/…/v24.18.0')).toBeInTheDocument()
    expect(await screen.findByText('In use by 1 session.')).toBeInTheDocument()
    expect(screen.getByText('The update waits for it.')).toBeInTheDocument()
    expect(screen.getByText('~/.local/bin/codex')).toBeInTheDocument()
    expect(screen.getByTitle(/^sol → /)).toHaveTextContent('2: sol, luna')
    // Where forge's skill is, not the same word twice.
    expect(screen.getByTitle('~/.codex/skills/forge')).toHaveTextContent('Linked: ~/.codex/skills/forge')
    fireEvent.click(screen.getByRole('button', { name: 'Update when idle' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.update', harness: 'codex' }]))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip 0.180.0' }))
    expect(m.saved.get('harness.skip.codex')).toBe('0.180.0')
    expect(screen.getByText('Up to date')).toBeInTheDocument()
    expect(screen.getByText('0.180.0 (skipped), checked 9 min ago')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
  })

  it('updates at once when nothing uses the harness', async () => {
    await render('codex', [])
    await waitFor(() => expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument())
    expect(screen.queryByText(/In use by/)).toBeNull()
  })

  it('says how to update a harness the app does not update itself', async () => {
    await render('grok')
    expect(screen.getByText('Update by hand')).toBeInTheDocument()
    expect(screen.getByText('grok updates itself when it starts.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
  })

  it('says once that a harness was installed another way', async () => {
    const m = await render('claude', [])
    const rows = () => [...document.querySelectorAll('[data-slot="key-value"] > :first-child')].map((name) => name.textContent)
    expect(rows()).toContain('Installed')
    const made = report()
    const note = 'The app cannot tell how it was installed (~/apps/claude): update it the way you installed it.'
    m.event('harnesses', {
      ...made,
      harnesses: made.harnesses.map((one) => (one.id === 'claude' ? { ...one, channel: { id: 'other', name: 'another way' } } : one)),
      update: { ...made.update, claude: { harness: 'claude', manual: { note } } },
    })
    await waitFor(() => expect(screen.getByText(note)).toBeInTheDocument())
    expect(rows()).toEqual(['Found at', 'forge skill', 'Models', 'About'])
    expect(screen.queryByText(/another way/i)).toBeNull()
  })

  it('opens a terminal with the update that only an administrator may do, while there is one', async () => {
    const m = await render('codex', [])
    const manual = byAdmin('sudo npm install -g @openai/codex@latest')
    const here = report()
    const admins = { ...here, update: { ...here.update, codex: { manual } } }
    m.event('harnesses', admins)
    expect(screen.getByText('Update by hand')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Command' })).toHaveTextContent(manual.copy)
    expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open a terminal' }))
    await waitFor(() => expect(typed(m)).toEqual([{ typed: manual.copy, title: 'Update codex' }]))
    m.event('harnesses', { ...admins, newest: { ...here.newest, codex: { ...here.newest.codex, state: 'current' } } })
    expect(screen.queryByText('Update by hand')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open a terminal' })).toBeNull()
  })

  it('offers nothing for one that has just come, before its channel has said what is the newest', async () => {
    const m = await render('codex', [])
    const { codex, ...others } = report().newest
    m.event('harnesses', report({ newest: others }))
    expect(screen.getByRole('heading', { name: 'codex 0.178.0' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Update' })).toBeNull()
    expect(willRun()).toEqual([])
    m.event('harnesses', report({ newest: { ...others, codex: { ...codex, state: 'error', detail: 'it answered 500' } } }))
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument()
    m.event('harnesses', report({ newest: others, checks: 'off' }))
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument()
  })

  it('opens a terminal with the install that only an administrator may do', async () => {
    const m = await render('antigravity', [])
    const manual = byAdmin('sudo npm install -g antigravity')
    m.event('harnesses', { ...report(), install: { antigravity: [{ channel: 'npm', name: 'npm', manual }] } })
    expect(screen.getByText('Install by hand')).toBeInTheDocument()
    expect(screen.getByText(manual.note)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open a terminal' }))
    await waitFor(() => expect(typed(m)).toEqual([{ typed: manual.copy, title: 'Install antigravity' }]))
  })

  it('links forge into a harness that does not have it', async () => {
    const m = await render('openclaude', [])
    expect(screen.getByText('Not linked')).toHaveTextContent('Not linked: its link leads nowhere')
    fireEvent.click(screen.getByRole('button', { name: 'Link forge' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.link' }]))
  })

  it('installs a missing harness through the channel picked, with its exact line', async () => {
    const m = await render('antigravity', [])
    expect(screen.getByText('Not installed')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'antigravity' })).toBeInTheDocument()
    expect(await screen.findByText('What antigravity is best at.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: "antigravity's documentation" })).toHaveAttribute('href', 'https://example.test/antigravity/docs')
    expect(willRun()).toEqual(['curl -fsSL https://antigravity.google/install.sh | sh'])
    fireEvent.click(screen.getByRole('button', { name: 'Homebrew' }))
    expect(willRun()).toEqual(['brew install --cask antigravity'])
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.install', harness: 'antigravity', channel: 'brew' }]))
  })

  it('shows a command to copy, and runs none, in read-only mode', async () => {
    const m = await render('antigravity', [])
    m.event('status', { read_only: true, data_server: { state: 'up' } })
    m.event('harnesses', report({ read_only: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    const dialog = within(await screen.findByRole('alertdialog'))
    expect(dialog.getByText('Read-only: copy the command')).toBeInTheDocument()
    expect(await dialog.findByRole('button', { name: /^Copy command/ })).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'Install' })).toBeNull()
  })

  it('opens no session in read-only mode', async () => {
    const m = await render('codex', [])
    m.event('harnesses', report({ read_only: true }))
    expect(screen.getByRole('button', { name: 'Open a session' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Update' })).toBeEnabled()
  })
})
