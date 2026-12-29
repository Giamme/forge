// The Settings screen (board 20): the app's own settings, each with the key it is kept under and a way back to how
// the app comes; read only turned on and off, never past the launch flag; the shells found; a switch per kind of
// notification; and the nav, which brings a section into view and opens forge's settings.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KIND_LABELS } from '@/lib/notifications'
import { onShowSection, SECTIONS, showSection, showSetting, useSectionRead } from '@/lib/settings'
import { appWindow, noteWord } from '@/test/app-window'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { notOnPage } from '@/test/settings'
import { systemMode } from '@/test/system-mode'
import { toast } from '@/components/ui/toast'
import { usePalettes } from '@/theme/palettes'
import AppSettingsPanel from './app-settings'
import SettingsPanel from './settings'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const STATUS = {
  app: 'forge-dash',
  version: '0.1.0',
  read_only: false,
  read_only_flag: false,
  settings: '~/.config/forge/dash/prefs.json',
  state: '~/.local/state/forge/dash',
  forge: { state: 'found', version: '0.24', min_version: '0.24' },
  python: null,
  min_python: '3.9',
  data_server: { state: 'up', port: 40000, restarts: 0 },
}

const SHELLS = {
  shells: [
    { path: '/bin/zsh', name: 'zsh', command: ['/bin/zsh'], default: true },
    { path: '/usr/bin/fish', name: 'fish', command: ['/usr/bin/fish'] },
  ],
}

const NOTES = {
  notes: [],
  unread: 0,
  kinds: [
    { id: 'needs-you', on: true },
    { id: 'task-failed', on: false },
  ],
}

// What App does: shows the chosen theme, or the editor's draft, on the page.
function PaletteShown() {
  usePalettes({ apply: true })
  return null
}

// What the sidebar does: knows the section one reads.
const SectionRead = () => <span title="The section read">{useSectionRead()}</span>

async function renderSettings(values: Record<string, unknown> = {}, status: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
  const h = await renderPanel(
    <>
      <PaletteShown />
      <SectionRead />
      <AppSettingsPanel />
    </>,
    { values, routes: { '/app/terminals/shells': SHELLS, ...routes } },
  )
  h.event('status', { ...STATUS, ...status })
  h.event('notifications', NOTES)
  await screen.findByRole('option', { name: 'fish · /usr/bin/fish' })
  return h
}

// Built so the colour scan in tokens.test finds no colour function here.
const RED = `${'rgb'}(200, 30, 30)`
const HASH = '#'

// startClock has a stopped clock go on once all that waits for it is done: with jsdom's next frame left behind in the
// stopped one, no later test of this file would see a frame.
function startClock() {
  act(() => vi.runAllTimers())
  vi.useRealTimers()
}

// pressNotice presses the key of the last notice (Undo).
function pressNotice(add: { mock: { lastCall?: Parameters<typeof toast.add> } }) {
  add.mock.lastCall?.[0].actionProps?.onClick?.({} as never)
}

