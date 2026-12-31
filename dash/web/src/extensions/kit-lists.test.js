// Lists of the kit's templates (repeat): what leaves one leaves nothing behind.
import { expect, it } from 'vitest'
import { html, render, repeat } from '../../../internal/extensions/kit/html.js'

const el = document.createElement('div')
const show = (list) => render(html`<p>${repeat(list, (one) => one, (one) => html`<b>${one}</b>`)}</p>`, el)
const comments = () => el.innerHTML.match(/<!--/g).length

it('leaves no mark on the page for what left a list, however often', () => {
  show([])
  const none = comments()
  show([1, 2, 3])
  const three = comments()
  for (let i = 0; i < 5; i++) {
    show([])
    expect(comments()).toBe(none)
    show([1, 2, 3])
    expect(comments()).toBe(three)
  }
})

it('keeps the order and the elements of those that stay', () => {
  show([1, 2, 3, 4])
  const [, two, , four] = el.querySelectorAll('b')
  show([4, 5, 2])
  expect(el.textContent).toBe('452')
  show([2, 6, 4, 7])
  expect(el.textContent).toBe('2647')
  expect([el.querySelectorAll('b')[0], el.querySelectorAll('b')[2]]).toEqual([two, four])
})
