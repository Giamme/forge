// The fields one writes in, in the kit: a page is drawn anew whenever something changes, by an AI's work for one, also in
// the middle of a word. What somebody types stays there until they are done, and a field that nobody typed in follows.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isWriting } from '../../../internal/extensions/kit/controls.js'
import { html, render, typing } from '../../../internal/extensions/kit/html.js'

const kept = vi.fn()
let place
beforeEach(() => {
  place = document.createElement('main')
  document.body.replaceChildren(place)
  kept.mockClear()
})
const write = (input, text) => {
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
// Leaving a field tells first that it holds something else, as a browser does.
const leave = (input) => {
  input.dispatchEvent(new Event('change', { bubbles: true }))
  input.blur()
}

describe('a text field that is kept when one leaves it', () => {
  let input
  const draw = (text, of) => {
    render(html`<input .value=${typing(text, of)} @change=${({ target }) => kept(target.value)} />`, place)
    input = place.querySelector('input')
  }

  it('keeps what is being typed while the page is drawn anew, and hands it on then', () => {
    draw('Checkout')
    write(input, 'Paying')
    draw('Checkout')
    draw('Pay here')
    expect(input.value).toBe('Paying')
    leave(input)
    expect(kept.mock.calls).toEqual([['Paying']])
    draw('Paying')
    expect(input.value).toBe('Paying')
  })

  it('shows what there is as long as nobody types in it', () => {
    draw('Checkout')
    input.focus()
    draw('Pay here')
    expect(input.value).toBe('Pay here')
    write(input, 'Pay')
    write(input, 'Pay here')
    draw('Basket')
    expect(input.value).toBe('Basket')
    draw(undefined)
    expect(input.value).toBe('')
  })

  it('shows it once it is left with nothing to keep', () => {
    draw('Checkout')
    write(input, 'Checkouts')
    draw('Basket')
    write(input, 'Checkout')
    // It holds what it held at first, so that a browser tells of no change.
    input.blur()
    expect(input.value).toBe('Basket')
  })

  it('leaves it to the page what becomes of it once it is kept', () => {
    render(html`<input .value=${typing('Checkout')} @change=${({ target }) => (target.value = 'Checkout')} />`, place)
    input = place.querySelector('input')
    write(input, '')
    leave(input)
    expect(input.value).toBe('Checkout')
    // A page that writes it another way shows it so, also where somebody is still in the field.
    draw('Checkout')
    write(input, ' Basket ')
    input.dispatchEvent(new Event('change', { bubbles: true }))
    draw('Basket')
    expect([input.value, document.activeElement === input]).toEqual(['Basket', true])
    // They go on, and what they type then stays again.
    write(input, 'Basket ')
    input.dispatchEvent(new Event('change', { bubbles: true }))
    write(input, 'Basket 2')
    draw('Basket')
    expect(input.value).toBe('Basket 2')
  })

  const press = (key, more = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
    const above = vi.fn()
    place.addEventListener('keydown', above, { once: true })
    document.activeElement.dispatchEvent(event)
    return { left: document.activeElement === document.body, above: above.mock.calls.length === 1 }
  }

  it('is left with Enter, and Escape takes back what was typed', () => {
    draw('Checkout')
    write(input, 'Pay')
    expect(press('Enter', { isComposing: true })).toEqual({ left: false, above: true })
    expect(press('Enter')).toEqual({ left: true, above: false })
    draw('Pay')
    write(input, 'Paying')
    draw('Basket')
    expect(press('Escape')).toEqual({ left: true, above: false })
    expect(input.value).toBe('Basket')
    render(html`<textarea .value=${typing('One line')}></textarea>`, document.body.appendChild(document.createElement('div')))
    document.querySelector('textarea').focus()
    place = document.querySelector('div')
    expect(press('Enter')).toEqual({ left: false, above: true })
    expect(press('Enter', { ctrlKey: true })).toEqual({ left: true, above: false })
  })

  it('tells of nothing where there is nothing to keep', () => {
    draw('Checkout')
    write(input, 'Basket')
    draw('Basket')
    leave(input)
    expect(kept).not.toHaveBeenCalled()
  })

  it('does not take the words for one thing to another', () => {
    draw('Checkout', 'a')
    write(input, 'Paying')
    draw('Basket', 'b')
    expect(input.value).toBe('Basket')
  })
})

describe.each([
  ['a number', 'fd-number', 10, 20, '15', 15],
  ['a colour', 'fd-color', 'var(--a)', 'var(--b)', 'var(--c)', 'var(--c)'],
])('the field of %s', (_, name, first, next, text, value) => {
  let field
  let input
  beforeEach(() => {
    field = place.appendChild(document.createElement(name))
    field.addEventListener('change', ({ detail }) => kept(detail.value))
    field.value = first
    input = field.querySelector('input')
  })
  it('keeps what is being typed when its value is another meanwhile', () => {
    write(input, text)
    field.value = next
    expect(input.value).toBe(text)
    input.blur()
    expect(kept.mock.calls).toEqual([[value]])
  })

  it('does not bring its old value back when one was only in it', () => {
    input.focus()
    field.value = next
    expect(input.value).toBe(`${next}`)
    input.blur()
    expect(kept).not.toHaveBeenCalled()
    expect(field.value).toBe(next)
  })
})

describe('somebody in the middle of a word', () => {
  it('is known until they leave the field or keep what is in it', () => {
    render(html`<input /><textarea></textarea>`, place)
    const [input, text] = place.querySelectorAll('input, textarea')
    input.focus()
    expect(isWriting()).toBe(false)
    write(input, 'a')
    expect(isWriting()).toBe(true)
    text.focus()
    expect(isWriting()).toBe(false)
    write(text, 'a')
    text.dispatchEvent(new Event('change', { bubbles: true }))
    expect(isWriting()).toBe(false)
    write(text, 'ab')
    text.remove()
    expect(isWriting()).toBe(false)
  })
})