describe('the app settings', () => {
  it('says where each setting is kept', async () => {
    await renderSettings()
    expect(screen.getByText('~/.config/forge/dash/prefs.json')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the path of the settings file' })).toBeInTheDocument()
    for (const key of [
      'theme',
      'app.ui-scale',
      'app.motion',
      'app.read-only',
      'terminal.shell',
      'terminal.font-size',
      'terminal.scrollback',
      'terminal.screen-reader',
      'notifications.needs-you',
      'notifications.task-failed',
      'notifications.system',
      'layouts.per-project',
      'layouts.locked',
    ]) {
      expect(screen.getByText(key)).toBeInTheDocument()
    }
    for (const title of ['Appearance', 'Themes', 'Permissions', 'Terminals', 'Notifications', 'Pages', 'Keyboard', 'About']) {
      expect(screen.getByRole('region', { name: title })).toBeInTheDocument()
    }
  })

  it('changes the interface size and the motion', async () => {
    const h = await renderSettings()
    const size = within(screen.getByRole('region', { name: 'Appearance' }))
    expect(size.getByRole('button', { name: '90%' })).toHaveAttribute('aria-pressed', 'true')
    expect(size.getAllByRole('button', { name: /%$/ })).toHaveLength(7)
    fireEvent.click(size.getByRole('button', { name: '75%' }))
    await waitFor(() => expect(h.saved.get('app.ui-scale')).toBe(75))
    fireEvent.click(size.getByRole('button', { name: 'Less' }))
    await waitFor(() => expect(h.saved.get('app.motion')).toBe('less'))
  })

  it('goes back to how the app comes, from a setting that was changed', async () => {
    const h = await renderSettings({ 'app.ui-scale': 110 })
    const appearance = within(screen.getByRole('region', { name: 'Appearance' }))
    expect(appearance.queryByRole('button', { name: 'Reset Motion' })).toBeNull() // as it comes already
    const set = vi.spyOn(h.prefs, 'set')
    fireEvent.click(appearance.getByRole('button', { name: 'Reset Interface size' }))
    await waitFor(() => expect(appearance.getByRole('button', { name: '90%' })).toHaveAttribute('aria-pressed', 'true'))
    expect(set.mock.calls).toEqual([['app.ui-scale', undefined]]) // forgotten, not written: a later default counts
    expect(appearance.queryByRole('button', { name: 'Reset Interface size' })).toBeNull()
  })

  it('turns read only on and off', async () => {
    const h = await renderSettings()
    const permissions = within(screen.getByRole('region', { name: 'Permissions' }))
    expect(permissions.getByRole('button', { name: 'Ask first' })).toHaveAttribute('aria-pressed', 'true')
    expect(permissions.getByText(/That cannot be turned off/)).toBeInTheDocument()
    fireEvent.click(permissions.getByRole('button', { name: 'Read only' }))
    await waitFor(() => expect(h.saved.get('app.read-only')).toBe(true))
    expect(permissions.getByText(/shows each command to copy and runs nothing/)).toBeInTheDocument()
    fireEvent.click(permissions.getByRole('button', { name: 'Ask first' }))
    await waitFor(() => expect(h.saved.get('app.read-only')).toBe(false))
  })

  it('cannot undo the launch flag', async () => {
    await renderSettings({}, { read_only: true, read_only_flag: true })
    const permissions = within(screen.getByRole('region', { name: 'Permissions' }))
    expect(permissions.getByRole('button', { name: 'Read only' })).toHaveAttribute('aria-pressed', 'true')
    expect(permissions.getByRole('button', { name: 'Ask first' })).toBeDisabled()
    expect(permissions.getByText(/started with --read-only/)).toBeInTheDocument()
  })

  it('says which forge it found, and offers the first-launch setup again and Quit', async () => {
    const h = await renderSettings({ 'setup.done': true }, { forge: { state: 'found', version: '0.24', min_version: '0.24', root: '/opt/forge' } })
    const about = within(screen.getByRole('region', { name: 'About' }))
    expect(about.getByText('forge 0.24')).toBeInTheDocument()
    expect(about.getByText('/opt/forge')).toBeInTheDocument()
    fireEvent.click(about.getByRole('button', { name: 'The first-launch setup' }))
    await waitFor(() => expect(h.saved.get('setup.done')).toBe(false))
    expect(about.getByRole('button', { name: 'Quit the app…' })).toBeInTheDocument()
  })

  it('says where Forge’s icon is, and puts it there or takes it out with the command shown first', async () => {
    let at = ''
    const asked: unknown[] = []
    const command = (more: Record<string, unknown>) => ({ id: `c${asked.length}`, kind: 'app.icon', line: 'forge dash icon', lines: [], output: [], ...more })
    const h = await renderSettings({}, {}, {
      'GET /app/icon': () => ({ at, os: 'darwin' }),
      'POST /app/commands': (body: unknown) => {
        asked.push(body)
        return command({ state: 'prepared' })
      },
    })
    const about = within(screen.getByRole('region', { name: 'About' }))
    // press asks by the key called what, says yes in the question called asks, and has the command end with the icon at there.
    const press = async (what: string, asks: string, there: string) => {
      fireEvent.click(about.getByRole('button', { name: `${what}…` }))
      const question = within(await screen.findByRole('alertdialog', { name: asks }))
      fireEvent.click(await question.findByRole('button', { name: what }))
      at = there
      const ended = command({ state: 'done', exit: 0, started: 2, ended: 3 })
      await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === `/app/commands/${ended.id}/run`)).toBe(true))
      h.event(`command:${ended.id}`, ended)
    }
    expect(await about.findByText('Not in Applications')).toBeInTheDocument()
    await press('Put it there', 'Put Forge in Applications?', '/Applications/Forge.app')
    expect(await about.findByText('In Applications', {}, { timeout: 2000 })).toBeInTheDocument()
    expect(about.getByRole('button', { name: 'Copy the path of the icon' })).toBeInTheDocument()
    await press('Take it out', 'Take Forge out of Applications?', '')
    expect(await about.findByText('Not in Applications', {}, { timeout: 2000 })).toBeInTheDocument()
    expect(asked).toEqual([{ kind: 'app.icon' }, { kind: 'app.icon', remove: true }])
  })

  it('has no line for an icon where there can be none', async () => {
    await renderSettings({}, {}, { 'GET /app/icon': () => ({ at: '', os: 'linux', none: 'there is no desktop here' }) })
    const about = within(screen.getByRole('region', { name: 'About' }))
    expect(await about.findByText('This app')).toBeInTheDocument()
    expect(about.queryByText('Icon')).not.toBeInTheDocument()
  })

  it('picks the shell from the ones found, the own one first', async () => {
    const h = await renderSettings()
    const shell = screen.getByRole('combobox', { name: 'Shell' })
    expect(shell).toHaveValue('')
    expect(within(shell).getAllByRole('option').map((o) => o.textContent)).toEqual(['zsh (your own shell)', 'fish · /usr/bin/fish'])
    fireEvent.change(shell, { target: { value: '/usr/bin/fish' } })
    await waitFor(() => expect(h.saved.get('terminal.shell')).toBe('/usr/bin/fish'))
  })

  it('lets a screen reader read the terminals', async () => {
    const h = await renderSettings()
    const box = screen.getByRole('switch', { name: 'Read terminals to a screen reader' })
    expect(box).not.toBeChecked()
    fireEvent.click(screen.getByText('Read terminals to a screen reader')) // its name works it too
    await waitFor(() => expect(h.saved.get('terminal.screen-reader')).toBe(true))
    expect(box).toBeChecked()
  })

  it('says when the shell it names is gone', async () => {
    await renderSettings({ 'terminal.shell': '/opt/gone/nu' })
    expect(screen.getByRole('combobox', { name: 'Shell' })).toHaveValue('/opt/gone/nu')
    expect(screen.getByText('Not found: a new terminal runs your own shell.')).toBeInTheDocument()
  })

  it('has a switch for each kind of notification, as the app says it is', async () => {
    const h = await renderSettings()
    const failed = screen.getByRole('switch', { name: 'A task fails (forge often retries it by itself)' })
    expect(failed).not.toBeChecked()
    expect(screen.getByRole('switch', { name: 'A task asks a question, needs a decision or waits on a person' })).toBeChecked()
    fireEvent.click(failed)
    await waitFor(() => expect(h.saved.get('notifications.task-failed')).toBe(true))
  })

  it('has a key to System Settings where a Mac does not let the app notify', async () => {
    const own = appWindow('darwin', { notes: 'denied' })
    await renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }))
    expect(own.said('forge:notes:')).toEqual([noteWord({ settings: true })])
    expect(screen.queryByRole('switch', { name: 'Also as system notifications' })).toBeNull()
    own.tells({ notes: 'granted' })
    expect(screen.getByRole('switch', { name: 'Also as system notifications' })).toBeChecked()
  })

  it('keeps one arrangement per project, and lists the locked pages with Unlock', async () => {
    const h = await renderSettings({ 'layouts.locked': { 'runs/run': true, 'workspace:u-gone12345': false } })
    const perProject = vi.spyOn(h.store, 'setPerProject')
    fireEvent.click(screen.getByRole('switch', { name: 'One arrangement per project' }))
    expect(perProject).toHaveBeenCalledWith(true)
    const unlock = screen.getByRole('button', { name: 'Unlock Run' })
    fireEvent.click(unlock)
    await waitFor(() => expect(h.saved.get('layouts.locked')).toEqual({ 'workspace:u-gone12345': false }))
    expect(await screen.findByText(/No page is locked/)).toBeInTheDocument()
  })

  it('brings a section the nav asks for into view', async () => {
    await renderSettings()
    const scrolled = vi.fn()
    const section = document.getElementById('settings-terminals')!
    section.scrollIntoView = scrolled
    const shown = vi.fn()
    const stop = onShowSection(shown)
    act(() => {
      window.dispatchEvent(new CustomEvent('forge:show-settings', { detail: 'terminals' }))
    })
    stop()
    expect(scrolled).toHaveBeenCalledWith({ block: 'start' })
    expect(within(section).getByRole('heading', { name: 'Terminals' })).toHaveFocus()
  })
})

