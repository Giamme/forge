// A new profile from the models found: what can be picked, how a pick is named, and the body saved.
import { describe, expect, it } from 'vitest'
import { SCAN } from '@/test/models'
import { bodyOf, choicesOf, copyName, draftFrom, effortsOf, problemOf, specOf, startEffort, usableHere, withEffort } from './profile-draft'
import type { Profile } from './setup'

const BALANCED: Profile = {
  name: 'balanced',
  level: 'builtin',
  default: true,
  body: { source: '#86', routing: { dwarf: { any: ['sonnet:high'], low: ['haiku:xhigh'] }, qa: { high: ['opus:high'] }, planner: 'sonnet:high', escalate_after: 2 }, policy: { retry_failed: 2 } },
}

describe('a new profile', () => {
  it('offers the models that run here, and names each as forge reads it', () => {
    const choices = choicesOf(SCAN)
    // by family, the newest version first; what does not run here, or its harness did not list, is left out
    expect(choices.map((c) => c.key)).toEqual(['claude-opus-5-5@claude', 'github-copilot/gpt-7-sol@opencode', 'github-copilot/gpt-6.2-sol@opencode', 'ollama/llama4@opencode'])
    expect(choices.map((c) => c.older)).toEqual([false, false, true, false])
    expect(specOf(choices[0], 'high')).toBe('opus:high')
    expect(specOf(choices[1], 'high')).toBe('github-copilot/gpt-7-sol:high:opencode')
    expect(specOf(choices[2], 'high')).toBe('sol:high:opencode')
    expect(specOf(choices[3], '')).toBe('ollama/llama4:medium:opencode')
  })

  it('reads a forge without the catalogue from its registry models', () => {
    const choices = choicesOf({ ...SCAN, catalog: undefined })
    expect(choices.map((c) => c.key)).toEqual(['opus', 'sol', 'ollama/llama4'])
    expect(specOf(choices[1], 'high')).toBe('sol:high:opencode')
  })

  it('knows which specs run here', () => {
    expect(usableHere('opus:high', SCAN)).toBe(true)
    expect(usableHere('sol:high', SCAN)).toBe(true) // on opencode
    expect(usableHere('sol:high:codex', SCAN)).toBe(false)
    expect(usableHere('gpt-oss', SCAN)).toBe(false)
    expect(usableHere('x/y:medium:opencode', SCAN)).toBe(true)
    expect(usableHere('github-copilot/gpt-7-sol:high:opencode', SCAN)).toBe(true)
    expect(usableHere('terra:medium:opencode', SCAN)).toBe(true) // opencode is here, though it did not list terra
    expect(usableHere('anything', null)).toBe(true)
  })

  it('knows the efforts of a model here, and names it at another', () => {
    const choices = choicesOf(SCAN)
    expect(effortsOf('opus:high', choices)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(effortsOf('gpt-oss:high', choices)).toEqual([]) // not here
    expect(startEffort(choices[0])).toBe('medium')
    expect(startEffort({ ...choices[0], efforts: ['high', 'max'] })).toBe('max')
    expect(withEffort('opus', 'low')).toBe('opus:low')
    expect(withEffort('sol:medium:opencode', 'high')).toBe('sol:high:opencode')
  })

  it('shows the models for any difficulty where a profile names none', () => {
    expect(draftFrom(BALANCED).dwarf).toEqual({ low: ['haiku:xhigh'], medium: ['sonnet:high'], high: ['sonnet:high'] })
    expect(draftFrom(BALANCED).qa).toEqual({ low: [], medium: [], high: ['opus:high'] })
  })

  it('keeps what the profile it starts from has besides what it sets', () => {
    const base = { ...BALANCED, body: { ...BALANCED.body, gates: { drift: 'shadow' }, policy: { retry_failed: 2, timeout: 900 } } }
    const draft = { ...draftFrom(base, 'mine'), planner: 'opus:high', final: 'opus:max', blocks: 'P1', stronger: '0', retries: '' }
    draft.dwarf.low = ['sol:low:opencode']
    draft.qa.high = []
    expect(bodyOf(draft, base)).toEqual({
      routing: { dwarf: { low: ['sol:low:opencode'], medium: ['sonnet:high'], high: ['sonnet:high'] }, planner: 'opus:high', final_reviewer: 'opus:max', escalate_after: 0 },
      policy: { timeout: 900, qa_threshold: 'P1' },
      gates: { drift: 'shadow' },
    })
    expect(bodyOf({ ...draftFrom(null, 'mine'), dwarf: draft.dwarf }, null)).toEqual({ routing: { dwarf: draft.dwarf } })
  })

  it('finds a free name for a copy', () => {
    expect(copyName('balanced', ['balanced', 'lite'])).toBe('balanced-2')
    expect(copyName('mine-2', ['mine', 'mine-2'])).toBe('mine-3')
  })

  it('says what is missing before it can be saved', () => {
    const empty = draftFrom(null)
    expect(problemOf(empty, [])).toBe('Name it first.')
    expect(problemOf({ ...empty, name: '-x' }, [])).toMatch(/starts with a letter/)
    expect(problemOf({ ...empty, name: 'lite' }, ['lite'])).toBe('A profile is already called lite.')
    expect(problemOf({ ...empty, name: 'mine' }, [])).toBe('Pick at least one implementer.')
    expect(problemOf(draftFrom(BALANCED, 'mine'), ['balanced'])).toBeNull()
  })
})
