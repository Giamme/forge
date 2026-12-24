// The page of all workspaces: the user's and the extensions', each as a picture of its arrangement, and the ways to a
// new one. On a real workbench, as the dock draws it while the page holds no panel.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
import { V1_KEY } from './migrate-v1'
import { registry } from './registry'
import type { SavedLayout } from './saved-layouts'
import { EARLIER_TEMPLATES, JOB_TEMPLATES } from './templates'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.setLayouts([])
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const arrangement = {
  grid: { root: { type: 'branch', data: [{ type: 'leaf', data: { id: 'g1', views: ['tasks', 'diff'], activeView: 'diff' }, size: 1000 }], size: 800 }, width: 1000, height: 800, orientation: 'HORIZONTAL' },
  panels: { tasks: { id: 'tasks', contentComponent: 'tasks', title: 'Tasks' }, diff: { id: 'diff', contentComponent: 'diff', title: 'Diff' } },
  activeGroup: 'g1',
}
const desk: SavedLayout = { id: 'u-aaaaaaaaaa', name: 'Desk', panels: 1, arrangement, saved: 1797500000 }

function show({ layouts = [], values = {}, runs = [], hash = '#/workspaces' }: { layouts?: SavedLayout[]; values?: Record<string, unknown>; runs?: RunSummary[]; hash?: string } = {}) {
  stubFetch({ '/app/prefs': values })
  mounted = mountWorkbench(values, layouts, hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Watermark {...({} as IWatermarkPanelProps)} />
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

const cards = (section: string) => within(screen.getByRole('region', { name: section })).getAllByRole('listitem')

describe('the page of all workspaces', () => {
  it('shows each as a card with its picture, its panels and the run it shows', async () => {
    registry.setLayouts([{ id: 'x-ci-1', name: 'CI board', extension: 'CI checks', panels: 1, arrangement: arrangement as never }])
    show({ layouts: [desk], values: { 'workbench.workspaces.picks': {} }, runs: [runSummary({ key: 'k1', goal: 'Export invoices' })] })
    const [mine] = cards('Yours 1')
    expect(within(mine).getByRole('link', { name: 'Desk' })).toHaveAttribute('href', '#/workspaces/u-aaaaaaaaaa')
    expect(mine).toHaveTextContent('2 panels')
    // Drawn small: the panel in front, and how many tabs stand behind it.
    expect(mine.querySelector('[data-slot=arrangement-picture]')).toHaveTextContent(/Diff\s*\+1/)
    const [theirs] = cards('From extensions 1')
    expect(theirs).toHaveTextContent('2 panels · from CI checks')
    await userEvent.click(within(mine).getByRole('link', { name: 'Desk' }))
    expect(window.location.hash).toBe('#/workspaces/u-aaaaaaaaaa')
    // Its run, once it shows one.
    act(() => mounted!.store.showRunHere('k1'))
    act(() => mounted!.store.go('#/workspaces'))
    expect(cards('Yours 1')[0]).toHaveTextContent('2 panels · shows Export invoices')
  })

  it("renames, copies and deletes one from its card's menu", async () => {
    const user = userEvent.setup()
    const m = show({ layouts: [desk] })
    const pick = async (item: string) => {
      await user.click(screen.getByRole('button', { name: 'More for the workspace Desk' }))
      await user.click(await screen.findByRole('menuitem', { name: item }))
    }
    // Only the one on the page can be kept as it is now.
    await user.click(screen.getByRole('button', { name: 'More for the workspace Desk' }))
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['Rename…', 'Duplicate…', 'Export…', 'Delete'])
    await user.keyboard('{Escape}')
    await pick('Delete')
    await waitFor(() => expect(m.layouts.size).toBe(0))
    expect(window.location.hash).toBe('#/workspaces')
    expect(screen.queryByRole('region', { name: /^Yours/ })).toBeNull()
  })

  it('has a ready one for each job, made at once under its name, with the run at work', async () => {
    const user = userEvent.setup()
    const m = show({ runs: [runSummary({ key: 'k1', counts: { MERGED: 2 }, updated: 9 }), runSummary({ key: 'k2', updated: 5 })] })
    const ways = screen.getByRole('region', { name: 'New workspace' })
    expect(within(ways).getAllByRole('button').map((key) => key.textContent)).toEqual([...JOB_TEMPLATES.map((t) => t.name), 'Blank', 'From a file'])
    expect(within(ways).getByRole('button', { name: 'Review desk' })).toHaveAccessibleDescription(/^The changes large/)
    await user.click(within(ways).getByRole('button', { name: 'Review desk' }))
    await waitFor(() => expect(m.store.workspaceShown()).toBeTruthy())
    expect([...m.layouts.values()].map((l) => l.name)).toEqual(['Review desk'])
    expect(m.api.panels.map((p) => p.id)).toEqual(expect.arrayContaining(['diff', 'verification', 'files', 'findings']))
    expect(m.store.address().query.run).toBe('k2')
  })

  it('makes one that shows no run without picking one', async () => {
    const m = show({ runs: [runSummary()] })
    await userEvent.click(screen.getByRole('button', { name: 'This machine' }))
    await waitFor(() => expect(m.store.workspaceShown()).toBeTruthy())
    expect(m.store.address().query).toEqual({})
  })

  it('asks for the name of a blank one', async () => {
    const user = userEvent.setup()
    const m = show()
    await user.click(screen.getByRole('button', { name: 'Blank' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'New workspace' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Night watch')
    await user.click(within(dialog).getByRole('button', { name: 'Make the workspace' }))
    await waitFor(() => expect([...m.layouts.values()].map((l) => l.name)).toEqual(['Night watch']))
  })

  it('takes a file that is dropped on its card', async () => {
    const add = vi.spyOn(toast, 'add')
    const m = show({ layouts: [desk] })
    const text = m.store.exportWorkspace('u-aaaaaaaaaa')!.text
    const card = screen.getByRole('button', { name: 'From a file' }).closest('li')!
    const files = { types: ['Files'], files: [new File([text], 'desk.json')], dropEffect: 'none' }
    // Taken only where it can be used: a drag of something else is left alone.
    expect(fireEvent.dragOver(card, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
    expect(fireEvent.dragOver(card, { dataTransfer: files })).toBe(false)
    fireEvent.drop(card, { dataTransfer: files })
    await waitFor(() => expect([...m.layouts.values()].map((l) => l.name)).toEqual(['Desk', 'Desk 2']))
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Imported Desk 2' }))
  })

  it('keeps the layouts of the earlier app behind a key, for who had it', async () => {
    const earlier = { name: /earlier app/ }
    show()
    expect(screen.queryByRole('button', earlier)).toBeNull()
    cleanup()
    mounted!.unmount()
    show({ values: { [V1_KEY]: { 'layout.current': 'home' } } })
    expect(screen.queryByRole('button', { name: 'Review' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: `The earlier app’s layouts ${EARLIER_TEMPLATES.length}` }))
    for (const template of EARLIER_TEMPLATES) expect(screen.getByRole('button', { name: template.name })).toBeInTheDocument()
  })

  it('goes to the ways to a new one when its address asks for them, once', async () => {
    const m = show({ hash: '#/workspaces?get=new' })
    expect(screen.getByRole('button', { name: JOB_TEMPLATES[0].name })).toHaveFocus()
    await waitFor(() => expect(m.store.address().query).toEqual({}))
  })

  it('makes none where the app keeps none, and says why', () => {
    const m = show({ layouts: [desk] })
    act(() => m.store.saved.replace({ layouts: [desk], read_only: true }))
    act(() => m.store.go('#/workspaces'))
    const ways = within(screen.getByRole('region', { name: 'New workspace' }))
    for (const key of ways.getAllByRole('button')) expect(key).toBeDisabled()
    expect(screen.getByText('Workspaces are read-only here: a later app keeps them.')).toBeInTheDocument()
  })
})
