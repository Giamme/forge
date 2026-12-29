// What a command printed for a person, apart from what it answered the app.
import { describe, expect, it } from 'vitest'
import { wordsOf, type OutputSegment } from './commands'

const out = (text: string): OutputSegment => ({ stream: 'out', text })
const err = (text: string): OutputSegment => ({ stream: 'err', text })
const step = (text: string): OutputSegment => ({ stream: 'step', text })

const words = (...output: OutputSegment[]) => wordsOf({ output })

describe('wordsOf', () => {
  it('keeps what is words', () => {
    const said = [out('==> Upgrading codex\n'), err('[1/3] fetching\n'), out('[2/3] {name} is there\n[done]\n{ok}\n')]
    expect(words(...said)).toEqual(said)
    expect(words()).toEqual([])
    expect(words(out('\n'))).toEqual([])
  })

  it('leaves out an answer in JSON from where it begins, also while it is still on its way', () => {
    for (const answer of ['{"a": 1}', '{\n  "a": 1\n}\n', '{', '{\n', '{}\n', '[]', '[\n  {\n    "a": 1\n  }\n]\n', '["a"]', '  {"a": 1}']) {
      expect(words(out(answer)), answer).toEqual([])
      expect(words(out(`the run took it\n${answer}`)), answer).toEqual([out('the run took it\n')])
    }
    expect(words(out('{'), err('note\n'), out('\n  "a": 1\n}'))).toEqual([err('note\n')])
    expect(words(out('took it\n{'), out('"a": 1}'))).toEqual([out('took it\n')])
  })

  it('names a step only when it says something', () => {
    expect(words(out('{"a": 1}'), step('forge handoff resume'), out('nothing was started\n'), step('forge doctor'))).toEqual([
      step('forge handoff resume'),
      out('nothing was started\n'),
    ])
  })
})
