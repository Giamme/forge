// forge configuration (H7, board 20 right): every key `forge config show` prints, in words, with who set it; a
// choice that asks at once and a text written in place, both with the command they run; values from the environment
// shown and never edited; and the default profile.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { GATES, problemOf } from '@/lib/config'
import { showSetting, TAB_SETTINGS } from '@/lib/settings'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { seen, served } from '@/test/project-screens'
import { notOnPage } from '@/test/settings'
import ForgeConfigPanel from './forge-config'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const REPO = '/code/payments-api'
const gate = (mode: string, over: Record<string, unknown> = {}) => ({ mode, source: 'default', provider: null, model: null, skip: null, forced: false, ...over })

const SHOW = {
  registry: { path: '/opt/forge/registry.tsv', overridden: false, rows: [{ alias: 'sol' }, { alias: 'astra' }] },
  jev: { path: '/cfg/forge/jev.json', exists: false, enabled: false },
  decide: {
    repo: REPO,
    user_path: '/cfg/forge/decide.json',
    providers: { ollama: { type: 'jev', local: true }, typesafe: { type: 'jev' } },
    gates: {
      drift: gate('off'),
      findings: gate('shadow', { source: 'user', provider: 'ollama', model: 'qwen3' }),
    },
  },
  features: {
    retro: 'off',
    brief: 'off',
    'brief.scope': 'task',
    'brief.model': null,
    summaries: 'on',
    'summaries.model': 'haiku:medium',
    'storage.compact': 'auto',
    'storage.warn-gb': '20',
  },
  profiles: {
    default: { name: null, level: null },
    profiles: [
      { name: 'balanced', level: 'builtin', shadowed: [], default: false },
      { name: 'lite', level: 'builtin', shadowed: [], default: false },
    ],
  },
  repo: {
    path: REPO,
    files: {
      verify: { exists: true, content: 'pytest -q\n' },
      setup: { exists: false, content: null },
      'verify-subset': { exists: true, content: 'pytest -q {files}\n' },
    },
  },
  dataset: { path: '/data/forge/dataset', enabled: true },
  env: { FORGE_TIMEOUT: '2700' },
}

const PROJECTS = { projects: [{ id: 'p1', name: 'payments-api', root: REPO, exists: true, runs: 3, live: 0 }] }

function prepared(id: string, kind: string): CommandState {
  return { id, kind, line: `forge ${kind}`, copy: `forge ${kind}`, state: 'prepared', output: [], prepared: 1, timeout: 60 }
}

async function show(values: Record<string, unknown> = { 'config.project': 'p1' }, config: unknown = SHOW, screens = seen()) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(<ForgeConfigPanel />, {
    values,
    routes: {
      '/api/projects': PROJECTS,
      '/app/config?project=p1': config,
      '/app/config': { ...SHOW, repo: undefined },
      '/app/screens?project=p1': screens,
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared('c1', String(body.kind))
      },
      'POST /app/commands/c1/run': { ...prepared('c1', 'config.set'), state: 'running' },
    },
  })
  await screen.findByRole('region', { name: 'Every run' })
  return { h, bodies }
}

const group = (name: string) => within(screen.getByRole('region', { name }))
function row(key: string) {
  const found = document.querySelector<HTMLElement>(`[data-key="${key}"]`)
  if (!found) throw new Error(`no row ${key}`)
  return found
}
const picked = (key: string) =>
  within(row(key))
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent)

