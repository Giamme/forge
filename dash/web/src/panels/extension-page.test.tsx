// The page of one extension under Manage: its card while it waits, where its pieces show, its settings, secrets
// and triggers, its problems, what it did, and its permissions beside.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExtensionPrompts } from '@/components/extension-prompts'
import type { CommandEntry } from '@/lib/commands'
import { syncContributions } from '@/lib/extension-contributions'
import { syncPanels } from '@/lib/extensions'
import { UPDATES_ADDRESS } from '@/lib/settings'
import { extension, MANIFEST, showManage } from '@/test/extensions'
import { inFull } from '@/test/in-full'
import { renderPanel } from '@/test/panel'
import { extensionPanelId } from '@/workbench/registry'
import ExtensionPermissionsPanel from './extension-permissions'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const at = '#/extensions/manage/github'

describe('the consent card', () => {
  it('names each permission, the program by its full path and each action by its command line', async () => {
    const h = await showManage([extension()], { at })
    const card = screen.getByRole('region', { name: 'GitHub asks to' })
    expect(card).toHaveTextContent('See forge’s runs, their tasks and the picked project')
    expect(within(card).getByText('/usr/bin/gh')).toBeInTheDocument()
    expect(within(card).getByText(inFull('gh pr view {number}'))).toBeVisible() // nothing to unfold before an OK
    expect(screen.getByRole('complementary', { name: 'Permissions' })).toHaveTextContent('Nothing is allowed yet.')
    fireEvent.click(within(card).getByRole('button', { name: 'Allow and turn on' }))
    // The app is told which card the user read.
    await waitFor(() => expect(h.posted('/app/extensions/allow')).toEqual([{ key: 'user:github', project: '', digest: 'abc' }]))
  })

  it('shows what is new since it was allowed first, and the rest folded', async () => {
    await showManage(
      [extension({ state: 'changed', allowed: { permissions: { runs: 'read' } }, asks: { permissions: { runs: 'read', programs: ['gh'] }, actions: MANIFEST.actions } })],
      { at },
    )
    const card = screen.getByRole('region', { name: 'GitHub now asks for something else' })
    expect(within(card).getAllByText('New')).toHaveLength(2)
    expect(within(card).getByText(/What stays as you allowed it/).closest('details')).not.toHaveAttribute('open')
    expect(within(card).getByRole('button', { name: 'Allow the change' })).toBeEnabled()
  })

  it('says what is different where an update only changed the words of a tool', async () => {
    const asks = (description: string) => ({ tools: { export: { handler: 'page' as const, title: 'Export a model', description } } })
    await showManage([extension({ state: 'changed', allowed: asks('It lies beside the model.'), asks: asks('It goes where your game has it.\u200b') })], { at })
    const card = screen.getByRole('region', { name: 'GitHub changed some of what you allowed' })
    expect(within(card).getAllByText(/Your AI may call Export a model/)).toHaveLength(1)
    expect(within(card).queryByText('New')).toBeNull()
    expect(within(card).getByText('It lies beside the model.')).toBeVisible()
    expect(within(card).getByText(/It goes where your game has it\./)).toHaveTextContent('U+200B') // what is read is what there is
    expect(within(card).queryByText(/^What is different/)).toBeNull() // so little stands there at once
    expect(within(card).getByRole('button', { name: 'Allow the change' })).toBeEnabled()
  })

  it('folds what is different where many lines changed', async () => {
    const asks = (description: string) => ({ tools: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((name) => [name, { handler: 'page' as const, title: name, description }])) })
    await showManage([extension({ state: 'changed', allowed: asks('It reads one.'), asks: asks('It reads two.') })], { at })
    const card = screen.getByRole('region', { name: 'GitHub changed some of what you allowed' })
    const folds = within(card).getAllByText(/^What is different/)
    expect(folds).toHaveLength(5)
    expect(folds[0].closest('details')).not.toHaveAttribute('open')
  })

  it('marks what cannot be taken back, and what it asks for no more', async () => {
    const drop = { title: 'Cancel the run', run: ['gh', 'run', 'cancel', '{run}'], fields: { run: { title: 'Run', pattern: '^[0-9]+$' } }, changes: true, destructive: true }
    const asks = { permissions: { programs: ['gh'] }, actions: { drop } }
    await showManage([extension({ state: 'consent', asks })], { at })
    expect(within(screen.getByRole('region', { name: 'GitHub asks to' })).getByText('Cancel the run')).toHaveTextContent('Cancel the runNo undo')
    cleanup()
    await showManage([extension({ state: 'changed', allowed: { ...asks, permissions: { programs: ['gh'], notify: true } }, asks: { ...asks, actions: { drop, again: { ...drop, title: 'Cancel it at once' } } } })], { at })
    const card = screen.getByRole('region', { name: 'GitHub now asks for something else' })
    const [added, gone] = within(card).getAllByRole('listitem')
    expect(added).toHaveTextContent('NewCancel it at once: asks you first, with this line, in the picked projectNo undo')
    expect(gone).toHaveTextContent('No longerPut notifications in the bell')
    expect(within(gone).getByText('Put notifications in the bell').tagName).toBe('DEL')
  })

  it('has another command of an action once, with what it was, in sight however much else changed', async () => {
    const asks = (limit: string, words: string) => ({
      actions: { list: { title: 'List them', run: ['gh', 'pr', 'list', '--limit', limit] } },
      tools: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`tool-${n}`, { handler: 'page' as const, title: `Tool ${n}`, description: words }])),
    })
    await showManage([extension({ state: 'changed', allowed: asks('30', 'Draws.'), asks: asks('50', 'Paints.') })], { at })
    const card = screen.getByRole('region', { name: 'GitHub now asks for something else' })
    const [command, ...others] = card.querySelectorAll('li')
    expect(command).toHaveTextContent(/^ChangedList them: runs at once, in the picked project.*gh pr list --limit 50.*Its commandwas… --limit 30now… --limit 50$/)
    expect(command.querySelector('details')).toBeNull() // open: with no fold at all
    expect(others.map((line) => [line.textContent.slice(0, 7), line.querySelector('details')!.open])).toEqual(others.map(() => ['Changed', false]))
    expect(others).toHaveLength(5)
  })

  it('cannot be accepted in read-only mode', async () => {
    await showManage([extension()], { at, status: { read_only: true } })
    expect(screen.getByRole('button', { name: 'Allow and turn on' })).toBeDisabled()
  })
})