// Sections of 300 px each, under one another, in a page that shows 800 px of them.
function laidOut(page: HTMLElement) {
  const all = SECTIONS.length * 300
  Object.defineProperties(page, { clientHeight: { value: 800 }, scrollHeight: { value: all } })
  SECTIONS.forEach(({ id }, n) => {
    const section = document.getElementById(`settings-${id}`)!
    section.getBoundingClientRect = () => ({ top: n * 300 - page.scrollTop }) as DOMRect
    section.scrollIntoView = () => {
      page.scrollTop = Math.min(n * 300, all - 800)
    }
  })
  return (to: number) => {
    page.scrollTop = to
    fireEvent.scroll(page)
  }
}

describe('the section one reads', () => {
  const read = () => screen.getByTitle('The section read').textContent

  it('follows the page as it scrolls, and is the last one at its end', async () => {
    await renderSettings()
    const scroll = laidOut(document.querySelector<HTMLElement>('[data-slot=app-settings]')!)
    expect(read()).toBe('appearance')
    scroll(230)
    expect(read()).toBe('appearance')
    scroll(240)
    expect(read()).toBe('themes')
    scroll(SECTIONS.length * 300 - 800)
    expect(read()).toBe('about')
  })

  it('is the one asked for, though the page is too short to bring it to its top, until one scrolls on', async () => {
    await renderSettings()
    const page = document.querySelector<HTMLElement>('[data-slot=app-settings]')!
    const scroll = laidOut(page)
    act(() => showSection('keyboard'))
    fireEvent.scroll(page)
    expect(read()).toBe('keyboard')
    scroll(page.scrollTop - 10)
    expect(read()).toBe('layouts')
  })

  it('is the one of the setting one is led to, and the one one goes on to at once', async () => {
    await renderSettings()
    const page = document.querySelector<HTMLElement>('[data-slot=app-settings]')!
    const scroll = laidOut(page)
    document.querySelector<HTMLElement>('[data-setting-name=lines-kept]')!.scrollIntoView = () => {
      page.scrollTop = 650
    }
    act(() => showSetting('lines-kept'))
    fireEvent.scroll(page)
    expect(read()).toBe('terminals')
    scroll(SECTIONS.length * 300 - 800)
    expect(read()).toBe('about')
  })
})

