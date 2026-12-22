// The palette's search: every word typed must match, a name that starts with the query comes first, and
// each group shows a few results while total counts them all.
import { describe, expect, it } from 'vitest'
import { clashes, distinct, rank, search, SHOWN, type PaletteItem } from './palette-search'

const item = (group: PaletteItem['group'], title: string, meta?: string, words?: string): PaletteItem => ({
  id: `${group}:${title}`,
  group,
  title,
  meta,
  words,
  act: () => {},
})

describe('the palette search', () => {
  it('matches every word typed, in the name, the meta or the extra words', () => {
    const retry = item('Tasks', 'retry-backoff', 'Parallel uploads in the asset sync', 'payments-api')
    expect(rank(retry, 'retr')).toBe(0)
    expect(rank(retry, 'backoff')).toBe(1)
    expect(rank(retry, 'uploads payments')).toBe(3)
    expect(rank(retry, 'uploads nothing')).toBeNull()
    expect(rank(retry, '')).toBe(3)
    expect(rank(item('Do', 'Close the panel'), 'pan')).toBe(1)
    expect(rank(item('Runs', 'Webhook retries with backoff'), 'tries')).toBe(2)
  })

  it('puts the group with the best match first once something is typed, else places, commands, items', () => {
    const items = [
      item('Runs', 'Webhook retries with backoff'),
      item('Do', 'Retry a task'),
      item('Tasks', 'retry-backoff'),
      item('Go to', 'Worktrees'),
    ]
    expect(search(items, '').sections.map((s) => s.value)).toEqual(['Go to', 'Do', 'Runs', 'Tasks'])
    const typed = search(items, 'retr')
    expect(typed.total).toBe(3)
    expect(typed.sections.map((s) => s.value)).toEqual(['Do', 'Tasks', 'Runs']) // a tie goes to the earlier group
    expect(search(items, 'zzz')).toEqual({ sections: [], total: 0 })
  })

  it('shows a few results a group, the best first, and counts them all', () => {
    const runs = Array.from({ length: 20 }, (_, n) => item('Runs', `Run ${n} of the payments work`))
    runs.push(item('Runs', 'payments: the last one'))
    expect(search(runs, '').sections[0].items).toHaveLength(SHOWN.idle)
    const found = search(runs, 'payments')
    expect(found.total).toBe(21)
    expect(found.sections[0].items).toHaveLength(SHOWN.typed)
    expect(found.sections[0].items[0].title).toBe('payments: the last one')
  })
})

describe('one name, one destination', () => {
  const at = (group: PaletteItem['group'], title: string, address?: string, qualifier?: string): PaletteItem => ({
    id: `${group}:${title}:${address}`,
    group,
    title,
    address,
    qualifier,
    act: () => {},
  })

  it('tells same-named places apart by their qualifier, then by their address', () => {
    const items = distinct([
      at('Go to', 'Terminals', '#/terminals'),
      at('Go to', 'Terminals', '#/settings/terminals', 'Settings'),
      at('Go to', 'Runs', '#/runs'),
      at('Go to', 'Runs', '#/extensions/ci/runs', 'CI'),
      at('Tasks', 'T1', '#/runs/a/tasks?task=T1', 'login'),
      at('Tasks', 'T1', '#/runs/b/tasks?task=T1', 'login'),
      at('Do', 'Reset Home'),
      at('Do', 'Reset Home'),
    ])
    expect(items.map((i) => i.title)).toEqual([
      'Terminals',
      'Terminals · Settings',
      'Runs',
      'Runs · CI',
      'T1 · login · #/runs/a/tasks?task=T1',
      'T1 · login · #/runs/b/tasks?task=T1',
      'Reset Home',
      'Reset Home',
    ])
    expect(clashes(items)).toEqual([])
  })

  it('keeps one result an address, the first', () => {
    const items = distinct([at('Go to', 'Home', '#/home'), at('Go to', 'Home · recent', '#/home'), at('Go to', 'Runs', '#/runs')])
    expect(items.map((i) => i.title)).toEqual(['Home', 'Runs'])
  })

  it('finds the results at an address typed or pasted', () => {
    const run = at('Runs', 'Webhook retries', '#/runs/k2')
    expect(rank(run, '#/runs/k2')).toBe(0)
    expect(rank(run, '/runs/')).toBe(1)
    expect(rank(run, '#/library')).toBeNull()
    expect(rank(at('Do', 'Go dark'), '#/runs')).toBeNull()
  })
})
