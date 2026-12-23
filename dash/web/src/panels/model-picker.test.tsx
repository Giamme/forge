// PickModel: a key that asks for a model wherever one is needed, and reads what this machine can run by itself.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetSharedScan } from '@/lib/model-scan'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { PickModel } from './model-picker'

afterEach(() => {
  cleanup()
  forgetSharedScan()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

async function render(models: unknown) {
  const onPick = vi.fn()
  const m = await renderPanel(
    <PickModel label="The model that tries again" onPick={onPick}>
      Another model
    </PickModel>,
    { routes: { 'GET /app/models': models } },
  )
  return { ...m, onPick }
}
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Another model' }))

describe('a key that asks for a model', () => {
  it('reads the models when it opens, and gives the one picked as forge names it', async () => {
    const { fetch, onPick } = await render(SCAN)
    expect(fetch.mock.calls.some(([path]) => path === '/app/models')).toBe(false)
    open()
    const filter = await screen.findByRole('combobox', { name: 'Filter models' })
    expect(screen.getByRole('dialog', { name: 'The model that tries again' })).toBeInTheDocument()
    await waitFor(() => expect(filter).toHaveFocus())
    await userEvent.type(filter, 'gpt 7{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('github-copilot/gpt-7-sol:medium:opencode')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says so when they cannot be read, and reads them again on asking', async () => {
    let answers = 0
    await render(() => (answers++ ? SCAN : new Response('{"error":"unavailable","detail":"forge gave no answer"}', { status: 503 })))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('The models could not be read: forge gave no answer')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('listbox', { name: 'Models on this machine' })).toBeInTheDocument()
  })

  it('says when no model runs here', async () => {
    await render({ ...SCAN, catalog: [] })
    open()
    expect(await screen.findByText('No model runs on this machine yet: install a harness first, in the Library.')).toBeInTheDocument()
  })
})
