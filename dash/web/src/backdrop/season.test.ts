import { describe, expect, it } from 'vitest'
import { effectOf } from './season'

describe('what lies behind Home goes by the day', () => {
  it('is snow in the last days of the year, and the metal on every other', () => {
    expect(effectOf(new Date(2026, 11, 19))).toBe('molten')
    expect(effectOf(new Date(2026, 11, 20))).toBe('snow')
    expect(effectOf(new Date(2026, 11, 31, 23, 59))).toBe('snow')
    expect(effectOf(new Date(2027, 0, 1))).toBe('molten')
    expect(effectOf(new Date(2027, 6, 20))).toBe('molten')
  })
})