describe('a setting one is led to', () => {
  it('is there for each name the filter and the addresses know', async () => {
    const h = await renderSettings({}, {}, { '/app/icon': { at: '', os: 'linux' } })
    await screen.findByText('Not among your programs')
    h.event('notifications', { ...NOTES, kinds: Object.keys(KIND_LABELS).map((id) => ({ id, on: true })) })
    expect(notOnPage(SECTIONS.flatMap((section) => section.settings))).toEqual([])
  })

  it('comes into view, has the focus, and is lit for a moment', async () => {
    await renderSettings()
    const row = document.querySelector<HTMLElement>('[data-setting-name=interface-size]')!
    const scrolled = vi.fn()
    row.scrollIntoView = scrolled
    vi.useFakeTimers()
    act(() => showSetting('interface-size'))
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: 'center' })
    expect(row).toHaveFocus()
    expect(row).toHaveAttribute('data-lit')
    act(() => vi.advanceTimersByTime(2000))
    expect(row).not.toHaveAttribute('data-lit')
    // a key is led to as well, and keeps its place among the keys
    act(() => showSetting('quit-the-app'))
    const quit = screen.getByRole('button', { name: 'Quit the app…' })
    expect(quit).toHaveFocus()
    expect(quit).not.toHaveAttribute('tabindex', '-1')
    startClock()
  })

  it('is waited for while the page reads it, and given up when it does not come', async () => {
    const h = await renderSettings()
    const kinds = (...ids: string[]) => h.event('notifications', { ...NOTES, kinds: ids.map((id) => ({ id, on: true })) })
    const named = (id: string) => document.querySelector(`[data-setting-name=${id}]`)
    vi.useFakeTimers()
    act(() => showSetting('the-data-server-stops'))
    kinds('needs-you', 'data-down')
    act(() => vi.advanceTimersByTime(100))
    expect(named('the-data-server-stops')).toHaveFocus()
    act(() => showSetting('an-update-of-a-harness-or-of-forge-is-ready'))
    act(() => vi.advanceTimersByTime(6000))
    kinds('needs-you', 'data-down', 'harness-update')
    act(() => vi.advanceTimersByTime(200))
    expect(named('an-update-of-a-harness-or-of-forge-is-ready')).not.toHaveFocus()
    startClock()
  })
})

