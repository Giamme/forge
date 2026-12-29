// What lies over Model's view: the signs of what has no body, and the words for how one looks at it.
import { describe, expect, it } from 'vitest'
import { seenFrom } from '../../../extensions/model/view/eye.js'
import { spread } from '../../../extensions/model/view/over.js'

describe('signs that would lie on one another', () => {
  const spots = (...list) => spread(list.map((spot) => ({ spot }))).map(({ spot }) => spot)

  it('go apart the shortest way, and the nearest one stays', () => {
    expect(spots([100, 100], [200, 100])).toEqual([[100, 100], [200, 100]])
    expect(spots([110, 104], [100, 100])).toEqual([[126, 104], [100, 100]])
    expect(spots([90, 100], [100, 100])).toEqual([[74, 100], [100, 100]])
    expect(spots([102, 80], [100, 100])).toEqual([[102, 74], [100, 100]])
    expect(spots([100, 100], [100, 100])).toEqual([[126, 100], [100, 100]])
  })

  it('stand clear of all the others too', () => {
    const list = spots(...Array.from({ length: 6 }, (_, i) => [100 + i, 100 + (i % 3) * 5]))
    for (const [i, [x, y]] of list.entries()) for (const [left, top] of list.slice(i + 1)) expect(Math.abs(x - left) >= 26 || Math.abs(y - top) >= 26).toBe(true)
  })
})

it('says how one looks at a model', () => {
  expect(seenFrom({ turn: 0, lift: 0 })).toBe('from the front')
  expect(seenFrom({ turn: 34, lift: 22 })).toBe('from the front right and above')
  expect(seenFrom({ turn: -90, lift: -30 })).toBe('from the left and below')
  expect(seenFrom({ turn: 214, lift: 3 })).toBe('from the back left')
  expect(seenFrom({ turn: 10, lift: 90 })).toBe('from above')
})
