// A change with its way drawn: by the app itself, from copies over the page, and plain where nothing is to move.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { move } from './move'

describe('move', () => {
  const ways: { el: HTMLElement; frames: Keyframe[]; done: () => void }[] = []
  const finish = () => ways.splice(0).forEach((way) => way.done())
  const layer = () => document.querySelector<HTMLElement>('[data-slot=moves]')
  const of = (name: string) => ways.filter((way) => way.el.dataset.moves === name)
  const fades = (name: string) => of(name).some((way) => way.frames.at(-1)?.opacity === 0)

  // A page is laid out here by hand: data-at is how far from the top a thing stands.
  beforeEach(() => {
    ways.length = 0
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, Number((this as HTMLElement).dataset.at ?? 0), 100, 20)
    })
    Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
      let done = () => {}
      const finished = new Promise<void>((resolve) => (done = resolve))
      ways.push({ el: this, frames, done })
      return { finished, cancel: done } as unknown as Animation
    } as unknown as typeof Element.prototype.animate
    document.body.innerHTML = '<div data-slot="home"><h2 id="asks" data-moves="hero">What?</h2><div data-moves="composer" data-at="100"><textarea></textarea></div><p data-moves="widget-work">1 run</p></div>'
  })
  afterEach(() => {
    vi.restoreAllMocks()
    delete (Element.prototype as Partial<Element>).animate
    delete (document as Partial<Document>).startViewTransition
    delete document.documentElement.dataset.motion
    document.body.innerHTML = ''
  })

  const home = () => document.querySelector<HTMLElement>('[data-slot=home]')!
  const clears = () => {
    home()
      .querySelectorAll('[data-moves=hero], [data-moves^=widget]')
      .forEach((el) => el.remove())
    home().querySelector<HTMLElement>('[data-moves=composer]')!.dataset.at = '700'
  }

  // WebKit on Linux ends, and the whole window with it, as soon as the browser's own way starts where it draws as on Nvidia.
  it('never asks the browser to draw it', async () => {
    const own = (document.startViewTransition = vi.fn())
    const moved = move('start', clears)
    finish()
    await moved
    expect(own).not.toHaveBeenCalled()
  })

  it('draws what stays on its way and what leaves, over a page that is changed at once', async () => {
    const field = home().querySelector('textarea')!
    field.focus()
    const moved = move('start', clears)
    expect(home().querySelector('[data-moves=hero]')).toBeNull()
    expect(document.documentElement.dataset.move).toBe('start')
    expect(layer()!.inert).toBe(true)
    expect(layer()!.querySelector('[id]')).toBeNull()
    expect(of('composer')).toHaveLength(1)
    expect(of('composer')[0].frames[0].transform).toBe('translate(0px, -600px)')
    expect([fades('hero'), fades('widget-work')]).toEqual([true, true])
    expect(home().querySelector<HTMLElement>('[data-moves=composer]')!.style.opacity).toBe('0')
    expect(document.activeElement).toBe(field)
    finish()
    await moved
    expect(layer()).toBeNull()
    expect(home().querySelector<HTMLElement>('[data-moves=composer]')!.style.opacity).toBe('')
    expect(document.documentElement.dataset.move).toBeUndefined()
  })

  it('keeps the picture of what was until what comes is there', async () => {
    const moved = move(
      'arrive',
      () => {},
      () => !!document.querySelector('[data-slot=chat]'),
    )
    await vi.waitFor(() => expect(layer()?.textContent).toContain('What?'))
    expect(ways).toEqual([])
    home().outerHTML = '<div data-slot="chat"><div data-moves="composer" data-at="700"></div></div>'
    await vi.waitFor(() => expect(of('composer')).toHaveLength(1))
    finish()
    await moved
    expect(layer()).toBeNull()
  })

  it('lets the chat’s page wait for the way before it, and a press not', async () => {
    const arrive = vi.fn()
    const started = move('start', clears)
    const arrived = move('arrive', arrive)
    await Promise.resolve()
    expect(arrive).not.toHaveBeenCalled()
    finish()
    await started
    await vi.waitFor(() => expect(arrive).toHaveBeenCalledOnce())
    const fold = vi.fn()
    const folded = move('fold', fold)
    expect(fold).toHaveBeenCalledOnce()
    await arrived
    expect(document.querySelectorAll('[data-slot=moves]')).toHaveLength(1)
    expect(document.documentElement.dataset.move).toBe('fold')
    finish()
    await folded
    expect(layer()).toBeNull()
  })

  it('does not hold up what comes where the window draws nothing', async () => {
    vi.useFakeTimers()
    const moved = move('start', clears)
    await vi.advanceTimersByTimeAsync(1000)
    await moved
    expect(layer()).toBeNull()
    vi.useRealTimers()
  })

  it('only changes the page where somebody wants less motion', async () => {
    document.documentElement.dataset.motion = 'less'
    const change = vi.fn()
    await move('start', change)
    expect(change).toHaveBeenCalledOnce()
    expect(ways).toEqual([])
    expect(layer()).toBeNull()
  })
})
