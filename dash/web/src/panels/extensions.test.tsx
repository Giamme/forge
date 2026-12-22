import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { syncContributions } from '@/lib/extension-contributions'
import type { Extension, ExtensionList } from '@/lib/extensions'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { ExtensionPrompts } from '@/components/extension-prompts'
import ExtensionsPanel from './extensions'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const manifest = {
  forge_dash_extension: 1,
  id: 'github',
  name: 'GitHub',
  permissions: { runs: 'read' as const, programs: ['gh'] },
  actions: { view: { title: 'View a pull request', run: ['gh', 'pr', 'view', '{number}'] } },
  settings: {
    state: { type: 'choice' as const, title: 'Show', options: ['open', 'closed'], default: 'open' },
    limit: { type: 'number' as const, title: 'How many', default: 30, min: 1, max: 100 },
    drafts: { type: 'switch' as const, title: 'Drafts', default: false },
  },
}

function extension(over: Partial<Extension> = {}): Extension {
  return {
    key: 'user:github',
    id: 'github',
    name: 'GitHub',
    version: '0.1.0',
    source: 'user',
    trust: 'folder',
    dir: '/home/me/.config/forge/dash/extensions/github',
    state: 'consent',
    hash: 'sha256:x',
    digest: 'abc',
    asks: { permissions: manifest.permissions, actions: manifest.actions },
    programs: { gh: '/usr/bin/gh' },
    manifest,
    problems: [],
    ...over,
  }
}

async function show(list: Extension[], status?: { read_only: boolean }): Promise<PanelHarness> {
  const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/extensions/allow': {}, 'POST /app/extensions/settings': {} } })
  if (status) h.event('status', status)
  h.event('extensions', { dir: '/home/me/.config/forge/dash/extensions', extensions: list } satisfies ExtensionList)
  return h
}

function posted(h: PanelHarness, path: string): unknown[] {
  return h.fetch.mock.calls.filter(([p, init]) => p === path && init?.method === 'POST').map(([, init]) => JSON.parse(String(init!.body)))
}

