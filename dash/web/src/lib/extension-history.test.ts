import { describe, expect, it } from 'vitest'
import type { CommandEntry } from './commands'
import { historyOf } from './extension-history'
import type { Extension, FiredRecord } from './extensions'

const E: Extension = { key: 'built-in:github', id: 'github', name: 'GitHub', source: 'built-in', trust: 'built-in', state: 'on', hash: 'h', problems: [] }
const command = (over: Partial<CommandEntry>): CommandEntry => ({ at: 1, id: 'c1', kind: 'extension.act', line: 'gh pr ready 9', state: 'done', exit: 0, ms: 12, extension: 'github', ...over })
const fired = (over: Partial<FiredRecord>): FiredRecord => ({ at: 1, event: 'run.ended', seq: 12, trigger: 0, title: 'Open a pull request', outcome: 'ran', ...over })

describe('what an extension did', () => {
  it('is one list of its commands, the calls of its tools and its triggers, newest first', () => {
    const did = historyOf(
      { ...E, fired: [fired({ at: 40, seq: 13, outcome: 'missed', detail: 'the event was 12m0s old' })] },
      [command({ at: 10 }), command({ id: 'c2', at: 30, tool: 'github__view', line: 'gh pr view 9' }), command({ id: 'c3', at: 50, extension: 'ci' })],
      [{ at: 20, tool: 'draw', title: 'Draw', by: 'Claude Code', millis: 900, problem: 'there is no picture there' }],
    )
    expect(did.map((d) => [d.at, d.kind, d.by, d.word])).toEqual([
      [40, 'trigger', 'run.ended #13', 'missed'],
      [30, 'tool', 'your AI', 'done'],
      [20, 'tool', 'Claude Code', 'failed'],
      [10, 'command', 'you', 'done'],
    ])
    expect(did[2].detail).toBe('there is no picture there')
  })

  it('tells a trigger that ran its command once, with the trigger’s words and the command’s line', () => {
    const did = historyOf({ ...E, fired: [fired({ at: 5 })] }, [command({ at: 6, trigger: 'run.ended #12', line: 'gh pr create --head fix/login', state: 'failed', exit: 1 })], [])
    expect(did).toHaveLength(1)
    expect(did[0]).toMatchObject({ kind: 'trigger', title: 'Open a pull request', line: 'gh pr create --head fix/login', word: 'failed, exit 1', by: 'run.ended #12' })
  })
})
