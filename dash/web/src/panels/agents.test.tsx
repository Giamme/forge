// The Agents screen (H4, board 17): the list with what each harness here loads, the editor (a new agent and an
// existing one, saved with exactly the editor's fields, asked first) and the picked agent in full.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { lookAgain } from '@/lib/fresh'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import AgentPanel from './agent-check'
import AgentEditorPanel from './agent-editor'
import AgentsPanel from './agents'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const AGENTS = {
  repo: null,
  shadowed: [],
  agents: [
    {
      name: 'backend',
      level: 'user',
      path: '/home/u/.config/forge/agents/backend.md',
      description: 'Back-end tasks',
      skills: ['test-driven-development', 'ghost'],
      mode: 'isolated',
      fallback: 'refuse',
      roles: ['dwarf'],
      instructions: 'Write the failing test first.',
      check: { errors: ['no skill named ghost in the catalogue'], warnings: [], skills: [] },
    },
  ],
}

const CATALOGUE = {
  home: '/home/u',
  installed: { claude: true, openclaude: false, codex: true, opencode: true, antigravity: false, grok: false, pi: false, kimi: false, copilot: false, qwen: false, vibe: false },
  skills: [
    { id: 'tdd#1', name: 'test-driven-development', description: 'Tests first', harnesses: { claude: {} }, skipped: { opencode: 'opencode wants a name in the front matter' } },
    { id: 'dbg#2', name: 'systematic-debugging', description: 'Careful debugging', harnesses: { claude: {} }, skipped: {} },
  ],
}

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 180 }
}

async function render(ui: React.ReactNode, values: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/api/agents': AGENTS,
      '/api/skills': CATALOGUE,
      '/api/projects': { projects: [] },
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body as { kind: string })
      },
      ...routes,
    },
  })
  return { h, bodies }
}

