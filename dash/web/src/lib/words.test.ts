import { describe, expect, it } from 'vitest'
import { listed, quoted, upper } from './words'

describe('upper', () => {
  it('begins a sentence', () => {
    expect(['', 'a', 'one of these'].map(upper)).toEqual(['', 'A', 'One of these'])
  })
})

describe('listed', () => {
  it('reads as it would be said', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map((items) => listed(items))).toEqual(['', 'a', 'a and b', 'a, b and c'])
    expect(listed(['a', 'b'], 'or')).toBe('a or b')
  })
})

describe('quoted', () => {
  it('cuts a title that would run on', () => {
    expect(quoted('Orders')).toBe('“Orders”')
    expect(quoted('Orders from a cart', 9)).toBe('“Orders…”')
  })
})
