// The scene behind Home: when it draws and when it does not. The effect is a stand-in that counts its pictures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Effect, Hand, Look, Place } from './effect'
import { scene, type Scene } from './scene'

const made = vi.hoisted(() => ({ effects: [] as { drawn: number; eased: number; less: number; rested: number; ended: number; looks: unknown[]; strikes: unknown[]; hand: unknown }[], less: 2, card: true }))

vi.mock('./molten', () => ({
  SHINE_SIZE: { width: 64, height: 40 },
  cardOf: () => (made.card ? {} : null),
  molten: (): Effect => {
    const e = { drawn: 0, eased: 0, less: made.less, rested: 0, ended: 0, looks: [] as Look[], strikes: [] as Place[], hand: null as Hand | null }
    made.effects.push(e)
    return {
      ready: () => true,
      lay: (look) => void e.looks.push(look),
      draw(_, hand, strikes) {
        e.drawn++
        e.hand = { ...hand }
        e.strikes.push(...strikes)
      },
      ease: () => (e.eased < e.less ? !!++e.eased : false),
      rest: () => void e.rested++,
      end: () => void e.ended++,
    }
  },
}))

let shown: Scene
let behind: HTMLElement
let gap = 16 // ms from one picture of the browser to the next

const effect = () => made.effects.at(-1)!
// drawn is how many pictures come in so many ms.
const drawn = (ms: number) => {
  const was = effect().drawn
  vi.advanceTimersByTime(ms)
  return effect().drawn - was
}
const hide = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
  document.dispatchEvent(new Event('visibilitychange'))
}
const point = (type: string, x: number, y: number, at: EventTarget = window) => at.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2027, 2, 1, 9), toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] })
  vi.stubGlobal('requestAnimationFrame', (then: FrameRequestCallback) => window.setTimeout(() => then(performance.now()), gap))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  vi.stubGlobal('PointerEvent', MouseEvent)
  Object.assign(made, { effects: [], less: 2, card: true })
  gap = 16
  document.body.innerHTML = '<div id="behind"></div><canvas id="over"></canvas><div data-slot="home"><h2><span data-quiet="60 .3">What</span></h2><p>desk</p><button>key</button></div>'
  behind = document.getElementById('behind')!
  behind.getBoundingClientRect = () => new DOMRect(0, 0, 1200, 800)
  shown = scene(behind, document.getElementById('over') as HTMLCanvasElement)
})

afterEach(() => {
  shown.end()
  delete document.documentElement.dataset.motion
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the scene behind Home', () => {
  it('draws 30 pictures a second while nobody moves, and as many as the screen shows while somebody does', () => {
    shown.show(true)
    expect(behind).toHaveAttribute('data-seen')
    expect(effect().looks[0]).toMatchObject({ width: 1200, height: 800, dark: true, quiet: [{ soft: 60, least: 0.3 }] })
    expect(drawn(960)).toBeCloseTo(30, -0.5)
    point('pointermove', 300, 200)
    expect(drawn(960)).toBeGreaterThan(55)
    expect(effect().hand).toMatchObject({ x: 300, y: 200 })
  })

  it('draws nothing while the window is hidden, and goes on once it is back', () => {
    shown.show(true)
    hide(true)
    vi.advanceTimersByTime(40)
    expect(drawn(2000)).toBe(0)
    hide(false)
    expect(drawn(500)).toBeGreaterThan(5)
  })

  it('fades away before it stops, gives back what it holds after a while, and is the same one when it comes back', () => {
    shown.show(true)
    vi.advanceTimersByTime(200)
    shown.show(false)
    expect(behind).not.toHaveAttribute('data-seen')
    expect(drawn(400)).toBeGreaterThan(5)
    vi.advanceTimersByTime(200)
    expect(drawn(3000)).toBe(0)
    expect(effect().rested).toBe(0)
    vi.advanceTimersByTime(60_000)
    expect(effect().rested).toBe(1)
    shown.show(true)
    expect(made.effects).toHaveLength(1)
    expect(behind).toHaveAttribute('data-seen')
    expect(drawn(500)).toBeGreaterThan(5)
  })

  it('comes back at once when it is wanted again while it fades', () => {
    shown.show(true)
    shown.show(false)
    vi.advanceTimersByTime(100)
    shown.show(true)
    vi.advanceTimersByTime(600)
    expect(behind).toHaveAttribute('data-seen')
    expect(drawn(500)).toBeGreaterThan(5)
  })

  it('lies still with less motion, also under the pointer, and is drawn anew only for another page', async () => {
    document.documentElement.dataset.motion = 'less'
    await Promise.resolve() // the watcher of the theme tells it
    vi.advanceTimersByTime(20)
    shown.show(true)
    vi.advanceTimersByTime(500)
    expect(effect().drawn).toBeLessThan(5)
    point('pointermove', 300, 200)
    point('pointerdown', 300, 200, document.querySelector('p')!)
    expect(drawn(1000)).toBe(0)
    document.querySelector('span')!.remove()
    expect(drawn(1000)).toBe(3)
  })

  it('asks for less where pictures come late, and lies still where there is no less', () => {
    shown.show(true)
    gap = 90
    vi.advanceTimersByTime(90 * 120)
    expect(effect().eased).toBe(2)
    expect(drawn(3000)).toBe(0)
    gap = 16
    shown.show(false)
    vi.advanceTimersByTime(1000)
    shown.show(true) // the next time it tries again
    expect(drawn(500)).toBeGreaterThan(5)
  })

  it('is struck by a press on the bare desk, and by none on what stands there', () => {
    shown.show(true)
    vi.advanceTimersByTime(100)
    point('pointerdown', 40, 50, document.querySelector('button')!)
    vi.advanceTimersByTime(100)
    expect(effect().strikes).toEqual([])
    point('pointerdown', 140, 150, document.querySelector('p')!)
    vi.advanceTimersByTime(100)
    expect(effect().strikes).toEqual([{ x: 140, y: 150 }])
  })

  it('makes another when the graphics card lost the picture, and shows nothing where there is no card', () => {
    shown.show(true)
    behind.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost'))
    expect(made.effects[0].ended).toBe(1)
    expect(behind.querySelector('canvas')).toBeNull()
    vi.advanceTimersByTime(2100)
    expect(made.effects).toHaveLength(2)
    made.card = false
    behind.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost'))
    vi.advanceTimersByTime(3000)
    expect(made.effects).toHaveLength(2)
    expect(behind.querySelector('canvas')).toBeNull()
  })
})
