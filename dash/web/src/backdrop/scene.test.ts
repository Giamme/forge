// The scene behind Home: when it draws and when it does not. The effect is a stand-in that counts its pictures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Effect, Hand, Look, Place } from './effect'
import { scene, type Scene } from './scene'

const made = vi.hoisted(() => ({ effects: [] as { drawn: number; eased: number; less: number; rested: number; ended: number; looks: unknown[]; strikes: unknown[]; hand: unknown }[], less: 1, beside: 0 }))

vi.mock('./molten', () => ({
  molten: (): Effect => {
    const e = { drawn: 0, eased: 0, less: made.less, rested: 0, ended: 0, looks: [] as Look[], strikes: [] as Place[], hand: null as Hand | null }
    made.effects.push(e)
    return {
      idle: 90,
      moving: 32,
      ready: () => true,
      lay: (look) => void e.looks.push(look),
      draw(_, hand, strikes) {
        e.drawn++
        e.hand = { ...hand }
        e.strikes.push(...strikes)
        if (made.beside) return new Promise((there) => void setTimeout(there, made.beside, made.beside))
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
  Object.assign(made, { effects: [], less: 1, beside: 0 })
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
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
  it('draws some ten pictures a second while nobody moves, and thirty while somebody does', () => {
    shown.show(true)
    expect(behind).toHaveAttribute('data-seen')
    expect(effect().looks[0]).toMatchObject({ width: 1200, height: 800, dark: true, quiet: [{ soft: 60, least: 0.3 }] })
    vi.advanceTimersByTime(300)
    expect(drawn(1000)).toBeGreaterThan(8)
    expect(drawn(1000)).toBeLessThan(13)
    point('pointermove', 300, 200)
    expect(drawn(1000)).toBeGreaterThan(24)
    expect(drawn(1000)).toBeLessThan(40)
    expect(effect().hand).toMatchObject({ x: 300, y: 200 })
  })

  it('draws nothing while the window is hidden, and goes on once it is back', () => {
    shown.show(true)
    hide(true)
    vi.advanceTimersByTime(40)
    expect(drawn(2000)).toBe(0)
    hide(false)
    expect(drawn(500)).toBeGreaterThan(2)
  })

  it('fades away before it stops, gives back what it holds after a while, and is the same one when it comes back', () => {
    shown.show(true)
    vi.advanceTimersByTime(200)
    shown.show(false)
    expect(behind).not.toHaveAttribute('data-seen')
    expect(drawn(400)).toBeGreaterThan(2)
    vi.advanceTimersByTime(200)
    expect(drawn(3000)).toBe(0)
    expect(effect().rested).toBe(0)
    vi.advanceTimersByTime(60_000)
    expect(effect().rested).toBe(1)
    shown.show(true)
    expect(made.effects).toHaveLength(1)
    expect(behind).toHaveAttribute('data-seen')
    expect(drawn(500)).toBeGreaterThan(2)
  })

  it('stops at once where the frame covers it, and when it does so while it fades', () => {
    shown.show(true)
    vi.advanceTimersByTime(200)
    shown.show(false, true)
    expect(behind).not.toHaveAttribute('data-seen')
    expect(drawn(1000)).toBe(0)
    shown.show(true)
    vi.advanceTimersByTime(200)
    shown.show(false)
    shown.show(false, true)
    expect(drawn(1000)).toBe(0)
  })

  it('comes back at once when it is wanted again while it fades', () => {
    shown.show(true)
    shown.show(false)
    vi.advanceTimersByTime(100)
    shown.show(true)
    vi.advanceTimersByTime(600)
    expect(behind).toHaveAttribute('data-seen')
    expect(drawn(500)).toBeGreaterThan(2)
  })

  it('lies still with less motion, also under the pointer, and is drawn anew only for another page', async () => {
    document.documentElement.dataset.motion = 'less'
    await Promise.resolve() // the watcher of the theme tells it
    vi.advanceTimersByTime(20)
    shown.show(true)
    vi.advanceTimersByTime(500)
    expect(effect().drawn).toBe(1)
    point('pointermove', 300, 200)
    point('pointerdown', 300, 200, document.querySelector('p')!)
    expect(drawn(1000)).toBe(0)
    document.querySelector('span')!.remove()
    expect(drawn(1000)).toBe(1)
  })

  // WebKit on Linux draws the whole window anew with each picture: without a graphics card that is a tenth of a second in a
  // large one, and with some it was seconds.
  it('lies still after a few pictures that take the window long, and the page is quick again', () => {
    gap = 400
    shown.show(true)
    vi.advanceTimersByTime(400 * 30)
    expect(effect().eased).toBe(1)
    expect(effect().drawn).toBeLessThan(7)
    point('pointermove', 300, 200)
    point('pointerdown', 300, 200, document.querySelector('p')!)
    expect(drawn(60_000)).toBe(0)
    expect(behind).toHaveAttribute('data-seen') // as a picture that is still there
    shown.show(false)
    vi.advanceTimersByTime(1000)
    gap = 16
    shown.show(true)
    expect(drawn(3000)).toBe(0) // but for the one that it comes with
    shown.strike({ x: 10, y: 10 }) // somebody turned it on again
    expect(drawn(500)).toBeGreaterThan(2)
  })

  it('tries again after a while, for the computer may have been busy', () => {
    gap = 400
    shown.show(true)
    vi.advanceTimersByTime(400 * 30)
    gap = 16
    vi.advanceTimersByTime(600_000)
    point('pointermove', 300, 200)
    expect(drawn(500)).toBeGreaterThan(5)
  })

  it('goes on where one picture is late, and takes the more time between them the longer one takes', () => {
    shown.show(true)
    vi.advanceTimersByTime(500)
    gap = 500
    vi.advanceTimersByTime(600)
    gap = 16
    vi.advanceTimersByTime(3000)
    expect(drawn(1000)).toBeGreaterThan(7)
    gap = 50
    vi.advanceTimersByTime(3000)
    expect(drawn(3000)).toBeLessThan(14)
    expect(effect().eased).toBe(0)
  })

  describe('with pictures that are made beside the page', () => {
    const drawnBeside = async (ms: number) => {
      const was = effect().drawn
      await vi.advanceTimersByTimeAsync(ms)
      return effect().drawn - was
    }

    it('is not seen before the first is there, nor when it is not wanted any more by then', async () => {
      made.beside = 40
      shown.show(true)
      await vi.advanceTimersByTimeAsync(30)
      expect(behind).not.toHaveAttribute('data-seen')
      shown.show(false)
      await vi.advanceTimersByTimeAsync(30)
      expect(behind).not.toHaveAttribute('data-seen')
      shown.show(true)
      await vi.advanceTimersByTimeAsync(60)
      expect(behind).toHaveAttribute('data-seen')
    })

    it('draws thirty a second under the pointer also where one takes longer than a picture of the window', async () => {
      made.beside = 20
      shown.show(true)
      await vi.advanceTimersByTimeAsync(300)
      point('pointermove', 300, 200)
      await vi.advanceTimersByTimeAsync(100)
      expect(await drawnBeside(1000)).toBeGreaterThan(24)
      expect(await drawnBeside(1000)).toBeLessThan(40)
    })

    it('waits for one before it asks for the next, and takes a fifth of the time for them while nobody moves', async () => {
      made.beside = 200
      shown.show(true)
      await vi.advanceTimersByTimeAsync(3000)
      const many = await drawnBeside(10_000)
      expect(many).toBeGreaterThan(7)
      expect(many).toBeLessThan(12)
      expect(effect().eased).toBe(0) // the page is not held up by them
      point('pointermove', 300, 200)
      expect(await drawnBeside(1000)).toBeLessThan(6)
    })
  })

  it('draws nothing by itself behind another window, nor after a while without a hand on it', () => {
    shown.show(true)
    vi.advanceTimersByTime(3000)
    vi.mocked(document.hasFocus).mockReturnValue(false)
    vi.advanceTimersByTime(200)
    expect(drawn(2000)).toBe(0)
    vi.mocked(document.hasFocus).mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(drawn(1000)).toBeGreaterThan(7)
    vi.advanceTimersByTime(120_000)
    expect(drawn(2000)).toBe(0)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(drawn(1000)).toBeGreaterThan(7)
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
})
