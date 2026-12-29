import { describe, expect, it } from 'vitest'
import { DEFAULT_UI_SCALE, isUIScale, stepScale, UI_SCALES } from './theme'
describe('the interface size', () => {
  it('steps through seven sizes and stops at each end', () => {
    expect(UI_SCALES).toHaveLength(7)
    expect(stepScale(90, 1)).toBe(100)
    expect(stepScale(90, -1)).toBe(85)
    expect(stepScale(75, -1)).toBe(75)
    expect(stepScale(125, 1)).toBe(125)
    expect(stepScale(125, 0)).toBe(DEFAULT_UI_SCALE)
    expect(isUIScale(90)).toBe(true)
    expect(isUIScale(95)).toBe(false)
    expect(isUIScale('large')).toBe(false)
  })
})
