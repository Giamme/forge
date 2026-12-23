// Profiles: what can be done to a model profile, from the list and its sheet: made the default or none, copied, and,
// when it is one of yours, changed or deleted, with Undo. Each asks first, with the `forge config profile` command.
import { cleanup, fireEvent, render as mount, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { forgetSharedScan } from '@/lib/model-scan'
import type { Profile } from '@/lib/setup'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel, type PanelHarness } from '@/test/panel'
import ProfilesPanel from './profiles'

afterEach(() => {
  cleanup()
  forgetSharedScan()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const OWN = { routing: { dwarf: { low: ['opus:low'], high: ['opus:high'] }, planner: 'opus:high', escalate_after: 2 }, policy: { retry_failed: 2, timeout: 900 } }
const profiles = (over: Partial<Profile> = {}): Profile[] => [
  { name: 'balanced', level: 'builtin', default: false, body: { source: '#86', routing: { dwarf: { any: ['opus:high'] }, planner: 'opus:high' } } },
  { name: 'mine', level: 'user', default: true, body: OWN, ...over },
]
const setup = (list: Profile[]) => ({
  setup: { answers: {}, done: true },
  profiles: { default: { name: list.find((p) => p.default)?.name ?? null, level: 'user' }, profiles: list },
  models: SCAN,
})

const command = (n: number, kind: string, state: string) => ({ id: `c${n}`, kind, state, exit: state === 'done' ? 0 : undefined, line: 'x', copy: 'x', output: [], prepared: 1, timeout: 60 })
async function render(list = profiles()) {
  let n = 0
  const m = await renderPanel(<ProfilesPanel />, {
    routes: {
      '/app/setup': setup(list),
      '/app/models': SCAN,
      'POST /app/commands': (body: { kind: string }) => command(++n, body.kind, 'prepared'),
      'POST /app/commands/c1/run': command(1, 'x', 'running'),
      'POST /app/commands/c2/run': command(2, 'x', 'running'),
    },
  })
  await screen.findByRole('row', { name: /^mine/ })
  return m
}
const posted = (m: PanelHarness): unknown[] => m.fetch.mock.calls.filter(([p, init]) => p === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
async function menu(of: string) {
  fireEvent.click(screen.getByRole('button', { name: `More for ${of}` }))
  await screen.findByRole('menu')
  return screen.getAllByRole('menuitem').map((item) => item.textContent)
}
const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))

describe('profiles', () => {
  it('shows the models for any difficulty under each', async () => {
    await render()
    const row = screen.getByRole('row', { name: /^balanced/ })
    expect(within(row).getAllByRole('button', { name: 'opus:high' })).toHaveLength(4) // three difficulties, and the planner
  })

  it('offers a copy of a profile of forge, and more for one of yours', async () => {
    await render()
    expect(await menu('balanced')).toEqual(['Copy and change'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(await menu('mine')).toEqual(['Edit', 'Copy', 'Go without a default', 'Delete'])
  })

  it('goes without a default', async () => {
    const m = await render()
    await menu('mine')
    choose('Go without a default')
    expect(await screen.findByText('Go without a default profile?')).toBeInTheDocument()
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.use', none: true }]))
  })

  it('changes one of yours, and keeps what the sheet does not show', async () => {
    const m = await render()
    await menu('mine')
    choose('Edit')
    const sheet = within(await screen.findByRole('dialog', { name: 'Edit mine' }))
    expect(sheet.queryByRole('textbox', { name: 'Name' })).toBeNull()
    expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(sheet.getByText('Nothing is changed yet.')).toBeInTheDocument()
    expect(sheet.getByRole('combobox', { name: 'Tried again by itself' })).toHaveValue('2')
    fireEvent.change(sheet.getByRole('combobox', { name: 'What holds it back' }), { target: { value: 'P1' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Remove opus from Implementer, low tasks' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Save mine?')).toBeInTheDocument()
    await waitFor(() =>
      expect(posted(m)).toEqual([
        {
          kind: 'profile.edit',
          name: 'mine',
          body: { routing: { dwarf: { high: ['opus:high'] }, planner: 'opus:high', escalate_after: 2 }, policy: { retry_failed: 2, timeout: 900, qa_threshold: 'P1' } },
        },
      ]),
    )
  })

  it('keeps what is written until it is saved or given up', async () => {
    await render()
    const write = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'New profile' }))
      return within(await screen.findByRole('dialog', { name: 'New profile' }))
    }
    let sheet = await write()
    expect(sheet.getByRole('combobox', { name: 'Start from' })).toHaveValue('mine') // the default one
    fireEvent.change(sheet.getByRole('combobox', { name: 'Start from' }), { target: { value: 'balanced' } })
    fireEvent.change(sheet.getByRole('textbox', { name: 'Name' }), { target: { value: 'night' } })
    fireEvent.keyDown(sheet.getByRole('textbox', { name: 'Name' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    sheet = await write()
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('night')
    expect(sheet.getByRole('combobox', { name: 'Start from' })).toHaveValue('balanced')
    fireEvent.click(sheet.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    sheet = await write()
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('')
  })

  it('starts a new one with its models on the harnesses that are here, or from one model for everything', async () => {
    const m = await render([...profiles(), { name: 'theirs', level: 'user', default: false, body: { routing: { dwarf: { low: ['sol:low'], high: ['gpt-oss:high'] } } } }])
    fireEvent.click(screen.getByRole('button', { name: 'New profile' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'New profile' }))
    const pick = (label: string, value: string) => fireEvent.change(sheet.getByRole('combobox', { name: label }), { target: { value } })
    const specs = () => [...document.querySelectorAll<HTMLElement>('[role=dialog] [data-spec]')].map((chip) => chip.dataset.spec)
    pick('Start from', 'theirs')
    expect(specs()).toEqual(['sol:low:opencode', 'gpt-oss:high']) // codex is not here, opencode has sol too
    expect(sheet.getByTitle('forge runs gpt-oss on antigravity, which is not on this machine')).toBeInTheDocument()
    const one = () => sheet.getByRole('combobox', { name: 'Or one model for everything' })
    expect(one()).toHaveValue('')
    pick('Or one model for everything', 'claude-opus-5-5@claude')
    expect(specs()).toEqual(['opus:medium', 'opus:medium', 'opus:high', 'opus:medium', 'opus:high', 'opus:high', 'opus:high'])
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('opus') // a name to begin with
    pick('Or one model for everything', 'github-copilot/gpt-7-sol@opencode')
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('opus') // which stays
    fireEvent.click(sheet.getByRole('button', { name: 'Remove github-copilot/gpt-7-sol from Planner' }))
    expect(one()).toHaveValue('') // no longer that model alone
    fireEvent.click(sheet.getByRole('button', { name: 'Create profile' }))
    await waitFor(() => expect(posted(m)).toHaveLength(1))
    const medium = ['github-copilot/gpt-7-sol:medium:opencode']
    expect(posted(m)[0]).toEqual({ kind: 'profile.create', name: 'opus', body: { routing: { dwarf: { low: medium, medium, high: medium }, qa: { low: medium, medium, high: medium } } } })
  })

  it('copies one under a free name', async () => {
    await render()
    await menu('balanced')
    choose('Copy and change')
    const sheet = within(await screen.findByRole('dialog', { name: 'New profile' }))
    expect(sheet.getByRole('textbox', { name: 'Name' })).toHaveValue('balanced-2')
    expect(sheet.getByRole('combobox', { name: 'Start from' })).toHaveValue('balanced')
    expect(sheet.getByRole('button', { name: 'Create profile' })).toBeEnabled()
  })

  // confirm presses a dialog's key once its command is there, and lets the command end well.
  async function confirm(m: PanelHarness, title: string, key: string, n: number) {
    const dialog = await screen.findByRole('alertdialog', { name: title })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: key })).toBeEnabled())
    fireEvent.click(within(dialog).getByRole('button', { name: key }))
    m.event(`command:c${n}`, command(n, 'x', 'done'))
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: title })).toBeNull())
  }

  it('deletes one of yours, says what that means for the default, and brings back both', async () => {
    mount(<Toaster>{null}</Toaster>)
    const m = await render()
    await menu('mine')
    choose('Delete')
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('It is the default: until another is, each run names its models.')
    await confirm(m, 'Delete the profile mine?', 'Delete', 1)
    expect(await screen.findByText('The profile mine is deleted')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Undo'))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('After that, you can make it the default again.')
    await confirm(m, 'Bring mine back?', 'Bring back', 2)
    expect(await screen.findByText("Route forge's runs by mine?")).toBeInTheDocument()
    await waitFor(() =>
      expect(posted(m)).toEqual([
        { kind: 'profile.rm', name: 'mine' },
        { kind: 'profile.create', name: 'mine', body: OWN },
        { kind: 'profile.use', name: 'mine' },
      ]),
    )
  })

  it('asks nothing of the default when another one was it', async () => {
    mount(<Toaster>{null}</Toaster>)
    const m = await render(profiles({ default: false }))
    await menu('mine')
    choose('Delete')
    await confirm(m, 'Delete the profile mine?', 'Delete', 1)
    fireEvent.click(await screen.findByText('Undo'))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('With the models and the rules it had.')
    await confirm(m, 'Bring mine back?', 'Bring back', 2)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(posted(m)).toHaveLength(2)
  })

  it('says that the one of forge takes the place of a copy with its name', async () => {
    await render(profiles({ name: 'mine', shadowed: ['builtin'], default: false }))
    await menu('mine')
    choose('Delete')
    expect(await screen.findByRole('alertdialog')).toHaveTextContent("forge's own mine takes its place.")
  })
})
