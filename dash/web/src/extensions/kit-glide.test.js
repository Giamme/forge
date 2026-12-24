// The kit's tile under the choice that is on (kit/glide.js), as the page's style sheet reads it from the row.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// jsdom lays nothing out: each choice says where it stands and how wide it is, and layOut tells what a browser tells
// before it draws: which of the watched elements have a size for the first time, or another one.
let watched
let measured
let layOut
let glide
beforeEach(async () => {
  watched = new Map()
  measured = 0
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell) {
        layOut = () => {
          const changes = [...watched].filter(([element, size]) => size !== Number(element.dataset.wide ?? 0)).map(([target]) => ({ target }))
          for (const { target } of changes) watched.set(target, Number(target.dataset.wide ?? 0))
          if (changes.length) tell(changes)
        }
      }
      observe(element) {
        watched.set(element, 0)
      }
      unobserve(element) {
        watched.delete(element)
      }
    },
  )
  vi.resetModules()
  glide = (await import('../../../internal/extensions/kit/glide.js')).glide
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function () {
    return Number(this.dataset.left ?? 0)
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function () {
    measured++
    return Number(this.dataset.wide ?? 0)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function row(wide) {
  const box = document.createElement('div')
  box.innerHTML = [0, 1].map((i) => `<button data-left="${i * wide}" data-wide="${wide}"></button>`).join('')
  return [box, ...box.children]
}

describe("the kit's tile that glides", () => {
  it('is under the first choice at once, and glides to the next one', () => {
    const [box, first, second] = row(70)
    glide(box, first)
    layOut()
    expect([box.dataset.glide, box.style.getPropertyValue('--at'), box.style.getPropertyValue('--wide')]).toEqual(['still', '0px', '70px'])
    glide(box, second)
    layOut()
    expect([box.dataset.glide, box.style.getPropertyValue('--at')]).toEqual(['moving', '70px'])
  })

  it('is where it belongs at once in a row that is laid out anew', () => {
    const [box, first, second] = row(70)
    glide(box, second)
    layOut()
    for (const choice of [first, second]) choice.dataset.wide = '90'
    second.dataset.left = '90'
    layOut()
    expect([box.dataset.glide, box.style.getPropertyValue('--at'), box.style.getPropertyValue('--wide')]).toEqual(['still', '90px', '90px'])
  })

  it('has nothing laid out before the page is, though its choices are new at each drawing', () => {
    const [box, first] = row(70)
    glide(box, first)
    layOut()
    measured = 0
    for (let i = 0; i < 5; i++) {
      const [, ...choices] = row(70)
      box.replaceChildren(...choices)
      glide(box, choices[1])
    }
    expect(measured).toBe(0)
    layOut()
    expect([box.dataset.glide, box.style.getPropertyValue('--at')]).toEqual(['moving', '70px'])
    expect(watched.size).toBe(2)
  })

  it('is not there in a row that is not laid out, or with nothing on', () => {
    const [hidden, choice] = row(0)
    glide(hidden, choice)
    layOut()
    expect(hidden.dataset.glide).toBeUndefined()
    choice.dataset.wide = '70'
    layOut()
    expect(hidden.dataset.glide).toBe('still')
    glide(hidden, undefined)
    expect(hidden.dataset.glide).toBeUndefined()
  })
})
