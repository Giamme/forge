// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { applyOps, PatchError, share, type Op } from './patch'

function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(frozen)
    Object.freeze(value)
  }
  return value
}

describe('applyOps', () => {
  // The app's Go side makes these patches (internal/live/testdata/patches.json): applying each to its
  // first answer gives the second.
  const cases = JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../internal/live/testdata/patches.json', import.meta.url)), 'utf8'),
  ) as { name: string; a: unknown; b: unknown; ops: Op[] | null }[]
  it.each(cases.map((c) => [c.name, c] as const))('agrees with the app: %s', (_, c) => {
    expect(applyOps(frozen(structuredClone(c.a)), c.ops ?? [])).toEqual(c.b)
  })

  it('adds, removes and replaces without changing what it was given', () => {
    const before = frozen({ list: [1, 2, 3], keep: { deep: [1] }, gone: true })
    const after = applyOps(before, [
      { op: 'add', path: '/list/1', value: 9 },
      { op: 'add', path: '/list/-', value: 4 },
      { op: 'remove', path: '/list/0' },
      { op: 'remove', path: '/gone' },
    ])
    expect(after).toEqual({ list: [9, 2, 3, 4], keep: { deep: [1] } })
    expect(before).toEqual({ list: [1, 2, 3], keep: { deep: [1] }, gone: true })
    expect(after.keep).toBe(before.keep)
  })

  it('keeps the identity of every part that did not change', () => {
    const before = frozen({
      key: 'k1',
      tasks: [
        { id: 'a', status: 'RUNNING', trail: [{ at: 1 }] },
        { id: 'b', status: 'PENDING', trail: [{ at: 2 }] },
      ],
      waves: [['a'], ['b']],
    })
    const after = applyOps(before, [
      { op: 'replace', path: '/tasks/0/status', value: 'MERGED' },
      { op: 'replace', path: '/tasks/0/trail', value: [{ at: 1 }] },
    ])
    expect(after.tasks[0].status).toBe('MERGED')
    expect(after.tasks[0].trail).toBe(before.tasks[0].trail) // replaced by an equal value: kept
    expect(after.tasks[1]).toBe(before.tasks[1])
    expect(after.waves).toBe(before.waves)
    expect(after.tasks).not.toBe(before.tasks)
  })

  it('reads escaped keys', () => {
    expect(applyOps({ 'a/b': { 'c~d': 1 } }, [{ op: 'replace', path: '/a~1b/c~0d', value: 2 }])).toEqual({ 'a/b': { 'c~d': 2 } })
  })

  it('refuses a patch that does not fit', () => {
    const value = frozen({ list: [1], obj: { a: 1 }, n: 1 })
    const bad: Op[][] = [
      [{ op: 'replace', path: '/missing', value: 1 }],
      [{ op: 'remove', path: '/list/1' }],
      [{ op: 'replace', path: '/list/01', value: 1 }],
      [{ op: 'add', path: '/list/2', value: 1 }],
      [{ op: 'replace', path: '/n/x', value: 1 }],
      [{ op: 'replace', path: 'list', value: 1 }],
      [{ op: 'remove', path: '' }],
    ]
    for (const ops of bad) expect(() => applyOps(value, ops), JSON.stringify(ops)).toThrow(PatchError)
  })
})

describe('share', () => {
  it('returns the old answer when the new one is equal', () => {
    const old = { runs: [{ key: 'a', n: 1 }], at: null }
    expect(share(old, structuredClone(old))).toBe(old)
  })

  it('matches runs by key and tasks by id, so a new one on top leaves the others alone', () => {
    const old = { runs: [{ key: 'a', n: 1 }, { key: 'b', n: 2 }], tasks: [{ id: 't1' }, { id: 't2' }] }
    const next = share(old, {
      runs: [{ key: 'c', n: 0 }, { key: 'a', n: 1 }, { key: 'b', n: 3 }],
      tasks: [{ id: 't2' }, { id: 't1' }],
    })
    expect(next.runs[1]).toBe(old.runs[0])
    expect(next.runs[2]).not.toBe(old.runs[1])
    expect(next.runs[2]).toEqual({ key: 'b', n: 3 })
    expect(next.tasks[0]).toBe(old.tasks[1])
    expect(next.tasks).not.toBe(old.tasks) // the order changed
  })

  it('falls back to positions when items have no key, or the same key twice', () => {
    const old = [{ v: 1 }, { v: 2 }]
    const next = share(old, [{ v: 1 }, { v: 3 }])
    expect(next[0]).toBe(old[0])
    const twice = [{ key: 'a', v: 1 }, { key: 'a', v: 2 }]
    expect(share(twice, [{ key: 'a', v: 1 }, { key: 'a', v: 2 }])).toBe(twice)
  })

  it('tells a key that went from one with the value undefined', () => {
    const old: Record<string, unknown> = { a: 1, b: 2 }
    expect(share(old, { a: 1, c: 2 })).toEqual({ a: 1, c: 2 })
  })
})
