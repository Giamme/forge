// The Marketplace (G5): a card per harness with its claims and their sources, the Not installed filter,
// Manage and Install, and the side-by-side table with a source behind every cell.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetCatalogue, OFFER_ROWS } from '@/lib/harnesses'
import { FakeWebSocket } from '@/test/fakes'
import { catalogue, report } from '@/test/harnesses'
import { renderPanel } from '@/test/panel'
import type { PanelDef } from '@/workbench/panels'
import HarnessPanel from './harness'
import MarketplacePanel from './marketplace'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
  forgetCatalogue()
})

const DEF = { id: 'marketplace' } as PanelDef

async function render(values: Record<string, unknown> = {}) {
  const m = await renderPanel(<MarketplacePanel def={DEF} />, { values, routes: { '/app/harnesses/catalogue': catalogue() } })
  m.event('harnesses', report())
  await screen.findByRole('list', { name: 'Harnesses' })
  return m
}

const card = (id: string) => screen.getByRole('listitem', { name: id })

describe('Marketplace', () => {
  it('shows a card per harness, each claim linked to its source', async () => {
    await render()
    expect(within(screen.getByRole('list', { name: 'Harnesses' })).getAllByRole('listitem')).toHaveLength(11)
    expect(within(card('codex')).getByText('0.178.0')).toBeInTheDocument()
    expect(within(card('codex')).getByText('2')).toBeInTheDocument() // models forge's registry runs on it
    expect(within(card('antigravity')).getByText('Not installed')).toBeInTheDocument()
    expect(within(card('codex')).getByRole('link', { name: 'codex maker' })).toHaveAttribute('href', 'https://example.test/codex/maker')
    expect(within(card('codex')).getByRole('link', { name: 'MIT' })).toHaveAttribute('href', 'https://example.test/codex/licence')
    expect(within(card('codex')).getByRole('link', { name: 'low to high' })).toHaveAttribute('href', 'https://example.test/codex/efforts')
    expect(within(card('codex')).getByRole('link', { name: 'source' })).toHaveAttribute('href', 'https://example.test/codex/pitch')
    expect(within(card('codex')).getByRole('button', { name: 'Manage codex' })).toBeInTheDocument()
    expect(within(card('antigravity')).getByRole('button', { name: 'Install antigravity' })).toBeInTheDocument()
  })

  it('keeps to the harnesses not installed, on request', async () => {
    const m = await render()
    fireEvent.click(screen.getByRole('button', { name: 'Not installed' }))
    expect(m.saved.get('harness.market.filter')).toBe('missing')
    expect(within(screen.getByRole('list', { name: 'Harnesses' })).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual(['antigravity'])
  })

  it('shows a harness in This harness, to install or manage it', async () => {
    const m = await render()
    const open = vi.spyOn(m.store, 'openPanel')
    fireEvent.click(within(card('codex')).getByRole('button', { name: 'Manage codex' }))
    expect(m.saved.get('harness.picked')).toBe('codex')
    expect(open).toHaveBeenCalledWith('harness')
    // a press on the card does the same: its name is a key as large as the card
    await userEvent.click(within(card('antigravity')).getByRole('button', { name: 'antigravity' }))
    expect(m.saved.get('harness.picked')).toBe('antigravity')
    expect(open).toHaveBeenCalledTimes(2)
    expect(within(card('antigravity')).getByRole('button', { name: 'antigravity' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('asks for the install from the card itself, through the channel chosen in This harness', async () => {
    const m = await renderPanel(
      <>
        <MarketplacePanel def={DEF} />
        <HarnessPanel def={DEF} />
      </>,
      {
        values: { 'harness.picked': 'antigravity' },
        routes: { '/app/harnesses/catalogue': catalogue(), 'POST /app/commands': { id: 'c1', state: 'prepared', line: 'x', copy: 'x', output: [], prepared: 1, timeout: 1 } },
      },
    )
    m.event('harnesses', report())
    fireEvent.click(await screen.findByRole('button', { name: 'Homebrew' }))
    fireEvent.click(within(card('antigravity')).getByRole('button', { name: 'Install antigravity' }))
    expect(await screen.findByRole('alertdialog', { name: 'Install antigravity with Homebrew?' })).toBeInTheDocument()
    const asked = () => m.fetch.mock.calls.filter(([path, init]) => path === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
    await waitFor(() => expect(asked()).toEqual([{ kind: 'harness.install', harness: 'antigravity', channel: 'brew' }]))
  })

  it('lays the eleven side by side, each cell linked to the page that says so', async () => {
    await render()
    const table = within(screen.getByRole('region', { name: 'Side by side' })).getByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(OFFER_ROWS.length + 1)
    const fast = rows.find((row) => row.textContent?.startsWith('Fast tier'))!
    expect(within(fast).getAllByRole('link').map((link) => link.textContent)).toEqual(['Yes', 'Yes', 'No', 'No', 'No', 'No', 'No', 'No', 'No', 'No', 'No'])
    const shots = rows.find((row) => row.textContent?.startsWith('Screenshots'))!
    expect(within(shots).getAllByRole('link')[0]).toHaveTextContent('Attached')
    expect(within(shots).getAllByRole('link')[0]).toHaveAttribute('href', 'https://example.test/codex/offers')
    for (const link of within(table).getAllByRole('link')) expect(link.getAttribute('href')).toMatch(/^https:\/\//)
  })
})
