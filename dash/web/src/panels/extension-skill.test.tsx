// The skill that an extension brings for the person's agents: offered on its card with a box to leave it out, and on its page
// from then on, to add, to update and to take out. It goes with the extension, and what somebody changed stays.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import type { SkillPlan, SkillTarget } from '@/lib/extension-skill'
import type { Extension } from '@/lib/extensions'
import { extension, MANIFEST, showManage, type ManageHarness } from '@/test/extensions'
import { FakeWebSocket } from '@/test/fakes'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
})

const at = '#/extensions/manage/github'
const AT = '/app/extensions/skills?key=user%3Agithub'
const CLAUDE = '/home/me/.claude/skills/forge-github'
const CODEX = '/home/me/.codex/skills/forge-github'

const brings = (over: Partial<Extension> = {}) => extension({ manifest: { ...MANIFEST, skills: ['skills/forge-github'] }, ...over })

function plan(holders: [SkillTarget['holder'], SkillTarget['holder']], over: Partial<SkillPlan> = {}): SkillPlan {
  const target = (folder: string, harnesses: string[], holder: SkillTarget['holder']): SkillTarget => ({
    skill: 'forge-github', folder, for: harnesses, holder, detail: holder === 'changed' ? ['SKILL.md'] : null,
    difference: holder === 'stale' || holder === 'changed' ? '--- SKILL.md\n+++ SKILL.md\n-Read it.\n+Read it twice.' : null,
  })
  const targets = [target(CLAUDE, ['claude', 'opencode'], holders[0]), target(CODEX, ['codex'], holders[1])]
  return {
    digest: '0123456789abcdef', home: '/home/me', notes: [], targets,
    skills: [{ name: 'forge-github', description: 'Pull requests', text: '# Forge GitHub\nRead it twice.\u200b', files: ['SKILL.md', 'references/review.md'], allows: ['Read', 'Bash(forge dash ext call github__*)'], runs: [] }],
    copies: targets.filter((t) => ['current', 'stale', 'changed'].includes(t.holder)).map((t) => ({ skill: t.skill, folder: t.folder, changed: t.holder === 'changed' ? ['SKILL.md'] : [], brought: true })),
    ...over,
  }
}

// show draws its page, with a runner that keeps each command and ends it well once it is run.
async function show(e: Extension, skill: SkillPlan | (() => Response), options: { status?: { read_only: boolean }; at?: string; fails?: string } = {}) {
  let count = 0
  const page: { h?: ManageHarness } = {}
  const ran: string[] = []
  const state = (id: string, over: object) => ({ id, kind: 'skills.install', line: 'forge skills …', copy: 'forge skills …', state: 'prepared', output: [], prepared: 1, timeout: 120, ...over })
  const routes: Record<string, unknown> = {
    [`GET ${AT}`]: skill,
    'POST /app/commands': () => state(`c${++count}`, {}),
  }
  for (const id of ['c1', 'c2', 'c3']) {
    routes[`POST /app/commands/${id}/run`] = () => {
      ran.push(id)
      const over = options.fails
        ? { state: 'failed', exit: 1, output: [{ stream: 'err', text: `forge skills: ${options.fails}\n` }] }
        : { state: 'done', exit: 0, output: [{ stream: 'out', text: JSON.stringify({ done: [CLAUDE], skipped: [] }) }] }
      setTimeout(() => page.h!.event(`command:${id}`, state(id, over)), 0)
      return state(id, { state: 'running' })
    }
  }
  const h = (page.h = await showManage([e], { at: options.at ?? at, routes, status: options.status }))
  return { ...h, ran }
}

const calls = (h: ManageHarness) => h.fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path)

