// The keys that compose a word are the word's: nothing else of the app hears them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepComposing } from './composing'

const press = (el: Element, key: string, { composing = false, code = 0 } = {}) => {
  const event = new KeyboardEvent('keydown', { key, isComposing: composing, keyCode: code, bubbles: true, cancelable: true })
  el.dispatchEvent(event)
  return event
}

describe('keepComposing', () => {
  let stop = () => {}
  afterEach(() => {
    stop()
    document.body.replaceChildren()
  })

  function field(html: string) {
    document.body.innerHTML = html
    const heard = vi.fn()
    stop = keepComposing(window)
    const more = (event: KeyboardEvent) => heard(event.key)
    window.addEventListener('keydown', more, true)
    document.body.addEventListener('keydown', more)
    const off = stop
    stop = () => {
      off()
      window.removeEventListener('keydown', more, true)
      document.body.removeEventListener('keydown', more)
    }
    return { heard, el: document.querySelector('textarea')! }
  }

  it('leaves the Enter that takes a word to the field', () => {
    const { heard, el } = field('<textarea></textarea>')
    expect(press(el, 'Enter', { composing: true, code: 229 }).defaultPrevented).toBe(false)
    press(el, 'Escape', { composing: true })
    press(el, 'Enter', { code: 229 }) // Safari: the word is done by then
    expect(heard).not.toHaveBeenCalled()
    press(el, 'Enter', { code: 13 })
    expect(heard.mock.calls).toEqual([['Enter'], ['Enter']])
  })

  it('a terminal hears them: it composes by them', () => {
    const { heard, el } = field('<div class="xterm"><textarea></textarea></div>')
    press(el, 'Enter', { composing: true, code: 229 })
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('is over with the window', () => {
    const { heard, el } = field('<textarea></textarea>')
    stop()
    stop = () => {}
    const last = (event: KeyboardEvent) => heard(event.key)
    window.addEventListener('keydown', last, { once: true })
    press(el, 'Enter', { composing: true })
    expect(heard).toHaveBeenCalledTimes(1)
  })
})
