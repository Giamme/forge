// The palette's search: every word typed must match, a name that starts with the query comes first, and
// each group shows a few results while total counts them all.
import { describe, expect, it } from 'vitest'
import { rank, search, SHOWN, type PaletteItem } from './palette-search'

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
    expect(rank(item('Commands', 'Close the panel'), 'pan')).toBe(1)
    expect(rank(item('Runs', 'Webhook retries with backoff'), 'tries')).toBe(2)
  })

  it('puts the group with the best match first once something is typed, else board 19 order', () => {
    const items = [
      item('Runs', 'Webhook retries with backoff'),
      item('Commands', 'Retry a task'),
      item('Tasks', 'retry-backoff'),
      item('Panels and layouts', 'Open the Worktrees panel'),
    ]
    expect(search(items, '').sections.map((s) => s.value)).toEqual(['Tasks', 'Commands', 'Runs', 'Panels and layouts'])
    const typed = search(items, 'retr')
    expect(typed.total).toBe(3)
    expect(typed.sections.map((s) => s.value)).toEqual(['Tasks', 'Commands', 'Runs'])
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
