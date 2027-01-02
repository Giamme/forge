// Snow on what stands on Home: it settles there, and the pointer brushes it off.
import { expect, it, vi } from 'vitest'
import type { Hand, Look } from './effect'
import { snow } from './snow'

const AWAY: Hand = { x: -999, y: -999, wasX: -999, wasY: -999, vx: 0, vy: 0, there: 0 }
const LOOK: Look = { width: 600, height: 400, desk: [0, 0, 0], ink: [1, 1, 1], hot: [1, 0.4, 0.1], dark: true, quiet: [], shelves: [{ left: 0, top: 300, right: 600, bottom: 380 }] }

it('settles on a shelf, and is brushed off by the pointer', () => {
  let high = 0 // the highest point of what lies there, above the edge
  const g = new Proxy({} as Record<string | symbol, unknown>, {
    get: (own, name) => own[name] ?? (name === 'lineTo' ? (_x: number, y: number) => (high = Math.max(high, 301 - y)) : () => {}),
  })
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(g as unknown as CanvasRenderingContext2D)
  const effect = snow(canvas)!
  effect.lay(LOOK)
  const after = (seconds: number, hand = AWAY) => {
    for (let t = 0; t < seconds; t += 0.033) {
      high = 0
      effect.draw(0.033, hand, [])
    }
    return high
  }
  const lies = after(60)
  expect(lies).toBeGreaterThan(0.8)
  for (let x = 0; x <= 600; x += 15) after(0.1, { ...AWAY, x, y: 296, vx: 450, there: 1 })
  expect(after(0.03)).toBeLessThan(lies / 2)
})
