// The first launch: five steps, each of which can be left as it is. The look is put on as it is picked; harnesses are
// installed and linked, and a profile chosen or made, through the confirm dialog; an extension that comes with Forge is turned
// on by its card; the last step leads somewhere.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Report } from '@/lib/harnesses'
import type { ModelScan } from '@/lib/profile-draft'
import type { Extension } from '@/lib/extensions'
import type { SkillPlan } from '@/lib/extension-skill'
import type { Setup } from '@/lib/setup'
import { extension, MANIFEST } from '@/test/extensions'
import { FakeWebSocket } from '@/test/fakes'
import { catalogue, found, missing, report } from '@/test/harnesses'
import { inFull } from '@/test/in-full'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { SCAN } from '@/test/models'
import { forgetSharedScan } from '@/lib/model-scan'
import { SetupPage } from './Setup'

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
afterEach(() => {
  cleanup()
  forgetSharedScan()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const RUNS_HERE: ModelScan = {
  ...SCAN,
  catalog: undefined,
  models: ['opus', 'sonnet', 'haiku'].map((alias) => ({ ...SCAN.models[0], alias, model: `claude-${alias}`, runs_on: [{ harness: 'claude', model: `claude-${alias}`, efforts: [], here: true }] })),
}
const SETUP: Setup = {
  setup: { agents: ['claude'], answers: { models: 'balanced', qa_threshold: 'P2', ui: 'ask' }, done: false },
  profiles: {
    default: { name: 'balanced', level: 'builtin' },
    profiles: [
      {
        name: 'balanced',
        level: 'builtin',
        default: true,
        body: { routing: { dwarf: { low: ['haiku:xhigh'], medium: ['sonnet:medium'], high: ['opus:high'] }, qa: { low: ['sonnet:medium'], medium: ['sonnet:high'], high: ['opus:high'] }, planner: 'sonnet:high' } },
      },
      { name: 'lite', level: 'builtin', default: false, body: { routing: { dwarf: { low: ['haiku:low'] }, planner: 'haiku:high' } } },
    ],
  },
  models: RUNS_HERE,
}
const NO_DEFAULT: Setup = { ...SETUP, profiles: { default: null, profiles: SETUP.profiles.profiles.map((p) => ({ ...p, default: false })) } }
const NONE = report({ harnesses: ['codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok'].map((id) => missing(id)) })
const PROJECT = { id: 'aaaaaaaa', name: 'payments-api', root: '/src/payments-api', exists: true, runs: 3, live: 0, last: 1_765_900_100 }

const command = (n: number) => ({ id: `c${n}`, state: 'prepared', line: 'x', copy: 'x', output: [], prepared: 1, timeout: 1 })

async function render(routes: Record<string, unknown> = {}, first: Report | null = report()): Promise<PanelHarness> {
  let commands = 0
  const m = await renderPanel(<SetupPage />, {
    routes: {
      '/app/setup': SETUP,
      '/app/models': RUNS_HERE,
      '/app/harnesses/catalogue': catalogue(),
      '/api/projects': { projects: [] },
      'POST /app/commands': () => command(++commands),
      ...routes,
    },
  })
  if (first) m.event('harnesses', first)
  return m
}

const at = (step: string) => fireEvent.click(within(screen.getByRole('list', { name: 'Setup steps' })).getByRole('button', { name: step }))
const title = () => screen.getByRole('heading', { level: 1 })
const row = (id: string) => within(document.querySelector<HTMLElement>(`[data-harness="${id}"]`)!)
const asked = async () => within(await screen.findByRole('alertdialog'))

function posted(m: PanelHarness): unknown[] {
  return m.fetch.mock.calls.filter(([p, init]) => p === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

// confirm presses the key of the confirm dialog, and ends the change well: the n-th that this test asked for.
async function confirm(m: PanelHarness, name: string, n = 1) {
  const key = (await asked()).getByRole('button', { name })
  await waitFor(() => expect(key).toBeEnabled())
  fireEvent.click(key)
  await waitFor(() => expect(m.fetch.mock.calls.some(([path]) => path === `/app/commands/c${n}/run`)).toBe(true))
  m.event(`command:c${n}`, { ...command(n), state: 'done', exit: 0 })
}

describe('the first launch', () => {
  it('opens on the look, and puts a theme on as it is picked', async () => {
    const m = await render()
    expect(title()).toHaveTextContent('Welcome to Forge')
    fireEvent.click(screen.getByRole('radio', { name: 'Slate' }))
    expect(m.saved.get('theme.palette')).toBe('slate')
    expect(screen.getByRole('radio', { name: 'Slate' })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(m.saved.get('theme')).toBe('light')
    expect(m.saved.has('setup.done')).toBe(false)
  })

  it('goes on and back by its keys, by its steps and with Enter, and starts each step at its heading', async () => {
    const m = await render()
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    fireEvent.keyDown(document.body, { key: 'Enter' }) // nothing has the focus: on
    expect(title()).toHaveTextContent('5 harnesses found')
    expect(title()).toHaveFocus()
    fireEvent.keyDown(title(), { key: 'Enter' })
    expect(title()).toHaveTextContent('Which models do the work?')
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(title()).toHaveTextContent('5 harnesses found')
    at('Start')
    expect(title()).toHaveTextContent('Ready. What comes first?')
    expect(within(screen.getByRole('list', { name: 'Setup steps' })).getByRole('button', { name: 'Start' })).toHaveAttribute('aria-current', 'step')
    // on a key, Enter is that key's
    const back = screen.getByRole('button', { name: 'Back' })
    back.focus()
    fireEvent.keyDown(back, { key: 'Enter' })
    expect(title()).toHaveTextContent('Ready. What comes first?')
    expect(m.saved.has('setup.done')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Open Forge' }))
    expect(m.saved.get('setup.done')).toBe(true)
    expect(m.saved.get('tour.due')).toBe(true)
  })

  it('is skipped in one key, and the tour follows', async () => {
    const m = await render()
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }))
    expect([m.saved.get('setup.done'), m.saved.get('tour.due')]).toEqual([true, true])
  })
})

describe('the harnesses step', () => {
  it('lists those that are here, folds the others away, and links forge through the confirm dialog', async () => {
    const m = await render()
    at('Harnesses')
    expect(within(screen.getByRole('list', { name: 'Harnesses on this machine' })).getAllByRole('listitem')).toHaveLength(6) // five, and the link
    expect(row('claude').getByText('2.1.349')).toBeInTheDocument()
    expect(row('claude').getByRole('img', { name: 'found' })).toBeInTheDocument()
    expect(screen.getByText('One more that forge works with').closest('details')).not.toHaveAttribute('open')
    expect(screen.getByText("With forge's skill in openclaude, /forge works in its own sessions too.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Link forge' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.link' }]))
  })

  it('says what stands between a harness and forge', async () => {
    await render({}, report({ harnesses: [found('claude', { state: 'off-path' }), found('codex', { version: undefined, broken: 'it did not start: exit status 1' })] }))
    at('Harnesses')
    expect(row('claude').getByText('It is at ~/.local/bin/claude, which is not on PATH. Add that folder, then scan again.')).toBeInTheDocument()
    expect(row('codex').getByText('it did not start: exit status 1')).toBeInTheDocument()
    expect(row('codex').getByRole('img', { name: 'does not start' })).toBeInTheDocument()
  })

  it('installs the first one in place, and then offers to sign in to it', async () => {
    const m = await render({}, NONE)
    const go = vi.spyOn(m.store, 'go')
    at('Harnesses')
    expect(title()).toHaveTextContent('Add your first harness')
    await waitFor(() => expect(row('antigravity').getByText('antigravity maker')).toBeInTheDocument())
    expect(row('antigravity').getByText('Runs sol and luna.')).toBeInTheDocument()
    expect(row('codex').getByText('No way to install it here')).toBeInTheDocument()
    fireEvent.click(row('antigravity').getByRole('button', { name: 'Other ways to install antigravity' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'With Homebrew' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.install', harness: 'antigravity', channel: 'brew' }]))
    await confirm(m, 'Install')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    m.event('harnesses', report({ harnesses: [missing('codex'), found('antigravity')] }))
    expect(title()).toHaveTextContent('antigravity is ready')
    expect(row('antigravity').getByText('1.0.0')).toBeInTheDocument()
    at('Start')
    fireEvent.click(screen.getByRole('button', { name: /^Sign in to antigravity/ }))
    expect(m.saved.get('setup.done')).toBe(true)
    expect(m.saved.has('tour.due')).toBe(false) // it leads to its terminal, not to a tour
    await waitFor(() => expect(m.fetch.mock.calls.some(([path]) => path === '/app/harnesses/antigravity/sessions')).toBe(true))
    expect(go).toHaveBeenCalledWith('#/terminals')
  })

  it('shows how to install one by hand where the app cannot, on asking', async () => {
    const manual = { copy: 'npm install -g @twigpine/openclaude', note: 'npm is not on this machine. It comes with Node.js: install that, then scan again.' }
    await render({}, { ...NONE, install: { openclaude: [{ channel: 'npm', name: 'npm', lines: [], manual }] } })
    at('Harnesses')
    expect(screen.queryByText(manual.note)).toBeNull()
    const key = row('openclaude').getByRole('button', { name: 'How to install openclaude' })
    fireEvent.click(key)
    expect(key).toHaveAttribute('aria-expanded', 'true')
    expect(row('openclaude').getByText(manual.note)).toBeInTheDocument()
    expect(row('openclaude').getByText(inFull(manual.copy))).toBeInTheDocument()
  })

  it('shows the commands to copy while the app is read-only, and says so', async () => {
    const m = await render()
    m.event('status', { read_only: true, data_server: { state: 'up' } })
    m.event('harnesses', { ...report(), read_only: true })
    at('Harnesses')
    expect(screen.getByText('The app is read-only now: a key shows its command, to copy and run yourself.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Link forge' }))
    expect((await asked()).getByText('Read-only: copy the command')).toBeInTheDocument()
  })

  it('keeps Enter to Scan again while that looks, which has the keyboard again after it', async () => {
    const shown = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList)
    const m = await render()
    at('Harnesses')
    const key = screen.getByRole('button', { name: 'Scan again' })
    key.focus()
    fireEvent.keyDown(key, { key: 'Enter' })
    fireEvent.keyUp(key, { key: 'Enter' })
    m.event('harnesses', { ...report(), scanning: true })
    key.blur() // a browser takes the focus from a key that is off
    fireEvent.keyDown(document.body, { key: 'Enter' })
    fireEvent.keyUp(document.body, { key: 'Enter' })
    expect(title()).toHaveTextContent('5 harnesses found')
    m.event('harnesses', report())
    await waitFor(() => expect(key).toHaveFocus())
    key.blur()
    fireEvent.keyDown(document.body, { key: 'Enter' }) // the key is on again, and nothing has the focus: on
    expect(title()).toHaveTextContent('Which models do the work?')
    shown.mockRestore()
  })

  it('does not say that there is none while it looks, and says so when that takes long or fails', async () => {
    const m = await render({ 'POST /app/harnesses/scan': new Response('{"error":"internal","detail":"no such device"}', { status: 500 }) }, { ...NONE, harnesses: [], install: {}, scanning: true })
    vi.useFakeTimers()
    at('Harnesses')
    expect(title()).toHaveTextContent('Looking for harnesses')
    expect(screen.queryByRole('button', { name: 'Scan again' })).toBeNull()
    act(() => vi.advanceTimersByTime(8000))
    expect(screen.getByText(/This takes longer than it should/)).toBeInTheDocument()
    vi.useRealTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The app could not look: no such device')
    m.event('harnesses', report())
    expect(title()).toHaveTextContent('5 harnesses found')
  })
})

describe('the models step', () => {
  it('says in words what each profile does, and makes one the default through the confirm dialog', async () => {
    const m = await render()
    at('Models')
    const profiles = within(await screen.findByRole('list', { name: 'Model profiles' }))
    expect(profiles.getByText('Haiku writes the easy tasks, sonnet the medium ones and opus the hard ones.')).toBeInTheDocument()
    expect(profiles.getByText('Sonnet checks the easy and medium tasks and opus the hard ones; sonnet plans.')).toBeInTheDocument()
    expect(within(document.querySelector<HTMLElement>('[data-profile=balanced]')!).getByText('default')).toBeInTheDocument()
    expect(profiles.queryByRole('button', { name: 'Use balanced' })).toBeNull()
    fireEvent.click(profiles.getByRole('button', { name: 'Use lite' }))
    expect((await asked()).getByText("Route forge's runs by lite?")).toBeInTheDocument()
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.use', name: 'lite' }]))
  })

  it('makes a first profile of one model where none runs here, and goes on to using it', async () => {
    const m = await render({ '/app/setup': { ...NO_DEFAULT, models: SCAN }, '/app/models': SCAN })
    at('Models')
    expect(await screen.findByText('forge does not know haiku or sonnet.')).toBeInTheDocument()
    expect(screen.getByText('None of these runs with what is here')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Make one that does' }))
    const sheet = within(await screen.findByRole('dialog'))
    fireEvent.change(sheet.getByRole('combobox', { name: 'Or one model for everything' }), { target: { value: 'claude-opus-5-5@claude' } })
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('opus')
    fireEvent.click(sheet.getByRole('button', { name: 'Create profile' }))
    const all = { low: ['opus:medium'], medium: ['opus:medium'], high: ['opus:high'] }
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.create', name: 'opus', body: { routing: { dwarf: all, qa: { ...all, medium: ['opus:high'] }, planner: 'opus:high' } } }]))
    await confirm(m, 'Create')
    expect(await screen.findByText("Route forge's runs by opus?")).toBeInTheDocument()
    await waitFor(() => expect(posted(m)[1]).toEqual({ kind: 'profile.use', name: 'opus' }))
  })

  it('says that the default is not here and which profile forge cannot use, and offers neither', async () => {
    const odd = { name: 'odd', level: 'user', default: false, problems: ['routing.dwarf: not an object'], body: { routing: { dwarf: 'opus' } } }
    const forges = { ...odd, name: 'shipped', level: 'builtin' } // no file of the user's to mend
    const file = '/home/u/.config/forge/decide.json'
    const m = await render({
      '/app/setup': { ...SETUP, profiles: { default: { name: 'gone', level: 'user' }, profiles: [...SETUP.profiles.profiles, odd, forges], errors: [`${file}: gates is not an object`] } },
    })
    at('Models')
    const list = within(await screen.findByRole('list', { name: 'Model profiles' }))
    expect(list.getByText('The default profile, gone, is not here. Until another is, a run that names none stops.')).toBeInTheDocument()
    expect(list.getAllByText('routing.dwarf: not an object')).toHaveLength(2)
    expect(list.queryByRole('button', { name: 'Use odd' })).toBeNull()
    expect(list.getAllByRole('button', { name: /^Mend/ }).map((key) => key.getAttribute('aria-label'))).toEqual(['Mend odd'])
    expect(list.getByRole('button', { name: 'Use lite' })).toBeInTheDocument()
    expect(within(screen.getByRole('note', { name: 'What forge could not read' })).getByText('gates is not an object')).toBeInTheDocument()
    fireEvent.click(list.getByRole('button', { name: 'Go without a default' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.use', none: true }]))
  })

  it('leads back to the harnesses when nothing runs here', async () => {
    const nothing: ModelScan = { ...RUNS_HERE, harnesses: { claude: { binary: 'claude', path: null } }, opencode: [], models: RUNS_HERE.models.map((model) => ({ ...model, usable: false, spec: null, runs_on: model.runs_on.map((on) => ({ ...on, here: false })) })) }
    await render({ '/app/setup': { ...NO_DEFAULT, models: nothing }, '/app/models': nothing }, NONE)
    at('Models')
    expect((await screen.findAllByText('It needs claude, which is not on this machine.')).length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'Add a harness' }))
    expect(title()).toHaveTextContent('Add your first harness')
  })

  it("says when forge's profiles cannot be read, and reads them again on asking", async () => {
    let answers = 0
    const m = await render({ 'GET /app/setup': () => (answers++ ? SETUP : new Response('{"error":"unavailable","detail":"forge setup show gave no answer within 30s"}', { status: 503 })) })
    at('Models')
    expect(await screen.findByRole('alert')).toHaveTextContent("forge's profiles could not be read: forge setup show gave no answer within 30s")
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Model profiles' })).toBeInTheDocument()
    expect(m.saved.has('setup.done')).toBe(false)
  })

  it('has the models of this machine folded away below, and asks the harnesses for them once by itself', async () => {
    const fresh = { ...SCAN, scanned_at: null }
    const m = await render({ '/app/setup': { ...SETUP, models: fresh }, '/app/models': fresh, 'POST /app/models/scan': SCAN })
    at('Models')
    const fold = (await screen.findByText(/models you can use here$/)).closest('details')!
    expect(fold).not.toHaveAttribute('open')
    const scans = () => m.fetch.mock.calls.filter(([p, init]) => p === '/app/models/scan' && init?.method === 'POST')
    await waitFor(() => expect(scans()).toHaveLength(1))
    expect(await within(fold).findByText(/^Scanned /)).toBeInTheDocument()
    expect(within(fold).getByText('claude-opus-5-5')).toBeInTheDocument()
  })
})

describe('the extensions step', () => {
  const built = (id: string, name: string, over: Partial<Extension> = {}) =>
    extension({ key: `built-in:${id}`, id, name, about: `What ${name} is for.`, source: 'built-in', trust: 'built-in', dir: undefined, digest: `card-${id}`, manifest: { ...MANIFEST, id, name }, ...over })
  const PLAN: SkillPlan = {
    digest: '0123456789abcdef', home: '/home/me', notes: [], copies: [],
    skills: [{ name: 'forge-github', description: 'Pull requests', text: 'Read it.', files: ['SKILL.md'], allows: [], runs: [] }],
    targets: [{ skill: 'forge-github', folder: '/home/me/.claude/skills/forge-github', for: ['claude'], holder: 'none' }],
  }
  const row = (id: string) => within(document.querySelector<HTMLElement>(`[data-extension="${id}"]`)!)
  const changes = (m: PanelHarness) =>
    m.fetch.mock.calls.filter(([p, init]) => String(p).startsWith('/app/extensions/') && init?.method === 'POST').map(([p, init]) => [String(p).split('/').pop(), JSON.parse(String(init?.body))])

  async function show(extensions: Extension[], routes: Record<string, unknown> = {}) {
    const m = await render({ 'POST /app/extensions/allow': {}, 'POST /app/extensions/enable': {}, 'POST /app/extensions/disable': {}, ...routes })
    const list = (all: Extension[]) => m.event('extensions', { dir: '/x', extensions: all })
    at('Extensions')
    list(extensions)
    return { m, list }
  }

  it('lists those that come with Forge and no others, and says what one needs that is not here', async () => {
    await show([built('design', 'Design'), built('github', 'GitHub', { programs: { gh: '', git: '/usr/bin/git' } }), extension({ key: 'user:mine', id: 'mine', name: 'Mine' })])
    const rows = within(screen.getByRole('list', { name: 'Extensions that come with Forge' })).getAllByRole('listitem')
    expect(rows.map((one) => one.dataset.extension)).toEqual(['design', 'github'])
    expect(row('design').getByText('What Design is for.')).toBeInTheDocument()
    expect(row('design').queryByText(/not on this computer/)).toBeNull()
    expect(row('github').getByText('It uses gh, which is not on this computer.')).toBeInTheDocument()
  })

  it('turns one on only once its card was accepted, with its skill, and shows one card at a time', async () => {
    const brings = built('github', 'GitHub', { manifest: { ...MANIFEST, skills: ['skills/forge-github'] } })
    const design = built('design', 'Design')
    const { m, list } = await show([design, brings], { 'GET /app/extensions/skills?key=built-in%3Agithub': PLAN })
    fireEvent.click(row('design').getByRole('button', { name: 'Turn on Design' }))
    expect(screen.getByRole('region', { name: 'Design asks to' })).toBeInTheDocument()
    fireEvent.click(row('github').getByRole('button', { name: 'Turn on GitHub' }))
    expect(screen.queryByRole('region', { name: 'Design asks to' })).toBeNull()
    const card = within(screen.getByRole('region', { name: 'GitHub asks to' }))
    expect(card.getByText('/usr/bin/gh')).toBeInTheDocument()
    expect(await card.findByRole('checkbox', { name: /Add its skill to your agents/ })).toBeChecked()
    expect(changes(m)).toEqual([]) // reading it changes nothing
    fireEvent.click(card.getByRole('button', { name: 'Allow and turn on' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'skills.install', extension: 'built-in:github', root: '', expect: '0123456789abcdef' }]))
    expect(changes(m)).toEqual([['allow', { key: 'built-in:github', project: '', digest: 'card-github' }]])
    list([design, { ...brings, state: 'on' }])
    expect(screen.queryByRole('region', { name: 'GitHub asks to' })).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2 on')
    expect(title()).toHaveFocus() // the key that had the focus went with the card
    expect(m.saved.has('setup.done')).toBe(false)
  })

  it('closes a card that is not accepted, and leaves the extension as it was', async () => {
    const { m } = await show([built('design', 'Design')])
    fireEvent.click(row('design').getByRole('button', { name: 'Turn on Design' }))
    fireEvent.click(row('design').getByRole('button', { name: 'Not now: Design' }))
    expect(screen.queryByRole('region', { name: 'Design asks to' })).toBeNull()
    expect(changes(m)).toEqual([])
  })

  it('turns one that was allowed before on and off at once, and says why it could not', async () => {
    const { m, list } = await show([built('design', 'Design', { state: 'off' })], { 'POST /app/extensions/disable': new Response('{"error":"internal","detail":"the disk is full"}', { status: 500 }) })
    fireEvent.click(row('design').getByRole('button', { name: 'Turn on Design' }))
    await waitFor(() => expect(changes(m)).toEqual([['enable', { key: 'built-in:design', project: '' }]]))
    list([built('design', 'Design', { state: 'on' })])
    const off = row('design').getByRole('button', { name: 'Turn off Design' })
    await waitFor(() => expect(off).toBeEnabled())
    fireEvent.click(off)
    expect(await row('design').findByRole('alert')).toHaveTextContent('The disk is full')
  })

  it('shows what each asks for while the app is read-only, and allows nothing', async () => {
    const { m } = await show([built('design', 'Design')])
    m.event('status', { read_only: true, data_server: { state: 'up' } })
    fireEvent.click(row('design').getByRole('button', { name: 'Turn on Design' }))
    expect(screen.getByRole('button', { name: 'Allow and turn on' })).toBeDisabled()
    expect(screen.getByText('The app is read-only now, so none can be turned on or off.')).toBeInTheDocument()
  })
})

describe('the last step', () => {
  it('leads to a new run, to the extensions, and to the projects forge has run in', async () => {
    const projects = ['bbbbbbbb', 'cccccccc', 'dddddddd', 'eeeeeeee'].map((id, n) => ({ ...PROJECT, id, name: `older-${n}`, root: `/src/older-${n}`, last: 1000 - n }))
    const m = await render({ '/api/projects': { projects: [...projects, PROJECT] } })
    const go = vi.spyOn(m.store, 'go')
    at('Start')
    const list = within(await screen.findByRole('list', { name: 'Projects' }))
    expect(list.getAllByRole('button').map((key) => key.textContent)).toHaveLength(4)
    expect(list.getAllByRole('button')[0]).toHaveTextContent('payments-api')
    expect(screen.getByText('One more is in Projects.')).toBeInTheDocument()
    fireEvent.click(list.getAllByRole('button')[0])
    expect(go).toHaveBeenLastCalledWith('#/projects/aaaaaaaa/runs')
    expect(m.saved.get('setup.done')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /^Describe a change/ }))
    expect(go).toHaveBeenLastCalledWith('#/new/describe')
    fireEvent.click(screen.getByRole('button', { name: /^Find more extensions/ }))
    expect(go).toHaveBeenLastCalledWith('#/extensions/manage')
    expect(m.saved.has('tour.due')).toBe(false)
  })

  it('says that a run needs a harness when there is none, and leads back to them', async () => {
    await render({}, NONE)
    at('Start')
    expect(title()).toHaveTextContent('Almost ready')
    expect(screen.queryByRole('button', { name: /^Describe a change/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Add a harness/ }))
    expect(title()).toHaveTextContent('Add your first harness')
  })
})
