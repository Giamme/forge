// The user's own views on the bar (Z25): kept in bar.views, each opening the same address every time;
// Ctrl 8 and 9; reorder, remove with Undo; the dialog and a view's menu.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { format, parse } from './address'
import { AreaBar } from './AreaBar'
import { BAR_VIEWS_KEY, barViewsOf, isShowing, runFilterAddress } from './bar-views'
import { WorkbenchProvider } from './context'
import { registry } from './registry'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  registry.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(values: Record<string, unknown> = {}) {
  mounted = mountWorkbench(values)
  mounted.store.setRuns([{ key: 'k1', repo: 'shop', repo_root: '/src/shop' }])
  return mounted
}

const hash = () => window.location.hash

describe('views on the bar (Z25)', () => {
  it('open the same address every time: a workspace, a project, a run filter', async () => {
    const m = mount()
    const desk = await m.store.newWorkspace('Desk', { template: 'run' })
    const views = [
      m.store.addBarView({ name: 'Desk', icon: 'layout', address: `#/workspaces/${desk}` }),
      m.store.addBarView({ name: 'Shop', icon: 'folder', address: '#/projects/shop' }),
      m.store.addBarView({ name: 'Needs me', icon: 'inbox', address: runFilterAddress('waiting') }),
    ]
    for (const id of views) {
      m.store.go('#/home')
      m.store.openBarView(id)
      const first = hash()
      m.store.go('#/library/skills')
      m.store.openBarView(id)
      expect(hash()).toBe(first)
    }
    expect(hash()).toBe('#/runs/all/table?show=waiting')
    // Its other tabs show the same runs.
    expect(format(m.store.tabAddress('cloud')!)).toBe('#/runs/all/cloud?show=waiting')
  })

  it('take Ctrl 8 and Ctrl 9, in bar order', () => {
    const m = mount()
    m.store.addBarView({ name: 'Skills', icon: 'book', address: '#/library/skills' })
    m.store.addBarView({ name: 'Models', icon: 'chipset', address: '#/library/models' })
    m.store.run({ kind: 'view', index: 1 })
    expect(hash()).toBe('#/library/models')
    m.store.run({ kind: 'view', index: 0 })
    expect(hash()).toBe('#/library/skills')
  })

  it('reorder, and come back with Undo after being taken off', () => {
    const add = vi.spyOn(toast, 'add')
    const m = mount()
    const a = m.store.addBarView({ name: 'A', icon: 'star', address: '#/home' })
    const b = m.store.addBarView({ name: 'B', icon: 'star', address: '#/runs/all' })
    const c = m.store.addBarView({ name: 'C', icon: 'star', address: '#/terminals' })
    m.store.moveBarView(c, 0)
    expect(m.store.barViews().map((v) => v.id)).toEqual([c, a, b])
    m.store.removeBarView(a)
    expect(m.store.barViews().map((v) => v.id)).toEqual([c, b])
    const notice = add.mock.calls.map(([n]) => n).find((n) => n.title === 'Took A off the bar')!
    ;(notice.actionProps as { onClick: () => void }).onClick()
    expect(m.store.barViews().map((v) => v.id)).toEqual([c, a, b])
  })

  it('leave out what is not a view: an icon not in the list, an address with no page, a repeat', () => {
    const ok = { id: 'v-1', name: 'Ok', icon: 'star', address: '#/home' }
    expect(
      barViewsOf([
        ok,
        { ...ok, id: 'v-2', icon: 'not-an-icon' },
        { ...ok, id: 'v-3', address: '#/nowhere/at/all' },
        { ...ok, id: 'v-4', address: 'https://example.com/' },
        ok,
      ]),
    ).toEqual([ok])
  })

  it('know the page they show, a tab or a run picked aside', () => {
    const view = { id: 'v-1', name: 'Shop', icon: 'folder' as const, address: '#/projects/shop' }
    expect(isShowing(view, parse('#/projects/shop/findings')!)).toBe(true)
    expect(isShowing(view, parse('#/projects/site')!)).toBe(false)
    const filter = { ...view, address: runFilterAddress('waiting') }
    expect(isShowing(filter, parse('#/runs/all/table?show=waiting')!)).toBe(true)
    expect(isShowing(filter, parse('#/runs/all/table')!)).toBe(false)
  })
})

describe('the bar with views', () => {
  function renderBar(values: Record<string, unknown> = {}) {
    stubFetch({ '/app/prefs': values, '/api/projects': { projects: [{ id: 'shop', name: 'shop', runs: 1, live: 0, root: '/src/shop', exists: true }] } })
    const m = mount(values)
    render(
      <Providers socket={fakeSocket()} prefs={m.prefs}>
        <WorkbenchProvider store={m.store}>
          <AreaBar />
        </WorkbenchProvider>
      </Providers>,
    )
    return m
  }
  const bar = () => screen.getByRole('navigation', { name: 'Areas' })

  it('adds a view from the dialog: what it opens names it and picks its icon', async () => {
    const user = userEvent.setup()
    const m = renderBar()
    await user.click(within(bar()).getByRole('button', { name: 'Add a view to the bar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a view to the bar' })
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'It opens' }), 'Runs that need me')
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Runs that need me')
    expect(within(dialog).getByRole('button', { name: 'Icon: inbox' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'Icon: star' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add to the bar' }))
    const tile = within(bar()).getByRole('link', { name: 'Runs that need me' })
    expect(tile).toHaveAttribute('href', '#/runs/all/table?show=waiting')
    expect(m.store.barViews()).toEqual([expect.objectContaining({ name: 'Runs that need me', icon: 'star' })])
  })

  it("has a view's menu on a right click: take it off the bar", async () => {
    const user = userEvent.setup()
    const m = renderBar({ [BAR_VIEWS_KEY]: [{ id: 'v-skills', name: 'Skills', icon: 'book', address: '#/library/skills' }] })
    const tile = within(bar()).getByRole('link', { name: 'Skills' })
    act(() => void fireEvent.contextMenu(tile))
    await user.click(await screen.findByRole('menuitem', { name: 'Take off the bar' }))
    expect(m.store.barViews()).toEqual([])
    expect(within(bar()).queryByRole('link', { name: 'Skills' })).toBeNull()
  })

  it('shows the views and the names that another window sets', async () => {
    const m = renderBar()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    act(() => m.prefs.replace({ [BAR_VIEWS_KEY]: [{ id: 'v-skills', name: 'Skills', icon: 'book', address: '#/library/skills' }] }))
    expect(within(bar()).getByRole('link', { name: 'Skills' })).toHaveAttribute('href', '#/library/skills')
    expect(bar()).not.toHaveTextContent('Runs')
    act(() => m.prefs.replace({ 'bar.labels': true }))
    expect(bar()).toHaveTextContent('Runs')
    expect(within(bar()).queryByRole('link', { name: 'Skills' })).toBeNull()
  })

  it('marks the view shown as the open one', () => {
    const m = renderBar({ [BAR_VIEWS_KEY]: [{ id: 'v-skills', name: 'Skills', icon: 'book', address: '#/library/skills' }] })
    act(() => m.store.go('#/library/skills/marketplace'))
    expect(within(bar()).getByRole('link', { name: 'Skills' })).toHaveAttribute('aria-current', 'page')
  })
})
