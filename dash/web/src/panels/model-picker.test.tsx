// PickModel: a key that asks for a model wherever one is needed, and reads what this machine can run by itself.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetSharedScan } from '@/lib/model-scan'
import { choicesOf } from '@/lib/profile-draft'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { ModelsHere, PickModel } from './model-picker'
import { OneModel } from './one-model'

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

describe('somebody who picks a model without a mouse', () => {
  const key = (name: string | RegExp) => screen.getByRole('button', { name })
  const pick = async (words: string) => {
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Filter models' })).toHaveFocus())
    await userEvent.keyboard(`${words}{Enter}`)
  }

  it('goes on from the model picked, and from the key that asks once it is taken out', async () => {
    function One() {
      const [spec, setSpec] = useState('')
      return (
        <form>
          <OneModel what="cart" value={spec} onChange={setSpec}>
            forge chooses the model
          </OneModel>
          <input aria-label="Why" />
        </form>
      )
    }
    await renderPanel(<One />, { routes: { 'GET /app/models': SCAN } })
    key('forge chooses the model').focus()
    await pick('opus')
    await waitFor(() => expect(key('Another model than opus for cart')).toHaveFocus())
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(key('forge chooses the model')).toHaveFocus()
    // Escape leaves it as it was, and somebody who presses elsewhere is there.
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Filter models' })).toHaveFocus())
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(key('forge chooses the model')).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Filter models' })).toHaveFocus())
    await userEvent.click(screen.getByRole('textbox', { name: 'Why' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('textbox', { name: 'Why' })).toHaveFocus()
  })

  it('stays on the key of a chip as its effort changes, and goes to the one that adds a model with the last chip', async () => {
    function Several({ one }: { one?: boolean }) {
      const [specs, setSpecs] = useState(['opus:high', 'sonnet:medium'].slice(one ? 2 : 0))
      return <ModelsHere one={one} label={one ? 'the planner' : 'hard tasks'} specs={specs} scan={SCAN} choices={choicesOf(SCAN)} onChange={setSpecs} />
    }
    await renderPanel(
      <>
        <Several />
        <Several one />
      </>,
      {},
    )
    key('Effort of opus for hard tasks: high').focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'medium' }))
    await waitFor(() => expect(key('Effort of opus for hard tasks: medium')).toHaveFocus())
    key('Remove opus from hard tasks').focus()
    await userEvent.keyboard('{Enter}')
    expect(key('Remove sonnet from hard tasks')).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(key('Pick a model for hard tasks')).toHaveFocus()

    key('Pick a model for the planner').focus()
    await pick('opus')
    await waitFor(() => expect(key('Another model than opus for the planner')).toHaveFocus())
    key('Remove opus from the planner').focus()
    await userEvent.keyboard('{Enter}')
    expect(key('Pick a model for the planner')).toHaveFocus()
  })
})