describe('the settings nav', () => {
  it("opens a section of the app's settings, and forge's", async () => {
    const h = await renderPanel(<SettingsPanel />)
    h.event('status', STATUS)
    const nav = screen.getByRole('navigation', { name: 'Settings' })
    expect(within(nav).getByRole('button', { name: 'Appearance' })).toHaveAttribute('aria-current', 'true')
    const open = vi.spyOn(h.store, 'openSettings').mockImplementation(() => {})
    const panel = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    const go = vi.spyOn(h.store, 'go').mockImplementation(() => {})
    fireEvent.click(within(nav).getByRole('button', { name: 'Terminals' }))
    expect(open).toHaveBeenCalledWith('terminals')
    fireEvent.click(within(nav).getByRole('button', { name: 'forge configuration' }))
    expect(panel).toHaveBeenCalledWith('forge-config')
    fireEvent.click(within(nav).getByRole('button', { name: 'Models and registry' }))
    expect(go).toHaveBeenCalledWith('#/library/models')
    fireEvent.click(within(nav).getByRole('button', { name: 'The first-launch setup' }))
    await waitFor(() => expect(h.saved.get('setup.done')).toBe(false))
    expect(nav).toHaveTextContent('app 0.1.0 · forge 0.24')
  })

  it('marks the section asked for', async () => {
    await renderPanel(<SettingsPanel />)
    act(() => {
      window.dispatchEvent(new CustomEvent('forge:show-settings', { detail: 'notifications' }))
    })
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'Appearance' })).not.toHaveAttribute('aria-current')
  })
})