describe('Agents', () => {
  it('lists your agents with their roles and skills and how many of these each harness here loads', async () => {
    const { h } = await render(<AgentsPanel />)
    const yours = await screen.findByRole('region', { name: 'Yours' })
    const row = await within(yours).findByRole('button', { name: /^backend Implementer 1 error Back-end tasks/ })
    expect(row).toHaveAccessibleName(/test-driven-development, ghost claude loads 2 codex loads 2 opencode loads 1 of 2$/)
    // the first is the one the pane shows before any pick; a double click opens it to change
    expect(row).toHaveAttribute('aria-current', 'true')
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.doubleClick(row)
    expect(h.saved.get('agents.picked')).toBe('user:backend')
    expect(open).toHaveBeenLastCalledWith('agent-editor')
    fireEvent.click(screen.getByRole('button', { name: /New agent/ }))
    expect(h.saved.get('agents.picked')).toBe('+')
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('is a table only where a name has room beside the columns, with six, with eight and with all eleven harnesses here too', async () => {
    const all = Object.fromEntries(Object.keys(CATALOGUE.installed).map((harness) => [harness, true]))
    const newest = { copilot: false, qwen: false, vibe: false }
    for (const [columns, installed] of [[3, CATALOGUE.installed], [6, { ...all, pi: false, kimi: false, ...newest }], [8, { ...all, ...newest }], [11, all]] as const) {
      await render(<AgentsPanel />, {}, { '/api/skills': { ...CATALOGUE, installed } })
      const row = await screen.findByRole('button', { name: /^backend/ })
      await waitFor(() => expect(row.textContent.match(/loads|refuses/g)).toHaveLength(columns))
      const [, from, skills, column] = row.className.match(/@min-\[(\d+)px\]:grid-cols-\[minmax\(0,1fr\)_minmax\(0,(\d+)px\)_repeat\(var\(--harnesses\),(\d+)px\)\]/)!.map(Number)
      const gaps = 12 * (columns + 1) + 2 * 12
      expect(from - gaps - skills - columns * column).toBeGreaterThanOrEqual(150) // for the name, in the narrowest table
      cleanup()
    }
  })

  it('says what an agent is where there is none, and starts the first one', async () => {
    const { h } = await render(<AgentsPanel />, {}, { '/api/agents': { agents: [], shadowed: [], repo: null } })
    expect(await screen.findByText('No agents yet')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.click(screen.getByRole('button', { name: 'Make the first one' }))
    expect(h.saved.get('agents.picked')).toBe('+')
    expect(open).toHaveBeenCalledWith('agent-editor')
  })
})

describe('An agent whose file forge cannot read', () => {
  const path = '/home/u/.config/forge/agents/notes.md'
  const UNREAD = { name: 'notes', level: 'user', path, error: `${path}: no frontmatter (--- name, skills, mode ---) at the top` }
  const routes = { '/api/agents': { ...AGENTS, agents: [...AGENTS.agents, UNREAD] } }

  it('stands in the list with why, once, and opens in no editor', async () => {
    const { h } = await render(<AgentsPanel />, {}, routes)
    const row = await screen.findByRole('button', { name: /^notes/ })
    expect(row).toHaveAccessibleName('notes cannot be read No frontmatter (--- name, skills, mode ---) at the top')
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.doubleClick(row)
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(row)
    expect(h.saved.get('agents.picked')).toBe('user:notes')
  })

  it('shows where its file is and what forge can read, reads it again, and is deleted here', async () => {
    const { h, bodies } = await render(<AgentPanel />, { 'agents.picked': 'user:notes' }, routes)
    expect(await screen.findByText('forge cannot read its file')).toBeInTheDocument()
    expect(screen.getByText('No frontmatter (--- name, skills, mode ---) at the top')).toBeInTheDocument()
    expect(screen.getByText(path)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'What forge can read' })).getByText(/^--- name: notes/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    const reads = () => h.fetch.mock.calls.filter(([p]) => p === '/api/agents').length
    const before = reads()
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
    await waitFor(() => expect(reads()).toBe(before + 1))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Delete the agent notes?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'agents.remove', name: 'notes', level: 'user' }])
  })

  it('has no key to delete it under a name that forge does not take', async () => {
    await render(<AgentPanel />, { 'agents.picked': 'user:My notes' }, { '/api/agents': { ...AGENTS, agents: [{ ...UNREAD, name: 'My notes' }] } })
    expect(await screen.findByText('forge cannot read its file')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('says in the editor where to look', async () => {
    await render(<AgentEditorPanel />, { 'agents.picked': 'user:notes' }, routes)
    expect(await screen.findByRole('alert')).toHaveTextContent('forge cannot read the file of notes')
  })
})

describe('Agent editor', () => {
  it('makes a new agent from what the editor holds, once its name is right', async () => {
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': '+' })
    const name = await screen.findByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Back End' } })
    expect(name).toHaveValue('back-end')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(name, { target: { value: 'back.end' } })
    expect(screen.getByRole('alert')).toHaveTextContent('1 to 64 lowercase letters')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(name, { target: { value: 'frontend' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Front-end tasks' } })
    fireEvent.click(screen.getByRole('button', { name: "Its own and the harness's" }))
    // additive: no fallback to choose
    expect(screen.queryByRole('group', { name: 'On a harness that cannot hide its own skills' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reviewer' }))
    fireEvent.change(screen.getByLabelText('Skills'), { target: { value: 'debug' } })
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Skills to add' })).getByText('systematic-debugging'))
    expect(screen.getByRole('button', { name: 'Remove systematic-debugging' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Instructions, put at the top of each try'), { target: { value: 'Keep the bundle small.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Make the agent frontend?')).toBeInTheDocument()
    expect(bodies).toEqual([
      {
        kind: 'agents.create',
        name: 'frontend',
        level: 'user',
        description: 'Front-end tasks',
        skills: ['systematic-debugging'],
        mode: 'additive',
        fallback: 'refuse',
        roles: ['dwarf'],
        instructions: 'Keep the bundle small.',
      },
    ])
  })

  it('always works as one of the two', async () => {
    await render(<AgentEditorPanel />, { 'agents.picked': '+' })
    const boxes = () => (['Implementer', 'Reviewer'] as const).map((name) => screen.getByRole<HTMLInputElement>('checkbox', { name }).checked)
    const press = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }))
    await screen.findByLabelText('Name')
    expect(boxes()).toEqual([true, true])
    press('Implementer')
    expect(boxes()).toEqual([false, true])
    // the last one taken away leaves the other, and not both
    press('Reviewer')
    expect(boxes()).toEqual([true, false])
    press('Reviewer')
    expect(boxes()).toEqual([true, true])
  })

  it('adds a skill with the keys, and Enter in its field never saves the agent', async () => {
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': '+' })
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'frontend' } })
    const field = screen.getByRole('combobox', { name: 'Skills' })
    fireEvent.focus(field)
    const offers = () => within(screen.getByRole('listbox', { name: 'Skills to add' })).getAllByRole('option')
    expect(offers().every((offer) => offer.getAttribute('aria-selected') === 'false')).toBe(true) // none is ready before a key
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false) // and Enter does nothing
    expect(screen.queryByRole('list', { name: 'Its skills' })).toBeNull()
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(field).toHaveAttribute('aria-activedescendant', offers()[0].id)
    fireEvent.keyDown(field, { key: 'ArrowUp' }) // round to the last
    const last = offers()[offers().length - 1]
    expect(field).toHaveAttribute('aria-activedescendant', last.id)
    const name = last.querySelector('span')!.textContent!
    expect(name).not.toBe('systematic-debugging')
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(screen.getByRole('button', { name: `Remove ${name}` })).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'debug' } }) // the first that matches is ready
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Remove systematic-debugging' })).toBeInTheDocument()
    expect(field).toHaveValue('')
    fireEvent.change(field, { target: { value: 'no such skill' } })
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    expect(bodies).toEqual([])
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('offers the skills of the picked repository to the agents of that repository, and to no other', async () => {
    const tokens = { id: 'tokens#3', name: 'tokens', description: 'The colours of this app', harnesses: { claude: {} }, skipped: {}, installs: [{ path: '/work/shop/.claude/skills/tokens', kinds: ['project'] }] }
    const routes = {
      '/api/agents?project=1a2b3c4d': { ...AGENTS, repo: '/work/shop' },
      '/api/skills?project=1a2b3c4d': { ...CATALOGUE, repo: '/work/shop', skills: [...CATALOGUE.skills, tokens] },
      '/api/projects': { projects: [{ id: '1a2b3c4d', name: 'shop', root: '/work/shop', exists: true, runs: 1, live: 0, last: 1 }] },
    }
    await render(<AgentEditorPanel />, { 'agents.picked': '+', 'agents.project': '1a2b3c4d' }, routes)
    const field = await screen.findByRole('combobox', { name: 'Skills' })
    const offers = () => within(screen.getByRole('listbox', { name: 'Skills to add' })).getAllByRole('option').map((option) => option.textContent)
    await waitFor(() => {
      fireEvent.focus(field)
      expect(offers()).toEqual(['systematic-debugging Careful debugging', 'test-driven-development Tests first'])
    })
    fireEvent.click(screen.getByRole('button', { name: 'In shop' }))
    expect(offers()).toEqual(['systematic-debugging Careful debugging', 'test-driven-development Tests first', 'tokens The colours of this app'])
  })

  it('opens an agent as forge keeps it, and saves or deletes it, each asked first', async () => {
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' })
    const name = await screen.findByLabelText('Name')
    expect(name).toHaveValue('backend')
    expect(name).toBeDisabled()
    expect(screen.getByLabelText('Description')).toHaveValue('Back-end tasks')
    expect(screen.getByRole('checkbox', { name: 'Implementer' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Reviewer' })).not.toBeChecked()
    const skills = screen.getByRole('list', { name: 'Its skills' })
    expect(within(skills).getByText('Not found here: install it, or remove it.')).toBeInTheDocument()
    expect(within(skills).getByText('opencode skips it')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled() // nothing changed yet
    fireEvent.click(screen.getByRole('button', { name: 'Remove ghost' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run with both' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('alertdialog')
    expect(bodies[0]).toEqual({
      kind: 'agents.edit',
      name: 'backend',
      level: 'user',
      description: 'Back-end tasks',
      skills: ['test-driven-development'],
      mode: 'isolated',
      fallback: 'additive',
      roles: ['dwarf'],
      instructions: 'Write the failing test first.',
    })
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete the agent backend?')).toBeInTheDocument()
    expect(bodies[1]).toEqual({ kind: 'agents.remove', name: 'backend', level: 'user' })
  })
})

describe('An agent half edited', () => {
  it('keeps what you changed while another page shows, each agent its own, until you discard it', async () => {
    const { h } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' })
    const description = () => screen.findByLabelText('Description')
    expect(await description()).toHaveValue('Back-end tasks')
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    fireEvent.change(await description(), { target: { value: 'Back-end and jobs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove ghost' }))
    h.comeBack()
    expect(await description()).toHaveValue('Back-end and jobs')
    expect(screen.queryByRole('button', { name: 'Remove ghost' })).toBeNull()
    const pick = (agent: string) =>
      act(() => {
        void h.prefs.set('agents.picked', agent)
      })
    pick('+')
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''))
    pick('user:backend')
    await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue('Back-end and jobs'))
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(await description()).toHaveValue('Back-end tasks')
    expect(screen.getByRole('button', { name: 'Remove ghost' })).toBeInTheDocument()
  })

  it('follows the file, which an editor changed meanwhile, in what you did not touch', async () => {
    let kept = AGENTS
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' }, { 'GET /api/agents': () => kept })
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Back-end and jobs' } })
    const outside = async (change: Partial<(typeof AGENTS)['agents'][0]>) => {
      kept = { ...AGENTS, agents: [{ ...kept.agents[0], ...change }] }
      act(() => lookAgain())
      await screen.findByDisplayValue(change.instructions ?? '')
    }
    await outside({ instructions: 'Write two failing tests first.' })
    expect(screen.getByLabelText('Description')).toHaveValue('Back-end and jobs')
    expect(screen.queryByRole('status')).toBeNull() // nothing of yours is in the way of the file's
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('alertdialog')
    expect(bodies[0]).toMatchObject({ description: 'Back-end and jobs', instructions: 'Write two failing tests first.' })
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

    await outside({ description: 'Servers', instructions: 'Write three.' })
    expect(screen.getByLabelText('Description')).toHaveValue('Back-end and jobs')
    expect(screen.getByRole('status')).toHaveTextContent('The file of this agent changed too. Save puts your description in place of the file’s.')
    fireEvent.click(screen.getByRole('button', { name: 'Run with both' })) // it says so until you chose
    expect(screen.getByRole('status')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refuse the task' }))
    fireEvent.click(screen.getByRole('button', { name: 'Take the file’s' }))
    expect(screen.getByLabelText('Description')).toHaveValue('Servers')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull() // it is as the file has it
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('keeps what you wrote of one that was deleted elsewhere, until you make it again or let it go', async () => {
    let kept = AGENTS
    const { h, bodies } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' }, { 'GET /api/agents': () => kept })
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Back-end and jobs' } })
    kept = { ...AGENTS, agents: [] }
    act(() => lookAgain())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('This agent was deleted elsewhere. What you wrote is still here: Save makes it again.'))
    expect(screen.getByLabelText('Description')).toHaveValue('Back-end and jobs')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(bodies[0]).toMatchObject({ kind: 'agents.create', name: 'backend', level: 'user', description: 'Back-end and jobs', instructions: 'Write the failing test first.' })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(await screen.findByText('No agent backend here now')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'All agents' }))
    expect(open).toHaveBeenCalledWith('agents')
    fireEvent.click(screen.getByRole('button', { name: 'New agent' }))
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue(''))
  })

  it('shows one that you made at once, before forge has read the list again', async () => {
    let kept: typeof AGENTS | Promise<never> = AGENTS
    const { h } = await render(<AgentEditorPanel />, { 'agents.picked': '+' }, { 'GET /api/agents': () => kept })
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'frontend' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Pages' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    kept = new Promise<never>(() => {}) // forge takes its time
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Make it' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'agents.create' }), state: 'done', exit: 0 })
    await waitFor(() => expect(h.saved.get('agents.picked')).toBe('user:frontend'))
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeDisabled()) // it is one that is kept, not a new one
    expect(screen.getByLabelText('Name')).toHaveValue('frontend')
    expect(screen.getByLabelText('Description')).toHaveValue('Pages')
    expect(screen.queryByText('No agent frontend here now')).toBeNull()
  })

  it('shows a saved change until forge read the agent again, then what forge keeps', async () => {
    let kept = AGENTS
    const { h } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' }, { 'GET /api/agents': () => kept })
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Back-end  tasks!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Save' }))
    kept = { ...AGENTS, agents: [{ ...AGENTS.agents[0], description: 'Back-end tasks!' }] }
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'agents.edit' }), state: 'done', exit: 0 })
    await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue('Back-end tasks!'))
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
  })
})

