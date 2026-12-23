import { describe, expect, it } from 'vitest'
import { askGroups, commandsOf, shortLine, talksOf, toolsOf } from './extension-asks'
import { cardLines } from './extension-card'
import type { Asks } from './extensions'

const ASKS: Asks = {
  permissions: { runs: true, notify: true, programs: ['gh'], hosts: ['api.github.com'], folders: ['docs'] },
  actions: {
    view: { title: 'View a pull request', run: ['gh', 'pr', 'view', '{number}'] },
    close: { title: 'Close it', run: ['gh', 'pr', 'close', '{number}'], changes: true },
    drop: { title: 'Delete the branch', run: ['gh', 'api', '-X', 'DELETE', '{ref}'], changes: true, destructive: true },
  },
  on: [{ event: 'run.ended', when: { outcome: 'finished' }, act: 'close', title: 'Close the pull request' }],
  tools: { look: { action: 'view', description: 'x' }, close: { action: 'close', description: 'y' }, draw: { handler: 'page', changes: 'document', title: 'Draw', description: 'z' } },
  chats: [{ id: 'help', title: 'Help', agent: 'helper' }],
  pieces: [{ id: 'k', slot: 'run.header', kind: 'key', title: 'Open' }],
  local: ['ollama', 'ollama-two'].map((id, i) => ({
    id,
    title: id,
    port: 11434 + i,
    probe: { path: '/', has: 'version' },
    calls: [{ method: 'POST', path: '/chat' }, { method: 'POST', path: '/pull', title: 'Fetch a model', changes: true }].slice(0, 2 - i),
  })),
}

const lines = cardLines(ASKS, { gh: '/usr/bin/gh' })

describe('what an extension asks for, sorted', () => {
  it('puts every line of the card under one heading, and leaves none out', () => {
    const groups = askGroups(lines)
    expect(groups.map((g) => g.title)).toEqual(['Sees and does in Forge', 'Runs programs', 'Talks to programs on this computer', 'Network and files', 'Does on its own', 'With your AI', 'Adds to the app'])
    expect(groups.flatMap((g) => g.lines.map((l) => l.key)).sort()).toEqual(lines.map((l) => l.key).sort())
  })

  it('splits the commands of a program into those that ask first and those that only read', () => {
    const { programs, changes, reads } = commandsOf(lines)
    expect(programs.map((l) => l.code)).toEqual(['/usr/bin/gh'])
    expect(changes.map((l) => [l.title, l.tone])).toEqual([
      ['Close it', 'changes'],
      ['Delete the branch', 'destructive'],
    ])
    expect(reads.map((l) => l.title)).toEqual(['View a pull request'])
  })

  it('sorts the calls to each program of this computer by whether they ask first', () => {
    expect(talksOf(lines).map(({ program, changes, others }) => [program.title, changes.map((l) => l.title), others.map((l) => l.code)])).toEqual([
      ['ollama', ['Fetch a model'], ['POST /chat']],
      ['ollama-two', [], ['POST /chat']],
    ])
  })

  it('names the program of a line once its full path is told, and leaves any other line as it is', () => {
    const { programs } = commandsOf(lines)
    expect(shortLine('/usr/bin/gh pr view {number}', programs)).toBe('gh pr view {number}')
    expect(shortLine('/usr/bin/ghost pr view', programs)).toBe('/usr/bin/ghost pr view')
    expect(shortLine("'/opt/my tools/gh' pr view", programs)).toBe("'/opt/my tools/gh' pr view")
  })

  it('says of a trigger which command it runs, and of a tool what a call of it does', () => {
    const groups = askGroups(lines)
    const [trigger] = groups.find((g) => g.id === 'events')!.lines
    expect([trigger.text, trigger.code]).toEqual(['When a run ends, if its outcome is finished: Close the pull request', 'gh pr close {number}'])
    const { asks, own, reads } = toolsOf(lines)
    expect([asks, own, reads].map((tools) => tools.map((l) => l.title))).toEqual([['Close it'], ['Draw'], ['View a pull request']])
  })
})
