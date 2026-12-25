// Harness defaults: the model and the folder a session you open starts with, a harness opened from its row, and how
// the harnesses are kept up to date.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TAB_SETTINGS } from '@/lib/settings'
import { FakeWebSocket } from '@/test/fakes'
import { report } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { notOnPage } from '@/test/settings'
import HarnessSettingsPanel from './harness-settings'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

async function show(values: Record<string, unknown> = {}, over: Parameters<typeof report>[0] = {}, routes: Record<string, unknown> = {}) {
  const m = await renderPanel(<HarnessSettingsPanel />, { values, routes })
  m.event('harnesses', report(over))
  m.send('runs', { runs: [runSummary({ repo: '/src/forge', repo_root: '/src/forge' })] })
  return m
}

const sessions = () => within(screen.getByRole('region', { name: 'Your sessions' }))
const updates = () => within(screen.getByRole('region', { name: 'Updates' }))

describe('Harness defaults', () => {
  it('has each setting that is found by name', async () => {
    await show()
    expect(notOnPage(TAB_SETTINGS.harnesses)).toEqual([])
  })

  it('has a model for each harness of this machine, and names the ones that are not here', async () => {
    const m = await show({ 'terminal.launch.models': { claude: 'luna' } })
    expect(sessions().getAllByRole('combobox', { name: /^Model of a new/ })).toHaveLength(5)
    expect(sessions().getByRole('combobox', { name: 'Model of a new claude session' })).toHaveValue('luna')
    const codex = sessions().getByRole('combobox', { name: 'Model of a new codex session' })
    expect(codex).toHaveValue('')
    fireEvent.change(codex, { target: { value: 'sol' } })
    expect(m.saved.get('terminal.launch.models')).toEqual({ claude: 'luna', codex: 'sol' })
    // back to its own default, by the key beside the choice
    fireEvent.click(sessions().getByRole('button', { name: 'Reset claude' }))
    expect(m.saved.get('terminal.launch.models')).toEqual({ codex: 'sol' })
    expect(sessions().getByText(/^Not on this machine: antigravity\./)).toBeInTheDocument()
    expect(sessions().getByRole('link', { name: 'Install one' })).toHaveAttribute('href', '#/library/harnesses/marketplace')
  })

  it('opens a harness from its row with the folder and the model that stand there', async () => {
    const m = await show({ 'terminal.launch.models': { codex: 'luna' }, 'terminal.launch.dir': '/src/forge' })
    expect(sessions().getByRole('combobox', { name: 'Folder' })).toHaveValue('/src/forge')
    await userEvent.click(sessions().getByRole('button', { name: 'Open a codex session' }))
    const form = within(await screen.findByRole('form', { name: 'Open codex' }))
    expect(screen.getByRole('dialog', { name: 'Open a codex session' })).toBeInTheDocument()
    expect(form.getByRole('combobox', { name: 'In' })).toHaveValue('/src/forge')
    expect(form.getByRole('combobox', { name: 'Model' })).toHaveValue('luna')
    // a model picked in the form is for that session: the setting stays
    fireEvent.change(form.getByRole('combobox', { name: 'Model' }), { target: { value: 'sol' } })
    expect(m.saved.get('terminal.launch.models')).toBeUndefined()
  })

  it('saves when to look for updates and when to install them', async () => {
    const m = await show()
    expect(updates().getByRole('button', { name: 'Once a day' })).toHaveAttribute('aria-pressed', 'true')
    expect(updates().getByRole('button', { name: 'When I say so' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(updates().getByRole('button', { name: 'Only on Check now' }))
    fireEvent.click(updates().getByRole('button', { name: 'When no session uses it' }))
    expect(m.saved.get('harnesses.checks')).toBe('off')
    expect(m.saved.get('harnesses.updates')).toBe('idle')
    expect(updates().getByText(/A newer version installs once nothing uses the harness/)).toBeInTheDocument()
  })

  it('checks now, and says so when it could not', async () => {
    const m = await show({}, {}, { 'POST /app/harnesses/check': new Response(JSON.stringify({ error: 'no network' }), { status: 502 }) })
    fireEvent.click(updates().getByRole('button', { name: 'Check now' }))
    await waitFor(() => expect(m.fetch.mock.calls.some(([path, init]) => path === '/app/harnesses/check' && init?.method === 'POST')).toBe(true))
    expect(await updates().findByText('no network')).toBeInTheDocument()
  })

  it('installs and opens nothing in a read-only app', async () => {
    await show({}, { read_only: true })
    expect(updates().getByRole('button', { name: 'When no session uses it' })).toBeDisabled()
    expect(updates().getByText('The app is read-only: nothing installs.')).toBeInTheDocument()
    expect(sessions().getByRole('button', { name: 'Open a codex session' })).toBeDisabled()
  })
})
