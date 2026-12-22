// Available models: the harness filter, the models no harness here runs on request, Update lists, and a
// scan the app refused.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetSharedScan } from '@/lib/model-scan'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import MachineModelsPanel from './machine-models'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  forgetSharedScan()
})

describe('available models', () => {
  it('filters by harness, and shows what does not run here on request', async () => {
    await renderPanel(<MachineModelsPanel />, { routes: { '/app/models': SCAN } })
    const table = await screen.findByRole('table', { name: 'Available models' })
    expect(within(table).getAllByRole('rowgroup').map((g) => g.getAttribute('aria-label'))).toEqual([null, 'claude-opus', 'gpt-sol', 'llama'])
    fireEvent.click(within(screen.getByRole('group', { name: 'Harness' })).getByRole('button', { name: /claude/ }))
    expect(within(table).queryByText('ollama/llama4')).toBeNull()
    fireEvent.click(within(screen.getByRole('group', { name: 'Harness' })).getByRole('button', { name: 'Any' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Not runnable here too' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Latest only' }))
    expect(within(table).getByRole('rowgroup', { name: 'gpt-oss-120b' })).toBeInTheDocument()
    expect(within(table).getByText(/not in opencode's own list/)).toBeInTheDocument()
  })

  it('updates the lists, and says why a scan failed', async () => {
    const m = await renderPanel(<MachineModelsPanel />, { routes: { '/app/models': SCAN, 'POST /app/models/scan': () => new Response(JSON.stringify({ error: 'read-only', detail: 'the app is read-only' }), { status: 403 }) } })
    fireEvent.click(await screen.findByRole('button', { name: 'Update lists' }))
    await waitFor(() => expect(m.fetch.mock.calls.some(([p, init]) => p === '/app/models/scan' && init?.body === '{"refresh":true}')).toBe(true))
    expect(await screen.findByText('The scan failed: the app is read-only')).toBeInTheDocument()
  })

  it('waits for the scan of another window, and shows what that one found', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      let asked = 0
      const theirs = { ...SCAN, scanned_at: new Date().toISOString(), catalog: SCAN.catalog!.map((row) => (row.harness === 'claude' ? { ...row, model: 'claude-opus-6' } : row)) }
      await renderPanel(<MachineModelsPanel />, {
        routes: {
          'GET /app/models': () => (asked++ < 2 ? SCAN : theirs),
          'POST /app/models/scan': () => new Response(JSON.stringify({ error: 'busy', detail: 'a scan is running' }), { status: 409 }),
        },
      })
      fireEvent.click(await screen.findByRole('button', { name: 'Scan again' }))
      expect(await screen.findByText('Asking the harnesses…')).toBeInTheDocument()
      await vi.advanceTimersByTimeAsync(5000)
      expect(await screen.findByText('claude-opus-6')).toBeInTheDocument()
      expect(screen.queryByText(/The scan failed/)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('picks a model for the Model pane, by the name forge counts it by', async () => {
    const m = await renderPanel(<MachineModelsPanel />, { routes: { '/app/models': SCAN } })
    const table = await screen.findByRole('table', { name: 'Available models' })
    const opus = SCAN.catalog!.find((row) => row.harness === 'claude')!
    fireEvent.click(within(table).getByRole('button', { name: opus.model }))
    await waitFor(() => expect(m.saved.get('models.picked')).toBe(opus.alias))
    expect(within(table).getByRole('button', { name: opus.model })).toHaveAttribute('aria-pressed', 'true')
  })
})
