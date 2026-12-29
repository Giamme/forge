// A profile in plain words, and what it lacks on a machine.
import { describe, expect, it } from 'vitest'
import { SCAN } from '@/test/models'
import type { Profile, Routing } from './setup'
import { harnessFor, lackOf, profileWords, standingOf } from './profile-words'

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

  it('says when the reviewer repairs what it finds', () => {
    const body = { routing: { qa: { any: ['sonnet:low'] }, planner: 'sonnet:high' }, policy: { review_fixes: true } }
    expect(profileWords({ name: 'p', level: 'builtin', default: false, body }).rest).toBe('sonnet checks every task and plans; the reviewer repairs small findings itself')
    expect(profileWords({ name: 'p', level: 'user', default: false, body: { ...body, policy: { review_fixes: false } } }).rest).toBe('sonnet checks every task and plans')
  })

  it('names two models that share the tasks, and an id by its end', () => {
    expect(profileWords(profile({ dwarf: { low: ['sol:low', 'github-copilot/gpt-7-sol:medium:opencode'] } }))).toEqual({ writes: 'sol or gpt-7-sol writes the easy tasks', rest: '' })
  })

  it('has no words for a profile with no models', () => {
    expect(profileWords({ name: 'p', level: 'user', default: false })).toEqual({ writes: '', rest: '' })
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

describe('what a run goes by', () => {
  const all = [{ name: 'mine' }, { name: 'odd', problems: ['routing: not an object'] }, { name: 'lite', problems: [] }]
  it('is the default, or what the run names', () => {
    expect(standingOf('mine', all)).toEqual({ text: 'Every run uses mine unless it names another.', stops: false })
    expect(standingOf('lite', all).stops).toBe(false)
    for (const none of [null, undefined, '']) expect(standingOf(none, all)).toEqual({ text: 'No default profile: each run names its models.', stops: false })
  })
  it('is nothing when the default is not here or forge cannot use it: the run stops', () => {
    expect(standingOf('gone', all)).toEqual({ text: 'The default profile, gone, is not here. Until another is, a run that names none stops.', stops: true })
    expect(standingOf('odd', all)).toEqual({ text: 'forge cannot use the default profile, odd. Until it is mended, a run that names none stops.', stops: true })
  })
})