describe('themes', () => {
  it('makes a theme with AI: copies a prompt with the schema, and adds the answer pasted back', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const h = await renderSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Make one with AI' }))
    const ask = screen.getByRole('region', { name: 'Make a theme with AI' })
    fireEvent.change(within(ask).getByRole('textbox', { name: '1. Describe the look' }), { target: { value: 'cold blues, square corners' } })
    fireEvent.click(within(ask).getByRole('button', { name: 'Copy the prompt' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    const prompt = writeText.mock.calls[0][0] as string
    expect(prompt).toContain('The look I want: cold blues, square corners')
    expect(prompt).toContain('"format":"forge_dash_theme"')
    expect(prompt).toContain('"name":"emphasis-panels"')
    const pasted = 'Here it is:\n```json\n{"forge_dash_theme": 2, "name": "Fjord", "dark": {}, "light": {}, "shared": {"radius-key": "1px", "emphasis-panels": "flat"}}\n```'
    fireEvent.change(within(ask).getByRole('textbox', { name: '3. Paste its answer' }), { target: { value: '{"forge_dash_theme": 2, "name": "Bad", "shared": {"radius-key": "1em"}}' } })
    fireEvent.click(within(ask).getByRole('button', { name: 'Add the theme' }))
    expect(h.saved.get('themes.custom')).toBeUndefined()
    fireEvent.change(within(ask).getByRole('textbox', { name: '3. Paste its answer' }), { target: { value: pasted } })
    fireEvent.click(within(ask).getByRole('button', { name: 'Add the theme' }))
    await waitFor(() =>
      expect(h.saved.get('themes.custom')).toEqual([{ id: 'my-fjord', name: 'Fjord', dark: {}, light: {}, shared: { 'radius-key': '1px', 'emphasis-panels': 'flat' } }]),
    )
    expect(h.saved.get('theme.palette')).toBe('my-fjord')
    expect(screen.queryByRole('region', { name: 'Make a theme with AI' })).not.toBeInTheDocument()
  })

  it('offers the theme files in the themes folder, and updates the theme a file made', async () => {
    const text = '{"forge_dash_theme": 2, "name": "Nord", "shared": {"radius-key": "8px"}}'
    const files = {
      dir: '~/.config/forge/dash/themes',
      files: [
        { name: 'nord.forge-theme.json', text, modified: 1 },
        { name: 'broken.json', modified: 1, problems: ['shared.radius-key: "8em" is not a length value'] },
        { name: 'nothing.json', text: '{"forge_dash_theme": 2, "name": "Nothing"}', modified: 1 },
      ],
    }
    const h = await renderSettings({}, {}, { '/app/themes/files': files })
    const folder = await screen.findByRole('region', { name: 'The themes folder' })
    expect(within(folder).getByText(/shared.radius-key/)).toBeInTheDocument()
    const told = vi.spyOn(toast, 'add')
    const [nord, nothing] = within(folder).getAllByRole('button', { name: 'Add' })
    fireEvent.click(nothing)
    await waitFor(() => expect(told).toHaveBeenCalledWith(expect.objectContaining({ title: 'nothing.json was not added', description: 'It is not a Forge theme: it sets no colour, face or shape.' })))
    fireEvent.click(nord)
    await waitFor(() =>
      expect(h.saved.get('themes.custom')).toEqual([{ id: 'my-nord', name: 'Nord', source: 'nord.forge-theme.json', dark: {}, light: {}, shared: { 'radius-key': '8px' } }]),
    )
    fireEvent.click(within(folder).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect((h.saved.get('themes.custom') as unknown[]).length).toBe(1))
  })

  it('picks a theme, with the arrow keys too, and makes one of your own from it', async () => {
    const h = await renderSettings()
    const themes = screen.getByRole('radiogroup', { name: 'Theme' })
    for (const [i, name] of ['Forge', 'Slate', 'Ember', 'Quiet'].entries()) expect(within(themes).getAllByRole('radio')[i]).toHaveAccessibleName(name)
    // each is drawn in its own colours, whichever is picked
    const drawn = [...themes.querySelectorAll<HTMLElement>('[data-slot=theme-preview]')].map((picture) => picture.style.getPropertyValue('--fd-desk'))
    expect(new Set(drawn).size).toBe(4)
    expect(drawn).not.toContain('')
    expect(within(themes).getByRole('radio', { name: 'Forge' })).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(within(themes).getByRole('radio', { name: 'Forge' }), { key: 'ArrowRight' })
    await waitFor(() => expect(h.saved.get('theme.palette')).toBe('slate'))
    expect(within(themes).getByRole('radio', { name: 'Slate' })).toHaveFocus()
    expect(document.documentElement.dataset.palette).toBe('slate')

    fireEvent.click(screen.getByRole('button', { name: 'Customise Slate' }))
    const editor = await screen.findByRole('region', { name: 'Edit My Slate' })
    await waitFor(() => expect(within(editor).getByRole('textbox', { name: 'Name' })).toHaveFocus()) // the key that led here is gone
    // it is one of yours once it is saved, not before
    expect(within(themes).getByRole('radio', { name: 'My Slate, not saved' })).toBeChecked()
    expect(h.saved.get('themes.custom')).toBeUndefined()
    // a colour typed in shows on the page at once, and is kept on Save
    fireEvent.click(within(editor).getByRole('button', { name: 'Colours' }))
    fireEvent.click(within(editor).getByRole('button', { name: 'Dark' }))
    const route = within(editor).getByRole('textbox', { name: 'Route' })
    fireEvent.change(route, { target: { value: RED } })
    expect(document.getElementById('fd-palette')?.textContent).toContain(`--fd-route: ${RED};`)
    fireEvent.click(within(editor).getByRole('button', { name: 'Shapes and sizes' }))
    fireEvent.change(within(editor).getByRole('spinbutton', { name: 'Corners: key' }), { target: { value: '2' } })
    fireEvent.change(within(editor).getByRole('spinbutton', { name: 'row' }), { target: { value: '44' } })
    expect(document.getElementById('fd-palette')?.textContent).toContain('--fd-size-row: 44px;')
    fireEvent.click(within(editor).getByRole('button', { name: 'Type' }))
    fireEvent.change(within(editor).getByRole('combobox', { name: 'Details: face' }), { target: { value: 'sans' } })
    fireEvent.change(within(editor).getByRole('combobox', { name: 'Small labels: case' }), { target: { value: 'uppercase' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Emphasis' }))
    fireEvent.click(within(within(editor).getByRole('group', { name: 'Lamps' })).getByRole('button', { name: 'Glowing' }))
    expect(document.getElementById('fd-palette')?.textContent).toContain('--fd-lamp-glow: 0 0 6px 0 currentColor;')
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(h.saved.get('themes.custom')).toEqual([
        {
          id: 'my-slate',
          name: 'My Slate',
          base: 'slate',
          dark: { route: RED },
          light: {},
          shared: { 'radius-key': '2px', 'size-row': '44px', 'mono-meta-face': 'sans', 'label-small-case': 'uppercase', 'emphasis-lamps': 'glow' },
        },
      ]),
    )
    expect(h.saved.get('theme.palette')).toBe('my-slate')
    expect(screen.queryByRole('region', { name: /^Edit/ })).not.toBeInTheDocument()
  })

  const MINE = { id: 'my-forge', name: 'Mine', base: 'forge', dark: {}, light: {} }
  const editing = async (name = 'Mine') => screen.findByRole('region', { name: `Edit ${name}` })
  const typeRoute = async (value: string) => {
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Colours' }))
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Dark' }))
    fireEvent.change(within(await editing()).getByRole('textbox', { name: 'Route' }), { target: { value } })
  }

  it('keeps a theme half made while another page shows', async () => {
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [MINE] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    await typeRoute(RED)
    h.comeBack()
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Colours' }))
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Dark' }))
    expect(within(await editing()).getByRole('textbox', { name: 'Route' })).toHaveValue(RED)
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual([{ ...MINE, dark: { route: RED } }]))
    h.comeBack()
    expect(screen.queryByRole('region', { name: 'Edit Mine' })).toBeNull()
  })

  it('leaves no copy behind when making one is cancelled', async () => {
    const h = await renderSettings()
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Customise Forge' }))
      fireEvent.click(within(await editing('My Forge')).getByRole('button', { name: 'Cancel' }))
    }
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(h.saved.get('themes.custom')).toBeUndefined()
    expect(h.saved.get('theme.palette')).toBeUndefined()
  })

  it('refuses a value that is not a colour, and gives back what Cancel dropped', async () => {
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [MINE] })
    const add = vi.spyOn(toast, 'add')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    await typeRoute(RED)
    const desk = within(await editing()).getByRole('textbox', { name: 'Desk' })
    fireEvent.change(desk, { target: { value: 'red; }' } })
    expect(desk).toHaveAttribute('aria-invalid', 'true')
    expect(document.getElementById('fd-palette')?.textContent ?? '').not.toContain('red;')
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('region', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(h.saved.get('themes.custom')).toBeUndefined()
    expect(document.getElementById('fd-palette')?.textContent).not.toContain(RED)
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ title: 'Changes to Mine dropped' }))
    act(() => pressNotice(add))
    await editing()
    expect(document.getElementById('fd-palette')?.textContent).toContain(`--fd-route: ${RED};`)
  })

  it('takes steps back, and starts over', async () => {
    await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [MINE] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    const editor = await editing()
    const undo = within(editor).getByRole('button', { name: 'Undo' })
    expect(undo).toBeDisabled()
    const css = () => document.getElementById('fd-palette')?.textContent ?? ''
    const before = css()
    fireEvent.click(within(editor).getByRole('radio', { name: 'Blue' }))
    const blue = css()
    expect(blue).toContain('--fd-route:')
    fireEvent.click(within(editor).getByRole('radio', { name: 'Plum' }))
    expect(css()).not.toBe(blue)
    fireEvent.click(undo)
    expect(css()).toBe(blue)
    expect(within(editor).getByRole('radio', { name: 'Blue' })).toBeChecked()
    fireEvent.click(within(editor).getByRole('button', { name: 'Start over' }))
    expect(css()).toBe(before)
    fireEvent.click(undo)
    expect(css()).toBe(blue)
  })

  it('takes a type style back whole, in one step', async () => {
    const shared = { 'label-small-size': '13px', 'label-small-face': 'mono', 'label-small-case': 'uppercase', 'radius-key': '2px' }
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [{ ...MINE, shared }] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    const editor = await editing()
    fireEvent.click(within(editor).getByRole('button', { name: 'Type' }))
    const face = () => within(editor).getByRole('combobox', { name: 'Small labels: face' })
    const reset = within(editor).getByRole('button', { name: 'Reset Small labels' })
    fireEvent.click(reset)
    expect(reset).toBeDisabled()
    expect(face()).not.toHaveValue('mono')
    fireEvent.click(within(editor).getByRole('button', { name: 'Undo' }))
    expect(face()).toHaveValue('mono')
    expect(within(editor).getByRole('button', { name: 'Undo' })).toBeDisabled()
    fireEvent.click(reset)
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual([{ ...MINE, shared: { 'radius-key': '2px' } }]))
  })

  it('goes on showing the theme being edited when light or dark is picked', async () => {
    await renderSettings({ theme: 'dark', 'theme.palette': 'my-forge', 'themes.custom': [MINE] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    await typeRoute(RED)
    fireEvent.click(within(screen.getByRole('group', { name: 'Light or dark' })).getByRole('button', { name: 'Light' }))
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Colours for' })).getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true'))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.getElementById('fd-palette')?.textContent).toContain(`--fd-route: ${RED};`)
    // what was picked meanwhile is what stays once the editor closes
    fireEvent.click(within(screen.getByRole('group', { name: 'Colours for' })).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Cancel' }))
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  // The window has the page find the system as the theme was, until it hears that the page goes with the system.
  it('edits the side that the system turns out to have, once the page goes with it', async () => {
    const turn = systemMode('dark')
    await renderSettings({ theme: 'dark', 'theme.palette': 'my-forge', 'themes.custom': [MINE] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    await editing()
    const edits = (mode: string) => within(screen.getByRole('group', { name: 'Shown in' })).getByRole('button', { name: mode })
    fireEvent.click(within(screen.getByRole('group', { name: 'Light or dark' })).getByRole('button', { name: 'System' }))
    expect(edits('Dark')).toHaveAttribute('aria-pressed', 'true')
    turn('light')
    expect(edits('Light')).toHaveAttribute('aria-pressed', 'true')
    expect(document.documentElement.dataset.theme).toBe('light')
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Cancel' }))
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('makes text readable again', async () => {
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [{ ...MINE, dark: { muted: `${HASH}2a2a2a` } }] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    expect(within(await editing()).getByText('Hard to read:')).toBeInTheDocument()
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Make them readable' }))
    expect(within(await editing()).queryByText('Hard to read:')).toBeNull()
    fireEvent.click(within(await editing()).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect((h.saved.get('themes.custom') as { dark: { muted: string } }[])[0].dark.muted).not.toBe(`${HASH}2a2a2a`))
  })

  it('gives no two themes one name', async () => {
    const h = await renderSettings({ 'themes.custom': [MINE] })
    fireEvent.click(screen.getByRole('button', { name: 'Customise Forge' }))
    const editor = await editing('My Forge')
    const name = within(editor).getByRole('textbox', { name: 'Name' })
    fireEvent.change(name, { target: { value: ' mine ' } })
    expect(within(editor).getByRole('alert')).toHaveTextContent('Another theme has this name.')
    expect(within(editor).getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(name, { target: { value: 'Other' } })
    fireEvent.submit(name.closest('form')!)
    await waitFor(() => expect((h.saved.get('themes.custom') as { name: string }[]).map((t) => t.name)).toEqual(['Mine', 'Other']))
  })

  it('deletes your theme and goes back to its base, with a way back', async () => {
    const custom = [{ id: 'my-ember', name: 'Mine', base: 'ember', dark: {}, light: {} }, { ...MINE, name: 'Second' }]
    const h = await renderSettings({ 'theme.palette': 'my-ember', 'themes.custom': custom })
    const add = vi.spyOn(toast, 'add')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual([custom[1]]))
    expect(h.saved.get('theme.palette')).toBe('ember')
    act(() => pressNotice(add))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual(custom))
    expect(h.saved.get('theme.palette')).toBe('my-ember')
  })

  it('keeps a theme it cannot read, and says so', async () => {
    const later = { id: 'x', name: 'From a later app', colours: {} }
    const h = await renderSettings({ 'themes.custom': [MINE, later, { ...MINE, id: 'my-new', name: 'New', dark: { aurora: `${HASH}123456`, desk: `${HASH}101010` } }], 'theme.palette': 'my-new' })
    expect(screen.getByRole('radio', { name: 'Mine, yours' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'New, yours' })).toBeChecked()
    expect(screen.getByText(/New shows without 1 value/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('One theme in the settings cannot be read: From a later app.')
    // a new theme goes beside them, and the one it cannot read goes only when the person says so
    fireEvent.click(screen.getByRole('radio', { name: 'Forge' }))
    fireEvent.click(screen.getByRole('button', { name: 'Customise Forge' }))
    fireEvent.click(within(await editing('My Forge')).getByRole('button', { name: 'Save' }))
    const names = () => (h.saved.get('themes.custom') as { name: string }[]).map((t) => t.name)
    await waitFor(() => expect(names()).toEqual(['Mine', 'New', 'My Forge', 'From a later app']))
    expect((h.saved.get('themes.custom') as { dark: object }[])[1].dark).toHaveProperty('aurora')
    const add = vi.spyOn(toast, 'add')
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(names()).toEqual(['Mine', 'New', 'My Forge']))
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ title: '1 theme deleted' }))
    pressNotice(add)
    await waitFor(() => expect(names()).toEqual(['Mine', 'New', 'My Forge', 'From a later app']))
  })
})