describe('The picked agent', () => {
  it('shows in full: what it does on each harness here, its skills and instructions, and what forge found', async () => {
    const { h } = await render(<AgentPanel />)
    const pane = await screen.findByRole('region', { name: 'Agent backend' })
    const harnesses = within(pane).getByRole('region', { name: 'On each harness' })
    const line = (name: string) => within(harnesses).getByText(name).closest('li') as HTMLElement
    await waitFor(() => expect(within(harnesses).getAllByRole('listitem')).toHaveLength(3)) // the ones on PATH
    expect(line('claude')).toHaveTextContent('Only its skills.')
    expect(line('opencode')).toHaveTextContent('Without test-driven-development: it wants a name in the front matter.')
    expect(within(harnesses).getByText('Not on PATH here: openclaude, antigravity, grok, pi, kimi, copilot, qwen and vibe. openclaude, antigravity and grok would refuse it.')).toBeInTheDocument()
    const skills = within(pane).getByRole('region', { name: 'Skills, and no others' })
    expect(within(skills).getByRole('link', { name: 'test-driven-development' })).toHaveAttribute('href', '#/library/skills/installed?skill=tdd%231')
    expect(within(skills).getByText('ghost, not found here')).toBeInTheDocument()
    expect(within(pane).getByText('Write the failing test first.')).toBeInTheDocument()
    const found = within(pane).getByRole('region', { name: "forge's check" })
    expect(within(found).getByText('1 error')).toBeInTheDocument()
    expect(within(found).getByText('no skill named ghost in the catalogue')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.click(within(pane).getByRole('button', { name: 'Edit' }))
    expect(h.saved.get('agents.picked')).toBe('user:backend')
    expect(open).toHaveBeenCalledWith('agent-editor')
  })
})