describe('the Extensions panel', () => {
  it('lists each by where it comes from, and opens on the one that waits for an OK', async () => {
    await show([
      extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'on' }),
      extension(),
      extension({ key: 'dev:/w/draft', id: 'draft', name: 'Draft', source: 'dev', state: 'problems', problems: [{ file: 'forge-extension.json', field: '/name', problem: 'it is missing', fix: 'add a name' }] }),
    ])
    const nav = screen.getByRole('navigation', { name: 'Extensions' })
    expect(within(nav).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Being written', 'Yours'])
    expect(within(nav).getByRole('button', { name: /GitHub/ })).toHaveAttribute('aria-current', 'true')
    expect(within(nav).getByRole('button', { name: /Draft/ })).toHaveTextContent('has problems')

    // The card: each permission, the program's full path, each action's command line.
    const card = screen.getByRole('region', { name: 'GitHub asks to' })
    expect(card).toHaveTextContent('See forge’s runs, their tasks and the picked project')
    expect(within(card).getByText('/usr/bin/gh')).toBeInTheDocument()
    expect(within(card).getByText('/usr/bin/gh pr view {number}')).toBeInTheDocument()

    fireEvent.click(within(nav).getByRole('button', { name: /Draft/ }))
    expect(screen.getByText(/It has problems, so it cannot run/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Problems' })).toHaveTextContent('/name it is missing')
  })

  it('shows one extension on its own page, and where each of its pieces shows, with a switch for each', async () => {
    const on = extension({
      state: 'on',
      manifest: {
        ...manifest,
        panels: [
          { id: 'prs', title: 'Pull requests', page: 'prs.html', home: 'center' as const },
          { id: 'pr', title: 'Pull request', page: 'pr.html', home: 'right' as const },
        ],
        commands: [{ id: 'show', title: 'Show the pull requests', open: 'prs', keys: 'Ctrl Alt P' }],
        layouts: ['review.json'],
      },
    })
    const h = await show([on, extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'on' })])
    act(() => h.store.go('#/extensions/manage/github'))
    expect(screen.queryByRole('navigation', { name: 'Extensions' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'GitHub' })).toBeInTheDocument()
    const where = screen.getByRole('region', { name: /Where it shows/ })
    expect(where).toHaveTextContent('4 pieces in 4 places')
    const rows = within(where).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('td')].slice(0, 3).map((c) => c.textContent))
    expect(rows).toEqual([
      ['Its own page', 'Tab: Pull requests', 'page'],
      ['The detail pane', 'Panel: Pull request', 'detail'],
      ['The palette', 'Command: Show the pull requests (Ctrl Alt P)', 'command'],
      ['Workspaces', 'Workspace: review.json', 'workspace'],
    ])
    const pr = within(where).getByRole('checkbox', { name: 'Show Panel: Pull request' })
    expect(pr).toBeChecked()
    fireEvent.click(pr)
    await waitFor(() => expect(h.saved.get('extensions.hidden')).toEqual({ github: ['panel:pr'] }))
    expect(within(where).getByRole('checkbox', { name: 'Show Panel: Pull request' })).not.toBeChecked()
    fireEvent.click(within(where).getByRole('checkbox', { name: 'Show Panel: Pull request' }))
    await waitFor(() => expect(h.saved.get('extensions.hidden')).toEqual({}))
  })

  it('says so when the address names no extension, and opens Get more from the address', async () => {
    const h = await show([extension()])
    act(() => h.store.go('#/extensions/manage/nope'))
    expect(screen.getByText(/No extension is named/)).toHaveTextContent('No extension is named nope here.')
    act(() => h.store.go('#/extensions/manage?get=index'))
    expect(await screen.findByRole('region', { name: /index/i })).toBeInTheDocument()
  })

  it('allows one with the digest of the card the user read', async () => {
    const h = await show([extension()])
    fireEvent.click(screen.getByRole('button', { name: 'Allow and turn on' }))
    await waitFor(() => expect(posted(h, '/app/extensions/allow')).toEqual([{ key: 'user:github', project: '', digest: 'abc' }]))
  })

  it('shows what an extension asks for that is new since it was allowed', async () => {
    await show([
      extension({
        state: 'changed',
        allowed: { permissions: { runs: 'read' } },
        asks: { permissions: { runs: 'read', programs: ['gh'] }, actions: manifest.actions },
      }),
    ])
    const card = screen.getByRole('region', { name: 'GitHub now asks for something else' })
    expect(within(card).getAllByText('new')).toHaveLength(2)
    expect(within(card).getByRole('button', { name: 'Allow the change' })).toBeEnabled()
  })

  it('turns one off, and keeps its settings', async () => {
    const h = await show([extension({ state: 'on', settings: { state: 'open', limit: 30, drafts: false } })])
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(posted(h, '/app/extensions/disable')).toEqual([{ key: 'user:github', project: '' }]))

    const form = screen.getByRole('form', { name: 'Settings' })
    fireEvent.change(within(form).getByLabelText('Show'), { target: { value: 'closed' } })
    fireEvent.change(within(form).getByLabelText('How many'), { target: { value: '12' } })
    fireEvent.click(within(form).getByLabelText('Drafts'))
    fireEvent.click(within(form).getByRole('button', { name: 'Save settings' }))
    await waitFor(() =>
      expect(posted(h, '/app/extensions/settings')).toEqual([{ key: 'user:github', project: '', values: { state: 'closed', limit: 12, drafts: true } }]),
    )
    expect(await within(form).findByRole('status')).toHaveTextContent('Saved')
  })

  it('removes one only after asking, and names its folder', async () => {
    const h = await show([extension({ state: 'off' })])
    fireEvent.click(screen.getByRole('button', { name: 'Remove…' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('/home/me/.config/forge/dash/extensions/github')
    expect(posted(h, '/app/extensions/remove')).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(posted(h, '/app/extensions/remove')).toEqual([{ key: 'user:github' }]))
  })

  it('names the repository and commit it came from, and puts in a newer one only when asked', async () => {
    const from = 'a'.repeat(40)
    const to = 'b'.repeat(40)
    const origin = { repo: 'acme/board', url: 'https://github.com/acme/board.git', ref: 'main', commit: from, at: '2026-12-20T12:00:00Z' }
    const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/extensions/update': { id: 'github', repo: 'acme/board', ref: 'main', from, to, updated: false } } })
    h.event('extensions', { dir: '/x', extensions: [extension({ state: 'on', origin })] } satisfies ExtensionList)
    expect(await screen.findByText('acme/board')).toBeInTheDocument()
    expect(screen.getByText('aaaaaaa')).toHaveAttribute('title', from)
    fireEvent.click(screen.getByRole('button', { name: 'Look for an update' }))
    await waitFor(() => expect(posted(h, '/app/extensions/update')).toEqual([{ key: 'user:github', check: true }]))
    fireEvent.click(await screen.findByRole('button', { name: 'Update to bbbbbbb' }))
    await waitFor(() => expect(posted(h, '/app/extensions/update')).toEqual([{ key: 'user:github', check: true }, { key: 'user:github', check: false }]))
    expect(await screen.findByText('Updated to bbbbbbb.')).toBeInTheDocument()
  })

  it('lists the index with what each asks for, and installs one to show its own card', async () => {
    const commit = 'c'.repeat(40)
    const index = {
      url: 'https://raw.githubusercontent.com/Giamme/forge-skills/main/extensions.json',
      at: '2026-12-20T12:00:00Z',
      extensions: [
        { id: 'tagger', name: 'Tagger', about: 'Tags a commit.', repo: 'Giamme/forge', path: 'examples/tagger', commit, license: 'MIT', permissions: { runs: 'read', programs: ['git'] }, changes: ['tag'] },
        { id: 'github', name: 'GitHub', repo: 'acme/github', path: '.', commit, installed: 'user:github', current: true },
      ],
    }
    const h = await renderPanel(<ExtensionsPanel />, {
      routes: { 'GET /app/extensions/index': index, 'POST /app/extensions/install': extension({ key: 'user:tagger', id: 'tagger', name: 'Tagger' }) },
    })
    h.event('extensions', { dir: '/x', extensions: [extension({ state: 'on' })] } satisfies ExtensionList)
    fireEvent.click(await screen.findByRole('button', { name: 'From the index…' }))
    const asks = await screen.findByRole('list', { name: 'What Tagger asks for' })
    expect(asks).toHaveTextContent('git')
    expect(asks).toHaveTextContent('Asks you first, with its exact command, before: tag')
    expect(screen.getByText(/Giamme\/forge\/examples\/tagger at ccccccc · MIT/)).toBeInTheDocument()
    expect(screen.getByText('installed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Install…' }))
    await waitFor(() => expect(posted(h, '/app/extensions/install')).toEqual([{ id: 'tagger' }]))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'From the index' })).not.toBeInTheDocument())
  })

  it('offers no Remove for one it did not install, and lists the calls it refused', async () => {
    await show([
      extension({
        source: 'built-in',
        trust: 'built-in',
        state: 'on',
        runtime: [{ file: 'forge-extension.json', field: '/permissions/notify', problem: 'ui.notify needs the notify permission', method: 'ui.notify', count: 3, at: Date.now() }],
      }),
    ])
    expect(screen.queryByRole('button', { name: 'Remove…' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Problems' })).toHaveTextContent('ui.notify ui.notify needs the notify permission · 3 times, last now')
  })

  it('lists a key it may not take among its problems, and it runs without it', async () => {
    const on = extension({
      state: 'on',
      frame: '/ext/github/KEY/',
      manifest: { ...manifest, panels: [{ id: 'prs', title: 'Pull requests', page: 'prs.html' }], commands: [{ id: 'prs', title: 'Show pull requests', open: 'prs', keys: 'Alt+Shift+N' }] },
    })
    syncContributions([on])
    await show([on])
    const problems = screen.getByRole('region', { name: 'Problems' })
    expect(problems).toHaveTextContent('keys Alt+Shift+N Show pull requests: Alt Shift N is the app’s own')
    syncContributions([])
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Problems' })).toBeNull())
  })

  it('keeps its secrets in the app’s own box, and shows only whether each is set', async () => {
    const secrets = { token: { title: 'API token', header: 'Authorization', hosts: ['api.github.com'] } }
    const e = extension({ state: 'on', manifest: { ...manifest, secrets }, secrets_set: [] })
    const h = await renderPanel(
      <>
        <ExtensionsPanel />
        <ExtensionPrompts />
      </>,
      { routes: { 'POST /app/extensions/secret': { key: 'user:github', secrets_set: ['token'] } } },
    )
    h.event('extensions', { dir: '/x', extensions: [e] } satisfies ExtensionList)
    const section = await screen.findByRole('region', { name: 'Secrets' })
    expect(section).toHaveTextContent('API token')
    expect(section).toHaveTextContent('not set · sent in Authorization to api.github.com')
    fireEvent.click(within(section).getByRole('button', { name: 'Type in…' }))
    fireEvent.change(await screen.findByLabelText('API token'), { target: { value: 'ghp_abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(posted(h, '/app/extensions/secret')).toEqual([{ key: 'user:github', project: '', name: 'token', value: 'ghp_abc' }]))
    h.event('extensions', { dir: '/x', extensions: [{ ...e, secrets_set: ['token'] }] } satisfies ExtensionList)
    expect(await within(section).findByText(/kept · sent in/)).toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Forget' }))
    await waitFor(() => expect(posted(h, '/app/extensions/secret')[1]).toEqual({ key: 'user:github', project: '', name: 'token', value: '' }))
  })

  it('lists its triggers, lets only the user run a change without asking in the project, and says what they did', async () => {
    const triggers = [
      { index: 0, event: 'run.ended', when: { outcome: 'finished' }, title: 'Note the branch', act: 'view', line: 'gh pr view {number}', changes: false },
      { index: 1, event: 'run.ended', when: { outcome: 'finished' }, title: 'Open a pull request', act: 'create', line: 'gh pr create --head {branch}', changes: true },
    ]
    const fired = [
      { at: Date.now() - 60_000, event: 'run.ended', seq: 12, trigger: 1, title: 'Open a pull request', outcome: 'offered' as const, line: 'gh pr create --head fix/login' },
      { at: Date.now() - 120_000, event: 'run.ended', seq: 9, trigger: 0, title: 'Note the branch', outcome: 'missed' as const, detail: 'the event was 12m0s old' },
    ]
    const e = extension({ state: 'on', triggers, fired })
    const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/extensions/trigger': {} } })
    h.event('extensions', { dir: '/x', extensions: [e] } satisfies ExtensionList)
    let section = await screen.findByRole('region', { name: 'Triggers' })
    expect(section).toHaveTextContent('Note the branch on run.ended, outcome finished')
    expect(section).toHaveTextContent('gh pr view {number}reads: runs at once')
    const box = within(section).getByRole('checkbox', { name: 'Run without asking in this project' })
    expect(box).toBeDisabled() // no project picked: the switch is for one project
    const lately = within(section).getByRole('list', { name: 'What its triggers did lately' })
    expect(lately).toHaveTextContent('Open a pull requestoffered in the bellrun.ended #12')
    expect(lately).toHaveTextContent('the event was 12m0s old')

    h.event('extensions', { dir: '/x', project: '/home/me/shop', extensions: [e] } satisfies ExtensionList)
    section = await screen.findByRole('region', { name: 'Triggers' })
    fireEvent.click(within(section).getByRole('checkbox', { name: 'Run without asking in this project' }))
    await waitFor(() => expect(posted(h, '/app/extensions/trigger')).toEqual([{ key: 'user:github', project: '/home/me/shop', index: 1, on: true }]))
  })

  it('changes nothing in read-only mode', async () => {
    await show([extension(), extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'on' })], { read_only: true })
    expect(screen.getByRole('button', { name: 'Allow and turn on' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /CI/ }))
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  })

  it('starts a new extension with a harness, the description typed in for the user to send', async () => {
    const draft = extension({ key: 'dev:/drafts/ci-board', id: 'ci-board', name: 'CI board', source: 'dev', draft: true, dir: '/drafts/ci-board' })
    const h = await renderPanel(<ExtensionsPanel />, {
      routes: { 'POST /app/extensions/new': draft, 'POST /app/harnesses/claude/sessions': { id: 't9', title: 'claude · ci-board', dir: '/drafts/ci-board', harness: 'claude', running: true } },
    })
    h.event('extensions', { dir: '/x', extensions: [] } satisfies ExtensionList)
    const beside = vi.spyOn(h.store, 'openPanelBeside').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'New extension…' }))
    // The form asks for the harnesses once it is open.
    h.event('harnesses', { harnesses: [{ id: 'claude', binary: 'claude', state: 'ready', channel: 'npm', skill: 'linked', models: null }] })
    const form = screen.getByRole('form', { name: 'New extension' })
    const start = within(form).getByRole('button', { name: 'Start with claude' })
    expect(start).toBeDisabled()
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'CI board' } })
    fireEvent.change(within(form).getByLabelText('What it does'), { target: { value: 'Shows the workflows\nand their runs.' } })
    fireEvent.click(start)
    await waitFor(() => expect(posted(h, '/app/harnesses/claude/sessions')).toHaveLength(1))
    expect(posted(h, '/app/extensions/new')).toEqual([{ name: 'CI board', template: 'panel' }])
    const [session] = posted(h, '/app/harnesses/claude/sessions') as { dir: string; typed: string }[]
    expect(session.dir).toBe('/drafts/ci-board')
    expect(session.typed).toContain('Shows the workflows and their runs.')
    expect(session.typed).toContain('/drafts/ci-board/.forge-skill/SKILL.md')
    expect(session.typed).not.toMatch(/\n/)
    await waitFor(() => expect(beside).toHaveBeenCalledWith('terminals'))
    expect(screen.queryByRole('form', { name: 'New extension' })).toBeNull()
  })

  it('starts an app from its own starter, and says so to the AI that builds it', async () => {
    const draft = extension({ key: 'dev:/drafts/whiteboard', id: 'whiteboard', name: 'Whiteboard', source: 'dev', draft: true, dir: '/drafts/whiteboard' })
    const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/extensions/new': draft } })
    h.event('extensions', { dir: '/x', extensions: [] } satisfies ExtensionList)
    fireEvent.click(screen.getByRole('button', { name: 'New extension…' }))
    h.event('harnesses', { harnesses: [] })
    const form = within(screen.getByRole('form', { name: 'New extension' }))
    expect(form.getByRole('radio', { name: /^A panel/ })).toBeChecked()
    fireEvent.click(form.getByRole('radio', { name: /^An app/ }))
    expect(form.getByLabelText('What it does')).toHaveAttribute('placeholder', expect.stringContaining('whiteboard'))
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Whiteboard' } })
    fireEvent.change(form.getByLabelText('What it does'), { target: { value: 'Sticky notes.' } })
    fireEvent.click(form.getByRole('button', { name: 'Make the folder and copy the prompt' }))
    const prompt = (await form.findByRole('textbox', { name: /prompt/ })) as HTMLTextAreaElement
    expect(posted(h, '/app/extensions/new')).toEqual([{ name: 'Whiteboard', template: 'app' }])
    expect(prompt.value).toContain("forge's starter of an app")
  })

  it('keeps a new extension half described while another page shows, until it is started or cancelled', async () => {
    const h = await renderPanel(<ExtensionsPanel />)
    h.event('extensions', { dir: '/x', extensions: [] } satisfies ExtensionList)
    fireEvent.click(screen.getByRole('button', { name: 'New extension…' }))
    const form = () => within(screen.getByRole('form', { name: 'New extension' }))
    fireEvent.change(form().getByLabelText('Name'), { target: { value: 'CI board' } })
    fireEvent.change(form().getByLabelText('What it does'), { target: { value: 'Shows the work' } })
    h.comeBack()
    h.event('extensions', { dir: '/x', extensions: [] } satisfies ExtensionList)
    expect(form().getByLabelText('Name')).toHaveValue('CI board')
    expect(form().getByLabelText('What it does')).toHaveValue('Shows the work')
    fireEvent.click(form().getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'New extension…' }))
    expect(form().getByLabelText('Name')).toHaveValue('')
  })

  it('makes the folder and gives the prompt for an AI elsewhere', async () => {
    const draft = extension({ key: 'dev:/drafts/ci-board', id: 'ci-board', name: 'CI board', source: 'dev', draft: true, dir: '/drafts/ci-board' })
    const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/extensions/new': draft } })
    h.event('extensions', { dir: '/x', extensions: [] } satisfies ExtensionList)
    fireEvent.click(screen.getByRole('button', { name: 'New extension…' }))
    h.event('harnesses', { harnesses: [] })
    const form = screen.getByRole('form', { name: 'New extension' })
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'CI board' } })
    fireEvent.change(within(form).getByLabelText('What it does'), { target: { value: 'Shows the workflows.' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Make the folder and copy the prompt' }))
    const prompt = (await within(form).findByRole('textbox', { name: /prompt/ })) as HTMLTextAreaElement
    expect(prompt.value).toContain('/drafts/ci-board')
    expect(prompt.value).toContain('Shows the workflows.')
    expect(within(form).queryByRole('button', { name: 'Make the folder and copy the prompt' })).toBeNull()
  })

  it('types a draft’s problems into the session building it, unsent', async () => {
    const h = await renderPanel(<ExtensionsPanel />, { routes: { 'POST /app/terminals/t9/type': { typed: true } } })
    h.event('extensions', {
      dir: '/x',
      extensions: [
        extension({
          key: 'dev:/drafts/ci-board',
          name: 'CI board',
          source: 'dev',
          draft: true,
          dir: '/drafts/ci-board',
          state: 'problems',
          problems: [{ file: 'forge-extension.json', field: '/panels/0/page', problem: 'missing.html is not in the folder', fix: 'write the page' }],
        }),
      ],
    } satisfies ExtensionList)
    h.event('terminals', { sessions: [{ id: 't9', title: 'claude · ci-board', dir: '/drafts/ci-board', harness: 'claude', running: true, command: [], opener: 'you', cols: 80, rows: 24, pid: 1, started: '', attached: 1 }], max: 16, read_only: false })
    vi.spyOn(h.store, 'openPanelBeside').mockImplementation(() => {})
    expect(screen.getByText(/Being built in/)).toHaveTextContent('claude · ci-board')
    fireEvent.click(screen.getByRole('button', { name: 'Send to the AI' }))
    await waitFor(() => expect(posted(h, '/app/terminals/t9/type')).toHaveLength(1))
    const [{ text }] = posted(h, '/app/terminals/t9/type') as { text: string }[]
    expect(text).toContain('forge-extension.json /panels/0/page: missing.html is not in the folder. Fix: write the page')
    expect(text).not.toMatch(/\n/)
    expect(await screen.findByRole('status')).toHaveTextContent('press Enter there to send them')
    // A draft can be removed: its folder goes.
    expect(screen.getByRole('button', { name: 'Remove…' })).toBeEnabled()
  })

  it('says how to make one when there is none', async () => {
    await show([])
    expect(screen.getByText('No extensions yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy: forge dash ext new NAME' })).toBeInTheDocument()
  })
})
