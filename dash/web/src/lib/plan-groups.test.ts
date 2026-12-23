import { describe, expect, it } from 'vitest'
import { inGroups } from './plan-groups'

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
