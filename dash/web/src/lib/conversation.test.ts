import { describe, expect, it } from 'vitest'
import { clock, convoModel, costWords, folds, patchCounts, relPath, sameEvent, shownOf, tokenWords, unmarked } from './conversation'
import type { Transcript } from './forge'

const transcript = (events: Transcript['events']): Transcript => ({
  execution: 'dwarf-1',
  role: 'dwarf',
  state: 'done',
  attempt: 1,
  spec: null,
  harness: 'codex',
  source: 'log',
  events,
  truncated: false,
  warnings: [],
})

describe('conversation', () => {
  it('marks the message a final answer repeats, the errors, and the first time', () => {
    const model = convoModel(
      transcript([
        { kind: 'text', text: 'Reading prompt from stdin...', stream: 'stderr' },
        { kind: 'message', text: 'Looking.', t: 100 },
        { kind: 'command', command: 'pytest', exit: 1, error: true, t: 102 },
        { kind: 'error', text: 'the turn failed' },
        { kind: 'gap', count: 40 },
        { kind: 'message', text: 'Done.' },
        { kind: 'result', text: 'Done.', same: true },
        { kind: 'wat', text: 'a kind forge-ui added later' },
      ]),
    )
    expect(model.kinds).toEqual(['text', 'message', 'command', 'error', 'gap', 'message', 'result', 'text'])
    expect(model.errors).toEqual([2, 3])
    expect(model.final).toBe(5)
    expect(model.t0).toBe(100)
    expect(model.total).toBe(7)
  })

  it('keeps the kinds a filter names and the events a search finds', () => {
    const model = convoModel(
      transcript([
        { kind: 'message', text: 'Running the Tests.' },
        { kind: 'command', command: 'pytest -q', output: '3 passed' },
        { kind: 'edit', files: ['/w/src/app.py'] },
        { kind: 'gap', count: 3 },
        { kind: 'error', text: 'boom' },
      ]),
    )
    expect(shownOf(model, 'ran', '').shown).toEqual([false, true, false, false, true])
    expect(shownOf(model, 'said', '')).toEqual({ shown: [true, false, false, false, true], count: 2 })
    expect(shownOf(model, 'changed', '').count).toBe(1)
    expect(shownOf(model, 'all', 'TESTS').shown).toEqual([true, false, false, false, false])
    expect(shownOf(model, 'all', 'app.py').shown).toEqual([false, false, true, false, false])
    expect(shownOf(model, 'all', '').count).toBe(4)
  })

  it('names paths from the worktree, counts patches, folds long outputs, and words times and tokens', () => {
    expect(relPath('/w/tree/src/a.py', '/w/tree/', '/repo')).toBe('src/a.py')
    expect(relPath('/repo/src/a.py', null, '/repo')).toBe('src/a.py')
    expect(relPath('/elsewhere/a.py', '/w/tree')).toBe('/elsewhere/a.py')
    expect(relPath('/src/api/codes.py', ['/src/web', 'web'], ['/src/api/', 'api'])).toBe('api/codes.py')
    expect(patchCounts('-a\n+b\n+c\n…\n-d')).toEqual({ add: 2, del: 2 })
    expect(folds('a\n'.repeat(14))).toBe(true)
    expect(folds('a\n'.repeat(13))).toBe(false)
    expect(folds('x'.repeat(1600))).toBe(true)
    expect(clock(3.4)).toBe('+0:03')
    expect(clock(125)).toBe('+2:05')
    expect(clock(3725)).toBe('+1:02:05')
    expect(tokenWords({ input: 1200, cached: 0, output: 300 })).toBe('1,200 in · 300 out')
    expect(tokenWords(null)).toBeNull()
    expect(costWords(0.4521)).toBe('$0.452')
    expect(costWords(12.5)).toBe('$12.50')
    expect(costWords(null)).toBeNull()
  })

  it('peeks at a line of Markdown without its marks', () => {
    expect(unmarked('## **Looking** at `notes.py`')).toBe('Looking at notes.py')
    expect(unmarked('- 2 * 3 * 4 in tests/__init__.py')).toBe('2 * 3 * 4 in tests/__init__.py')
  })

  it('tells two answers of the same event apart from a changed one', () => {
    expect(sameEvent({ kind: 'command', command: 'ls', files: ['a'] }, { kind: 'command', command: 'ls', files: ['a'] })).toBe(true)
    expect(sameEvent({ kind: 'command', command: 'ls', running: true }, { kind: 'command', command: 'ls', exit: 0 })).toBe(false)
    expect(sameEvent({ kind: 'command', output: 'a' }, { kind: 'command', output: 'ab' })).toBe(false)
  })
})
