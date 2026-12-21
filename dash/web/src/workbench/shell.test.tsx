// The header, the rail and the status bar (C4) around a real workbench: the layout bank, the dock
// toggles, the rail's panel keys, and the names and tooltips of every control.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStatus } from '@/lib/api'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import { WorkbenchProvider } from './context'
import { Header } from './Header'
import { Rail } from './Rail'
import { StatusBar } from './StatusBar'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.unstubAllGlobals()
})

function renderShell(values: Record<string, unknown> = {}, status?: AppStatus) {
  stubFetch({ '/app/prefs': values })
  mounted = mountWorkbench(values)
  const m = mounted
  render(
    <Providers socket={fakeSocket()} prefs={m.prefs}>
      <WorkbenchProvider store={m.store}>
        <Header />
        <Rail waiting={2} />
        <StatusBar connection="open" status={status} working={1} />
      </WorkbenchProvider>
    </Providers>,
  )
  return m
}

describe('the layout bank', () => {
  it('has a key per layout, pressed for the one on', () => {
    renderShell()
    const bank = screen.getByRole('group', { name: 'Layout' })
    const keys = within(bank).getAllByRole('button')
    expect(keys.map((k) => k.getAttribute('aria-label'))).toEqual(['Home layout', 'Run layout', 'Terminals layout', 'Harnesses layout'])
    expect(within(bank).getByRole('button', { name: 'Home layout' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(bank).getByRole('button', { name: 'Run layout' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches the layout', async () => {
    const m = renderShell()
    await userEvent.click(screen.getByRole('button', { name: 'Run layout' }))
    expect(m.store.layout).toBe('run')
    expect(screen.getByRole('button', { name: 'Run layout' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Home layout' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText('layout: Run')).not.toBeInTheDocument() // the bank shows it
  })

  it('names the screen that is on, a screen outside the bank too', () => {
    const m = renderShell()
    act(() => m.store.switchLayout('settings'))
    const bank = screen.getByRole('group', { name: 'Layout' })
    expect(within(bank).getByRole('button', { name: 'Settings screen' })).toHaveAttribute('aria-pressed', 'true')
    act(() => m.store.switchLayout('home'))
    expect(within(bank).queryByRole('button', { name: 'Settings screen' })).toBeNull()
  })

  it('marks a reshaped layout Changed, and Reset puts it back', async () => {
    const m = renderShell()
    expect(screen.queryByText('Changed')).toBeNull()
    await act(() => new Promise((resolve) => setTimeout(resolve, 0))) // the layout's own events pass
    act(() => m.api.getPanel('projects')!.api.close())
    await waitFor(() => expect(screen.getByText('Changed')).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(where(m.api, 'projects')).toBe('right')
    expect(screen.queryByText('Changed')).toBeNull()
  })

  it('follows a layout switched from the keyboard', () => {
    const m = renderShell()
    act(() => m.store.run({ kind: 'layout', index: 3 }))
    expect(screen.getByRole('button', { name: 'Harnesses layout' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('the dock toggles', () => {
  it('show which docks are open, and open and close them', async () => {
    const m = renderShell()
    const left = screen.getByRole('button', { name: 'Show the left dock' })
    expect(left).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(left)
    expect(m.store.dockVisible('left')).toBe(false)
    expect(left).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(left)
    expect(m.store.dockVisible('left')).toBe(true)
    expect(left).toHaveAttribute('aria-pressed', 'true')
  })

  it('follow a dock hidden from the keyboard', () => {
    const m = renderShell()
    act(() => m.store.run({ kind: 'dock', side: 'bottom' }))
    expect(screen.getByRole('button', { name: 'Show the bottom dock' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('the rail', () => {
  it('shows a panel and never closes it: one in view carries the mark', async () => {
    const m = renderShell()
    const rail = screen.getByRole('navigation', { name: 'Panels' })
    expect(within(rail).getByRole('button', { name: 'Runs panel' })).toHaveAttribute('aria-current', 'true')
    const disk = within(rail).getByRole('button', { name: 'Disk panel' })
    expect(disk).not.toHaveAttribute('aria-current')
    await userEvent.click(disk)
    expect(where(m.api, 'disk')).toBe('right')
    expect(disk).toHaveAttribute('aria-current', 'true')
    await userEvent.click(disk)
    expect(where(m.api, 'disk')).toBe('right')
    // Harnesses behind Disk in the right dock: a click brings it to the front, and Disk stays.
    await userEvent.click(within(rail).getByRole('button', { name: 'Harnesses panel' }))
    expect(m.api.getPanel('harnesses')?.api.isVisible).toBe(true)
    expect(where(m.api, 'disk')).toBe('right')
  })

  it("shows each panel's name under its icon once the user turns the names on", () => {
    const m = renderShell()
    const rail = screen.getByRole('navigation', { name: 'Panels' })
    expect(within(rail).queryByText('Worktrees')).toBeNull()
    act(() => m.store.setRailLabels(true))
    expect(within(rail).getByText('Worktrees')).toBeInTheDocument()
    act(() => m.store.setRailLabels(false))
    expect(within(rail).queryByText('Worktrees')).toBeNull()
    expect(within(rail).getByRole('button', { name: 'Worktrees panel' })).toBeInTheDocument()
  })

  it('says how many things wait in Needs you', () => {
    renderShell()
    expect(screen.getByRole('button', { name: 'Needs you panel, 2 waiting' })).toBeInTheDocument()
  })
})

describe('names and tooltips', () => {
  it('gives every control of the header and the rail a name', () => {
    renderShell()
    const controls = [...document.querySelectorAll('header button, nav[aria-label=Panels] button')]
    expect(controls.length).toBeGreaterThan(20)
    for (const control of controls) expect(control).toHaveAccessibleName()
  })

  // A tooltip is for the eye (the control's name is its aria-label), so it is found by its slot.
  const tooltip = () => document.querySelector('[data-slot=tooltip-content]')

  it('shows the name and shortcut of a control in its tooltip', async () => {
    renderShell()
    await userEvent.hover(screen.getByRole('button', { name: 'Show the bottom dock' }))
    await waitFor(() => expect(tooltip()).toHaveTextContent('Show the bottom dockAlt Shift J'))
  })

  it('shows the shortcut of a rail key in its tooltip', async () => {
    renderShell()
    await userEvent.hover(screen.getByRole('button', { name: 'Runs panel' }))
    await waitFor(() => expect(tooltip()).toHaveTextContent('Show the Runs panelCtrl Alt 2'))
  })
})

describe('the settings menu', () => {
  it('switches the theme and saves the choice', async () => {
    const m = renderShell()
    await waitFor(() => expect(m.prefs.loaded).toBe(true))
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Light' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(m.prefs.get('theme')).toBe('light')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })
})

describe('the status bar', () => {
  const status: AppStatus = {
    app: 'forge-dash',
    version: '0.1.0',
    read_only: true,
    forge: { state: 'found', root: '/forge', version: '0.24', min_version: '0.24', source: 'hint' },
    python: { command: ['python3'], version: '3.12.3' },
    data_server: { state: 'down', restarts: 2, retry_in: 4, error: 'exit status 1' },
  } as AppStatus

  it('says the connection, the data server, the runs at work, read-only and forge', () => {
    renderShell({}, status)
    const bar = document.querySelector('[data-slot=status-bar]')!
    expect(bar).toHaveTextContent('live')
    expect(bar).toHaveTextContent('forge data down, retry in 4s')
    expect(bar).toHaveTextContent('1 run working')
    expect(bar).toHaveTextContent('Read only')
    expect(bar).not.toHaveTextContent('layout:') // Home is on the header's bank
    expect(bar).toHaveTextContent('forge 0.24')
  })
})