describe('the page of an extension', () => {
  it('says where each of its pieces shows, with a key that opens it and a box that hides it', async () => {
    const on = extension({
      state: 'on',
      manifest: {
        ...MANIFEST,
        panels: [
          { id: 'prs', title: 'Pull requests', page: 'prs.html', home: 'center' as const },
          { id: 'pr', title: 'Pull request', page: 'pr.html', home: 'right' as const },
        ],
        commands: [{ id: 'show', title: 'Show the pull requests', open: 'prs', keys: 'Ctrl Alt P' }],
        layouts: ['review.json'],
      },
    })
    const h = await showManage([on, extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'on' })], { at })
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
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    fireEvent.click(within(where).getByRole('button', { name: 'Open Pull requests' }))
    expect(open).toHaveBeenCalledWith(extensionPanelId('github', 'prs'))

    const pr = () => within(where).getByRole('checkbox', { name: 'Show Panel: Pull request' })
    expect(pr()).toBeChecked()
    fireEvent.click(pr())
    await waitFor(() => expect(h.saved.get('extensions.hidden')).toEqual({ github: ['panel:pr'] }))
    expect(pr()).not.toBeChecked()
    expect(within(where).queryByRole('button', { name: 'Open Pull request' })).toBeNull() // hidden, it opens nowhere
    fireEvent.click(pr())
    await waitFor(() => expect(h.saved.get('extensions.hidden')).toEqual({}))
  })

  it('opens its panel from the top of its page, and stands back while a copy of it is being written', async () => {
    const mine = extension({ state: 'on', frame: '/ext/github/k/', manifest: { ...MANIFEST, panels: [{ id: 'prs', title: 'Pull requests', page: 'prs.html', role: 'detail' }] } })
    const h = await showManage([mine], { at })
    act(() => syncPanels([mine]))
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Open Pull requests' }))
    expect(open).toHaveBeenCalledWith(extensionPanelId('github', 'prs'))
    act(() => syncPanels([]))

    const copy = extension({ key: 'dev:/w/github', source: 'dev', state: 'on' })
    h.list([copy, extension({ state: 'replaced', replaced_by: copy.key })])
    act(() => void h.store.go('#/extensions/manage/user%3Agithub'))
    expect(screen.getByText(/It stands back while a copy of it is being written/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
  })

  it('says so when the address names no extension', async () => {
    const h = await showManage([extension()], { at: '#/extensions/manage/nope' })
    expect(screen.getByText(/No extension is named/)).toHaveTextContent('No extension is named nope here')
    fireEvent.click(screen.getByRole('link', { name: 'All extensions' }))
    expect(h.store.address().path).toEqual(['extensions', 'manage'])
  })

  it('turns one off, and keeps its settings', async () => {
    const h = await showManage([extension({ state: 'on', settings: { state: 'open', limit: 30, drafts: false } })], { at })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(h.posted('/app/extensions/disable')).toEqual([{ key: 'user:github', project: '' }]))

    const form = screen.getByRole('form', { name: 'Settings' })
    const save = within(form).getByRole('button', { name: 'Save settings' })
    expect(save).toBeDisabled() // nothing is changed yet
    fireEvent.change(within(form).getByLabelText('Show'), { target: { value: 'closed' } })
    fireEvent.change(within(form).getByLabelText('How many'), { target: { value: '12' } })
    fireEvent.click(within(form).getByLabelText('Drafts'))
    fireEvent.click(save)
    await waitFor(() => expect(h.posted('/app/extensions/settings')).toEqual([{ key: 'user:github', project: '', values: { state: 'closed', limit: 12, drafts: true } }]))
    expect(await within(form).findByRole('status')).toHaveTextContent('Saved')
  })

  // The dialog's key waits until it is known whether a skill of it is with the person's agents.
  const removeIt = async () => {
    const key = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' })
    await waitFor(() => expect(key).toBeEnabled())
    fireEvent.click(key)
  }

  it('removes one only after asking, names its folder, and goes back to the list', async () => {
    const h = await showManage([extension({ state: 'off' })], { at })
    fireEvent.click(screen.getByRole('button', { name: 'Remove…' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent('/home/me/.config/forge/dash/extensions/github')
    expect(h.posted('/app/extensions/remove')).toEqual([])
    await removeIt()
    await waitFor(() => expect(h.posted('/app/extensions/remove')).toEqual([{ key: 'user:github' }]))
    await waitFor(() => expect(h.store.address().path).toEqual(['extensions', 'manage']))
  })

  it('takes nobody back to the list who went to another page while one was removed', async () => {
    let removed = () => {}
    const answer = new Promise<object>((resolve) => (removed = () => resolve({})))
    const h = await showManage([extension({ state: 'off' })], { at, routes: { 'POST /app/extensions/remove': () => answer } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove…' }))
    await removeIt()
    await waitFor(() => expect(h.posted('/app/extensions/remove')).toHaveLength(1))
    act(() => void h.store.go('#/runs/all'))
    await act(async () => removed())
    expect(h.store.address().path).toEqual(['runs', 'all'])
  })

  it('names the repository and commit it came from, and puts in a newer one only when asked', async () => {
    const from = 'a'.repeat(40)
    const to = 'b'.repeat(40)
    const origin = { repo: 'acme/board', url: 'https://github.com/acme/board.git', ref: 'main', commit: from, at: '2026-12-20T12:00:00Z' }
    const h = await showManage([extension({ state: 'on', origin })], { at, routes: { 'POST /app/extensions/update': { id: 'github', repo: 'acme/board', ref: 'main', from, to, updated: false } } })
    expect(screen.getByText('acme/board')).toBeInTheDocument()
    expect(screen.getByText('aaaaaaa')).toHaveAttribute('title', from)
    fireEvent.click(screen.getByRole('button', { name: 'Look for an update' }))
    await waitFor(() => expect(h.posted('/app/extensions/update')).toEqual([{ key: 'user:github', check: true }]))
    fireEvent.click(await screen.findByRole('button', { name: 'Update to bbbbbbb' }))
    await waitFor(() => expect(h.posted('/app/extensions/update')).toEqual([{ key: 'user:github', check: true }, { key: 'user:github', check: false }]))
    expect(await screen.findByText('Updated to bbbbbbb.')).toBeInTheDocument()
  })

  it('says as a sentence why it was not updated', async () => {
    const origin = { repo: 'acme/board', url: 'https://github.com/acme/board.git', commit: 'a'.repeat(40), at: '2026-12-20T12:00:00Z', index: 'github' }
    const refused = () => new Response(JSON.stringify({ error: 'the extension was not updated', detail: 'there is an update, but it is made for a newer forge' }), { status: 422 })
    await showManage([extension({ state: 'on', origin })], { at, routes: { 'POST /app/extensions/update': refused } })
    fireEvent.click(screen.getByRole('button', { name: 'Look for an update' }))
    expect(await screen.findByText('There is an update, but it is made for a newer forge.')).toBeInTheDocument()
  })

  it('keeps its secrets in the app’s own box, and shows only whether each is set', async () => {
    const secrets = { token: { title: 'API token', header: 'Authorization', hosts: ['api.github.com'] } }
    const e = extension({ state: 'on', manifest: { ...MANIFEST, secrets }, secrets_set: [] })
    const h = await showManage([e], { at, beside: <ExtensionPrompts />, routes: { 'POST /app/extensions/secret': { key: 'user:github', secrets_set: ['token'] } } })
    const section = screen.getByRole('region', { name: 'Secrets' })
    expect(section).toHaveTextContent('API token')
    expect(section).toHaveTextContent('Not set · sent in Authorization to api.github.com')
    fireEvent.click(within(section).getByRole('button', { name: 'Type in…' }))
    fireEvent.change(await screen.findByLabelText('API token'), { target: { value: 'ghp_abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(h.posted('/app/extensions/secret')).toEqual([{ key: 'user:github', project: '', name: 'token', value: 'ghp_abc' }]))
    h.list([{ ...e, secrets_set: ['token'] }])
    expect(await within(section).findByText(/Kept · sent in/)).toBeInTheDocument()
    fireEvent.click(within(section).getByRole('button', { name: 'Forget' }))
    await waitFor(() => expect(h.posted('/app/extensions/secret')[1]).toEqual({ key: 'user:github', project: '', name: 'token', value: '' }))
  })

  it('lists its triggers, and lets only the user run a change without asking in the project', async () => {
    const triggers = [
      { index: 0, event: 'run.ended', when: { outcome: 'finished' }, title: 'Note the branch', act: 'view', line: 'gh pr view {number}', changes: false },
      { index: 1, event: 'run.ended', when: { outcome: 'finished' }, title: 'Open a pull request', act: 'create', line: 'gh pr create --head {branch}', changes: true },
    ]
    const e = extension({ state: 'on', triggers })
    const h = await showManage([e], { at, routes: { 'POST /app/extensions/trigger': {} } })
    const section = () => screen.getByRole('region', { name: 'Triggers' })
    expect(section()).toHaveTextContent('When a run ends, if its outcome is finished: Note the branch')
    expect(section()).toHaveTextContent('gh pr view {number}reads: runs at once')
    // No project is picked, and the switch is for one project.
    expect(within(section()).getByRole('checkbox', { name: 'Run without asking in this project' })).toBeDisabled()
    h.list([e], '/home/me/shop')
    fireEvent.click(within(section()).getByRole('checkbox', { name: 'Run without asking in this project' }))
    await waitFor(() => expect(h.posted('/app/extensions/trigger')).toEqual([{ key: 'user:github', project: '/home/me/shop', index: 1, on: true }]))
  })

  it('changes nothing in read-only mode', async () => {
    await showManage([extension({ state: 'on' })], { at, status: { read_only: true } })
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove…' })).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Drafts'))
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  })
})

describe('its problems', () => {
  it('are on its page, and sorted by what they mean in their tab', async () => {
    const h = await showManage(
      [
        extension({
          source: 'built-in',
          trust: 'built-in',
          state: 'on',
          runtime: [{ file: 'forge-extension.json', field: '/permissions/notify', problem: 'ui.notify needs the notify permission', method: 'ui.notify', count: 3, at: Date.now() }],
        }),
      ],
      { at },
    )
    expect(screen.queryByRole('button', { name: 'Remove…' })).toBeNull() // it came with the app
    const problems = screen.getByRole('region', { name: 'Problems' })
    expect(problems).toHaveTextContent('ui.notify needs the notify permission')
    expect(problems).toHaveTextContent('ui.notify · 3 times, last now')
    act(() => void h.store.go(`${at}/problems`))
    expect(screen.getByRole('region', { name: 'Calls the app refused' })).toHaveTextContent('ui.notify needs the notify permission')
    expect(screen.queryByRole('region', { name: 'In its files' })).toBeNull()
    act(() => h.list([extension({ state: 'on' })]))
    expect(screen.getByText('No problem')).toBeInTheDocument()
  })

  it('name a key it may not take, and it runs without it', async () => {
    const on = extension({
      state: 'on',
      frame: '/ext/github/KEY/',
      manifest: { ...MANIFEST, panels: [{ id: 'prs', title: 'Pull requests', page: 'prs.html' }], commands: [{ id: 'prs', title: 'Show pull requests', open: 'prs', keys: 'Alt+Shift+N' }] },
    })
    syncContributions([on])
    await showManage([on], { at })
    expect(screen.getByRole('region', { name: 'Problems' })).toHaveTextContent('Show pull requests: Alt Shift N is the app’s own')
    act(() => syncContributions([]))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Problems' })).toBeNull())
  })

  it('lists the first three on its page, with the way to all of them', async () => {
    const problems = [1, 2, 3, 4, 5].map((n) => ({ file: 'forge-extension.json', field: `/panels/${n}`, problem: `page ${n} is missing`, fix: 'write it' }))
    const h = await showManage([extension({ state: 'problems', problems })], { at })
    expect(screen.getByText(/It has problems, so it cannot run/)).toBeInTheDocument()
    const section = screen.getByRole('region', { name: 'Problems' })
    expect(within(section).getAllByRole('listitem')).toHaveLength(3)
    fireEvent.click(within(section).getByRole('link', { name: 'All 5' }))
    expect(h.store.address().path).toEqual(['extensions', 'manage', 'github', 'problems'])
    expect(screen.getByText('5 problems, and it cannot run until its files are right')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'In its files' })).getAllByRole('listitem')).toHaveLength(5)
  })

  it('says of one for a newer forge that this is what it waits for', async () => {
    const problem = { file: 'forge-extension.json', field: '/forge_dash_extension', problem: 'it is made for a newer forge', fix: 'update forge', newer: true }
    await showManage([extension({ state: 'problems', problems: [problem] })], { at })
    expect(screen.getByText(/^It is made for a newer Forge than this one, and can run once that one is here\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Update Forge' })).toHaveAttribute('href', UPDATES_ADDRESS)
    expect(screen.queryByText(/Fix them in its folder/)).toBeNull()
  })

  it('types a draft’s problems into the session building it, unsent', async () => {
    const draft = extension({
      key: 'dev:/drafts/ci-board',
      id: 'ci-board',
      name: 'CI board',
      source: 'dev',
      draft: true,
      dir: '/drafts/ci-board',
      state: 'problems',
      problems: [{ file: 'forge-extension.json', field: '/panels/0/page', problem: 'missing.html is not in the folder', fix: 'write the page' }],
    })
    const h = await showManage([draft], { at: '#/extensions/manage/ci-board', routes: { 'POST /app/terminals/t9/type': { typed: true } } })
    h.event('terminals', { sessions: [{ id: 't9', title: 'claude · ci-board', dir: '/drafts/ci-board', harness: 'claude', running: true, command: [], opener: 'you', cols: 80, rows: 24, pid: 1, started: '', attached: 1 }], max: 16, read_only: false })
    vi.spyOn(h.store, 'openPanelBeside').mockImplementation(() => {})
    expect(screen.getByText(/Being built in/)).toHaveTextContent('claude · ci-board')
    fireEvent.click(screen.getByRole('button', { name: 'Send to the AI' }))
    await waitFor(() => expect(h.posted('/app/terminals/t9/type')).toHaveLength(1))
    const [{ text }] = h.posted('/app/terminals/t9/type') as { text: string }[]
    expect(text).toContain('forge-extension.json /panels/0/page: missing.html is not in the folder. Fix: write the page')
    expect(text).not.toMatch(/\n/)
    expect(await screen.findByRole('status')).toHaveTextContent('press Enter there to send them')
    // A draft can be removed: its folder goes.
    expect(screen.getByRole('button', { name: 'Remove…' })).toBeEnabled()
  })
})

describe('what it did', () => {
  const act1 = (over: Partial<CommandEntry>): CommandEntry => ({ at: Date.now(), id: 'c1', kind: 'extension.act', line: 'gh pr ready 9', state: 'done', exit: 0, ms: 12, extension: 'github', ...over })

  it('is one list, newest first, whoever asked for it, that can show one kind', async () => {
    const e = extension({
      state: 'on',
      manifest: { ...MANIFEST, tools: { trace: { description: 'x', title: 'Trace a picture', handler: 'page' } } },
      fired: [{ at: Date.now() - 120_000, event: 'run.ended', seq: 9, trigger: 0, title: 'Note the branch', outcome: 'missed', detail: 'the event was 12m0s old' }],
    })
    const h = await showManage([e], {
      at: `${at}/activity`,
      routes: { '/app/extensions/activity?key=user%3Agithub': { calls: [{ at: Date.now() - 60_000, tool: 'trace', title: 'Trace a picture', by: 'Claude Code', millis: 2400, problem: 'there is no picture there' }] } },
    })
    h.event('commands', [act1({})])
    const list = screen.getByRole('list', { name: 'What GitHub did, newest first' })
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3))
    const [ready, trace, missed] = within(list).getAllByRole('listitem')
    expect(ready).toHaveTextContent('gh pr ready 9done in 12 ms · asked by you')
    expect(trace).toHaveTextContent('Trace a picturethere is no picture therefailed in 2.4 s · asked by Claude Code')
    expect(missed).toHaveTextContent('Note the branchthe event was 12m0s oldmissed · after a run ended')
    fireEvent.click(screen.getByRole('button', { name: /^Your AI asked/ }))
    expect(within(screen.getByRole('list', { name: 'What GitHub did, newest first' })).getAllByRole('listitem')).toHaveLength(1)
  })

  it('says so while it did nothing', async () => {
    await showManage([extension({ state: 'off' })], { at: `${at}/activity` })
    expect(screen.getByText('GitHub is not on, so nothing of it runs. What it does once it is on shows here.')).toBeInTheDocument()
  })
})

describe('its permissions, beside', () => {
  it('list what was allowed, the commands folded by whether they ask first', async () => {
    const asks = { permissions: MANIFEST.permissions, actions: { ...MANIFEST.actions, close: { title: 'Close it', run: ['gh', 'pr', 'close', '{number}'], changes: true } } }
    await showManage([extension({ state: 'on', asks })], { at })
    const pane = screen.getByRole('complementary', { name: 'Permissions' })
    expect(pane).toHaveTextContent('What you allowed. If it ever asks for more, it stops until you allow that too.')
    expect(within(pane).getByText(/Ask you first, each time/).closest('details')).not.toHaveAttribute('open')
    expect(within(pane).getByText(inFull('gh pr close {number}'))).toBeInTheDocument()
    expect(pane).toHaveTextContent('Its pages run in a sandbox')
  })

  it('have what an update of forge changed in one of its own, which stays on', async () => {
    const tool = (description: string) => ({ export: { handler: 'page' as const, title: 'Export a model', description } })
    const allowed = { permissions: MANIFEST.permissions, tools: tool('It lies beside the model.') }
    const asks = { ...allowed, actions: { list: { title: 'List them', run: ['gh', 'pr', 'list'] } }, tools: tool('It goes where your game has it.') }
    await showManage([extension({ state: 'on', source: 'built-in', files_changed: true, allowed, asks })], { at })
    const pane = screen.getByRole('complementary', { name: 'Permissions' })
    expect(pane).toHaveTextContent('What you allowed. An update of forge changed some of it since. It still reaches nothing that you did not allow.')
    const changed = within(pane).getByText(/What the update changed/).closest('details')!
    expect(changed).not.toHaveAttribute('open')
    expect(changed).toHaveTextContent('What the update changed 2')
    expect([...changed.querySelectorAll('li')].map((line) => line.textContent)).toEqual([
      expect.stringMatching(/^New.*gh pr list/),
      expect.stringMatching(/^Changed.*Export a model.*It lies beside the model\..*It goes where your game has it\./),
    ])
    expect(screen.queryByRole('button', { name: /^Allow/ })).toBeNull()
  })

  it('are of the extension picked in the pane itself on a page about something else', async () => {
    const h = await renderPanel(<ExtensionPermissionsPanel />)
    h.event('extensions', { dir: '/x', extensions: [extension({ state: 'on' }), extension({ key: 'user:ci', id: 'ci', name: 'CI', state: 'off' })] })
    expect(screen.getByText('Pick an extension to see its permissions.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^CI/ }))
    expect(screen.getByText(/While it is off, nothing of it runs/)).toBeInTheDocument()
  })
})
