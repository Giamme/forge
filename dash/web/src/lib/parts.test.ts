// @vitest-environment node
// The parts of a task that was split: each is a task of the run, by its path in it, and is read in the plan of its own.
import { describe, expect, it } from 'vitest'
import { partTask, splitTask, task } from '@/test/runs'
import { everyTask, findTask, homeOf, ownName, partsLeft, partsOf, triesOn, wholeOf, withParts, workedOn } from './parts'

const ids = (tasks: readonly { id: string }[]) => tasks.map(({ id }) => id)
const run = { key: 'k1' }

// cart has a part that was split again.
const deep = splitTask([partTask('add'), partTask('remove', { status: 'MERGED' })], { id: 'cart-code' })
const cart = splitTask([deep, partTask('cart-tests')])
const tasks = [task({ id: 'prices' }), cart, task({ id: 'orders', status: 'PENDING' })]

describe('the parts of a task', () => {
  it('are named by their path in the run, as is what they wait for', () => {
    const [code, tests] = partsOf(
      splitTask([
        partTask('cart-code', {
          decision: {
            reasons: ['plan'],
            text: null,
            outside: [
              { path: 'shop/tax.py', owner: 'cart-tests', owner_status: null, came_in: [{ task: 'cart-tests', commit: '1a' }, { task: null, commit: '1b' }] },
              { path: 'shop/x.py', owner: null, owner_status: null },
            ],
          },
        }),
        partTask('cart-tests', { deps: ['cart-code'], waiting: { kind: 'deps', on: ['cart-code'], stopped: ['cart-code'] } }),
      ]),
    )
    expect([code.id, code.title, tests.id]).toEqual(['cart/cart-code', 'The cart-code', 'cart/cart-tests'])
    expect(code.decision?.outside?.map(({ owner }) => owner)).toEqual(['cart/cart-tests', null])
    expect(code.decision?.outside?.map(({ came_in }) => came_in?.map((change) => change.task))).toEqual([['cart/cart-tests', null], undefined])
    expect(tests).toMatchObject({ deps: ['cart/cart-code'], waiting: { kind: 'deps', on: ['cart/cart-code'], stopped: ['cart/cart-code'] } })
    // One with no title of its own says its path, not half of it.
    expect(partsOf(splitTask([partTask('cart-code', { title: 'cart-code' })]))[0].title).toBe('cart/cart-code')
  })

  it('stay the same as long as nothing of them changed, so that nothing of them is read again', () => {
    expect(partsOf(cart)[1]).toBe(partsOf({ ...cart, status: 'RUNNING' })[1])
    expect(partsOf(cart)[1]).not.toBe(partsOf(splitTask([deep, partTask('cart-tests')]))[1])
  })

  it('are none for a task that was kept whole, nor from a forge that does not send them', () => {
    expect(partsOf(task())).toEqual([])
    expect(partsOf(task({ decomposition: { decision: 'atomic', reason: null, by: 'default', sub: null, nodes: [], tasks: [partTask('a')] } }))).toEqual([])
    expect(partsOf({ ...cart, decomposition: { ...cart.decomposition!, tasks: undefined } })).toEqual([])
  })

  it('are left until each is in, and none once their task is', () => {
    expect(ids(partsLeft(cart))).toEqual(['cart/cart-code', 'cart/cart-tests'])
    expect(ids(partsLeft(partsOf(cart)[0]))).toEqual(['cart/cart-code/add'])
    expect(partsLeft({ ...cart, status: 'MERGED' })).toEqual([])
  })

  it('follow their task, through every level', () => {
    const all = ['prices', 'cart', 'cart/cart-code', 'cart/cart-code/add', 'cart/cart-code/remove', 'cart/cart-tests', 'orders']
    expect(ids(everyTask(tasks))).toEqual(all)
    expect(ids(withParts(tasks))).toEqual(all)
    // Of a task that is in, what became of its parts is over.
    const over = [{ ...cart, status: 'MERGED' }]
    expect(ids(withParts(over))).toEqual(['cart'])
    expect(ids(everyTask(over))).toHaveLength(5)
  })

  it('are what agents work on, until all of them are in', () => {
    expect(ids(workedOn(tasks))).toEqual(['prices', 'cart/cart-code/add', 'cart/cart-code/remove', 'cart/cart-tests', 'orders'])
    expect(ids(workedOn([splitTask([partTask('a', { status: 'MERGED' }), partTask('b', { status: 'MERGED' })], { status: 'RUNNING' })]))).toEqual(['cart'])
  })
})

describe('a task by its path', () => {
  it('is found at any level', () => {
    for (const { id } of everyTask(tasks)) expect(findTask({ tasks }, id)?.id).toBe(id)
    for (const none of [null, '', 'cart-code', 'cart/nope', 'cart/cart-tests/add', 'prices/cart-code', 'cart/']) expect(findTask({ tasks }, none), String(none)).toBeUndefined()
  })

  it('is read where forge has it', () => {
    const at = (path: string) => homeOf(run, findTask({ tasks }, path)!)
    expect(at('prices')).toEqual({ run: 'k1', task: 'prices' })
    expect(at('cart')).toEqual({ run: 'k1', task: 'cart' })
    expect(at('cart/cart-tests')).toEqual({ run: 'cart-parts', task: 'cart-tests' })
    expect(at('cart/cart-code/add')).toEqual({ run: 'cart-code-parts', task: 'add' })
  })

  it('has a name of its own, and the task it is a part of', () => {
    expect([ownName('prices'), ownName('cart/cart-code'), ownName('cart/cart-code/add')]).toEqual(['prices', 'cart-code', 'add'])
    expect([wholeOf('prices'), wholeOf('cart/cart-code'), wholeOf('cart/cart-code/add')]).toEqual([null, 'cart', 'cart/cart-code'])
  })
})

describe('the tries of a task', () => {
  const tried = (...rows: [number, string][]) => ({ attempts: rows.map(([attempt, status]) => ({ attempt, status, infra: null })), attempts_total: rows.length })
  it('are one however often its review was made again, and none where nothing was tried', () => {
    const twice = tried([1, 'UNKNOWN'], [1, 'UNKNOWN'], [1, 'PASS'])
    expect(triesOn(task({ ...twice, attempt: 1 }))).toBe(1)
    expect(triesOn(task({ ...tried([1, 'FAIL'], [2, 'INFRA'], [2, 'STALE'], [2, 'PASS'], [2, 'MERGED']), attempt: 2 }))).toBe(2)
    expect(triesOn(task({ ...tried([1, 'INFRA']), status: 'INFRA', attempt: 0 }))).toBe(0)
    expect(triesOn(task({ ...twice, status: 'RUNNING', attempt: 2 }))).toBe(2) // the one at work has no row yet
    expect(triesOn(task({ attempts: undefined, attempts_total: 3, attempt: 3 }))).toBe(3) // an older forge
  })
})
