import { describe, expect, it } from 'vitest'
import { bringIntoStrip } from './tab-in-sight'

const box = (sizes: object) => Object.assign(Object.create(null) as object, sizes) as HTMLElement
const after = (strip: { clientWidth: number; scrollLeft: number }, tab: { offsetLeft: number; offsetWidth: number }) => {
  const own = box(strip)
  bringIntoStrip(own, box(tab))
  return own.scrollLeft
}

describe('the tab in front of a narrow strip', () => {
  it('is scrolled just far enough to be whole', () => {
    expect(after({ clientWidth: 300, scrollLeft: 0 }, { offsetLeft: 100, offsetWidth: 120 })).toBe(0) // in sight already
    expect(after({ clientWidth: 300, scrollLeft: 0 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(220)
    expect(after({ clientWidth: 300, scrollLeft: 500 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(400)
  })

  it('shows its start when it is wider than the strip', () => {
    expect(after({ clientWidth: 80, scrollLeft: 0 }, { offsetLeft: 400, offsetWidth: 120 })).toBe(400)
  })
})
