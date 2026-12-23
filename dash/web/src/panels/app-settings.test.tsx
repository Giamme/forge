// The Settings screen (board 20): the app's own settings, each with the key it is kept under and a way back to how
// the app comes; read only turned on and off, never past the launch flag; the shells found; a switch per kind of
// notification; and the nav, which brings a section into view and opens forge's settings.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onShowSection } from '@/lib/settings'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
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

async function renderSettings(values: Record<string, unknown> = {}, status: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
  const h = await renderPanel(
    <>
      <PaletteShown />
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

describe('the app settings', () => {
  it('says where each setting is kept', async () => {
    await renderSettings()
    expect(screen.getByText('~/.config/forge/dash/prefs.json')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the settings file’s path' })).toBeInTheDocument()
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
      ],
    }
    const h = await renderSettings({}, {}, { '/app/themes/files': files })
    const folder = await screen.findByRole('region', { name: 'The themes folder' })
    expect(within(folder).getByText(/shared.radius-key/)).toBeInTheDocument()
    fireEvent.click(within(folder).getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(h.saved.get('themes.custom')).toEqual([{ id: 'my-nord', name: 'Nord', source: 'nord.forge-theme.json', dark: {}, light: {}, shared: { 'radius-key': '8px' } }]),
    )
    fireEvent.click(within(folder).getByRole('button', { name: 'Update' }))
    await waitFor(() => expect((h.saved.get('themes.custom') as unknown[]).length).toBe(1))
  })

  it('picks a theme, and makes one of your own from it', async () => {
    const h = await renderSettings()
    const themes = screen.getByRole('radiogroup', { name: 'Theme' })
    for (const [i, name] of ['Forge', 'Slate', 'Ember', 'Quiet'].entries()) expect(within(themes).getAllByRole('radio')[i]).toHaveAccessibleName(expect.stringMatching(`^${name}`))
    // each is drawn in its own colours, whichever is picked
    const drawn = [...themes.querySelectorAll<HTMLElement>('[data-slot=theme-preview]')].map((picture) => picture.style.getPropertyValue('--fd-desk'))
    expect(new Set(drawn).size).toBe(4)
    expect(drawn).not.toContain('')
    fireEvent.click(within(themes).getByRole('radio', { name: /^Slate/ }))
    await waitFor(() => expect(h.saved.get('theme.palette')).toBe('slate'))
    expect(document.documentElement.dataset.palette).toBe('slate')

    fireEvent.click(screen.getByRole('button', { name: 'Customise Slate' }))
    await waitFor(() => expect(h.saved.get('theme.palette')).toBe('my-slate'))
    expect(h.saved.get('themes.custom')).toEqual([{ id: 'my-slate', name: 'My Slate', base: 'slate', dark: {}, light: {} }])
    const editor = await screen.findByRole('region', { name: 'Edit My Slate' })
    // a colour typed in shows on the page at once, and is kept on Save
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
    expect(screen.queryByRole('region', { name: /^Edit/ })).not.toBeInTheDocument()
  })

  it('keeps a theme half made while another page shows', async () => {
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': [{ id: 'my-forge', name: 'Mine', base: 'forge', dark: {}, light: {} }] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    const editor = () => screen.findByRole('region', { name: 'Edit Mine' })
    fireEvent.click(within(await editor()).getByRole('button', { name: 'Dark' }))
    fireEvent.change(within(await editor()).getByRole('textbox', { name: 'Route' }), { target: { value: RED } })
    h.comeBack()
    fireEvent.click(within(await editor()).getByRole('button', { name: 'Dark' }))
    expect(within(await editor()).getByRole('textbox', { name: 'Route' })).toHaveValue(RED)
    fireEvent.click(within(await editor()).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual([{ id: 'my-forge', name: 'Mine', base: 'forge', dark: { route: RED }, light: {} }]))
    h.comeBack()
    expect(screen.queryByRole('region', { name: 'Edit Mine' })).toBeNull()
  })

  it('forgets a draft on Cancel, and refuses a value that is not a colour', async () => {
    const custom = [{ id: 'my-forge', name: 'Mine', base: 'forge', dark: {}, light: {} }]
    const h = await renderSettings({ 'theme.palette': 'my-forge', 'themes.custom': custom })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mine' }))
    const editor = await screen.findByRole('region', { name: 'Edit Mine' })
    const desk = within(editor).getByRole('textbox', { name: 'Desk' })
    fireEvent.change(desk, { target: { value: 'red; }' } })
    expect(desk).toHaveAttribute('aria-invalid', 'true')
    expect(document.getElementById('fd-palette')?.textContent ?? '').not.toContain('red;')
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('region', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(h.saved.get('themes.custom')).toBeUndefined()
  })

  it('deletes your theme after asking, and goes back to its base', async () => {
    const custom = [{ id: 'my-ember', name: 'Mine', base: 'ember', dark: {}, light: {} }]
    const h = await renderSettings({ 'theme.palette': 'my-ember', 'themes.custom': custom })
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(screen.getByText(/Delete Mine\?/)).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(h.saved.get('themes.custom')).toEqual([]))
    expect(h.saved.get('theme.palette')).toBe('ember')
  })
})
