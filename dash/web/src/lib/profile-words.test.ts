// A profile in plain words, and what it lacks on a machine.
import { describe, expect, it } from 'vitest'
import { SCAN } from '@/test/models'
import type { Profile, Routing } from './setup'
import { harnessFor, lackOf, listed, profileWords } from './profile-words'

const profile = (routing: Routing): Profile => ({ name: 'p', level: 'builtin', default: false, body: { routing } })
const BALANCED = profile({
  dwarf: { low: ['haiku:xhigh'], medium: ['sonnet:medium'], high: ['opus:high'] },
  qa: { low: ['sonnet:medium'], medium: ['sonnet:high'], high: ['opus:high'] },
  planner: 'sonnet:high',
})

describe('a profile in words', () => {
  it('says who writes, checks and plans, by how hard a task is', () => {
    expect(profileWords(BALANCED)).toEqual({
      writes: 'haiku writes the easy tasks, sonnet the medium ones and opus the hard ones',
      rest: 'sonnet checks the easy and medium tasks and opus the hard ones; sonnet plans',
    })
  })

  it('is short where one model does all of it', () => {
    const one = { dwarf: { any: ['sol:high'] }, qa: { any: ['sol:high'] }, planner: 'sol' }
    expect(profileWords(profile(one))).toEqual({ writes: 'sol does everything: it writes, checks and plans', rest: '' })
    expect(profileWords(profile({ ...one, dwarf: { any: ['luna:high'] } }))).toEqual({ writes: 'luna writes every task', rest: 'sol checks every task and plans' })
    expect(profileWords(profile({ ...one, planner: undefined, final_reviewer: 'opus:max' }))).toEqual({ writes: 'sol writes every task', rest: 'sol checks every task; opus reads the whole run at its end' })
  })

  it('names two models that share the tasks, and an id by its end', () => {
    expect(profileWords(profile({ dwarf: { low: ['sol:low', 'github-copilot/gpt-7-sol:medium:opencode'] } }))).toEqual({ writes: 'sol or gpt-7-sol writes the easy tasks', rest: '' })
  })

  it('has no words for a profile with no models', () => {
    expect(profileWords({ name: 'p', level: 'user', default: false })).toEqual({ writes: '', rest: '' })
  })

  it('joins words as one says them', () => {
    expect([listed([]), listed(['a']), listed(['a', 'b']), listed(['a', 'b', 'c'], 'or')]).toEqual(['', 'a', 'a and b', 'a, b or c'])
  })
})

describe('what a profile lacks here', () => {
  it('is nothing while the machine is not known, or when all of it runs', () => {
    expect(lackOf(BALANCED, null)).toBeNull()
    expect(lackOf(profile({ dwarf: { low: ['opus:high'] }, planner: 'sol:medium:opencode' }), SCAN)).toBeNull()
  })

  it('is its models that do not run, the harnesses forge runs them on, and whether another one here has them', () => {
    expect(lackOf(profile({ dwarf: { low: ['opus:high'], high: ['sol:high'] } }), SCAN)).toEqual({ models: ['sol'], harnesses: ['codex'], elsewhere: true })
    expect(lackOf(profile({ dwarf: { low: ['sol:high'], high: ['gpt-oss:high'] } }), SCAN)).toEqual({ models: ['sol', 'gpt-oss'], harnesses: ['codex', 'antigravity'], elsewhere: false })
  })

  it('knows the one harness that runs a profile alone', () => {
    expect(harnessFor([profile({ dwarf: { low: ['opus:high'] }, planner: 'opus' })], SCAN)).toBe('claude')
    expect(harnessFor([profile({ dwarf: { low: ['opus:high'] }, planner: 'sol' })], SCAN)).toBeUndefined()
    expect(harnessFor([BALANCED], null)).toBeUndefined()
  })
})
