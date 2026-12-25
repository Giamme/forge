// Profiles: what can be done to a model profile, from the list and its sheet: made the default or none, copied, and,
// when it is one of yours, changed or deleted, with Undo. Each asks first, with the `forge config profile` command.
import { act, cleanup, fireEvent, render as mount, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toast'
import { lookAgain } from '@/lib/fresh'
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
const setup = (list: Profile[], more: { default?: { name: string; level: string }; errors?: string[] } = {}) => ({
  setup: { answers: {}, done: true },
  profiles: { default: { name: list.find((p) => p.default)?.name ?? null, level: 'user' }, profiles: list, ...more },
  models: SCAN,
})

const command = (n: number, kind: string, state: string) => ({ id: `c${n}`, kind, state, exit: state === 'done' ? 0 : undefined, line: 'x', copy: 'x', output: [], prepared: 1, timeout: 60 })
// render draws the page. now, when given, are the profiles that forge has when it is asked.
async function render(list = profiles(), more?: Parameters<typeof setup>[1], now?: () => Profile[]) {
  let n = 0
  const m = await renderPanel(<ProfilesPanel />, {
    routes: {
      'GET /app/setup': () => setup(now?.() ?? list, more),
      '/app/models': SCAN,
      'POST /app/commands': (body: { kind: string }) => command(++n, body.kind, 'prepared'),
      'POST /app/commands/c1/run': command(1, 'x', 'running'),
      'POST /app/commands/c2/run': command(2, 'x', 'running'),
    },
  })
  await screen.findByRole('row', { name: /^balanced/ })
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

  // edits opens the sheet of mine and changes it, while other programs change what forge has.
  async function edits() {
    let kept = profiles()
    const m = await render(undefined, undefined, () => kept)
    await menu('mine')
    choose('Edit')
    const sheet = within(await screen.findByRole('dialog', { name: 'Edit mine' }))
    fireEvent.click(sheet.getByRole('button', { name: 'Remove opus from Implementer, low tasks' }))
    const elsewhere = async (list: Profile[], says: string) => {
      kept = list
      act(() => lookAgain())
      await waitFor(() => expect(sheet.getByRole('status')).toHaveTextContent(says))
    }
    return { m, sheet, elsewhere }
  }

  it('makes one again that was deleted elsewhere while you changed it', async () => {
    const { m, sheet, elsewhere } = await edits()
    await elsewhere(profiles().slice(0, 1), 'This profile was deleted elsewhere. Save makes it again, as it is here.')
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Create the profile mine?')).toBeInTheDocument()
    await waitFor(() =>
      expect(posted(m)).toEqual([{ kind: 'profile.create', name: 'mine', body: { routing: { dwarf: { high: ['opus:high'] }, planner: 'opus:high', escalate_after: 2 }, policy: { retry_failed: 2, timeout: 900 } } }]),
    )
  })

  it('says that one was changed elsewhere before Save writes over that, and can take it', async () => {
    const { m, sheet, elsewhere } = await edits()
    const theirs = { ...OWN, routing: { ...OWN.routing, dwarf: { low: ['opus:low'], high: ['opus:xhigh'] } }, policy: { ...OWN.policy, timeout: 60 } }
    await elsewhere(profiles({ body: theirs }), 'This profile was changed elsewhere. Save puts what is here in its place.')
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    // yours, and theirs in what the sheet does not show
    expect(posted(m)).toEqual([{ kind: 'profile.edit', name: 'mine', body: { routing: { dwarf: { high: ['opus:high'] }, planner: 'opus:high', escalate_after: 2 }, policy: { retry_failed: 2, timeout: 60 } } }])
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await menu('mine')
    choose('Edit')
    const again = within(await screen.findByRole('dialog', { name: 'Edit mine' }))
    fireEvent.click(again.getByRole('button', { name: 'Take that' }))
    expect(again.queryByRole('status')).toBeNull()
    expect(again.getByRole('button', { name: 'Remove opus from Implementer, low tasks' })).toBeInTheDocument()
    expect(again.getByRole('button', { name: 'Save' })).toBeDisabled()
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

  it('shows that the reviewer of a profile repairs small findings, and changes it in a copy', async () => {
    const [balanced, ...rest] = profiles()
    const routing = { ...balanced.body!.routing, escalate_effort: true }
    const m = await render([{ ...balanced, body: { routing, policy: { retry_failed: 2, review_fixes: true } } }, ...rest])
    expect(within(screen.getByRole('row', { name: /^balanced/ })).getByText('Repairs small findings')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /^mine/ })).queryByText('Repairs small findings')).toBeNull()
    await menu('balanced')
    choose('Copy and change')
    const sheet = within(await screen.findByRole('dialog', { name: 'New profile' }))
    expect(sheet.getByRole('combobox', { name: 'A last try with more effort' })).toHaveValue('on')
    const repairs = sheet.getByRole('combobox', { name: 'The reviewer repairs small findings' })
    expect(repairs).toHaveValue('on')
    fireEvent.change(repairs, { target: { value: 'off' } })
    fireEvent.click(sheet.getByRole('button', { name: 'Create profile' }))
    await waitFor(() => expect(posted(m)[0]).toMatchObject({ name: 'balanced-2', body: { routing: { escalate_effort: true }, policy: { retry_failed: 2, review_fixes: false } } }))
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

  // A profile written by hand, as its file holds it.
  const ODD = {
    name: 'odd',
    level: 'user',
    default: false,
    problems: ['routing.dwarf: not an object', 'routing.qa.low: not a non-empty list of specs', 'routing.planner: 7 is not a spec (a non-empty string)'],
    body: { routing: { dwarf: 'opus', qa: { low: 'x', high: ['opus:high'] }, planner: 7 } },
  } as unknown as Profile

  it('shows one that forge cannot use beside the others, with why, and a key to mend it', async () => {
    const m = await render([...profiles(), ODD])
    const row = screen.getByRole('row', { name: /^odd/ })
    expect(within(row).queryByRole('button', { name: 'Use odd' })).toBeNull()
    expect(within(row).getByRole('button', { name: 'opus:high' })).toBeInTheDocument() // what can be read of it
    const why = row.nextElementSibling as HTMLElement
    expect(why).toHaveTextContent('forge cannot use this one, and a run that takes it stops:')
    for (const problem of ODD.problems!) expect(within(why).getByText(problem)).toBeInTheDocument()

    fireEvent.click(within(row).getByRole('button', { name: 'Mend odd' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Edit odd' }))
    expect(sheet.getByText(/What forge could not take of this one is left out here/)).toBeInTheDocument()
    expect(sheet.getByText('Pick at least one implementer.')).toBeInTheDocument()
    fireEvent.click(sheet.getByRole('button', { name: 'Pick a model for Implementer, high tasks' }))
    fireEvent.click((await screen.findAllByRole('option', { name: /^opus/ }))[0])
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(posted(m)).toHaveLength(1))
    expect(posted(m)[0]).toMatchObject({ kind: 'profile.edit', name: 'odd', body: { routing: { dwarf: { high: [expect.stringMatching(/^opus/)] }, qa: { high: ['opus:high'] } } } })
  })

  it('can save what is left of one with nothing more to pick', async () => {
    await render([...profiles(), { ...ODD, problems: ['policy.fast: not a list of roles from dwarf, qa'], body: { ...OWN, policy: { fast: 'x' } } }])
    fireEvent.click(screen.getByRole('button', { name: 'Mend odd' }))
    const sheet = within(await screen.findByRole('dialog', { name: 'Edit odd' }))
    expect(sheet.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  it('offers no way back for one that forge would not take', async () => {
    mount(<Toaster>{null}</Toaster>)
    const m = await render([...profiles(), ODD])
    await menu('odd')
    choose('Delete')
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('There is no way back for this one.')
    await confirm(m, 'Delete the profile odd?', 'Delete', 1)
    expect(await screen.findByText('The profile odd is deleted')).toBeInTheDocument()
    expect(screen.queryByText('Undo')).toBeNull()
  })

  it('says that runs stop while the default is not here, and lets them go without one', async () => {
    const m = await render(profiles({ default: false }), { default: { name: 'gone', level: 'user' } })
    expect(screen.getByText('The default profile, gone, is not here. Until another is, a run that names none stops.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Go without a default' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.use', none: true }]))
  })

  it('says why your profiles do not show when forge cannot read their file, and reads it again', async () => {
    const file = '/home/u/.config/forge/decide.json'
    const m = await render(profiles().slice(0, 1), { errors: [`${file}: not valid JSON (Expecting ',' delimiter: line 3 column 5 (char 40))`] })
    const note = within(screen.getByRole('note', { name: 'What forge could not read' }))
    expect(note.getByText('forge cannot read a file of its settings.')).toBeInTheDocument()
    expect(note.getByText("Not valid JSON at line 3, column 5: Expecting ',' delimiter.")).toBeInTheDocument()
    expect(note.getByText(file)).toBeInTheDocument()
    const reads = () => m.fetch.mock.calls.filter(([p]) => p === '/app/setup').length
    const before = reads()
    fireEvent.click(note.getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(reads()).toBe(before + 1))
  })
})
