// The Workspaces area's controls (Z24) and the "What moved" sheet (Z29), on a real workbench.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { IWatermarkPanelProps } from 'dockview-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { RunSummary } from '@/lib/forge'
import { FakeWebSocket, fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { runSummary, whole } from '@/test/runs'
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

function renderShell(values: Record<string, unknown> = {}, hash = '', runs: RunSummary[] = []) {
  stubFetch({ '/app/prefs': values, '/api/projects': { projects: [] } })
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
  const ws = FakeWebSocket.last()
  act(() => {
    ws.open()
    ws.deliver({ type: 'event', topic: 'runs', data: whole({ runs }, 1) })
  })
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

  it('makes a ready one at once, under its name, and offers the page with a picture of each', async () => {
    const user = userEvent.setup()
    const m = renderShell({}, '#/workspaces')
    // By the keyboard: a pointer's way from the menu into the one beside it needs a page with sizes.
    const pick = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'New workspace' }))
      const from = await screen.findByRole('menuitem', { name: 'From a template' })
      act(() => from.focus())
      await user.keyboard('{ArrowRight}')
      const item = await screen.findByRole('menuitem', { name })
      act(() => item.focus())
      await user.keyboard('{Enter}')
    }
    await pick('Review desk')
    await waitFor(() => expect(m.store.workspaceShown()).toBeTruthy())
    expect(m.store.workspaceName(m.store.workspaceShown()!)).toBe('Review desk')
    expect(m.store.hasPanel('diff')).toBe(true)
    await pick('Review desk')
    await waitFor(() => expect([...m.layouts.values()].map((l) => l.name)).toEqual(['Review desk', 'Review desk 2']))
    await pick('See them all as pictures')
    await waitFor(() => expect(window.location.hash).toBe('#/workspaces?get=new'))
  })
})

describe('the Workspaces sidebar', () => {
  it('has the page of all of them first, then each', async () => {
    const m = renderShell({}, '#/workspaces')
    const sidebar = within(screen.getByRole('complementary', { name: 'Workspaces sidebar' }))
    expect(sidebar.getByRole('link', { name: 'All workspaces 0' })).toHaveAttribute('aria-current', 'page')
    expect(sidebar.getByText(/^None yet\./)).toBeInTheDocument()
    await act(() => m.store.newWorkspace('Desk', { blank: true }))
    expect(sidebar.getByRole('link', { name: 'All workspaces 1' })).not.toHaveAttribute('aria-current')
    expect(sidebar.getByRole('link', { name: 'Desk' })).toHaveAttribute('aria-current', 'page')
  })
})

describe("a workspace's own entries of the page's menu", () => {
  const entries = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'More for this page' }))
    return within(await screen.findByRole('group', { name: 'Desk' }))
  }

  it('are Rename, Duplicate, Keep as it is now (once changed), Export and Delete', async () => {
    const user = userEvent.setup()
    const m = renderShell()
    await act(() => m.store.newWorkspace('Desk', { template: 'run' }))
    const items = (await entries(user)).getAllByRole('menuitem').map((item) => [item.textContent, item.getAttribute('aria-disabled') === 'true'])
    expect(items).toEqual([
      ['Rename…', false],
      ['Duplicate…', false],
      ['Keep as it is now', true],
      ['Export…', false],
      ['Delete', false],
    ])
    // Duplicate is the way to another one: a workspace is not saved as a workspace.
    expect(screen.queryByRole('menuitem', { name: 'Save as a workspace…' })).toBeNull()
  })

  it('renames it, from a dialog that outlives the menu', async () => {
    const user = userEvent.setup()
    const m = renderShell()
    const id = await act(() => m.store.newWorkspace('Desk', { template: 'run' }))
    await user.click((await entries(user)).getByRole('menuitem', { name: 'Rename…' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Rename' })
    const field = within(dialog).getByRole('textbox', { name: 'Name' })
    await waitFor(() => expect(field).toHaveFocus())
    await user.keyboard('Night desk') // over the name there is, which is selected
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(m.store.workspaceName(id)).toBe('Night desk'))
  })

  it('says so when the app cannot keep the workspace, delete it, or bring it back', async () => {
    const add = vi.spyOn(toast, 'add')
    const said = (title: string) => waitFor(() => expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title, description: 'The disk is full.' })))
    const user = userEvent.setup()
    const m = renderShell()
    const id = await act(() => m.store.newWorkspace('Desk', { template: 'run' }))
    const pick = async (name: string) => {
      await user.click((await entries(user)).getByRole('menuitem', { name }))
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

describe('the run a workspace shows', () => {
  const run = (key: string, goal: string, over: object = {}) => runSummary({ key, goal, ...over })

  it('is picked in the header, while a panel of its shows one', async () => {
    const user = userEvent.setup()
    const m = renderShell({}, '', [run('k1', 'Export invoices', { counts: { MERGED: 2 } }), run('k2', 'Rotate the keys')])
    await act(() => m.store.newWorkspace('Desk', { blank: true }))
    expect(screen.queryByRole('button', { name: /^Shows/ })).toBeNull()
    await act(async () => m.store.addFromHeader('tasks'))
    await user.click(await screen.findByRole('button', { name: 'Shows No run picked' }))
    const menu = within(await screen.findByRole('menu'))
    // The one at work first, each with its repository and when it last changed.
    expect(menu.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([expect.stringMatching(/^Rotate the keyspayments-api · .+ ago$/), expect.stringMatching(/^Export invoicespayments-api · .+ ago$/)])
    await user.click(menu.getByRole('menuitem', { name: /Export invoices/ }))
    expect(window.location.hash).toMatch(/\?run=k1$/)
    expect(await screen.findByRole('button', { name: 'Shows Export invoices' })).toBeInTheDocument()
  })
})

describe('an empty workspace', () => {
  it('has a key for its first panel: the list of the page header opens, and stays as the page fills', async () => {
    const user = userEvent.setup()
    const m = renderShell()
    await act(() => m.store.newWorkspace('Desk', { blank: true }))
    render(
      <WorkbenchProvider store={m.store}>
        <Watermark {...({} as IWatermarkPanelProps)} />
      </WorkbenchProvider>,
    )
    const empty = screen.getByText('This workspace is empty').parentElement!
    expect(empty).toHaveTextContent('What you arrange here is kept under its name.')
    await user.click(within(empty).getByRole('button', { name: 'Add panel' }))
    const list = await screen.findByRole('dialog', { name: 'Add a panel to this page' })
    await user.type(within(list).getByRole('combobox', { name: 'Find a panel' }), 'chats{Control>}{Enter}{/Control}')
    expect(m.api.getPanel('chats')).toBeDefined()
    expect(screen.getByRole('dialog', { name: 'Add a panel to this page' })).toBeInTheDocument()
    act(() => m.store.go('#/home')) // it is about the page that shows
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add a panel to this page' })).toBeNull())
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

  it('takes no part of a setting that does not say what moved', () => {
    renderShell({ [MOVED_KEY]: { at: 1797000000, layouts: [null] } }, '#/workspaces')
    expect(screen.getByRole('complementary', { name: 'Workspaces sidebar' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'What moved' })).toBeNull()
  })
})
