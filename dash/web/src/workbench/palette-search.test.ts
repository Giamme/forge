// The palette's search: every word typed must match, a name that starts with the query comes first, and
// each group shows a few results while total counts them all.
import { describe, expect, it } from 'vitest'
import { addressIn, clashes, distinct, isGoal, rank, search, SHOWN, type PaletteItem } from './palette-search'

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

  it('takes one or two letters at the start of a word only, or as the first letters of a name', () => {
    const payouts = item('Runs', 'Reconcile payouts against the bank statement')
    expect(rank(payouts, 'ci')).toBeNull()
    expect(rank(payouts, 'ba')).toBe(1)
    expect(rank(payouts, 'conci')).toBe(2)
    expect(rank(item('Go to', 'CI runs'), 'ci')).toBe(0)
    expect(rank(item('Go to', 'New run'), 'nr')).toBe(2)
    expect(rank(item('Go to', 'New run'), 'n')).toBe(0)
  })

  it('puts a name that holds every word typed before one that does not', () => {
    const named = item('Tasks', 'login-redirect')
    const other = item('Tasks', 'login', 'Login and refresh routes', 'redirect')
    expect(rank(named, 'redirect login')).toBe(2)
    expect(rank(other, 'redirect login')).toBe(3)
  })

  it('finds a tab by its own name, not by the run it is a tab of', () => {
    const tab = { ...item('Go to', 'Verification', 'Fix the login redirect'), byName: true }
    expect(rank(tab, 'login')).toBeNull()
    expect(rank(tab, 'verif')).toBe(0)
    expect(rank(tab, 'login verification')).toBe(3)
  })

  it('takes a sentence as a goal, not a word or an address', () => {
    expect(isGoal('fix the login redirect')).toBe(true)
    expect(isGoal('  login redirect ')).toBe(false)
    expect(isGoal('/a path of words')).toBe(false)
    expect(isGoal('#/runs/k2 and more')).toBe(false)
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

  it('says what tells two places apart once', () => {
    const ci = { ...at('Go to', 'Runs', '#/extensions/ci/runs', 'CI'), meta: 'CI' }
    const mine = { ...at('Go to', 'Runs', '#/projects/p1/runs', 'this project'), meta: 'payments-api' }
    expect(distinct([at('Go to', 'Runs', '#/runs'), ci, mine]).map((i) => [i.title, i.meta])).toEqual([
      ['Runs', undefined],
      ['Runs · CI', undefined],
      ['Runs · this project', 'payments-api'],
    ])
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
    expect(rank(run, 'http://127.0.0.1:8790/#/runs/k2')).toBe(0) // a link to the app
    expect(addressIn('http://127.0.0.1:8790/#/runs/k2/changes?task=T1')).toBe('#/runs/k2/changes?task=T1')
    expect(addressIn('/library/skills')).toBe('#/library/skills')
    expect(addressIn('https://example.com/runs')).toBeNull()
    expect(addressIn('runs')).toBeNull()
  })
})
