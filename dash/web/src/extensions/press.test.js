// A press on a page that draws what gh answers: it counts for what the mouse went down on. Both pages have a copy.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Press as CiPress } from '../../../internal/extensions/builtin/ci/view/press.js'
import { Press as GithubPress } from '../../../internal/extensions/builtin/github/view/press.js'

const tell = (what, el, more = {}) => el.dispatchEvent(new PointerEvent(what, { bubbles: true, composed: true, button: 0, ...more }))

describe.each([['GitHub', GithubPress], ['CI', CiPress]])('a press on the page of %s', (_name, Press) => {
  let press, drawn, key
  const draw = () => press.over(() => drawn++)
  beforeEach(() => {
    vi.useFakeTimers()
    drawn = 0
    document.body.innerHTML = '<div role="option"><b>A row</b></div><p>Words</p><button>A key</button>'
    key = document.querySelector('button')
    press = new Press()
  })
  afterEach(() => {
    press.end()
    vi.useRealTimers()
  })

  it('has it drawn once the mouse went up and the click came', async () => {
    const at = []
    key.addEventListener('click', () => at.push(drawn))
    tell('pointerdown', key)
    draw()
    await vi.advanceTimersByTimeAsync(300)
    expect(drawn).toBe(0)
    tell('pointerup', key)
    key.click()
    await vi.advanceTimersByTimeAsync(0)
    expect([at, drawn]).toEqual([[0], 1])
    draw()
    await Promise.resolve()
    expect(drawn).toBe(2)
  })

  it('holds it back for a row by what stands in it, and for nothing that is no key', async () => {
    tell('pointerdown', document.querySelector('b'))
    draw()
    await vi.advanceTimersByTimeAsync(0)
    expect(drawn).toBe(0)
    tell('pointercancel', document.querySelector('b'))
    await vi.advanceTimersByTimeAsync(0)
    expect(drawn).toBe(1)
    for (const [el, more] of [[document.querySelector('p'), {}], [key, { button: 2 }]]) {
      tell('pointerdown', el, more)
      draw()
      await vi.advanceTimersByTimeAsync(0)
    }
    expect(drawn).toBe(3)
  })

  it('holds it back for a second at most, and not when the window is left', async () => {
    tell('pointerdown', key)
    draw()
    await vi.advanceTimersByTimeAsync(990)
    expect(drawn).toBe(0)
    await vi.advanceTimersByTimeAsync(20)
    expect(drawn).toBe(1)
    tell('pointerdown', key)
    draw()
    window.dispatchEvent(new Event('blur'))
    expect(drawn).toBe(2)
  })
})
