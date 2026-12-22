// The Workspaces area's controls (Z24) and the "What moved" sheet (Z29), on a real workbench.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IWatermarkPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { Watermark } from './chrome'
import { WorkbenchProvider } from './context'
import { MOVED_KEY } from './migrate-v1'
import { PageHeader } from './PageHeader'
import { Sidebar } from './Sidebar'
import { tour } from './tour'
import { WhatMoved } from './WhatMoved'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderShell(values: Record<string, unknown> = {}, hash = '') {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] }, '/api/runs': { runs: [] } })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Sidebar />
        <PageHeader />
        <WhatMoved />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

describe('New workspace', () => {
  it('makes a blank one under the name given, and goes to it', async () => {
    const user = userEvent.setup()
    const m = renderShell({}, '#/workspaces')
    await user.click(screen.getByRole('button', { name: 'New workspace' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Blank…' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'New workspace' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Night watch')
    await user.click(within(dialog).getByRole('button', { name: 'Make the workspace' }))
    await waitFor(() => expect(m.store.page()?.id).toBe('workspaces'))
    const id = m.store.workspaceShown()!
    expect([...m.layouts.values()].map((l) => l.name)).toEqual(['Night watch'])
    expect(window.location.hash).toBe(`#/workspaces/${id}`)
    expect(await screen.findByRole('link', { name: 'Night watch' })).toHaveAttribute('aria-current', 'page')
  })

  it("lists today's layouts as templates", async () => {
    const user = userEvent.setup()
    renderShell({}, '#/workspaces')
    await user.click(screen.getByRole('button', { name: 'New workspace' }))
    await user.click(await screen.findByRole('menuitem', { name: 'From a template' }))
    await screen.findByRole('menuitem', { name: 'Review' })
    const names = screen.getAllByRole('menuitem').map((item) => item.textContent)
    expect(names).toEqual(expect.arrayContaining(['Home', 'Run', 'Review', 'Terminals', 'Harnesses']))
  })
})

describe("a workspace's row", () => {
  it('has Shows and its menu: Rename, Duplicate, Keep as it is now (once changed), Export, Delete', async () => {
    const user = userEvent.setup()
    const m = renderShell()
    await act(() => m.store.newWorkspace('Desk', { template: 'run' }))
    expect(screen.getByRole('button', { name: /^Shows/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for the workspace Desk' }))
    const items = (await screen.findAllByRole('menuitem')).map((item) => [item.textContent, item.getAttribute('aria-disabled') === 'true'])
    expect(items).toEqual([
      ['Rename…', false],
      ['Duplicate…', false],
      ['Keep as it is now', true],
      ['Export…', false],
      ['Delete', false],
    ])
  })

  it('says so when the app cannot keep the workspace, delete it, or bring it back', async () => {
    const add = vi.spyOn(toast, 'add')
    const said = (title: string) => waitFor(() => expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title, description: 'the disk is full' })))
    const user = userEvent.setup()
    const m = renderShell()
    const id = await act(() => m.store.newWorkspace('Desk', { template: 'run' }))
    const pick = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'More for the workspace Desk' }))
      await user.click(await screen.findByRole('menuitem', { name }))
    }
    await act(async () => m.api.getPanel('inspector')!.api.close())
    const full = new Error('the disk is full')
    vi.spyOn(m.store.saved, 'put').mockRejectedValue(full)
    await pick('Keep as it is now')
    await said('Desk was not saved')
    expect(m.store.isChanged()).toBe(true)

    vi.spyOn(m.store.saved, 'remove').mockRejectedValueOnce(full)
    await pick('Delete')
    await said('Desk was not deleted')
    expect(m.store.workspaceShown()).toBe(id)
    await pick('Delete')
    await waitFor(() => expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Deleted Desk' })))
    const undo = add.mock.lastCall![0].actionProps as { onClick: () => void }
    act(() => undo.onClick())
    await said('Desk did not come back')
  })
})

describe('an empty workspace', () => {
  it('says how a panel gets there: by Add panel, as only one page shows at a time', async () => {
    const m = renderShell()
    await act(() => m.store.newWorkspace('Desk', { blank: true }))
    render(
      <WorkbenchProvider store={m.store}>
        <Watermark {...({} as IWatermarkPanelProps)} />
      </WorkbenchProvider>,
    )
    const words = screen.getByText('This workspace is empty').parentElement!
    expect(words).toHaveTextContent('Add panel in the page header puts any panel here.')
    expect(words).not.toHaveTextContent(/drag/)
  })
})

describe('What moved', () => {
  it('shows once after the move, with each thing at its new address', async () => {
    const user = userEvent.setup()
    const m = renderShell({ [MOVED_KEY]: { at: 1797000000, layouts: [{ from: 'Run', name: 'Run', address: '#/workspaces/u-wasrun' }] } })
    const sheet = await screen.findByRole('dialog', { name: 'What moved' })
    expect(within(sheet).getByRole('link', { name: 'Workspaces › Run' })).toHaveAttribute('href', '#/workspaces/u-wasrun')
    expect(within(sheet).getByRole('link', { name: 'Settings › Storage' })).toHaveAttribute('href', '#/settings/storage')
    await user.click(within(sheet).getByRole('button', { name: 'Got it' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'What moved' })).toBeNull())
    expect(m.prefs.get(MOVED_KEY)).toMatchObject({ seen: true })
    act(() => m.store.setMoved(true))
    const again = await screen.findByRole('dialog', { name: 'What moved' })
    // Someone from the old app never sees Setup: the sheet offers the tour.
    await user.click(within(again).getByRole('button', { name: 'Take the tour' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'What moved' })).toBeNull())
    expect(tour.current()).toBe(0)
    act(() => tour.stop())
  })

  it('does not show for a user new to the app', () => {
    renderShell()
    expect(screen.queryByRole('dialog', { name: 'What moved' })).toBeNull()
  })
})
