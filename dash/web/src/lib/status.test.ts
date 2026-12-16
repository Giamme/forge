// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runSummary } from '@/test/runs'
import { look, runState, STATUS, stripOf, taskLook } from './status'

// forge-ui's own vocabulary: its run model's sets, and the words its reader writes.
function forgeUiWords(): string[] {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
  const model = read('../../../../ui/forge_ui/static/runmodel.js')
  const reader = read('../../../../ui/forge_ui/reader.py')
  const words = new Set<string>()
  for (const name of ['DONE', 'BAD', 'WAITING']) {
    const set = model.match(new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`))
    expect(set, `runmodel.js has no ${name} set`).not.toBeNull()
    for (const word of set![1].matchAll(/'([A-Z_]+)'/g)) words.add(word[1])
  }
  for (const word of model.matchAll(/SENT_BACK = new Map\(\[([\s\S]*?)\]\)\);/g)) {
    for (const w of word[1].matchAll(/\['([A-Z_]+)'/g)) words.add(w[1])
  }
  for (const name of ['_STOPPED = \\(', '_WAITING_STATUS = frozenset\\(\\(']) {
    const tuple = reader.match(new RegExp(`${name}([^)]*)\\)`))
    expect(tuple, `reader.py has no ${name}`).not.toBeNull()
    for (const word of tuple![1].matchAll(/'([A-Z_]+)'/g)) words.add(word[1])
  }
  for (const word of reader.matchAll(/'(PENDING|RUNNING|MERGED)'/g)) words.add(word[1])
  return [...words]
}

describe('status words', () => {
  it('give every status forge-ui knows a lamp and a word', () => {
    const words = forgeUiWords()
    expect(words).toEqual(expect.arrayContaining(['MERGED', 'FAIL', 'NEEDS_INPUT', 'PENDING', 'RUNNING', 'BOUNCED']))
    for (const word of words) {
      expect(STATUS[word], word).toBeDefined()
      expect(STATUS[word].word.length, word).toBeGreaterThan(0)
    }
  })

  it('keep an unknown word readable, and say accepted once merged', () => {
    expect(look('NEW_THING')).toEqual({ lamp: 'off', word: 'new thing' })
    expect(look(null)).toEqual(STATUS.PENDING)
    expect(taskLook({ status: 'MERGED', accepted: true })).toEqual(STATUS.ACCEPTED)
    expect(taskLook({ status: 'FAIL', accepted: true })).toEqual(STATUS.FAIL)
  })

  it('name a run by what it most needs', () => {
    const state = (counts: Record<string, number>, verification_status: string | null = null) =>
      runState(runSummary({ counts, task_count: Object.values(counts).reduce((a, b) => a + b, 0), verification_status }))
    expect(state({ RUNNING: 1, NEEDS_INPUT: 1 })).toBe('running')
    expect(state({ MERGED: 3 }, 'RUNNING')).toBe('running')
    expect(state({ MERGED: 1, NEEDS_DECISION: 1 })).toBe('needs-you')
    expect(state({ PENDING: 4 })).toBe('planned')
    expect(state({})).toBe('planned')
    expect(state({ MERGED: 1, FAIL: 1 })).toBe('failed')
    expect(state({ MERGED: 2, NOCHANGES: 1 })).toBe('finished')
    expect(state({ MERGED: 1, INTERRUPTED: 1 })).toBe('stopped')
    expect(state({ MERGED: 1, PENDING: 1 })).toBe('stopped')
    expect(stripOf(runSummary())).toEqual(['green', 'amber'])
  })
})