describe('the skill on the card', () => {
  it('says which skill, for whom and into which folders, and comes with the card’s one key', async () => {
    const h = await show(brings(), plan(['none', 'none']))
    const card = screen.getByRole('region', { name: 'GitHub asks to' })
    const offer = await within(card).findByRole('checkbox', { name: /Add its skill to your agents/ })
    expect(offer).toBeChecked()
    const places = within(card).getByRole('list', { name: 'Where it goes' })
    expect(within(places).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '~/.claude/skills/forge-github for claude and opencode, not there yet',
      '~/.codex/skills/forge-github for codex, not there yet',
    ])
    expect(card).toHaveTextContent('it does this without asking you: Read, Bash(forge dash ext call github__*)')
    expect(within(card).getByLabelText('The skill forge-github')).toHaveTextContent('Read it twice.U+200B') // a letter nobody sees is told
    fireEvent.click(within(card).getByRole('button', { name: 'Allow and turn on' }))
    await waitFor(() => expect(h.ran).toEqual(['c1']))
    expect(h.posted('/app/extensions/allow')).toEqual([{ key: 'user:github', project: '', digest: 'abc' }])
    expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.install', extension: 'user:github', root: '', expect: '0123456789abcdef' }])
    expect(calls(h).indexOf('/app/extensions/allow')).toBeLessThan(calls(h).indexOf('/app/commands'))
  })

  it('can be left out, and the extension comes on all the same', async () => {
    const h = await show(brings(), plan(['none', 'none']))
    fireEvent.click(await screen.findByRole('checkbox', { name: /Add its skill to your agents/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Allow and turn on' }))
    await waitFor(() => expect(h.posted('/app/extensions/allow')).toHaveLength(1))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(h.posted('/app/commands')).toEqual([])
  })

  it('stays out of the way where it cannot be offered', async () => {
    const h = await show(brings(), () => new Response('{"error":"unavailable","detail":"forge was not found"}', { status: 501 }))
    expect(await screen.findByText(/which cannot be offered now: forge was not found\./i)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Allow and turn on' }))
    await waitFor(() => expect(h.posted('/app/extensions/allow')).toHaveLength(1))
    expect(h.posted('/app/commands')).toEqual([])
  })

  it('leaves what the person has of that name, and says so', async () => {
    await show(brings(), plan(['hand', 'none']))
    await screen.findByRole('checkbox', { name: /Add its skill/ })
    expect(screen.getByRole('list', { name: 'Where it goes' })).toHaveTextContent('put there by hand: it stays')
  })

  it('of an extension that asks for more now, brings along the copies that are there and asks for none that were left out', async () => {
    const asks = { state: 'changed' as const, allowed: { permissions: { runs: 'read' as const } } }
    const h = await show(brings(asks), plan(['stale', 'none']))
    expect(await screen.findByRole('checkbox', { name: /Update its skill for your agents too/ })).toBeChecked()
    expect(screen.getByLabelText('What is different')).toHaveTextContent('+Read it twice.')
    fireEvent.click(screen.getByRole('button', { name: 'Allow the change' }))
    await waitFor(() => expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.update', extension: 'user:github', root: '', expect: '0123456789abcdef' }]))
    cleanup()
    await show(brings(asks), plan(['none', 'none']))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByRole('checkbox', { name: /skill/ })).toBeNull()
  })
})

describe('the skill on the page of an extension that is on', () => {
  const on = brings({ state: 'on' })
  const part = () => screen.findByRole('region', { name: 'Skill for your agents' })
  const confirm = async (name: string) => {
    const dialog = await screen.findByRole('alertdialog')
    const key = within(dialog).getByRole('button', { name })
    await waitFor(() => expect(key).toBeEnabled())
    fireEvent.click(key)
  }

  it('is offered to one that came on before it brought a skill, without turning it off', async () => {
    const h = await show(on, plan(['none', 'none']))
    const skill = await part()
    expect(await within(skill).findByText('Your agents do not have it.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Allow/ })).toBeNull()
    fireEvent.click(within(skill).getByRole('button', { name: 'Add to your agents…' }))
    await confirm('Add it')
    await waitFor(() => expect(h.ran).toEqual(['c1']))
    expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.install', extension: 'user:github', root: '', expect: '0123456789abcdef' }])
  })

  it('shows what an update of the extension changed in it, and waits', async () => {
    const h = await show(on, plan(['stale', 'current']))
    const skill = await part()
    expect(await within(skill).findByText(/An update changed it/)).toBeVisible()
    expect(within(skill).getByLabelText('What is different').closest('details')).toHaveAttribute('open')
    expect(h.posted('/app/commands')).toEqual([])
    fireEvent.click(within(skill).getByRole('button', { name: 'Update it…' }))
    await confirm('Update it')
    await waitFor(() => expect(h.posted('/app/commands').at(-1)).toEqual({ kind: 'skills.update', extension: 'user:github', root: '', expect: '0123456789abcdef' }))
  })

  it('leaves a copy that was changed by hand, unless it is told to replace it', async () => {
    const h = await show(on, plan(['changed', 'current']))
    const skill = await part()
    expect(await within(skill).findByText(/changed by hand since \(SKILL\.md\): it stays as it is/)).toBeVisible()
    expect(within(skill).queryByRole('button', { name: 'Update it…' })).toBeNull()
    fireEvent.click(within(skill).getByRole('button', { name: 'Replace what is there…' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('What ~/.claude/skills/forge-github holds now is lost.')
    await confirm('Replace')
    await waitFor(() => expect(h.posted('/app/commands').at(-1)).toMatchObject({ kind: 'skills.install', force: true }))
  })

  it('changes nothing in read-only mode', async () => {
    await show(on, plan(['stale', 'none']), { status: { read_only: true } })
    const skill = await part()
    await within(skill).findByText(/An update changed it/)
    for (const key of within(skill).getAllByRole('button').filter((b) => b.textContent.endsWith('…'))) expect(key).toBeDisabled()
    cleanup()
    await show(brings(), plan(['none', 'none']), { status: { read_only: true } })
    expect(await screen.findByRole('checkbox', { name: /Add its skill/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Allow and turn on' })).toBeDisabled()
  })
})

describe('a skill that an extension brings no more', () => {
  it('is told on its page, and can be taken out', async () => {
    const old = plan(['none', 'none'], { targets: [], skills: [], copies: [{ skill: 'forge-github', folder: CLAUDE, changed: [], brought: false }] })
    const h = await show(extension({ state: 'on' }), old)
    const skill = await screen.findByRole('region', { name: 'Skill for your agents' })
    expect(skill).toHaveTextContent('GitHub brings it no more: ~/.claude/skills/forge-github.')
    fireEvent.click(within(skill).getByRole('button', { name: 'Take it out…' }))
    const key = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' })
    await waitFor(() => expect(key).toBeEnabled())
    fireEvent.click(key)
    await waitFor(() => expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.remove', extension: 'user:github', root: '' }]))
  })

  it('shows nothing where there is none', async () => {
    await show(extension({ state: 'on' }), plan(['none', 'none'], { targets: [], skills: [] }))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.queryByRole('region', { name: 'Skill for your agents' })).toBeNull()
  })
})

describe('an extension that goes', () => {
  const on = brings({ state: 'on' })

  it('asks as it is turned off whether that is for good, and takes the skill along then', async () => {
    const h = await show(on, plan(['current', 'changed']))
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Turn GitHub off, and its skill?' })
    expect(dialog).toHaveTextContent('~/.codex/skills/forge-github was changed by hand, so it stays')
    expect(h.posted('/app/extensions/disable')).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off and take the skill out' }))
    await waitFor(() => expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.remove', extension: 'user:github', root: '' }]))
    expect(h.posted('/app/extensions/disable')).toEqual([{ key: 'user:github', project: '' }])
  })

  it('can be turned off alone, also in the list, and is not asked about where no agent has the skill', async () => {
    const h = await show(on, plan(['current', 'current']), { at: '#/extensions/manage' })
    fireEvent.click(screen.getByRole('button', { name: 'Turn off GitHub' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Only turn off' }))
    await waitFor(() => expect(h.posted('/app/extensions/disable')).toHaveLength(1))
    expect(h.posted('/app/commands')).toEqual([])
    cleanup()
    const bare = await show(on, plan(['none', 'none']))
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(bare.posted('/app/extensions/disable')).toHaveLength(1))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('takes its skill along when it is removed, and tells of one that did not go', async () => {
    const told = vi.spyOn(toast, 'add')
    const remove = async (fails?: string) => {
      const h = await show(on, plan(['current', 'none']), { fails })
      fireEvent.click(screen.getByRole('button', { name: 'Remove…' }))
      const dialog = await screen.findByRole('alertdialog')
      expect(within(dialog).getByRole('button', { name: 'Remove' })).toBeDisabled() // until it is known what goes with it
      await waitFor(() => expect(dialog).toHaveTextContent('Its skill goes from your agents too:~/.claude/skills/forge-github'))
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
      await waitFor(() => expect(h.posted('/app/extensions/remove')).toEqual([{ key: 'user:github' }]))
      expect(h.posted('/app/commands')).toEqual([{ kind: 'skills.remove', extension: 'user:github', root: '' }])
      expect(calls(h).indexOf('/app/commands/c1/run')).toBeLessThan(calls(h).indexOf('/app/extensions/remove'))
      cleanup()
    }
    await remove()
    expect(told).not.toHaveBeenCalled()
    await remove('the folder cannot be written')
    expect(told).toHaveBeenCalledWith(expect.objectContaining({ title: 'The skill of GitHub may still be with your agents', description: expect.stringMatching(/^The folder cannot be written\. forge skills remove --extension github/) }))
  })
})
