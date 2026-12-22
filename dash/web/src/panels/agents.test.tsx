// The Agents screen (H4, board 17): the list, the editor (a new agent and an existing one, saved with
// exactly the editor's fields, asked first) and the check per harness.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import AgentCheckPanel from './agent-check'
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
  installed: { claude: true, openclaude: false, codex: true, opencode: true, antigravity: false, grok: false },
  skills: [
    { id: 'tdd#1', name: 'test-driven-development', description: 'Tests first', harnesses: { claude: {} }, skipped: { opencode: 'no name in the front matter' } },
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
  it('lists your agents with their mode, roles and skills, and starts a new one', async () => {
    const { h } = await render(<AgentsPanel />)
    const yours = await screen.findByRole('region', { name: 'Yours' })
    expect(within(yours).getByText('backend')).toBeInTheDocument()
    expect(within(yours).getByText('isolated · implementer · 2 skills')).toBeInTheDocument()
    expect(within(yours).getByText('1 error')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.click(screen.getByRole('button', { name: /New agent/ }))
    expect(h.saved.get('agents.picked')).toBe('+')
    expect(open).toHaveBeenCalledWith('agent-editor')
  })
})

describe('Agent editor', () => {
  it('makes a new agent from what the editor holds, once its name is right', async () => {
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': '+' })
    const name = await screen.findByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Back End' } })
    expect(screen.getByRole('alert')).toHaveTextContent('1 to 64 lowercase letters')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.change(name, { target: { value: 'frontend' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Front-end tasks' } })
    fireEvent.click(screen.getByRole('button', { name: "Its own and the harness's" }))
    // additive: no fallback to choose
    expect(screen.queryByRole('group', { name: 'On a harness that cannot hide its own skills' })).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reviewer' }))
    fireEvent.change(screen.getByLabelText('Skills'), { target: { value: 'debug' } })
    fireEvent.click(within(screen.getByRole('list', { name: 'Skills to add' })).getByText('systematic-debugging'))
    expect(screen.getByRole('button', { name: 'Remove systematic-debugging' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Instructions, put at the top of each attempt'), { target: { value: 'Keep the bundle small.' } })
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

  it('opens an agent as forge keeps it, and saves or deletes it, each asked first', async () => {
    const { bodies } = await render(<AgentEditorPanel />, { 'agents.picked': 'user:backend' })
    const name = await screen.findByLabelText('Name')
    expect(name).toHaveValue('backend')
    expect(name).toBeDisabled()
    expect(screen.getByLabelText('Description')).toHaveValue('Back-end tasks')
    expect(screen.getByRole('checkbox', { name: 'Implementer' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Reviewer' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Remove ghost' }).parentElement).toHaveAttribute('title', expect.stringContaining('not in the catalogue'))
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

describe('Agent check', () => {
  it('says what the agent does on each harness, and what forge found', async () => {
    await render(<AgentCheckPanel />, { 'agents.picked': 'user:backend' })
    const harnesses = await screen.findByRole('region', { name: 'On each harness' })
    const line = (h: string) => within(harnesses).getByText(h).parentElement as HTMLElement
    expect(within(line('claude')).getByText('only its own')).toBeInTheDocument()
    expect(within(line('grok')).getByText('refuses the task · not installed here')).toBeInTheDocument()
    expect(within(line('opencode')).getByText('only its own · skips test-driven-development')).toBeInTheDocument()
    const found = screen.getByRole('region', { name: "forge's check" })
    expect(within(found).getByText('1 error')).toBeInTheDocument()
    expect(within(found).getByText('no skill named ghost in the catalogue')).toBeInTheDocument()
  })
})
