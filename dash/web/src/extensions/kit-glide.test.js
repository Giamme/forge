// The kit's tile under the choice that is on (kit/glide.js), as the page's style sheet reads it from the row.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { glide } from '../../../internal/extensions/kit/glide.js'

// jsdom lays nothing out: each choice says where it stands and how wide it is.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function () {
    return Number(this.dataset.left ?? 0)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function () {
    return Number(this.dataset.wide ?? 0)
  })
})
afterEach(() => vi.restoreAllMocks())

function row(wide) {
  const box = document.createElement('div')
  box.innerHTML = [0, 1].map((i) => `<button data-left="${i * wide}" data-wide="${wide}"></button>`).join('')
  return [box, ...box.children]
}

describe("the kit's tile that glides", () => {
  it('is under the first choice at once, and glides to the next one', () => {
    const [box, first, second] = row(70)
    glide(box, first)
    expect([box.dataset.glide, box.style.getPropertyValue('--at'), box.style.getPropertyValue('--wide')]).toEqual(['still', '0px', '70px'])
    glide(box, second)
    expect([box.dataset.glide, box.style.getPropertyValue('--at')]).toEqual(['moving', '70px'])
  })

  it('is not there in a row that is not laid out, or with nothing on', () => {
    const [hidden, choice] = row(0)
    glide(hidden, choice)
    expect(hidden.dataset.glide).toBeUndefined()
    const [box, first] = row(70)
    glide(box, first)
    glide(box, undefined)
    expect(box.dataset.glide).toBeUndefined()
  })
})
