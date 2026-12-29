import { describe, expect, it } from 'vitest'
import { groupReview, inGroups } from './plan-groups'

const of = (...ids: string[]) => ids.map((id) => ({ id }))
const group = (id: string, members: string[] | null, title: string | null = null) => ({ id, members, title, goal: null, review: 'task' })

describe('inGroups', () => {
  it('puts the tasks in the groups of their plan, and those in none of them last', () => {
    const groups = inGroups(of('cart', 'docs', 'prices', 'orders'), [group('base', ['prices', 'cart'], 'What a cart is made of'), group('orders-all', ['orders', 'gone'])])
    expect(groups?.map(({ id, title, tasks }) => [id, title, tasks.map((t) => t.id)])).toEqual([
      ['base', 'What a cart is made of', ['cart', 'prices']],
      ['orders-all', 'orders-all', ['orders']],
      ['', 'The other tasks', ['docs']],
    ])
  })

  it('is nothing where it would tell nothing apart', () => {
    expect(inGroups(of('a', 'b'), undefined)).toBeNull()
    expect(inGroups(of('a', 'b'), [])).toBeNull()
    expect(inGroups(of('a', 'b'), [group('all', ['a', 'b'])])).toBeNull()
    expect(inGroups(of('a', 'b'), [group('none', null)])).toBeNull()
  })
})

describe('groupReview', () => {
  it('says how the one review of a group stands, while somebody has to know', () => {
    const reviewed = (status: string, merged = false) => groupReview({ ...group('w1', ['a', 'b']), review: 'group', status, merged })?.word
    expect(reviewed('REVIEWING')).toBe('in review')
    expect(reviewed('NEEDS_DECISION')).toBe('needs your decision')
    expect(reviewed('PASS')).toBeUndefined()
    expect(reviewed('ERROR', true)).toBeUndefined()
    expect(groupReview({ ...group('w1', ['a']), status: 'ERROR' })).toBeNull() // its tasks are reviewed one by one
    expect(groupReview(undefined)).toBeNull()
  })
})
