// The tour of the shell (Z29): four marks, shown once after the first-launch setup, skippable at any
// step, and there again from Settings; each mark rings what it names. And the areas' empty states.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keysHome } from '@/lib/keys-home'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { parse } from './address'
import { AREA_EMPTY } from './area-empty'
import { AreaBar } from './AreaBar'
import { WorkbenchProvider } from './context'
import { PageHeader } from './PageHeader'
import { resolve } from './pages'
import { Sidebar } from './Sidebar'
import { Tour } from './TourCard'
import { TOUR_DONE, TOUR_DUE, TOUR_STEPS, tour } from './tour'

let mounted: Mounted | undefined
afterEach(() => {
  act(() => tour.stop())
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

function renderShell(values: Record<string, unknown> = {}, hash = '#/home') {
  // The app tells the settings it holds: not that the tour is due, once it has started. An answer from before that would
  // count a second later and start it again, on a slow computer in the middle of a test.
  const held = () => Object.fromEntries(mounted!.prefs.keys().map((key) => [key, mounted!.prefs.get(key)]))
  stubFetch({ 'GET /app/prefs': held, '/api/projects': { projects: [] } })
  mounted = mountWorkbench(values, [], hash)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <AreaBar waiting={0} />
        <Sidebar />
        <PageHeader />
        <Tour />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

const card = () => screen.findByRole('dialog', { name: /^Tour, / })

describe('the tour', () => {
  it('starts after the first-launch setup, marks the bar, the sidebar, the header and dragging, and is done once', async () => {
    const m = renderShell({ [TOUR_DUE]: true })
    let c = await card()
    expect(c).toHaveAccessibleName('Tour, 1 of 4: The bar')
    expect(document.querySelector('[data-slot=area-bar]')).toHaveAttribute('data-tour-mark')
    await waitFor(() => expect(within(c).getByRole('button', { name: 'Next' })).toHaveFocus())
    expect(m.saved.get(TOUR_DUE)).toBeUndefined() // due no more

    // Home has no sidebar: the tour shows Runs'.
    await userEvent.click(within(c).getByRole('button', { name: 'Next' }))
    c = await card()
    expect(c).toHaveAccessibleName('Tour, 2 of 4: The sidebar')
    expect(window.location.hash).toMatch(/^#\/runs/)
    await waitFor(() => expect(document.querySelector('[data-slot=sidebar]')).toHaveAttribute('data-tour-mark'))
    expect(document.querySelector('[data-slot=area-bar]')).not.toHaveAttribute('data-tour-mark')

    await userEvent.click(within(c).getByRole('button', { name: 'Next' }))
    c = await card()
    expect(c).toHaveAccessibleName('Tour, 3 of 4: The page header')
    await userEvent.click(within(c).getByRole('button', { name: 'Back' }))
    expect(await card()).toHaveAccessibleName('Tour, 2 of 4: The sidebar')
    await userEvent.click(within(await card()).getByRole('button', { name: 'Next' }))
    await userEvent.click(within(await card()).getByRole('button', { name: 'Next' }))
    c = await card()
    expect(c).toHaveAccessibleName(`Tour, 4 of 4: ${TOUR_STEPS[3].title}`)
    expect(c).toHaveTextContent('Undo')
    await userEvent.click(within(c).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Tour, / })).toBeNull())
    expect(m.saved.get(TOUR_DONE)).toBe(true)
    expect(document.querySelector('[data-tour-mark]')).toBeNull()
  })

  it('can be skipped at any step, with its key or Esc, and shows on its own only once', async () => {
    const m = renderShell({ [TOUR_DUE]: true })
    await userEvent.click(within(await card()).getByRole('button', { name: 'Skip the tour' }))
    expect(screen.queryByRole('dialog', { name: /^Tour, / })).toBeNull()
    expect(m.saved.get(TOUR_DONE)).toBe(true)

    act(() => tour.start()) // from Settings or the palette
    await card()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Tour, / })).toBeNull())
  })

  it('gives the keys back as it ends', async () => {
    const m = renderShell()
    const give = vi.fn()
    const leave = keysHome({ give, page: () => m.store.pageKey(), holds: () => true })
    for (const end of [() => userEvent.keyboard('{Escape}'), () => userEvent.click(screen.getByRole('button', { name: 'Skip the tour' }))]) {
      act(() => tour.start())
      await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus())
      await end()
      await waitFor(() => expect(give).toHaveBeenCalledOnce())
      give.mockClear()
    }
    leave()
  })

  it('does not show on its own when it is not due, or once done', () => {
    renderShell({ [TOUR_DUE]: true, [TOUR_DONE]: true })
    expect(screen.queryByRole('dialog', { name: /^Tour, / })).toBeNull()
  })
})

describe("the areas' empty states", () => {
  it('say what goes there and how to start, each link going to an address the app knows', () => {
    expect(Object.keys(AREA_EMPTY).sort()).toEqual(['extensions', 'projects', 'runs'])
    for (const [area, say] of Object.entries(AREA_EMPTY)) {
      expect(say.title, area).not.toBe('')
      expect(say.text.length, area).toBeGreaterThan(60)
      expect(say.actions.length, area).toBeGreaterThan(0)
      for (const action of say.actions) if ('href' in action) expect(resolve(parse(action.href)!), action.href).not.toBeNull()
    }
  })

  it('show in the sidebar of an area with nothing in it', async () => {
    const { store } = renderShell({}, '#/projects')
    const side = screen.getByRole('complementary', { name: 'Projects sidebar' })
    await waitFor(() => expect(side).toHaveTextContent('No projects yet'))
    expect(within(side).getByRole('link', { name: 'New run' })).toHaveAttribute('href', '#/new/describe')
    await userEvent.click(within(side).getByRole('button', { name: 'Open a folder' }))
    expect(store.openingFolder).toBe(true)
  })
})
