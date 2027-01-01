// The key that names who answers in a chat, and its list: Forge, the extensions that are on, and behind one line those that are
// not, which are turned on from there.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { AGENTS, DESIGN, OFF } from '@/test/agents'
import { renderPanel } from '@/test/panel'
import type { Agent } from '@/lib/chat-who'
import type { Extension } from '@/lib/extensions'
import { WhoChip } from './who-chip'

async function chip({ at = null, extensions = AGENTS, routes = {} }: { at?: Agent | null; extensions?: Extension[]; routes?: Record<string, unknown> } = {}) {
  const picked = vi.fn()
  const h = await renderPanel(<WhoChip at={at} onPick={picked} />, { routes })
  h.event('extensions', { dir: '/x', extensions })
  const open = async () => {
    await userEvent.click(screen.getByRole('button', { name: /^Who answers/ }))
    return screen.findByRole('listbox', { name: 'Who can answer' })
  }
  return { h, picked, open }
}

const rows = (list: HTMLElement) => within(list).getAllByRole('option').map((row) => row.textContent)

it('names who has the chat, and lists who else can, each with what one would pick it for', async () => {
  const { picked, open } = await chip({ at: { key: DESIGN.key, chat: 'designer' } })
  expect(screen.getByRole('button', { name: /^Who answers/ })).toHaveTextContent('Design')
  const list = await open()
  expect(rows(list)).toEqual(['ForgePlans and starts runs', 'DesignDraw a screen, picked now', 'CIWhy did CI fail?', 'AtlasAsk the map', 'ZooThe keeper', '1 more is not turned on'])
  expect(within(list).getByRole('option', { selected: true })).toHaveTextContent('Design')
  await userEvent.click(within(list).getByRole('option', { name: /^CI/ }))
  expect(picked).toHaveBeenCalledWith(expect.objectContaining({ name: 'CI', at: { key: 'built-in:ci', chat: 'mechanic' } }))
  expect(screen.queryByRole('listbox')).toBeNull()
})

it('finds one by what it does, with the keys alone', async () => {
  const { picked, open } = await chip()
  const list = await open()
  await userEvent.keyboard('screens')
  expect(rows(list)).toEqual(['DesignDraw a screen'])
  await userEvent.keyboard('{Enter}')
  expect(picked).toHaveBeenCalledWith(expect.objectContaining({ name: 'Design' }))
})

it('says so when none does that', async () => {
  const { open } = await chip()
  await open()
  await userEvent.keyboard('submarines')
  expect(screen.getByText('No extension here does that.')).toBeInTheDocument()
})

it('turns on one that was allowed before, and gives it the chat once it is on', async () => {
  const asked: unknown[] = []
  const { h, picked, open } = await chip({
    routes: {
      'POST /app/extensions/enable': (body: unknown) => {
        asked.push(body)
        return { dir: '/x', extensions: [] }
      },
    },
  })
  const list = await open()
  await userEvent.click(within(list).getByRole('option', { name: /not turned on/ }))
  await userEvent.click(within(list).getByRole('option', { name: /^Speak/ }))
  await waitFor(() => expect(asked).toHaveLength(1))
  expect(picked).not.toHaveBeenCalled()
  h.event('extensions', { dir: '/x', extensions: [DESIGN, { ...OFF, state: 'on' }] })
  await waitFor(() => expect(picked).toHaveBeenCalledWith(expect.objectContaining({ name: 'Speak' })))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('asks first where nobody allowed it yet, and leaves the chat as it is on "Not now"', async () => {
  const { picked, open } = await chip({ extensions: [DESIGN, { ...OFF, state: 'consent' }] })
  await open()
  await userEvent.keyboard('speak{Enter}')
  const dialog = await screen.findByRole('dialog', { name: 'Turn on Speak?' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Not now' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(picked).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /^Who answers/ })).toHaveTextContent('Forge')
})
