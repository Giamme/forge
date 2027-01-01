// Add panel in the page header: every panel not on the page with what it shows, found by typing; Enter adds one and
// closes the list, Ctrl Enter adds one and keeps it open; an extension's page has it in its menu.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import { PrefsStore } from '@/lib/prefs'
import { FakeWebSocket, fakeSocket, stubFetch } from '@/test/fakes'
import { registry } from './registry'

afterEach(() => {
  cleanup() // before the fetch goes: the page saves its layout as it closes
  registry.clear()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const tabs = () => [...document.querySelectorAll('[data-slot=panel-tab], .dv-tab')].map((tab) => tab.textContent)

async function renderAt(address: string) {
  stubFetch({ '/app/prefs': { 'setup.done': true }, '/app/layouts': { layouts: [], read_only: false } })
  window.history.replaceState(null, '', `/${address}`)
  render(<App socket={fakeSocket()} prefs={new PrefsStore()} />)
  await waitFor(() => expect(document.querySelector('[data-slot=page-header]')).not.toBeNull())
  act(() => FakeWebSocket.last().open())
  await act(() => new Promise<void>((resolve) => setTimeout(resolve))) // the settings the app answers with
}

async function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: 'Add panel' }))
  const list = await screen.findByRole('dialog', { name: 'Add a panel to this page' })
  return { list, field: within(list).getByRole('combobox', { name: 'Find a panel' }) }
}

describe('Add panel', () => {
  it('says what each panel shows and where it lands, and Enter adds the one found', async () => {
    await renderAt('#/library/models/registry')
    const { list, field } = await openPicker()
    expect(within(list).getAllByRole('group')[0]).toHaveAccessibleName('Library')
    expect(within(list).queryByRole('option', { name: /^Models\b/ })).toBeNull() // it is on this page
    expect(within(list).getByRole('option', { name: /^This harness detail pane The harness you picked/ })).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'chats' } })
    const chats = await within(list).findByRole('option', { name: /^Chats Every chat forge keeps/ })
    expect(chats).toHaveAttribute('data-highlighted')
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add a panel to this page' })).toBeNull())
    expect(tabs()).toContain('Chats')
  })

  it('keeps the list open on Ctrl Enter, without the panel just added', async () => {
    await renderAt('#/library/models/registry')
    const { list, field } = await openPicker()
    fireEvent.change(field, { target: { value: 'chats' } })
    await within(list).findByRole('option', { name: /^Chats/ })
    fireEvent.keyDown(field, { key: 'Enter', code: 'Enter', ctrlKey: true })
    await waitFor(() => expect(tabs()).toContain('Chats'))
    expect(screen.getByRole('dialog', { name: 'Add a panel to this page' })).toBeInTheDocument()
    await waitFor(() => expect(within(list).queryByRole('option', { name: /^Chats/ })).toBeNull())
    expect(within(list).getAllByRole('option').map((option) => option.textContent)).toEqual([expect.stringMatching(/^Chat\s*A talk/)])
  })

  it('gives its place to Locked on a locked page, which unlocks it, and is not there on a page of no panels', async () => {
    await renderAt('#/library/models/registry')
    const header = within(document.querySelector<HTMLElement>('[data-slot=page-header]')!)
    fireEvent.click(header.getByRole('button', { name: 'More for this page' }))
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Lock this page' }))
    const locked = await header.findByRole('button', { name: 'Locked: unlock this page' })
    expect(header.queryByRole('button', { name: 'Add panel' })).toBeNull()
    fireEvent.click(locked)
    expect(await header.findByRole('button', { name: 'Add panel' })).toBeInTheDocument()
    act(() => {
      window.location.hash = '#/workspaces'
    })
    await waitFor(() => expect(header.queryByRole('button', { name: 'Add panel' })).toBeNull())
    expect(header.queryByRole('button', { name: /^Locked/ })).toBeNull()
  })
})