describe('forge configuration', () => {
  it('has each setting that is found by name', async () => {
    await show({ 'config.project': 'p1' }, { ...SHOW, decide: { ...SHOW.decide, gates: Object.fromEntries(GATES.map((name) => [name, gate('off')])) } })
    expect(notOnPage(TAB_SETTINGS.forge)).toEqual([])
  })

  // Without its folder a change of one of a repository's own keys would be refused, and the command shown would lack it.
  it.each([
    ['here', PROJECTS, true],
    ['not to be read', new Response('{"error":"forge could not list them"}', { status: 500 }), false],
  ])('shows a repository’s own keys once the list of repositories is %s', async (_, list, own) => {
    let answer: (list: unknown) => void = () => {}
    const { fetch } = await renderPanel(<ForgeConfigPanel />, {
      values: { 'config.project': 'p1' },
      routes: { 'GET /api/projects': () => new Promise((resolve) => (answer = resolve)), '/app/config?project=p1': SHOW, '/app/config': { ...SHOW, repo: undefined } },
    })
    await waitFor(() => expect(fetch.mock.calls.map(([path]) => path)).toContain('/app/config?project=p1'))
    expect(await screen.findByText('Reading the configuration.')).toBeInTheDocument()
    await act(async () => answer(list))
    expect(await screen.findByRole('region', { name: 'Every run' })).toBeInTheDocument()
    expect(!!document.querySelector('[data-key="repo.verify"]')).toBe(own)
  })

  it('lists every key in words, with its value and who set it', async () => {
    await show()
    expect(row('repo.verify')).toHaveTextContent(/^Verify command\s*repo\.verify/)
    expect(row('repo.verify')).toHaveTextContent('pytest -q')
    expect(row('repo.setup')).toHaveTextContent('Not set')
    expect(row('summaries.model')).toHaveTextContent('haiku:medium')
    expect(picked('summaries')).toEqual(['On'])
    expect(picked('storage.compact')).toEqual(['Auto'])
    expect(picked('decide.gate.findings')).toEqual(['Shadow'])
    expect(row('decide.gate.findings')).toHaveTextContent('set by you')
    expect(within(row('decide.gate.findings')).getByRole('button', { name: /^The model that/ })).toHaveTextContent('ollama/qwen3')
    expect(row('decide.gate.drift')).not.toHaveTextContent('set by')
    expect(group('From the environment').getByText('FORGE_TIMEOUT')).toBeInTheDocument()
    expect(row('registry')).toHaveTextContent('2 rows')
    expect(within(row('registry')).getByRole('button', { name: 'Copy the path of the registry' })).toBeInTheDocument()
  })

  it('shows only what is set, on request', async () => {
    const { h } = await show()
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    expect(document.querySelector('[data-key="retro"]')).toBeNull()
    expect(row('decide.gate.findings')).toBeInTheDocument()
    expect(row('repo.verify')).toBeInTheDocument()
    expect(document.querySelector('[data-key="repo.setup"]')).toBeNull()
    h.comeBack()
    await screen.findByRole('region', { name: 'Every run' })
    expect(document.querySelector('[data-key="retro"]')).toBeNull() // the choice is kept
  })

  it('has how the reviews see the pages of the repository among its own, set or not', async () => {
    const counts = () => ['All', 'Set'].map((name) => Number(screen.getByRole('button', { name: new RegExp(`^${name}\\s*\\d+$`) }).textContent!.replace(name, '')))
    const pages = () => document.querySelector('[data-slot="pages-row"]')
    await show()
    await waitFor(() => expect(pages()).not.toBeNull())
    expect(group('A repository’s own').getByText('Pages in its reviews')).toBeInTheDocument()
    const [all, set] = counts()
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    expect(pages()).toBeNull()
    cleanup()
    await show({ 'config.project': 'p1', 'config.which': 'set' }, SHOW, served())
    await waitFor(() => expect(counts()).toEqual([all, set + 1]))
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    expect(pages()).not.toBeNull()
    cleanup()
    await show({}) // no repository is picked
    expect(pages()).toBeNull()
  })

  it('shows a setting one is led to, also one that is not set while only the set ones show', async () => {
    await show()
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    act(() => showSetting('model-of-the-brief'))
    await waitFor(() => expect(row('brief.model').firstElementChild).toHaveFocus())
    expect(screen.getByRole('button', { name: /^All\s*\d+$/ })).toHaveAttribute('aria-pressed', 'true')
    // a set one is there already
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    act(() => showSetting('verify-command'))
    expect(row('repo.verify').firstElementChild).toHaveFocus()
    expect(screen.getByRole('button', { name: /^Set\s*\d+$/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it("leads to the choice of a repository for a repository's setting while none is picked", async () => {
    await show({})
    act(() => showSetting('verify-command'))
    expect(group('A repository’s own').getByText(/^Pick one to read and change/)).toHaveFocus()
  })

  it("writes a repository's key in place with the command it runs, and reads the configuration again after", async () => {
    const { h, bodies } = await show()
    expect(screen.queryByRole('form')).toBeNull()
    fireEvent.click(within(row('repo.verify')).getByRole('button', { name: 'Edit Verify command' }))
    const edit = within(screen.getByRole('form', { name: 'Edit Verify command' }))
    const field = edit.getByRole('textbox', { name: 'Verify command' })
    expect(field).toHaveValue('pytest -q')
    expect(edit.getByRole('button', { name: 'Set' })).toBeDisabled()
    fireEvent.change(field, { target: { value: 'pytest -q -x' } })
    expect(edit.getByRole('group', { name: 'Command' })).toHaveTextContent(`forge config set repo.verify 'pytest -q -x' --repo ${REPO}`)
    fireEvent.click(edit.getByRole('button', { name: 'Set' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Set repo.verify?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.set', key: 'repo.verify', value: 'pytest -q -x', project: 'p1' }]))
    const reads = () => h.fetch.mock.calls.filter(([path]) => path === '/app/config?project=p1').length
    const before = reads()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set' }))
    h.event('command:c1', { ...prepared('c1', 'config.set'), state: 'done', exit: 0 })
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
    expect(screen.queryByRole('form')).toBeNull() // written: the field closes
  })

  it('takes back what was typed, and removes what the repository says', async () => {
    const { bodies } = await show()
    fireEvent.click(within(row('repo.verify')).getByRole('button', { name: 'Edit Verify command' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Verify command' }), { target: { value: 'make test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('textbox', { name: 'Verify command' })).toHaveValue('pytest -q')
    expect(within(row('repo.setup')).queryByRole('button', { name: 'Unset Setup command' })).toBeNull() // nothing to unset
    fireEvent.click(within(row('repo.verify')).getByRole('button', { name: 'Unset Verify command' }))
    expect(await screen.findByText('Removes .forge/verify from payments-api.')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.unset', key: 'repo.verify', project: 'p1' }]))
  })

  it('keeps a value half written while another page shows', async () => {
    const { h } = await show()
    fireEvent.click(within(row('repo.verify')).getByRole('button', { name: 'Edit Verify command' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Verify command' }), { target: { value: 'pytest -q -' } })
    h.comeBack()
    expect(await screen.findByRole('textbox', { name: 'Verify command' })).toHaveValue('pytest -q -')
  })

  it("asks at once for a choice: a check's mode, a key of yours that names no repository", async () => {
    const { bodies } = await show()
    fireEvent.click(within(row('decide.gate.drift')).getByRole('button', { name: 'Off' })) // what it is already
    expect(bodies).toEqual([])
    fireEvent.click(within(row('decide.gate.drift')).getByRole('button', { name: 'Shadow' }))
    expect(await screen.findByText('Set decide.gate.drift?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.set', key: 'decide.gate.drift', value: 'shadow' }]))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(picked('decide.gate.drift')).toEqual(['Off'])) // it was not set
  })

  it('has the provider and the model of a check behind its Model key', async () => {
    await show()
    fireEvent.click(within(row('decide.gate.findings')).getByRole('button', { name: /^The model that/ }))
    const provider = within(row('decide.gate.findings')).getByRole('combobox', { name: 'Provider' })
    expect(provider).toHaveValue('ollama')
    fireEvent.change(provider, { target: { value: 'typesafe' } })
    expect(screen.getByRole('group', { name: 'Command' })).toHaveTextContent('forge config set decide.gate.findings.provider typesafe')
    const model = within(row('decide.gate.findings')).getByRole('textbox', { name: 'Model' })
    fireEvent.change(model, { target: { value: 'qwen3:8b' } })
    expect(screen.getAllByRole('group', { name: 'Command' }).map((line) => line.textContent)).toEqual([
      'forge config set decide.gate.findings.provider typesafe',
      'forge config set decide.gate.findings.model qwen3:8b',
    ])
  })

  it('says how to add a provider while there is none, and that a check without one does nothing', async () => {
    const config = { ...SHOW, decide: { ...SHOW.decide, providers: {}, gates: { drift: gate('shadow', { source: 'user', ready: false }) } } }
    const { h } = await show({ 'config.project': 'p1' }, config)
    expect(row('decide.gate.drift')).toHaveTextContent('It does nothing yet: it has no provider to ask')
    fireEvent.click(within(row('decide.gate.drift')).getByRole('button', { name: /^The model that/ }))
    expect(within(row('decide.gate.drift')).queryByRole('combobox', { name: 'Provider' })).toBeNull()
    // With --key-stdin forge would wait without a word, and the key would stand on the screen.
    const line = 'forge decide provider add jev --name typesafe'
    expect(within(row('decide.gate.drift')).getByRole('group', { name: 'Command' }).textContent).toBe(line)
    fireEvent.click(within(row('decide.gate.drift')).getByRole('button', { name: 'Open a terminal' }))
    await waitFor(() => expect(h.fetch).toHaveBeenCalledWith('/app/terminals', expect.objectContaining({ method: 'POST', body: JSON.stringify({ typed: line, title: 'Add a provider' }) })))
  })

  it('says what forge would not take while it is typed, and leaves out the space around a value', async () => {
    const { bodies } = await show()
    fireEvent.click(within(row('storage.warn-gb')).getByRole('button', { name: 'Edit Warn past' }))
    const edit = within(screen.getByRole('form', { name: 'Edit Warn past' }))
    const field = edit.getByRole('textbox', { name: 'Warn past' })
    expect(field).toHaveAccessibleDescription('A number of gigabytes, or off')
    fireEvent.change(field, { target: { value: '-5' } })
    expect(field).toBeInvalid()
    expect(field).toHaveAccessibleDescription('Write a number of gigabytes over 0, or off.')
    expect(edit.getByRole('button', { name: 'Set' })).toBeDisabled()
    fireEvent.submit(screen.getByRole('form', { name: 'Edit Warn past' }))
    fireEvent.change(field, { target: { value: ' 30 ' } })
    expect(field).toBeValid()
    expect(edit.getByRole('group', { name: 'Command' })).toHaveTextContent('forge config set storage.warn-gb 30')
    fireEvent.click(edit.getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.set', key: 'storage.warn-gb', value: '30' }]))
  })

  it('knows which values forge takes', () => {
    const known = { aliases: ['opus', 'haiku'], providers: [] }
    const says = (key: string, value: string) => problemOf(key, value, known)
    expect(says('storage.warn-gb', 'off')).toBeNull()
    expect(says('storage.warn-gb', '12.5')).toBeNull()
    for (const value of ['0', '30 GB', 'Infinity', 'many']) expect(says('storage.warn-gb', value)).toMatch(/gigabytes over 0/)
    expect(says('repo.verify-subset', 'pytest -q {files}')).toBeNull()
    expect(says('repo.verify-subset', 'pytest -q')).toBe('It has to hold {files} or {changed}.')
    expect(says('brief.model', 'opus:high')).toBeNull()
    expect(says('brief.model', 'gpt:high')).toBe('forge has no model called gpt.')
    expect(says('brief.model', 'opus high')).toMatch(/without a space/)
    expect(problemOf('brief.model', 'gpt:high', { aliases: [], providers: [] })).toBeNull() // no registry to go by
    expect(says('repo.verify', '--rm')).toBe('It cannot start with a dash.')
    expect(says('repo.verify', 'make test')).toBeNull()
  })

  it('shows what comes from the environment without a key to change it', async () => {
    await show()
    expect(row('FORGE_TIMEOUT')).toHaveTextContent('2700')
    expect(within(row('FORGE_TIMEOUT')).queryByRole('button')).toBeNull()
  })

  it('makes a profile the default', async () => {
    const { bodies } = await show()
    const profile = group('Every run').getByRole('combobox', { name: 'Profile' })
    expect(within(profile).getAllByRole('option').map((o) => o.textContent)).toEqual(['None: each run asks', 'balanced (built in)', 'lite (built in)'])
    fireEvent.change(profile, { target: { value: 'balanced' } })
    expect(await screen.findByText("Route forge's runs by balanced?")).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'profile.use', name: 'balanced' }]))
  })

  it('unsets the default profile when it is one of yours', async () => {
    const by = (level: string) => ({ ...SHOW, profiles: { ...SHOW.profiles, default: { name: 'lite', level } } })
    await show(undefined, by('repo')) // the repository's own is not changed from here
    expect(screen.queryByRole('button', { name: 'Unset Profile' })).toBeNull()
    cleanup()
    const { bodies } = await show(undefined, by('user'))
    fireEvent.click(screen.getByRole('button', { name: 'Unset Profile' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'profile.use', none: true }]))
  })

  it('says that the default profile is not here, and offers no profile that forge cannot use', async () => {
    const rows = [...SHOW.profiles.profiles, { name: 'odd', level: 'user', shadowed: [], default: false, problems: ['routing: not an object'] }]
    await show(undefined, { ...SHOW, profiles: { default: { name: 'gone', level: 'user' }, profiles: rows, errors: [] } })
    const profile = group('Every run').getByRole('combobox', { name: 'Profile' })
    expect(profile).toHaveValue('gone')
    expect(within(profile).getAllByRole('option').map((o) => o.textContent)).toEqual(['gone (not here)', 'balanced (built in)', 'lite (built in)', 'odd (cannot be used)'])
    expect(within(profile).getByRole('option', { name: 'odd (cannot be used)' })).toBeDisabled()
    expect(group('Every run').getByText('The default profile, gone, is not here. Until another is, a run that names none stops.')).toBeInTheDocument()
  })

  it('says what forge could not read of its files, each thing once', async () => {
    const drift = "/cfg/forge/decide.json: gates.drift.mode 'maybe' is not one of off, shadow, on"
    const { h } = await show(undefined, { ...SHOW, decide: { ...SHOW.decide, errors: [drift] }, profiles: { ...SHOW.profiles, errors: [drift, "user profile 'word' is not an object; skipped"] } })
    const note = within(screen.getByRole('note', { name: 'What forge could not read' }))
    expect(note.getByText('forge leaves out a part of its settings.')).toBeInTheDocument()
    expect(note.getAllByText("gates.drift.mode 'maybe' is not one of off, shadow, on")).toHaveLength(1)
    expect(note.getByText("User profile 'word' is not an object; skipped")).toBeInTheDocument()
    const reads = () => h.fetch.mock.calls.filter(([p]) => p === '/app/config?project=p1').length
    const before = reads()
    fireEvent.click(note.getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
  })

  it('counts the default profile among what is set, and says whose it is', async () => {
    const counts = () => ['All', 'Set'].map((name) => Number(screen.getByRole('button', { name: new RegExp(`^${name}\\s*\\d+$`) }).textContent.replace(/\D/g, '')))
    const said = () => document.getElementById('config-profile')?.parentElement
    await show()
    const [all, set] = counts()
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    expect(screen.queryByRole('combobox', { name: 'Profile' })).toBeNull()
    cleanup()

    const by = (level: string) => ({ ...SHOW, profiles: { ...SHOW.profiles, default: { name: 'lite', level } } })
    await show(undefined, by('user'))
    expect(counts()).toEqual([all, set + 1])
    fireEvent.click(screen.getByRole('button', { name: /^Set\s*\d+$/ }))
    expect(screen.getByRole('combobox', { name: 'Profile' })).toHaveValue('lite')
    expect(said()).toHaveTextContent('set by you')
    cleanup()

    await show(undefined, by('repo'))
    expect(said()).toHaveTextContent('set by the repository')
  })

  it('asks for a repository before it shows the keys of one', async () => {
    const { h } = await show({})
    expect(document.querySelector('[data-key^="repo."]')).toBeNull()
    const own = group('A repository’s own')
    expect(own.getByText(/^Pick one to read and change/)).toBeInTheDocument()
    fireEvent.change(own.getByRole('combobox', { name: 'Repository' }), { target: { value: 'p1' } })
    await waitFor(() => expect(row('repo.verify')).toBeInTheDocument())
    expect(h.saved.get('config.project')).toBe('p1')
  })
})
